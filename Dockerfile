# ── Stage 1: Build React frontend ─────────────────────────────────────
FROM node:20-alpine AS frontend-build

WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci --prefer-offline 2>/dev/null || npm install --legacy-peer-deps
COPY frontend/ ./
RUN npm run build

# ── Stage 2: Build Go binary ─────────────────────────────────────────
FROM golang:1.22-alpine AS go-build

RUN apk add --no-cache git ca-certificates

WORKDIR /app
COPY go.mod go.sum* ./
RUN go mod download 2>/dev/null || true
COPY . .

# Copy the compiled frontend into the Go build context
COPY --from=frontend-build /app/frontend/build ./frontend/build

RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build \
    -ldflags="-s -w" \
    -o /gossip ./cmd/gossip

# ── Stage 3: Minimal runtime ─────────────────────────────────────────
FROM alpine:3.19

RUN apk add --no-cache ca-certificates tzdata

# Create non-root user
RUN addgroup -S gossip && adduser -S gossip -G gossip

WORKDIR /app

# Copy binary
COPY --from=go-build /gossip /app/gossip

# Copy compiled frontend
COPY --from=frontend-build /app/frontend/build /app/frontend/build

# Create data directories
RUN mkdir -p /app/data/db /app/certs && \
    chown -R gossip:gossip /app

USER gossip

# Default environment
ENV GOSSIP_HOST=0.0.0.0 \
    GOSSIP_PORT=8080 \
    GOSSIP_FRONTEND_DIR=/app/frontend/build \
    GOSSIP_DB_PATH=/app/data/db \
    GOSSIP_RSA_KEY_PATH=/app/certs \
    MINIO_ENDPOINT=minio:9000 \
    MINIO_ACCESS_KEY=gossip \
    MINIO_SECRET_KEY=gossipSecretKey123 \
    MINIO_BUCKET=gossip \
    GOGC=50

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
    CMD wget -qO- http://localhost:8080/api/site/tree || exit 1

ENTRYPOINT ["/app/gossip"]
CMD ["serve", "-config", "/app/gossip.json"]
