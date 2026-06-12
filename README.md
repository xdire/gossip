# Gossip — Lightweight Blogging & Portfolio Engine

A self-hosted blogging platform built with Go and React, designed to run on a cheap VPS ($5–$10/month DigitalOcean droplet, 1GB RAM).

## Architecture

```
┌─────────────────────────────────────────────────────┐
│  Browser (HTTPS)                                     │
│    ↓                                                 │
│  Caddy (ports 80/443, automatic Let's Encrypt SSL)   │
│    ↓                                                 │
│  Gossip App (port 8080, Go + React SPA)              │
│    ↓                                                 │
│  MinIO (port 9000, S3-compatible object storage)     │
│    ↓                                                 │
│  BadgerDB (embedded key-value database)              │
└─────────────────────────────────────────────────────┘
```

**Stack**: Go 1.22 · React 18 · BadgerDB · MinIO · Caddy · Docker Compose

## Quick Start (Production)

### Prerequisites
- A VPS with Docker and Docker Compose installed
- A domain name pointing to your VPS IP

### 1. Clone and configure

```bash
ssh root@your-server
git clone https://github.com/your-user/gossip.git /opt/gossip
cd /opt/gossip
cp .env.example .env
```

### 2. Edit `.env`

```bash
nano .env
```

Set at minimum:
- `DOMAIN` — your domain name (e.g., `myblog.com`)
- `MINIO_SECRET_KEY` — change from default
- `GOSSIP_ADMIN_EMAIL` — where 2FA codes go

### 3. Generate admin password hash

```bash
docker compose run --rm gossip /app/gossip hash-password
```

Paste the output hash into `.env` as `GOSSIP_ADMIN_PASS_HASH`.

### 4. Start everything

```bash
docker compose up -d
```

That's it. Caddy automatically obtains a Let's Encrypt certificate for your domain.

### 5. Visit your site

- **Public site**: `https://yourdomain.com`
- **Admin panel**: `https://yourdomain.com/admin/login`

## SSL / HTTPS Setup

### Automatic (Recommended) — Caddy

The included `docker-compose.yml` runs Caddy as a reverse proxy. Caddy handles:

1. **Let's Encrypt certificate** — obtained and renewed automatically
2. **HTTP → HTTPS redirect** — all traffic forced to HTTPS
3. **HSTS headers** — browsers remember to use HTTPS
4. **OCSP stapling** — faster TLS handshakes
5. **HTTP/2 and HTTP/3** — modern protocol support
6. **Security headers** — X-Frame-Options, X-Content-Type-Options, etc.

**To configure**, set your domain in the `.env` file:

```bash
DOMAIN=yourdomain.com
```

The Caddyfile uses `{$DOMAIN}` which reads from this environment variable.

For **local development**, set `DOMAIN=localhost` and Caddy generates a self-signed certificate.

### Manual — nginx + certbot (alternative)

If you prefer nginx:

```bash
# Install nginx + certbot
sudo apt install nginx certbot python3-certbot-nginx

# Get certificate
sudo certbot --nginx -d yourdomain.com

# nginx config (/etc/nginx/sites-available/gossip)
server {
    listen 443 ssl http2;
    server_name yourdomain.com;

    ssl_certificate /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;

    # Security headers
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    location / {
        proxy_pass http://localhost:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

server {
    listen 80;
    server_name yourdomain.com;
    return 301 https://$server_name$request_uri;
}
```

If using nginx, remove or comment out the `caddy` service in `docker-compose.yml` and expose port 8080 on the gossip service directly.

### SSL Compliance Checklist

After deployment, verify with [SSL Labs](https://www.ssllabs.com/ssltest/):

- ✅ Grade A or A+ expected with Caddy defaults
- ✅ HSTS header present (browsers won't connect over HTTP)
- ✅ Certificate auto-renews (Caddy handles this)
- ✅ HTTP/2 enabled
- ✅ No mixed content (all assets served through same origin)
- ✅ OCSP stapling active

For Google Search Console compliance:
- Submit `https://yourdomain.com` as your property
- Caddy's HSTS preload header allows you to submit to [hstspreload.org](https://hstspreload.org)

## Local Development

### Prerequisites
- Go 1.22+
- Node.js 20+
- Docker (for MinIO only)

### Setup

```bash
# 1. Start MinIO in Docker
make dev-minio

# 2. Generate JWT keys (one-time)
make keygen

# 3. Terminal 1: Run Go backend
make dev-backend

# 4. Terminal 2: Run React dev server
make dev-frontend
```

The React dev server runs on `http://localhost:3000` and proxies API calls to Go on `:8080`. Standard React development workflow — hot reload, source maps, etc.

In dev mode, 2FA codes are printed to the backend console (no SMTP required).

### Frontend Development

```bash
cd frontend
npm install
npm start        # Development server on :3000
npm run build    # Production build to frontend/build/
npm test         # Run tests
```

The React app is a standard Create React App project. In production, it's compiled to static files and served by the Go binary — no separate Node.js process needed.

### WYSIWYG Editor

Text blocks use **React Quill** for rich text editing:
- Full toolbar: headings, bold/italic, lists, links, images, code blocks
- Toggle between visual editor and raw HTML mode
- Click images in the sidebar to insert them at cursor position
- Content stored as HTML in MinIO

## Content Management

### Concepts

- **Section**: Core grouping unit. Types: Page, Menu, Article, Widget, Form
- **Object**: Asset within a section — images, text blocks, HTML files, documents
- **Tree**: Sections are hierarchical (parent/child), creating your site structure

### Workflow

1. Login at `/admin/login` (username + password → email code → JWT)
2. Create a root section with slug `home` for your homepage
3. Upload images, create text blocks with the WYSIWYG editor
4. Create child sections for sub-pages
5. Create Menu sections (kind=Menu, placement=Top/Footer) for navigation
6. Use Display Attributes (KV pairs) to control layout:
   - `col-size`: grid width (1–12)
   - `layout`: grid | list
   - `bg-style`: gradient-sunset | gradient-dusk
   - `max-width`: e.g., 800px

### Forms

Create a section with kind=Form. It renders a contact form on the public site. Submissions appear in Admin → Inquiries.

## Configuration

### Environment Variables (Docker)

| Variable | Default | Description |
|----------|---------|-------------|
| `DOMAIN` | localhost | Your domain (for Caddy SSL) |
| `GOSSIP_PORT` | 8080 | App server port |
| `GOSSIP_ADMIN_LOGIN` | admin | Admin username |
| `GOSSIP_ADMIN_PASS_HASH` | — | Bcrypt hash of admin password |
| `GOSSIP_ADMIN_EMAIL` | — | Email for 2FA codes |
| `MINIO_ENDPOINT` | minio:9000 | MinIO connection |
| `MINIO_ACCESS_KEY` | gossip | MinIO access key |
| `MINIO_SECRET_KEY` | gossipSecretKey123 | MinIO secret key |
| `MINIO_BUCKET` | gossip | MinIO bucket name |
| `GOSSIP_SMTP_HOST` | — | SMTP server |
| `GOSSIP_SMTP_PORT` | 587 | SMTP port |
| `GOSSIP_SMTP_USER` | — | SMTP username |
| `GOSSIP_SMTP_PASS` | — | SMTP password |
| `GOSSIP_SITE_NAME` | Gossip | Site display name |
| `GOSSIP_BASE_URL` | https://localhost | Public URL |

### Config File (Local)

For local development, `gossip.json` is loaded with environment variables as overrides. Run `go run ./cmd/gossip init` to generate a default config.

## Backup & Restore

### Backup (Docker)

```bash
# Export all content via admin API
curl -H "Authorization: Bearer <token>" \
  https://yourdomain.com/api/admin/export > backup.tar.gz

# Or backup Docker volumes directly
docker compose stop
sudo tar czf gossip-backup-$(date +%Y%m%d).tar.gz \
  /var/lib/docker/volumes/gossip_gossip-db \
  /var/lib/docker/volumes/gossip_minio-data
docker compose start
```

### Restore

```bash
# Stop services
docker compose down

# Restore volumes
sudo tar xzf gossip-backup-*.tar.gz -C /

# Start services
docker compose up -d
```

### MinIO Replication

MinIO supports [bucket replication](https://min.io/docs/minio/linux/administration/bucket-replication.html) for disaster recovery:

```bash
# Access MinIO console at http://your-server:9001
# Or use mc CLI:
docker compose exec minio mc alias set local http://localhost:9000 gossip gossipSecretKey123
docker compose exec minio mc mirror local/gossip /path/to/backup
```

## Memory Budget (1GB VPS)

| Component | Memory |
|-----------|--------|
| Go app (GOGC=50) | ~80MB |
| BadgerDB | ~30MB |
| MinIO | ~200MB |
| Caddy | ~30MB |
| OS + Docker | ~200MB |
| **Headroom** | **~460MB** |

## API Reference

### Public Site API

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/site/tree` | Full site navigation tree |
| GET | `/api/site/section/{path}` | Section data + objects + children |
| GET | `/api/site/objects/{key}` | Serve media file |
| POST | `/api/site/inquiry` | Submit contact form |

### Auth API (rate limited)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth/code` | Request 2FA verification code |
| POST | `/api/auth/verify` | Verify code, receive JWT |

### Admin API (JWT required)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/admin/tree` | Full tree (including disabled) |
| GET/POST | `/api/admin/sections` | List / create sections |
| GET/PUT/DELETE | `/api/admin/sections/{id}` | Read / update / delete section |
| POST | `/api/admin/sections/reorder` | Reorder sections |
| GET | `/api/admin/sections/{id}/objects` | List section objects |
| POST | `/api/admin/sections/{id}/objects/upload` | Upload file |
| POST | `/api/admin/sections/{id}/objects/text` | Create text block |
| PUT/DELETE | `/api/admin/objects/{id}` | Update / delete object |
| GET/PUT | `/api/admin/objects/{id}/content` | Read / edit object content |
| GET | `/api/admin/inquiries` | List form submissions |
| GET | `/api/admin/export` | Download full backup |

## Project Structure

```
gossip/
├── cmd/gossip/main.go        # CLI entry point
├── internal/
│   ├── config/config.go       # Configuration + env vars
│   ├── database/store.go      # BadgerDB layer
│   ├── objstore/objstore.go   # MinIO S3 client
│   ├── auth/auth.go           # JWT + bcrypt
│   ├── email/email.go         # SMTP sender
│   ├── middleware/             # Rate limiting, JWT auth
│   ├── metasync/metasync.go   # DB ↔ YAML sync
│   ├── handlers/
│   │   ├── site.go            # Public API
│   │   └── admin.go           # Admin API
│   └── server/server.go       # HTTP server
├── frontend/
│   ├── src/
│   │   ├── admin/             # Admin panel components
│   │   ├── site/              # Public site renderer
│   │   ├── hooks/             # API client, auth context
│   │   └── styles/            # California sunset palette
│   └── package.json
├── proto/gossip/v1/           # Protobuf definitions
├── Dockerfile                 # Multi-stage build
├── docker-compose.yml         # App + MinIO + Caddy
├── Caddyfile                  # SSL reverse proxy config
├── .env.example               # Environment template
└── Makefile                   # Build & deploy commands
```

## License

MIT
