.PHONY: dev dev-web dev-server build build-web test run clean fmt lint check

WEB_DIR := web
STATIC_DIR := server/static

dev:
	$(MAKE) -j2 dev-web dev-server

dev-web:
	cd $(WEB_DIR) && npm run dev

dev-server:
	cd server && go run .

build-web:
	cd $(WEB_DIR) && npm ci && npm run build

build: build-web
	go build -o bin/hat ./server

test: build-web
	cd $(WEB_DIR) && npm ci && npm test
	go test -cover ./server/...

run: build
	./bin/hat

clean:
	rm -rf bin/
	rm -rf $(WEB_DIR)/node_modules $(WEB_DIR)/dist
	find $(STATIC_DIR) -mindepth 1 ! -name 'index.html' -delete 2>/dev/null || true

fmt:
	golangci-lint fmt ./server/...
	cd $(WEB_DIR) && npm run format

lint:
	golangci-lint run ./server/...
	cd $(WEB_DIR) && npm run lint && npm run typecheck

check: lint
	golangci-lint fmt --diff ./server/...
	cd $(WEB_DIR) && npm run format:check
