# ╔══════════════════════════════════════════════════════════════════════╗
# ║  Gossip — Build & Deploy                                            ║
# ╚══════════════════════════════════════════════════════════════════════╝

.PHONY: help docker-up docker-down docker-build docker-logs \
        dev dev-backend dev-frontend dev-minio \
        build build-linux frontend proto keygen hash-password \
        backup clean

# ── Docker Deployment ─────────────────────────────────────────────────

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}'

docker-up: ## Start all services (build if needed)
	docker compose up -d --build

docker-down: ## Stop all services
	docker compose down

docker-build: ## Rebuild Docker images without cache
	docker compose build --no-cache

docker-logs: ## Tail all container logs
	docker compose logs -f

docker-logs-app: ## Tail gossip app logs
	docker compose logs -f gossip

docker-restart: ## Restart gossip app (after config change)
	docker compose restart gossip

hash-password-docker: ## Generate password hash via Docker
	docker compose run --rm gossip /app/gossip hash-password

keygen-docker: ## Generate JWT keys via Docker
	docker compose run --rm gossip /app/gossip keygen -dir /app/certs

# ── Local Development ─────────────────────────────────────────────────
# Requires: Go 1.22+, Node 20+, Docker (for MinIO only)

dev-minio: ## Start MinIO in Docker for local development
	docker run -d --name gossip-minio-dev \
		-p 9000:9000 -p 9001:9001 \
		-e MINIO_ROOT_USER=gossip \
		-e MINIO_ROOT_PASSWORD=gossipSecretKey123 \
		-v gossip-minio-dev:/data \
		minio/minio:latest server /data --console-address ":9001"
	@echo "MinIO running: API=localhost:9000  Console=localhost:9001"
	@echo "Credentials: gossip / gossipSecretKey123"

dev-backend: ## Run Go backend locally (requires MinIO on localhost:9000)
	MINIO_ENDPOINT=localhost:9000 \
	GOSSIP_PORT=8080 \
	go run ./cmd/gossip serve

dev-frontend: ## Run React dev server (proxies to localhost:8080)
	cd frontend && npm start

dev: ## Print instructions for local development
	@echo "Local Development Setup:"
	@echo "  1. make dev-minio       # Start MinIO container"
	@echo "  2. make keygen          # Generate JWT keys (one-time)"
	@echo "  3. make dev-backend     # Terminal 1: Go API server"
	@echo "  4. make dev-frontend    # Terminal 2: React dev server"
	@echo ""
	@echo "React dev server runs on :3000 and proxies /api to :8080"
	@echo "MinIO console at http://localhost:9001"

# ── Local Builds ──────────────────────────────────────────────────────

build: ## Build Go binary for current platform
	go build -o gossip ./cmd/gossip

build-linux: ## Cross-compile for Linux (for manual VPS deploy)
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o gossip ./cmd/gossip

frontend: ## Build React frontend
	cd frontend && npm ci && npm run build

proto: ## Compile protobuf definitions
	@echo "Compiling protobuf → Go..."
	protoc --proto_path=proto \
		--go_out=pkg/proto --go_opt=paths=source_relative \
		proto/gossip/v1/*.proto 2>/dev/null || \
		echo "protoc not found or proto compilation skipped"
	@echo "Done."

keygen: ## Generate RSA key pair for JWT
	@mkdir -p certs
	go run ./cmd/gossip keygen -dir certs

hash-password: ## Generate bcrypt password hash
	go run ./cmd/gossip hash-password

# ── Backup / Maintenance ─────────────────────────────────────────────

backup: ## Create backup of Docker volumes
	@echo "Backing up Docker volumes..."
	@TIMESTAMP=$$(date +%Y%m%d_%H%M%S) && \
	docker compose exec minio mc alias set local http://localhost:9000 gossip gossipSecretKey123 2>/dev/null && \
	docker compose exec minio mc mirror local/gossip /tmp/gossip-backup 2>/dev/null && \
	docker compose cp minio:/tmp/gossip-backup ./backup-$$TIMESTAMP && \
	echo "Backup saved to ./backup-$$TIMESTAMP"

clean: ## Remove build artifacts
	rm -f gossip
	rm -rf frontend/build
	docker compose down -v 2>/dev/null || true
