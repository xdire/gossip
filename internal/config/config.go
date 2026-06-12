package config

import (
	"encoding/json"
	"os"
	"strconv"
	"time"
)

type Config struct {
	// Server
	Host        string `json:"host"`
	Port        int    `json:"port"`
	TLSCert     string `json:"tls_cert"`
	TLSKey      string `json:"tls_key"`
	FrontendDir string `json:"frontend_dir"`

	// Database (BadgerDB)
	DBPath         string `json:"db_path"`
	DBMemTableSize int64  `json:"db_mem_table_size"` // bytes, default 10MB

	// MinIO Object Storage
	MinioEndpoint  string `json:"minio_endpoint"` // host:port, e.g. "minio:9000"
	MinioAccessKey string `json:"minio_access_key"`
	MinioSecretKey string `json:"minio_secret_key"`
	MinioBucket    string `json:"minio_bucket"`
	MinioUseSSL    bool   `json:"minio_use_ssl"`

	// Auth
	AdminLogin    string        `json:"admin_login"`
	AdminPassHash string        `json:"admin_pass_hash"` // bcrypt hash
	AdminEmail    string        `json:"admin_email"`
	RSAKeyPath    string        `json:"rsa_key_path"`
	JWTExpiry     time.Duration `json:"jwt_expiry"`
	CodeTTL       time.Duration `json:"code_ttl"`

	// Email (SMTP)
	SMTPHost string `json:"smtp_host"`
	SMTPPort int    `json:"smtp_port"`
	SMTPUser string `json:"smtp_user"`
	SMTPPass string `json:"smtp_pass"`
	SMTPFrom string `json:"smtp_from"`

	// Rate limiting
	RateLimitRPS    float64 `json:"rate_limit_rps"`
	RateLimitBurst  int     `json:"rate_limit_burst"`
	BrowseRateLPS   float64 `json:"browse_rate_lps"`
	BrowseRateBurst int     `json:"browse_rate_burst"`
	LRUCacheSize    int     `json:"lru_cache_size"`

	// Site
	SiteName string `json:"site_name"`
	BaseURL  string `json:"base_url"`
}

func DefaultConfig() *Config {
	return &Config{
		Host:            "0.0.0.0",
		Port:            8080,
		FrontendDir:     "./frontend/build",
		DBPath:          "./data/db",
		DBMemTableSize:  10 << 20, // 10MB
		MinioEndpoint:   "minio:9000",
		MinioAccessKey:  "gossip",
		MinioSecretKey:  "gossipSecretKey123",
		MinioBucket:     "gossip",
		MinioUseSSL:     false,
		AdminLogin:      "admin",
		RSAKeyPath:      "./certs",
		JWTExpiry:       24 * time.Hour,
		CodeTTL:         10 * time.Minute,
		SMTPHost:        "smtp.gmail.com",
		SMTPPort:        587,
		SMTPFrom:        "noreply@gossip.local",
		RateLimitRPS:    0.5,
		RateLimitBurst:  3,
		BrowseRateLPS:   10,
		BrowseRateBurst: 30,
		LRUCacheSize:    4096,
		SiteName:        "Gossip",
		BaseURL:         "https://localhost",
	}
}

func Load(path string) (*Config, error) {
	cfg := DefaultConfig()
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			// No config file — use env vars + defaults
			cfg.applyEnv()
			return cfg, nil
		}
		return nil, err
	}
	if err := json.Unmarshal(data, cfg); err != nil {
		return nil, err
	}
	// Environment variables override config file values
	cfg.applyEnv()
	return cfg, nil
}

func (c *Config) Save(path string) error {
	data, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0600)
}

// applyEnv overrides config with environment variables when set.
// This makes Docker deployment clean — set env vars in docker-compose.yml.
func (c *Config) applyEnv() {
	if v := os.Getenv("GOSSIP_HOST"); v != "" {
		c.Host = v
	}
	if v := os.Getenv("GOSSIP_PORT"); v != "" {
		if p, err := strconv.Atoi(v); err == nil {
			c.Port = p
		}
	}
	if v := os.Getenv("GOSSIP_FRONTEND_DIR"); v != "" {
		c.FrontendDir = v
	}
	if v := os.Getenv("GOSSIP_DB_PATH"); v != "" {
		c.DBPath = v
	}
	if v := os.Getenv("GOSSIP_TLS_CERT"); v != "" {
		c.TLSCert = v
	}
	if v := os.Getenv("GOSSIP_TLS_KEY"); v != "" {
		c.TLSKey = v
	}

	// MinIO
	if v := os.Getenv("MINIO_ENDPOINT"); v != "" {
		c.MinioEndpoint = v
	}
	if v := os.Getenv("MINIO_ACCESS_KEY"); v != "" {
		c.MinioAccessKey = v
	}
	if v := os.Getenv("MINIO_SECRET_KEY"); v != "" {
		c.MinioSecretKey = v
	}
	if v := os.Getenv("MINIO_BUCKET"); v != "" {
		c.MinioBucket = v
	}
	if v := os.Getenv("MINIO_USE_SSL"); v == "true" {
		c.MinioUseSSL = true
	}

	// Auth
	if v := os.Getenv("GOSSIP_ADMIN_LOGIN"); v != "" {
		c.AdminLogin = v
	}
	if v := os.Getenv("GOSSIP_ADMIN_PASS_HASH"); v != "" {
		c.AdminPassHash = v
	}
	if v := os.Getenv("GOSSIP_ADMIN_EMAIL"); v != "" {
		c.AdminEmail = v
	}
	if v := os.Getenv("GOSSIP_RSA_KEY_PATH"); v != "" {
		c.RSAKeyPath = v
	}

	// SMTP
	if v := os.Getenv("GOSSIP_SMTP_HOST"); v != "" {
		c.SMTPHost = v
	}
	if v := os.Getenv("GOSSIP_SMTP_PORT"); v != "" {
		if p, err := strconv.Atoi(v); err == nil {
			c.SMTPPort = p
		}
	}
	if v := os.Getenv("GOSSIP_SMTP_USER"); v != "" {
		c.SMTPUser = v
	}
	if v := os.Getenv("GOSSIP_SMTP_PASS"); v != "" {
		c.SMTPPass = v
	}
	if v := os.Getenv("GOSSIP_SMTP_FROM"); v != "" {
		c.SMTPFrom = v
	}

	// Site
	if v := os.Getenv("GOSSIP_SITE_NAME"); v != "" {
		c.SiteName = v
	}
	if v := os.Getenv("GOSSIP_BASE_URL"); v != "" {
		c.BaseURL = v
	}
}
