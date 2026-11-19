# Hat (Шляпа). Shorthands for both modes; `make` lists them.
#
#   dev   The host dev loop: Vite HMR plus `go run`, the tests, the linters and
#         the bin/hat build. CI and pre-commit call these targets by name.
#   prod  Podman Quadlet + systemd user units, replacing docker-compose. The unit
#         files are not in this repo -- they live in QUADLET_DIR and are owned by
#         the user, not root, so every systemctl call is `--user`. Starting the
#         pod service is enough: it Wants= both container services, and they
#         BindsTo= it, so one handle starts and stops the whole deployment.

SHELL       := bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

WEB_DIR := web
STATIC_DIR := server/static
# Stamp lives inside node_modules so `npm ci` (which wipes the dir) and
# `make clean` both invalidate it, forcing a reinstall next time.
DEPS_STAMP := $(WEB_DIR)/node_modules/.install-stamp

IMAGE       := localhost/hat-game:latest
POD_UNIT    := hat-pod.service
APP_UNIT    := hat.service
TUNNEL_UNIT := hat-cloudflared.service
UNITS       := $(APP_UNIT) $(TUNNEL_UNIT)
APP_CONTAINER := hat
QUADLET_DIR := $(HOME)/.config/containers/systemd

# Logging (server/internal/logging): LOG_LEVEL = debug|info|warn|error, LOG_FORMAT = text|json.
# Dev defaults to human-readable text at debug; override on the command line, e.g.
#   make run LOG_LEVEL=info LOG_FORMAT=json
LOG_LEVEL ?= debug
LOG_FORMAT ?= text
export LOG_LEVEL
export LOG_FORMAT

# Ports. HAT_BE_PORT is the Go server (passed to it as ADDR=:<port>), HAT_FE_PORT is the Vite
# dev server, whose /api and /ws proxy follows HAT_BE_PORT. Override per run, e.g.
#   make dev HAT_BE_PORT=9000 HAT_FE_PORT=3000
# or export them in your shell. dev, dev-web, dev-server, run and screenshots honor them.
HAT_BE_PORT ?= 8080
HAT_FE_PORT ?= 5173

.PHONY: help deps audit dev dev-web dev-server ensure-static build build-web run test test-coverage \
        e2e e2e-full e2e-setup screenshots fmt lint check clean \
        prod-build prod-up prod-down prod-restart prod-deploy prod-status prod-logs prod-shell \
        prod-reload prod-units

help:
	@awk 'BEGIN {FS = ":.*## "} \
		/^##@ / {printf "\n\033[1m%s\033[0m\n", substr($$0, 5)} \
		/^[a-z0-9-]+:.*## / {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

# Reinstall only when the lockfile or manifest is newer than the last install.
$(DEPS_STAMP): $(WEB_DIR)/package-lock.json $(WEB_DIR)/package.json
	cd $(WEB_DIR) && npm ci
	@touch $@

ensure-static: deps
	@test -f $(STATIC_DIR)/index.html || (cd $(WEB_DIR) && npm run build)

##@ Dev loop

deps: $(DEPS_STAMP) ## Install web deps when the lockfile changed

dev: ## Vite on :HAT_FE_PORT (HMR, default 5173) + Go on :HAT_BE_PORT (default 8080)
	$(MAKE) -j2 dev-web dev-server

dev-web: deps ## Vite dev server only
	cd $(WEB_DIR) && HAT_FE_PORT=$(HAT_FE_PORT) HAT_BE_PORT=$(HAT_BE_PORT) npm run dev

dev-server: ensure-static ## Go server only (builds the embed once if missing)
	cd server && ADDR=:$(HAT_BE_PORT) go run .

screenshots: ## Regenerate docs/screenshots/
	cd $(WEB_DIR) && HAT_FE_PORT=$(HAT_FE_PORT) HAT_BE_PORT=$(HAT_BE_PORT) npm run screenshots

##@ Build and run

build-web: deps ## Build the frontend into the embed
	cd $(WEB_DIR) && npm run build

build: build-web ## Produce bin/hat
	go build -o bin/hat ./server

run: build ## Build and start bin/hat on :HAT_BE_PORT (default 8080)
	ADDR=:$(HAT_BE_PORT) ./bin/hat

clean: ## Delete build output, node_modules and coverage
	rm -rf bin/
	rm -rf $(WEB_DIR)/node_modules $(WEB_DIR)/dist $(WEB_DIR)/coverage
	rm -rf $(STATIC_DIR)
	rm -f coverage.out coverage.html go-test.log

##@ Test

test: build-web ## Vitest + go test
	cd $(WEB_DIR) && npm test
	go test -race -cover ./server/...

# One true coverage run. Web machine-readable report: web/coverage/coverage-summary.json
# (gitignored). Go profile: coverage.out at repo root (gitignored). Local HTML:
#   go tool cover -html=coverage.out
test-coverage: build-web ## Same, with frontend threshold gates + Go cover summary (CI)
	@cd $(WEB_DIR) && npm run test:coverage || { \
		echo >&2; \
		echo "make test-coverage: the web step failed. Look above for a failing Vitest test or an" >&2; \
		echo "'ERROR: Coverage for ... does not meet global threshold' line (thresholds: $(WEB_DIR)/vitest.config.ts)." >&2; \
		exit 1; }
	@./scripts/go-test-coverage.sh

e2e: build ## @smoke Playwright suite (builds binary first)
	cd $(WEB_DIR) && npm run test:e2e:smoke

e2e-full: build ## @full Playwright matrix (builds binary first)
	cd $(WEB_DIR) && HAT_E2E_PREBUILT=1 npm run test:e2e:full

e2e-setup: ## Install Playwright browsers (once)
	cd $(WEB_DIR) && npm run test:e2e:install

##@ Code quality

# npm ci already prints an advisory dump (audit=true) but does not fail the install.
# This target is the gate: production npm tree plus Go call-graph vulns. CI runs it.
# --omit=dev matches what we ship; tooling advisories stay visible in the ci dump.
audit: deps ## Fail on npm (prod) and Go dependency vulnerabilities
	cd $(WEB_DIR) && npm audit --omit=dev
	govulncheck ./server/...

fmt: ## golangci-lint fmt + Prettier
	golangci-lint fmt ./server/...
	cd $(WEB_DIR) && npm run format

lint: ensure-static ## golangci-lint, ESLint, TypeScript
	golangci-lint run ./server/...
	cd $(WEB_DIR) && npm run lint && npm run typecheck

check: lint ## Lint + format check (CI gate)
	golangci-lint fmt --diff ./server/...
	cd $(WEB_DIR) && npm run format:check

##@ Prod (Podman Quadlet)

# The image is built from the repo root; the Dockerfile stages the web build,
# so there is nothing to prepare here first.
#
# --format docker is required, not cosmetic: Podman defaults to OCI, which has
# no HEALTHCHECK field, so the Dockerfile's healthcheck is dropped with only a
# build-time warning and the container comes up without one.
prod-build: ## Build localhost/hat-game:latest
	podman build --format docker -t $(IMAGE) .

# Start and stop only. Boot start comes from the units' own [Install]
# WantedBy=default.target; Quadlet units are generated, so `systemctl enable`
# does not apply to them.
prod-up: ## Start the pod and both containers
	systemctl --user start $(POD_UNIT)

prod-down: ## Stop the pod and both containers
	systemctl --user stop $(POD_UNIT)

# Stop-then-start rather than `systemctl restart`: the containers are bound to
# the pod, and tearing the pod down first is the predictable order.
prod-restart: prod-down prod-up ## Stop, then start the pod

# Containers keep running on the old image until they are recreated, which is
# what the restart does.
prod-deploy: prod-build prod-restart ## Rebuild the image, then restart onto it

prod-status: ## Unit state of the pod and both containers
	systemctl --user status --no-pager $(POD_UNIT) $(UNITS)

prod-logs: ## Follow the app and tunnel logs
	journalctl --user -u $(APP_UNIT) -u $(TUNNEL_UNIT) -f

# The runtime image is alpine, so sh rather than bash.
prod-shell: ## Shell in the app container
	podman exec -it $(APP_CONTAINER) sh

# Run after editing anything in QUADLET_DIR: the generator only reruns on a
# daemon-reload, so until then systemd still holds the previous unit.
prod-reload: ## systemd daemon-reload after editing the unit files
	systemctl --user daemon-reload

prod-units: ## List the unit files in QUADLET_DIR
	@ls -1 $(QUADLET_DIR)
