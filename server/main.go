package main

import (
	"context"
	"log"
	"net/http"
	"os"
)

func main() {
	addr := os.Getenv("ADDR")
	if addr == "" {
		addr = ":8080"
	}

	// All game state is in-memory and process-local (ADR 0001). The reaper is the only
	// guard against memory leaks, so it runs for the lifetime of the process.
	registry := NewRegistry()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go NewReaper(registry).Run(ctx)

	log.Printf("listening on %s", addr)
	if err := http.ListenAndServe(addr, newServer()); err != nil {
		log.Fatal(err)
	}
}
