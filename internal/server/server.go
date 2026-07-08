package server

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"
	chimw "github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

	"github.com/xdire/gossip/internal/auth"
	"github.com/xdire/gossip/internal/config"
	"github.com/xdire/gossip/internal/database"
	"github.com/xdire/gossip/internal/email"
	"github.com/xdire/gossip/internal/handlers"
	"github.com/xdire/gossip/internal/metasync"
	"github.com/xdire/gossip/internal/middleware"
	"github.com/xdire/gossip/internal/objstore"
)

type Server struct {
	Config   *config.Config
	DB       *database.Store
	Store    *objstore.ObjStore
	Auth     *auth.Auth
	Email    *email.Sender
	MetaSync *metasync.MetaSync
	Router   chi.Router
}

func New(cfg *config.Config) (*Server, error) {
	// Initialize database
	db, err := database.Open(cfg.DBPath, cfg.DBMemTableSize)
	if err != nil {
		return nil, fmt.Errorf("database: %w", err)
	}

	// Initialize MinIO object store
	store, err := objstore.New(objstore.Config{
		Endpoint:  cfg.MinioEndpoint,
		AccessKey: cfg.MinioAccessKey,
		SecretKey: cfg.MinioSecretKey,
		Bucket:    cfg.MinioBucket,
		UseSSL:    cfg.MinioUseSSL,
	})
	if err != nil {
		return nil, fmt.Errorf("objstore: %w", err)
	}

	// Initialize auth
	a, err := auth.NewAuth(cfg.RSAKeyPath, cfg.JWTExpiry)
	if err != nil {
		return nil, fmt.Errorf("auth: %w", err)
	}

	// Initialize email sender (nil if not configured)
	var emailSender *email.Sender
	if cfg.SMTPHost != "" && cfg.SMTPUser != "" {
		emailSender = email.NewSender(
			cfg.SMTPHost, cfg.SMTPPort,
			cfg.SMTPUser, cfg.SMTPPass, cfg.SMTPFrom,
		)
	}

	ms := metasync.New(db, store)

	srv := &Server{
		Config:   cfg,
		DB:       db,
		Store:    store,
		Auth:     a,
		Email:    emailSender,
		MetaSync: ms,
	}

	srv.setupRoutes()
	return srv, nil
}

func (s *Server) setupRoutes() {
	r := chi.NewRouter()

	// Global middleware
	r.Use(chimw.Logger)
	r.Use(chimw.Recoverer)
	r.Use(chimw.Compress(5))
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	// Rate limiters
	authRL := middleware.NewRateLimiter(
		s.Config.RateLimitRPS,
		s.Config.RateLimitBurst,
		s.Config.LRUCacheSize,
	)
	browseRL := middleware.NewRateLimiter(
		s.Config.BrowseRateLPS,
		s.Config.BrowseRateBurst,
		s.Config.LRUCacheSize,
	)

	// Handlers
	siteH := &handlers.SiteHandler{DB: s.DB, Store: s.Store}
	adminH := &handlers.AdminHandler{
		DB:       s.DB,
		Store:    s.Store,
		Auth:     s.Auth,
		Config:   s.Config,
		Email:    s.Email,
		MetaSync: s.MetaSync,
	}

	// ── Public Site API ──
	r.Route("/api/site", func(r chi.Router) {
		r.Use(browseRL.Middleware)
		r.Get("/tree", siteH.GetTree)
		r.Get("/section/*", siteH.GetSection)
		r.Get("/objects/*", siteH.ServeObject)
		r.Post("/inquiry", siteH.SubmitInquiry)
	})

	// ── Auth API (rate-limited) ──
	r.Route("/api/auth", func(r chi.Router) {
		r.Use(authRL.Middleware)
		r.Post("/code", adminH.RequestAuthCode)
		r.Post("/verify", adminH.VerifyAuthCode)
	})

	// ── Admin API (JWT protected) ──
	r.Route("/api/admin", func(r chi.Router) {
		r.Use(middleware.JWTAuth(s.Auth))

		// Tree
		r.Get("/tree", adminH.GetTree)

		// Sections
		r.Get("/sections", adminH.ListSections)
		r.Post("/sections", adminH.CreateSection)
		r.Get("/sections/{id}", adminH.GetSection)
		r.Put("/sections/{id}", adminH.UpdateSection)
		r.Delete("/sections/{id}", adminH.DeleteSection)
		r.Post("/sections/reorder", adminH.ReorderSections)

		// Objects
		r.Get("/sections/{sectionId}/objects", adminH.ListObjects)
		r.Post("/sections/{sectionId}/objects/upload", adminH.UploadObject)
		r.Post("/sections/{sectionId}/objects/text", adminH.UploadTextBlock)
		r.Post("/sections/{sectionId}/objects/link", adminH.CreateLinkObject)
		r.Post("/sections/{sectionId}/objects/ref", adminH.CreateSectionRefObject)
		r.Put("/objects/{id}", adminH.UpdateObject)
		r.Delete("/objects/{id}", adminH.DeleteObject)
		r.Get("/objects/{id}/content", adminH.GetObjectContent)
		r.Put("/objects/{id}/content", adminH.UpdateObjectContent)
		r.Post("/sections/{sectionId}/objects/reorder", adminH.ReorderObjects)

		// Inquiries
		r.Get("/inquiries", adminH.ListInquiries)
		r.Put("/inquiries/{id}/read", adminH.MarkInquiryRead)

		// Export
		r.Get("/export", adminH.Export)
	})

	// ── Static frontend serving ──
	s.setupStaticServing(r)

	s.Router = r
}

func (s *Server) setupStaticServing(r chi.Router) {
	frontendDir := s.Config.FrontendDir

	// Check if frontend build exists
	if _, err := os.Stat(frontendDir); os.IsNotExist(err) {
		log.Printf("[server] frontend dir %s not found, skipping static serving", frontendDir)
		return
	}

	log.Printf("[server] serving frontend from %s", frontendDir)

	// Serve static files
	fileServer := http.FileServer(http.Dir(frontendDir))

	r.Get("/*", func(w http.ResponseWriter, r *http.Request) {
		// If file exists, serve it
		path := filepath.Join(frontendDir, r.URL.Path)
		if _, err := os.Stat(path); err == nil && !isDir(path) {
			fileServer.ServeHTTP(w, r)
			return
		}

		// For SPA: serve index.html for non-API routes
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			http.ServeFile(w, r, filepath.Join(frontendDir, "index.html"))
			return
		}

		http.NotFound(w, r)
	})
}

func isDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

func (s *Server) Start() error {
	addr := fmt.Sprintf("%s:%d", s.Config.Host, s.Config.Port)

	// Check for TLS
	if s.Config.TLSCert != "" && s.Config.TLSKey != "" {
		log.Printf("[server] starting HTTPS on %s", addr)
		return http.ListenAndServeTLS(addr, s.Config.TLSCert, s.Config.TLSKey, s.Router)
	}

	log.Printf("[server] starting HTTP on %s", addr)
	return http.ListenAndServe(addr, s.Router)
}

func (s *Server) Close() {
	s.DB.Close()
}
