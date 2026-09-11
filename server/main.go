package main

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/dasdy/hat-game/server/hub"
	"github.com/dasdy/hat-game/server/internal/logging"
	"github.com/dasdy/hat-game/server/registry"
)

const (
	readHeaderTimeout = 5 * time.Second
	readTimeout       = 10 * time.Second
	writeTimeout      = 10 * time.Second
	idleTimeout       = 60 * time.Second
	shutdownTimeout   = 10 * time.Second
)

func main() {
	logging.Init()
	if err := run(); err != nil {
		logging.Current().Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	addr := os.Getenv("ADDR")
	if addr == "" {
		addr = ":8080"
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	return runUntilShutdown(ctx, addr)
}

// wireSweepers connects the two background sweepers to the transport's game-event fan-out. The
// sweepers own the clock and the registry; the hub owns the sockets, and since ADR 0013 phase 3
// they are different packages — so this is the one place that knows both, and the one place a
// test can check that a sweeper's callback was actually plugged in rather than left nil.
func wireSweepers(reaper *Reaper, turnClock *TurnClock, events *hub.Broadcaster) {
	reaper.OnReap(events.GameEnded)
	reaper.OnHostChanged(events.HostChanged)
	turnClock.OnTurnEnded(events.TurnRecap)
	turnClock.OnRecapConfirmed(events.RecapConfirmed)
	turnClock.OnRoundStarted(events.RoundStarted)
}

func runUntilShutdown(ctx context.Context, addr string) error {
	// All game state is in-memory and process-local (ADR 0001). The reaper is the only
	// guard against memory leaks, so it runs for the lifetime of the process. The hub fans
	// server→client events out over /ws; wiring OnReap to it is what turns a reaped Game
	// into a "game ended" push to connected clients.

	var registryOpts []registry.RegistryOption
	// Randomize the Turn-rotation order at Play start for real games (issue 71, ADR 0015); the
	// registry defaults to a deterministic no-op so tests and the engine core stay stable. E2E
	// runs the real binary but pins the identity order (HAT_DETERMINISTIC_ROTATION) so scoring and
	// handoff assertions stay reproducible — the same "tests pin a known permutation" seam.
	if os.Getenv("HAT_DETERMINISTIC_ROTATION") == "" {
		registryOpts = append(registryOpts, registry.WithOrderShuffle(rand.Shuffle))
	}
	// Admission cap on concurrent live Games (issue 82). Unset keeps DefaultMaxGames; a valid
	// non-negative HAT_MAX_GAMES overrides it (0 disables the cap for dev modeling); an
	// unparseable value is ignored with a warning so a typo fails safe on the default.
	if raw := os.Getenv("HAT_MAX_GAMES"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			registryOpts = append(registryOpts, registry.WithMaxGames(n))
		} else {
			logging.Current().Warn("ignoring invalid HAT_MAX_GAMES", "value", raw, "default", registry.DefaultMaxGames)
		}
	}
	reg := registry.NewRegistry(registryOpts...)
	// Developer-mode fast-forward commands are honored only when HAT_DEV_MODE is set (issue 78,
	// ADR 0017). A normal deployment leaves it unset, so the dev commands are rejected as unknown —
	// no new production attack surface. Mirrors the HAT_DETERMINISTIC_ROTATION opt-in above.
	transport := hub.New(hub.WithDevMode(os.Getenv("HAT_DEV_MODE") != ""))
	events := transport.Events()
	security := NewSecurity(LoadSecurityConfig())
	reaper := NewReaper(reg)
	// The server owns the Turn clock (ADR 0002): a Turn whose deadline lapses ends on its own,
	// returning the in-hand Entry to the Hat and passing the Turn to the next Team.
	turnClock := NewTurnClock(reg)
	wireSweepers(reaper, turnClock, events)
	go reaper.Run(ctx)
	go turnClock.Run(ctx)

	server := &http.Server{
		Addr:              addr,
		Handler:           newServer(reg, transport, security),
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       idleTimeout,
	}

	serverErr := make(chan error, 1)
	go func() {
		logging.Current().Info("listening", "addr", addr)
		serverErr <- server.ListenAndServe()
	}()

	select {
	case err := <-serverErr:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			return fmt.Errorf("http server: %w", err)
		}
		return nil
	case <-ctx.Done():
		// Signal received: stop accepting connections and drain in flight requests. The
		// reaper goroutine observes the same cancelled ctx and returns.
		logging.Current().Info("shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), shutdownTimeout)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			return fmt.Errorf("server shutdown: %w", err)
		}
		return nil
	}
}
