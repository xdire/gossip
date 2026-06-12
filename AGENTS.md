# AGENTS.md — Gossip Codebase Map

RAG context document for AI agents. Each section maps a file to its structs, functions, and intent.

---

## Architecture Overview

```
Browser → Caddy (TLS/HTTPS) → Go server :8080 → BadgerDB (metadata)
                                              → MinIO (object storage, media, text)
```

**Key invariant**: every Section has a matching folder in MinIO. Every mutation to a Section or Object triggers an async `MetaSync.SyncSection()` that writes `{slug-path}/_meta.yaml` into MinIO, keeping DB and object store in sync for backup/restore.

**JWT flow**: Login page POSTs credentials → server prints/emails 6-digit code → client POSTs code → server issues RS256 JWT stored in `sessionStorage` → all admin API calls send `Authorization: Bearer <token>`.

---

## Go Backend

### `cmd/gossip/main.go`

CLI entry point. Dispatches to one of four sub-commands:

| Function | Intent |
|---|---|
| `main()` | Dispatches `serve` / `init` / `hash-password` / `keygen` |
| `cmdServe()` | Loads config, creates `server.Server`, blocks on SIGTERM |
| `cmdInit()` | Creates `data/db/`, `certs/`, `frontend/build/` dirs; writes default `gossip.json` if absent |
| `cmdHashPassword()` | Interactive: reads password from stdin, prints bcrypt hash |
| `cmdKeygen()` | Calls `auth.NewAuth()` which generates RSA key pair into `./certs/` |

---

### `internal/config/config.go`

| Symbol | Intent |
|---|---|
| `Config` struct | Flat config for all subsystems: server, BadgerDB, MinIO, auth, SMTP, rate limits, site metadata |
| `DefaultConfig()` | Returns safe defaults (port 8080, 10MB BadgerDB memtable, LRU cache 4096 entries) |
| `Load(path)` | Reads JSON file, then calls `applyEnv()` — env vars always win over file |
| `Save(path)` | Marshals Config to JSON with mode 0600 |
| `applyEnv()` | Maps env vars (`GOSSIP_*`, `MINIO_*`) onto Config fields |

**Notable defaults**: `DBMemTableSize=10MB`, `LRUCacheSize=4096`, `JWTExpiry=24h`, `CodeTTL=10m`, auth rate limit 0.5 RPS burst 3, browse rate 10 RPS burst 30.

---

### `internal/database/store.go`

Wraps BadgerDB. All keys are namespaced by prefix constants.

**Key prefixes**:
- `sec:<uuid>` — Section records
- `obj:<uuid>` — SectionObject records
- `inq:<uuid>` — Inquiry records
- `auth_code:<login>` — TTL-based auth codes
- `slug:<slug/path>` — slug-path → section UUID index

**Domain types**:

| Type | Fields of note |
|---|---|
| `Section` | `ID, ParentID, Slug, Title, Kind, SortOrder, Enabled, Attributes map[string]string, MenuPlacement` |
| `SectionObject` | `ID, SectionID, ObjectKey (S3 key), Type, Name, ContentType, SizeBytes, SortOrder, Enabled, Attributes` |
| `Inquiry` | `ID, SectionID, Name, Email, Subject, Body, Fields map[string]string, Read` |
| `AuthCode` | `Code, Login, CreatedAt` — stored with TTL |
| `SectionMeta` | Recursive YAML-serializable snapshot: `Section + []Objects + []Children` |
| `TreeNode` | `Section + []Children` — used for API responses |

**Store functions**:

| Function | Intent |
|---|---|
| `Open(path, memTableSize)` | Opens BadgerDB with memory-limited options; starts `gcLoop()` goroutine |
| `Close()` | Closes BadgerDB |
| `gcLoop()` | Runs BadgerDB value-log GC every 5 minutes |
| `put(key, v)` | JSON-encode and write key |
| `putWithTTL(key, v, ttl)` | Same but with BadgerDB TTL entry — used for auth codes |
| `get[T](key)` | Generic typed read; returns `nil, nil` when key not found |
| `delete(key)` | Delete a key |
| `scan[T](prefix)` | Iterator scan over all keys under prefix, JSON-decode each |
| `CreateSection(sec)` | Auto-generates UUID; stores section + slug-path index |
| `GetSection(id)` | Read by UUID |
| `UpdateSection(sec)` | Overwrites; updates slug index |
| `DeleteSection(id)` | Cascades: deletes slug index, all child sections (recursive), all child objects |
| `ListSectionsByParent(parentID)` | Full scan filtered by `ParentID`; empty string = root |
| `ListSectionsByKind(kind)` | Full scan filtered by Kind |
| `ListSectionsByParentAndKind(parentID, kind)` | Combined filter; zero values = no filter |
| `ResolvePath(slugPath)` | Reads slug index to get UUID, then fetches Section |
| `AllSections()` | Full scan returning all sections |
| `buildSlugPath(sec)` | Walks parent chain to build `"grandparent/parent/slug"` |
| `CreateObject(obj)` | Auto-generates UUID |
| `GetObject(id)` | Read SectionObject by UUID |
| `UpdateObject(obj)` | Overwrites |
| `DeleteObject(id)` | Deletes DB record (caller must delete from MinIO separately) |
| `ListObjects(sectionID)` | Full scan filtered by `SectionID` |
| `CreateInquiry(inq)` | Auto-generates UUID |
| `ListInquiries(sectionID, limit, offset)` | Scan + optional filter + pagination; returns `(items, total, err)` |
| `MarkInquiryRead(id, read)` | Reads, mutates `Read` field, writes back |
| `StoreAuthCode(login, code, ttl)` | Stores `AuthCode` with TTL; BadgerDB expires it automatically |
| `GetAuthCode(login)` | Read by login key |
| `DeleteAuthCode(login)` | Explicit delete (after successful verify) |
| `BuildTree(parentID, depth)` | Recursively builds `[]TreeNode`; depth=0 means unlimited |
| `sortSections(secs)` | Bubble sort by `SortOrder` |
| `BuildSectionMeta(sectionID)` | Builds recursive `SectionMeta` snapshot for YAML serialization |

---

### `internal/auth/auth.go`

| Symbol | Intent |
|---|---|
| `Auth` struct | Holds RSA private+public key and JWT expiry duration |
| `NewAuth(keyDir, jwtExpiry)` | Loads PEM keys from `{keyDir}/jwt_private.pem`; generates new 2048-bit RSA pair if absent |
| `GenerateCode()` | Crypto-random 6-digit string (zero-padded) for 2FA |
| `HashPassword(password)` | bcrypt at default cost |
| `CheckPassword(hash, password)` | bcrypt compare |
| `Claims` struct | Extends `jwt.RegisteredClaims` with `Login string` |
| `IssueToken(login)` | Signs RS256 JWT with expiry; returns `(tokenStr, expiresUnix, err)` |
| `ValidateToken(tokenStr)` | Parses and validates RS256 JWT; returns `*Claims` |

---

### `internal/objstore/objstore.go`

Wraps MinIO Go client. All operations target a single configured bucket.

| Function | Intent |
|---|---|
| `New(cfg)` | Connects to MinIO; retries 15× with 2s delay (handles Docker compose startup); creates bucket if absent |
| `PutObject(key, data, contentType)` | Writes bytes to MinIO |
| `GetObject(key)` | Returns `(data []byte, contentType string, err)` |
| `DeleteObject(key)` | Removes object |
| `ListObjects(prefix)` | Returns all keys under prefix (recursive) |
| `PresignedURL(key, expiry)` | Generates time-limited GET URL |
| `ServeObject(w, r, key)` | Streams object directly to HTTP response with correct Content-Type and 1-day cache header |
| `WalkObjects(prefix, fn)` | Iterates all objects under prefix, calling fn(key, data) — used by Export |
| `SectionFolder(slugPath)` | Returns folder path for a section (currently identity, placeholder for future transformation) |

---

### `internal/email/email.go`

| Symbol | Intent |
|---|---|
| `Sender` struct | SMTP credentials |
| `NewSender(host, port, user, pass, from)` | Constructor |
| `SendAuthCode(to, code)` | Sends styled HTML email with 6-digit code; falls back to no-auth SMTP if `User` is empty (dev mode) |

---

### `internal/middleware/middleware.go`

| Symbol | Intent |
|---|---|
| `JWTAuth(auth)` | Middleware: extracts `Authorization: Bearer` header, validates JWT, stores `*Claims` in context under `ClaimsKey` |
| `GetClaims(r)` | Reads `*Claims` from request context |
| `RateLimiter` struct | Per-IP token bucket limiter backed by LRU cache (`hashicorp/golang-lru`) |
| `NewRateLimiter(rps, burst, cacheSize)` | Creates LRU-bounded map of `rate.Limiter` instances |
| `RateLimiter.Middleware` | HTTP middleware: reads IP, gets/creates limiter from LRU, returns 429 if over limit |
| `extractIP(r)` | Checks `X-Forwarded-For`, `X-Real-Ip`, falls back to `RemoteAddr` |

**Two rate limiter instances in use**: `authRL` (0.5 RPS, burst 3) for auth endpoints; `browseRL` (10 RPS, burst 30) for public site API.

---

### `internal/metasync/metasync.go`

Keeps `_meta.yaml` files in MinIO in sync with BadgerDB records. This is the backup/restore bridge.

| Function | Intent |
|---|---|
| `New(db, store)` | Constructor |
| `SyncSection(sectionID)` | Builds `SectionMeta` from DB, marshals to YAML, writes to `{slug-path}/_meta.yaml` in MinIO |
| `SyncAll()` | Iterates all root sections, calls `syncRecursive` on each |
| `syncRecursive(sectionID)` | DFS sync of section tree |
| `ImportFromMeta(folderPath)` | Reads `{folderPath}/_meta.yaml` from MinIO, deserializes, calls `importMeta` |
| `importMeta(meta)` | Recursively creates Section + Objects in BadgerDB from `SectionMeta` |
| `buildFolderPath(sec)` | Walks parent chain to build `"grandparent/parent/slug"` path (mirrors DB's `buildSlugPath`) |

**Trigger points**: `SyncSection` is called as a goroutine (`go h.MetaSync.SyncSection(id)`) after every Create/Update/Delete of a Section or Object in admin handlers.

---

### `internal/server/server.go`

| Symbol | Intent |
|---|---|
| `Server` struct | Aggregates all subsystems: Config, DB, Store, Auth, Email, MetaSync, Router |
| `New(cfg)` | Initializes all subsystems in order: DB → MinIO → Auth → Email → MetaSync; calls `setupRoutes()` |
| `setupRoutes()` | Wires chi router with global middleware (Logger, Recoverer, Compress, CORS), rate limiters, route groups |
| `setupStaticServing(r)` | Serves React `frontend/build/` as static files; falls back to `index.html` for all non-API paths (SPA routing) |
| `Start()` | Calls `http.ListenAndServe` or `ListenAndServeTLS` depending on TLS config |
| `Close()` | Closes BadgerDB |

**Route groups**:
- `/api/site/*` — `browseRL` middleware → `SiteHandler`
- `/api/auth/*` — `authRL` middleware → `AdminHandler` auth endpoints
- `/api/admin/*` — `JWTAuth` middleware → `AdminHandler`
- `/*` — SPA static file serving

---

### `internal/handlers/site.go`

Public (unauthenticated) API. No writes except inquiry submission.

| Function | Intent |
|---|---|
| `writeJSON(w, status, v)` | JSON encode + Content-Type header |
| `writeError(w, status, msg)` | Wraps error in `{"error": msg}` |
| `readJSON(r, v)` | JSON decode request body |
| `SiteHandler.GetTree` | Returns full enabled section tree via `DB.BuildTree("", 0)` filtered to enabled-only |
| `filterEnabledTree(nodes)` | Recursive filter: removes disabled sections and their subtrees |
| `SiteHandler.GetSection` | Resolves path → Section; returns Section + enabled Objects (sorted) + enabled Children + Menus |
| `filterEnabledObjects(objs)` | Filters to `Enabled=true` |
| `filterEnabledSections(secs)` | Filters to `Enabled=true` |
| `SiteHandler.resolveMenus(sec)` | Walks up the section's ancestor chain collecting KindMenu children; also adds root-level menus; deduplicates |
| `deduplicateMenus(menus)` | Removes menus seen more than once by ID |
| `SiteHandler.ServeObject` | Proxies MinIO object to HTTP response via `Store.ServeObject` |
| `SiteHandler.SubmitInquiry` | Validates name/email/body; creates Inquiry in DB |

---

### `internal/handlers/admin.go`

JWT-protected admin API plus auth endpoints.

| Function | Intent |
|---|---|
| `AdminHandler.RequestAuthCode` | Verifies login name (password check currently commented out); generates 6-digit code; stores with TTL; sends email or prints to console in dev mode |
| `AdminHandler.VerifyAuthCode` | Reads TTL code from DB; compares; deletes code; issues JWT |
| `AdminHandler.ListSections` | Query params `parent_id`, `kind`; returns sorted sections |
| `AdminHandler.CreateSection` | Creates section; triggers async `SyncSection` |
| `AdminHandler.GetSection` | Read by URL param `id` |
| `AdminHandler.UpdateSection` | Overwrites section; triggers async `SyncSection` |
| `AdminHandler.DeleteSection` | Cascading delete; no MinIO cleanup needed (MetaSync handles `_meta.yaml`) |
| `AdminHandler.ReorderSections` | Accepts `{"ids": [...]}` ordered list; sets `SortOrder = index` |
| `AdminHandler.GetTree` | Full tree including disabled sections (admin view) |
| `AdminHandler.ListObjects` | Lists objects for a section, sorted by `SortOrder` |
| `AdminHandler.UploadObject` | Multipart upload (max 32MB); auto-detects content type; derives MinIO key as `{section-slug-path}/{filename}`; creates DB record; triggers `SyncSection` |
| `AdminHandler.UploadTextBlock` | JSON body `{name, content}`; stores HTML in MinIO as `{path}/{name}.html`; creates DB record with `ObjTextBlock` type |
| `AdminHandler.UpdateObject` | Overwrites DB record; triggers `SyncSection` |
| `AdminHandler.DeleteObject` | Deletes from MinIO and DB; triggers `SyncSection` |
| `AdminHandler.ReorderObjects` | Accepts ordered `ids` list; sets `SortOrder = index` |
| `AdminHandler.GetObjectContent` | Reads MinIO content; returns text as string or binary as base64 |
| `AdminHandler.UpdateObjectContent` | Writes new content bytes to MinIO; updates `SizeBytes` in DB |
| `AdminHandler.ListInquiries` | Optional `section_id` query param; returns up to 50 items |
| `AdminHandler.MarkInquiryRead` | Toggles `Read` field |
| `AdminHandler.Export` | Calls `SyncAll()` then walks all MinIO objects into a tar.gz stream |
| `buildSectionPath(sec)` | Walks parent chain to build `"grandparent/parent/slug"` — same logic as `metasync.buildFolderPath` |

**Note**: Password verification is commented out in `RequestAuthCode` — login only requires the correct username. This is a dev convenience that should be enabled before production use.

---

## Frontend (React + TypeScript)

### `frontend/src/types/models.ts`

TypeScript mirror of `proto/gossip/v1/models.proto`. All interfaces map 1-to-1 with Go domain types.

| Export | Intent |
|---|---|
| `SectionKind` enum | PAGE=1, MENU=2, ARTICLE=3, WIDGET=4, FORM=5 |
| `MenuPlacement` enum | TOP=1, LEFT=2, RIGHT=3, FOOTER=4 |
| `ObjectType` enum | IMAGE=1, TEXT_BLOCK=2, HTML=3, FILE=4, LINK=5 |
| `Section` interface | Full section record |
| `SectionObject` interface | Full object record |
| `Inquiry` interface | Contact form submission |
| `TreeNode` interface | Recursive `section + children[]` |
| `SectionResponse` interface | `GetSection` response: section + objects + children + menus |
| `AuthCodeRequest/Response` | Two-step auth step 1 |
| `AuthVerifyRequest/Response` | Two-step auth step 2 |
| `CreateSectionRequest` | POST body for section creation |
| `InquirySubmission` | POST body for public inquiry form |

---

### `frontend/src/hooks/api.ts`

Typed API client. Token stored in `sessionStorage` (tab-scoped, not accessible cross-origin).

| Export | Intent |
|---|---|
| `getToken()` | Reads JWT from `sessionStorage['gossip_token']` |
| `setToken(token, expires)` | Stores JWT and expiry unix timestamp in sessionStorage |
| `clearToken()` | Removes both sessionStorage keys |
| `isAuthenticated()` | Checks token exists and expiry > now |
| `apiFetch<T>(path, opts)` | Base fetch: injects `Authorization: Bearer` if token present; auto-redirects to `/admin/login` on 401; throws on non-2xx |
| `siteApi.getTree()` | `GET /api/site/tree` |
| `siteApi.getSection(path)` | `GET /api/site/section/{path}` |
| `siteApi.objectUrl(key)` | Returns URL string for `GET /api/site/objects/{key}` |
| `siteApi.submitInquiry(data)` | `POST /api/site/inquiry` |
| `authApi.requestCode(data)` | `POST /api/auth/code` |
| `authApi.verifyCode(data)` | `POST /api/auth/verify` |
| `adminApi.getTree()` | `GET /api/admin/tree` |
| `adminApi.listSections(parentId?, kind?)` | `GET /api/admin/sections` with optional query params |
| `adminApi.createSection(data)` | `POST /api/admin/sections` |
| `adminApi.getSection(id)` | `GET /api/admin/sections/{id}` |
| `adminApi.updateSection(id, data)` | `PUT /api/admin/sections/{id}` |
| `adminApi.deleteSection(id)` | `DELETE /api/admin/sections/{id}` |
| `adminApi.reorderSections(ids)` | `POST /api/admin/sections/reorder` |
| `adminApi.listObjects(sectionId)` | `GET /api/admin/sections/{id}/objects` |
| `adminApi.uploadFile(sectionId, file)` | `POST` multipart to `/api/admin/sections/{id}/objects/upload` |
| `adminApi.createTextBlock(sectionId, name, content)` | `POST /api/admin/sections/{id}/objects/text` |
| `adminApi.updateObject(id, data)` | `PUT /api/admin/objects/{id}` |
| `adminApi.deleteObject(id)` | `DELETE /api/admin/objects/{id}` |
| `adminApi.getObjectContent(id)` | `GET /api/admin/objects/{id}/content` |
| `adminApi.updateObjectContent(id, content)` | `PUT /api/admin/objects/{id}/content` |
| `adminApi.reorderObjects(sectionId, ids)` | `POST /api/admin/sections/{id}/objects/reorder` |
| `adminApi.listInquiries(sectionId?)` | `GET /api/admin/inquiries` |
| `adminApi.markInquiryRead(id, read)` | `PUT /api/admin/inquiries/{id}/read` |
| `adminApi.exportUrl()` | Returns URL string for `GET /api/admin/export` |

---

### `frontend/src/hooks/useAuth.tsx`

React context for authentication state.

| Export | Intent |
|---|---|
| `AuthProvider` | Context provider; initializes `authenticated` from `isAuthenticated()` on mount |
| `useAuth()` | Hook: returns `{ authenticated, loading, error, step, login, requestCode, verifyCode, logout }` |
| `requestCode(login, password)` | Calls `authApi.requestCode`; advances `step` to `'verify'` on success |
| `verifyCode(code)` | Calls `authApi.verifyCode` with stored `login`; calls `setToken`; sets `authenticated=true` |
| `logout()` | Calls `clearToken()`; resets state to initial |

**Auth flow state machine**: `step: 'login'` → (requestCode) → `step: 'verify'` → (verifyCode) → `authenticated: true`

---

### `frontend/src/App.tsx`

Root component. Wires `BrowserRouter`, `AuthProvider`, and route tree.

| Route | Component |
|---|---|
| `/admin/login` | `AdminLogin` |
| `/admin` (protected) | `AdminLayout` → `AdminDashboard` |
| `/admin/sections` (protected) | `AdminLayout` → `AdminSections` |
| `/admin/sections/:id` (protected) | `AdminLayout` → `AdminSectionEdit` |
| `/admin/inquiries` (protected) | `AdminLayout` → `AdminInquiries` |
| `*` (catch-all) | `SiteShell` |

`ProtectedRoute` redirects unauthenticated users to `/admin/login`.

---

### `frontend/src/site/SiteShell.tsx`

Public site renderer. Single component handles all public routes.

| Component/Function | Intent |
|---|---|
| `SiteShell` | Loads site tree + current section on location change; renders header/content/footer |
| `RenderObject` | Renders a single `SectionObject`: images via `<img>`, text/HTML via `dangerouslySetInnerHTML` after fetching content from MinIO, respects `col-size` attribute |
| `ChildTile` | Renders a child section as a clickable card tile; uses `col-size` and `bg-style` attributes |
| `TopMenu` | Fetches menu section's children, renders as inline nav links |
| `SideMenu` | Fetches menu section's children, renders as vertical card list |
| `FooterMenu` | Fetches menu section's children, renders as inline footer links |
| `InquiryForm` | Renders contact form for `SectionKind.FORM` sections; submits via `siteApi.submitInquiry` |

**Path routing**: `/` loads section slug `"home"`; other paths send the full path to `siteApi.getSection(path)`.

**Menu placement**: menus are distributed into `topMenus`, `leftMenus`, `rightMenus`, `footerMenus` by `MenuPlacement` enum.

---

### `frontend/src/admin/Login.tsx`

Two-step login UI.

- Step 1 (`'login'`): Username field → calls `requestCode` → advances to step 2
- Step 2 (`'verify'`): 6-digit code field (digits only, max 6 chars) → calls `verifyCode` → navigates to `/admin`
- Password field currently commented out (matching server-side skip)

---

### `frontend/src/admin/Layout.tsx`

Admin shell with persistent sidebar.

- Left sidebar: logo, nav links (Dashboard / Sections / Inquiries), "View Site" external link, Sign Out button
- `<Outlet />` renders child routes in main area
- `logout()` → clears token → navigates to `/admin/login`

---

### `frontend/src/admin/Dashboard.tsx`

Admin home page.

| Component | Intent |
|---|---|
| `AdminDashboard` | Loads full tree; shows stat cards (total sections, root sections); "Export Backup" link; site tree view |
| `TreeView` | Recursive tree renderer with indentation, kind badges, "Draft" badges for disabled sections |

---

### `frontend/src/admin/Sections.tsx`

Section list + creation UI.

| Component/Function | Intent |
|---|---|
| `AdminSections` | Full tree view; inline "Create Section" form with title, slug, kind, parent, placement fields |
| `SectionTree` | Recursive tree renderer (similar to Dashboard's but with slug display) |
| `flattenTree(nodes, depth)` | Flattens tree with `_depth` for indented `<select>` dropdown |

---

### `frontend/src/admin/SectionEdit.tsx`

Primary content management screen. Most complex admin component.

| Component/Function | Intent |
|---|---|
| `AdminSectionEdit` | Loads section + objects; provides edit form, object management, attribute editing |
| `handleSave` | Calls `adminApi.updateSection` |
| `handleDelete` | Confirm dialog → `adminApi.deleteSection` → navigate to `/admin/sections` |
| `handleFileUpload` | Calls `adminApi.uploadFile`, reloads |
| `handleCreateTextBlock` | Calls `adminApi.createTextBlock` with placeholder content |
| `handleDeleteObject` | Confirm → `adminApi.deleteObject` |
| `handleToggleObject` | `adminApi.updateObject` toggling `enabled` |
| `handleEditContent` | Fetches content from `adminApi.getObjectContent`; opens editor overlay |
| `handleSaveContent` | `adminApi.updateObjectContent`; closes overlay |
| `insertImageIntoEditor(imgUrl, alt)` | Inserts image into Quill at cursor, or appends `<img>` tag in raw HTML mode |
| `handleAddAttribute / handleRemoveAttribute` | Mutates local `section.attributes` state |

**WYSIWYG editor**: `ReactQuill` with full toolbar (headings, formatting, lists, links, images, video, code blocks). Toggle button switches between Quill visual mode and raw `<textarea>` HTML mode. Image sidebar shows all image objects for the section — clicking inserts at cursor.

**Attribute quick-picks**: Preset buttons for common `col-size`, `layout`, `bg-style`, `max-width` values.

---

### `frontend/src/admin/Inquiries.tsx`

| Component | Intent |
|---|---|
| `AdminInquiries` | Lists all inquiries; unread shown with highlighted background and bold; "Mark read/unread" toggle |

---

## Protobuf Definitions

### `proto/gossip/v1/models.proto`

Canonical type definitions. Go DB structs and TypeScript interfaces mirror these.

- `SectionKind`: PAGE, MENU, ARTICLE, WIDGET, FORM
- `MenuPlacement`: TOP, LEFT, RIGHT, FOOTER
- `ObjectType`: IMAGE, TEXT_BLOCK, HTML, FILE, LINK
- `Section`, `SectionObject`, `Inquiry`, `AuthCode*`, `TreeNode`, `SiteTree`, `SectionMeta`

### `proto/gossip/v1/api.proto`

Service definitions:

- `SiteService`: `GetTree`, `GetSection`, `SubmitInquiry`
- `AdminService`: Auth RPCs + full CRUD for Sections/Objects/Inquiries + Export/Import

These define the contract; HTTP handlers in `site.go` and `admin.go` implement the same interface over JSON REST (proto not compiled to Go/TS yet).

---

## Infrastructure Files

### `Makefile`

| Target | Intent |
|---|---|
| `dev-minio` | Starts MinIO Docker container for local dev (port 9000/9001) |
| `dev-backend` | `go run ./cmd/gossip serve` with `MINIO_ENDPOINT=localhost:9000` |
| `dev-frontend` | `cd frontend && npm start` |
| `build` | Native binary |
| `build-linux` | Cross-compile for Linux VPS (`CGO_ENABLED=0`) |
| `frontend` | `npm ci && npm run build` |
| `proto` | `protoc` compile (requires protoc installed) |
| `keygen` | Generates RSA keys to `./certs/` |
| `hash-password` | Interactive bcrypt hash generator |
| `backup` | Mirror MinIO bucket to local folder via `mc` |

### `docker-compose.yml`

Two services: `gossip` (Go app on port 8080) + `minio` (S3 storage on ports 9000/9001) + `caddy` (TLS reverse proxy on 80/443).

### `Caddyfile`

Reverse proxy from `{$DOMAIN}` to `gossip:8080`. Handles Let's Encrypt TLS automatically.

### `Dockerfile`

Multi-stage: Node build of React frontend → Go build → minimal final image with both artifacts.

---

## Key Data Flows

### Creating a new page with text content

1. Admin POST `/api/admin/sections` → `CreateSection` → BadgerDB `sec:<uuid>` + `slug:<path>` → async `SyncSection` → `_meta.yaml` in MinIO
2. Admin POST `/api/admin/sections/{id}/objects/text` → `UploadTextBlock` → HTML in MinIO at `{slug-path}/{name}.html` → `SectionObject` in BadgerDB → async `SyncSection`
3. Public GET `/api/site/section/my-slug` → `ResolvePath` → `ListObjects` → response includes object key
4. Browser fetches `GET /api/site/objects/my-slug/content.html` → `ServeObject` → MinIO stream

### Authentication

1. POST `/api/auth/code` `{login}` → generate code → `StoreAuthCode` with 10-min TTL → email/console
2. POST `/api/auth/verify` `{login, code}` → `GetAuthCode` → compare → `DeleteAuthCode` → `IssueToken` → JWT returned
3. All `/api/admin/*` requests: `JWTAuth` middleware extracts Bearer token → `ValidateToken` → claims in context

### Backup / Restore

- **Backup**: GET `/api/admin/export` → `SyncAll()` writes all `_meta.yaml` files → `WalkObjects` streams all MinIO files into tar.gz
- **Restore**: Extract tar.gz to MinIO; call `MetaSync.ImportFromMeta` on each folder to recreate BadgerDB records from `_meta.yaml`

---

## Known Issues / TODOs

1. **Password check disabled** — `RequestAuthCode` in `admin.go:52-55` has bcrypt comparison commented out. Anyone who knows the admin login name can request a code.
2. **No pagination on object listing** — `ListObjects` scans all, no limit.
3. **No CSRF** — intentional per spec; JWT on every request is the mitigation.
4. **Proto not compiled** — `proto/` definitions exist but no generated Go/TS code is present; handlers use JSON structs directly.
5. **`SectionFolder` no-op** — `objstore.go:171` method is identity function, present as placeholder.

## Important TODO Evolution
1. Mailgun free tier instructions or script
2. If not Mailgun add the SMTP server container, should be a lightweight server implementation with high security and throttling of spam/hack bots