package auth

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

type Auth struct {
	privateKey *rsa.PrivateKey
	publicKey  *rsa.PublicKey
	jwtExpiry  time.Duration
}

// NewAuth loads or generates RSA keys from the given directory
func NewAuth(keyDir string, jwtExpiry time.Duration) (*Auth, error) {
	privPath := filepath.Join(keyDir, "jwt_private.pem")
	pubPath := filepath.Join(keyDir, "jwt_public.pem")

	var privKey *rsa.PrivateKey

	// Try loading existing keys
	privPEM, err := os.ReadFile(privPath)
	if err == nil {
		block, _ := pem.Decode(privPEM)
		if block != nil {
			privKey, err = x509.ParsePKCS1PrivateKey(block.Bytes)
			if err != nil {
				return nil, fmt.Errorf("parse private key: %w", err)
			}
		}
	}

	if privKey == nil {
		// Generate new keys
		privKey, err = rsa.GenerateKey(rand.Reader, 2048)
		if err != nil {
			return nil, fmt.Errorf("generate RSA key: %w", err)
		}
		// Save private key
		if err := os.MkdirAll(keyDir, 0700); err != nil {
			return nil, err
		}
		privPEM := pem.EncodeToMemory(&pem.Block{
			Type:  "RSA PRIVATE KEY",
			Bytes: x509.MarshalPKCS1PrivateKey(privKey),
		})
		if err := os.WriteFile(privPath, privPEM, 0600); err != nil {
			return nil, err
		}
		// Save public key
		pubBytes, err := x509.MarshalPKIXPublicKey(&privKey.PublicKey)
		if err != nil {
			return nil, err
		}
		pubPEM := pem.EncodeToMemory(&pem.Block{
			Type:  "PUBLIC KEY",
			Bytes: pubBytes,
		})
		if err := os.WriteFile(pubPath, pubPEM, 0644); err != nil {
			return nil, err
		}
		fmt.Println("[auth] Generated new RSA key pair")
	}

	return &Auth{
		privateKey: privKey,
		publicKey:  &privKey.PublicKey,
		jwtExpiry:  jwtExpiry,
	}, nil
}

// GenerateCode creates a 6-digit verification code
func GenerateCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(999999))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

// HashPassword creates a bcrypt hash
func HashPassword(password string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	return string(hash), err
}

// CheckPassword verifies a password against a bcrypt hash
func CheckPassword(hash, password string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

// Claims for JWT
type Claims struct {
	Login string `json:"login"`
	jwt.RegisteredClaims
}

// IssueToken creates a signed JWT
func (a *Auth) IssueToken(login string) (string, int64, error) {
	now := time.Now()
	exp := now.Add(a.jwtExpiry)

	claims := Claims{
		Login: login,
		RegisteredClaims: jwt.RegisteredClaims{
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(exp),
			Issuer:    "gossip",
		},
	}

	token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	signed, err := token.SignedString(a.privateKey)
	if err != nil {
		return "", 0, err
	}
	return signed, exp.Unix(), nil
}

// ValidateToken verifies and parses a JWT
func (a *Auth) ValidateToken(tokenStr string) (*Claims, error) {
	token, err := jwt.ParseWithClaims(tokenStr, &Claims{}, func(t *jwt.Token) (interface{}, error) {
		if _, ok := t.Method.(*jwt.SigningMethodRSA); !ok {
			return nil, fmt.Errorf("unexpected signing method: %v", t.Header["alg"])
		}
		return a.publicKey, nil
	})
	if err != nil {
		return nil, err
	}
	claims, ok := token.Claims.(*Claims)
	if !ok || !token.Valid {
		return nil, fmt.Errorf("invalid token")
	}
	return claims, nil
}
