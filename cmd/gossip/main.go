package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/xdire/gossip/internal/auth"
	"github.com/xdire/gossip/internal/config"
	"github.com/xdire/gossip/internal/server"
)

func main() {
	if len(os.Args) < 2 {
		printUsage()
		os.Exit(1)
	}

	switch os.Args[1] {
	case "serve":
		cmdServe()
	case "init":
		cmdInit()
	case "hash-password":
		cmdHashPassword()
	case "keygen":
		cmdKeygen()
	default:
		printUsage()
		os.Exit(1)
	}
}

func printUsage() {
	fmt.Println(`Gossip - Lightweight Blogging Engine

Usage:
  gossip <command> [flags]

Commands:
  serve           Start the web server
  init            Initialize configuration and data directories
  hash-password   Generate bcrypt hash for admin password
  keygen          Generate RSA key pair for JWT signing

Flags for serve:
  -config string  Path to config file (default "gossip.json")

Environment variables override config file values.
See gossip.json or README.md for the full list.
`)
}

func cmdServe() {
	fs := flag.NewFlagSet("serve", flag.ExitOnError)
	configPath := fs.String("config", "gossip.json", "config file path")
	fs.Parse(os.Args[2:])

	cfg, err := config.Load(*configPath)
	if err != nil {
		log.Fatalf("Failed to load config: %v", err)
	}

	srv, err := server.New(cfg)
	if err != nil {
		log.Fatalf("Failed to create server: %v", err)
	}
	defer srv.Close()

	// Graceful shutdown
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		if err := srv.Start(); err != nil {
			log.Fatalf("Server error: %v", err)
		}
	}()

	log.Printf("Gossip is running. Press Ctrl+C to stop.")
	<-quit
	log.Println("Shutting down...")
}

func cmdInit() {
	fmt.Println("Initializing Gossip...")

	// Create directories
	dirs := []string{"data/db", "certs", "frontend/build"}
	for _, d := range dirs {
		if err := os.MkdirAll(d, 0755); err != nil {
			log.Fatalf("Failed to create %s: %v", d, err)
		}
		fmt.Printf("  Created %s/\n", d)
	}

	// Create default config
	cfg := config.DefaultConfig()
	configPath := "gossip.json"

	if _, err := os.Stat(configPath); os.IsNotExist(err) {
		data, _ := json.MarshalIndent(cfg, "", "  ")
		if err := os.WriteFile(configPath, data, 0600); err != nil {
			log.Fatalf("Failed to write config: %v", err)
		}
		fmt.Printf("  Created %s\n", configPath)
	} else {
		fmt.Printf("  %s already exists, skipping\n", configPath)
	}

	fmt.Println("\nNext steps:")
	fmt.Println("  1. Run: gossip hash-password")
	fmt.Println("  2. Edit gossip.json: set admin_pass_hash and admin_email")
	fmt.Println("  3. Configure MinIO settings in gossip.json (or use env vars)")
	fmt.Println("  4. Configure SMTP settings in gossip.json (optional for dev)")
	fmt.Println("  5. Run: gossip keygen")
	fmt.Println("  6. Run: gossip serve")
	fmt.Println()
	fmt.Println("Or simply: docker compose up")
}

func cmdHashPassword() {
	fmt.Print("Enter password: ")
	var password string
	fmt.Scanln(&password)

	hash, err := auth.HashPassword(password)
	if err != nil {
		log.Fatalf("Failed to hash: %v", err)
	}
	fmt.Printf("\nBcrypt hash:\n%s\n\nPaste this into gossip.json as \"admin_pass_hash\"\n", hash)
	fmt.Println("Or set the GOSSIP_ADMIN_PASS_HASH environment variable.")
}

func cmdKeygen() {
	fs := flag.NewFlagSet("keygen", flag.ExitOnError)
	keyDir := fs.String("dir", "certs", "directory for key files")
	fs.Parse(os.Args[2:])

	_, err := auth.NewAuth(*keyDir, 0)
	if err != nil {
		log.Fatalf("Failed to generate keys: %v", err)
	}
	fmt.Printf("RSA key pair generated in %s/\n", *keyDir)
	fmt.Println("  jwt_private.pem - keep this secret")
	fmt.Println("  jwt_public.pem  - safe to share")
}
