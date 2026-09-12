.PHONY: dev dev-web dev-server build build-web ensure-static test test-coverage e2e e2e-full e2e-setup screenshots run clean fmt lint check deps

WEB_DIR := web
STATIC_DIR := server/static
# Stamp lives inside node_modules so `npm ci` (which wipes the dir) and
# `make clean` both invalidate it, forcing a reinstall next time.
DEPS_STAMP := $(WEB_DIR)/node_modules/.install-stamp

# Reinstall only when the lockfile or manifest is newer than the last install.
$(DEPS_STAMP): $(WEB_DIR)/package-lock.json $(WEB_DIR)/package.json
	cd $(WEB_DIR) && npm ci
	@touch $@

deps: $(DEPS_STAMP)

# Logging (server/internal/logging): LOG_LEVEL = debug|info|warn|error, LOG_FORMAT = text|json.
# Dev defaults to human-readable text at debug; override on the command line, e.g.
#   make run LOG_LEVEL=info LOG_FORMAT=json
LOG_LEVEL ?= debug
LOG_FORMAT ?= text
export LOG_LEVEL
export LOG_FORMAT

dev:
	$(MAKE) -j2 dev-web dev-server

dev-web: deps
	cd $(WEB_DIR) && npm run dev

ensure-static: deps
	@test -f $(STATIC_DIR)/index.html || (cd $(WEB_DIR) && npm run build)

dev-server: ensure-static
	cd server && go run .

build-web: deps
	cd $(WEB_DIR) && npm run build

build: build-web
	go build -o bin/hat ./server

test: build-web
	cd $(WEB_DIR) && npm test
	go test -race -cover ./server/...

# One true coverage run. Web machine-readable report: web/coverage/coverage-summary.json
# (gitignored). Go profile: coverage.out at repo root (gitignored). Local HTML:
#   go tool cover -html=coverage.out
test-coverage: build-web
	cd $(WEB_DIR) && npm run test:coverage
	go test -race -coverprofile=coverage.out ./server/... && go tool cover -func=coverage.out | tail -1

e2e: build
	cd $(WEB_DIR) && npm run test:e2e:smoke

e2e-full: build
	cd $(WEB_DIR) && HAT_E2E_PREBUILT=1 npm run test:e2e:full

e2e-setup:
	cd $(WEB_DIR) && npm run test:e2e:install

screenshots:
	cd $(WEB_DIR) && npm run screenshots

run: build
	./bin/hat

clean:
	rm -rf bin/
	rm -rf $(WEB_DIR)/node_modules $(WEB_DIR)/dist $(WEB_DIR)/coverage
	rm -rf $(STATIC_DIR)
	rm -f coverage.out coverage.html

fmt:
	golangci-lint fmt ./server/...
	cd $(WEB_DIR) && npm run format

lint: ensure-static
	golangci-lint run ./server/...
	cd $(WEB_DIR) && npm run lint && npm run typecheck

check: lint
	golangci-lint fmt --diff ./server/...
	cd $(WEB_DIR) && npm run format:check
