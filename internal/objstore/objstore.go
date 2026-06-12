package objstore

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// ObjStore wraps a MinIO client for S3-compatible object storage.
type ObjStore struct {
	client *minio.Client
	bucket string
}

// Config holds MinIO connection settings.
type Config struct {
	Endpoint  string // e.g. "minio:9000" inside Docker, "localhost:9000" for dev
	AccessKey string
	SecretKey string
	Bucket    string
	UseSSL    bool
}

// New connects to MinIO and ensures the bucket exists.
func New(cfg Config) (*ObjStore, error) {
	client, err := minio.New(cfg.Endpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.AccessKey, cfg.SecretKey, ""),
		Secure: cfg.UseSSL,
	})
	if err != nil {
		return nil, fmt.Errorf("minio connect: %w", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// Retry bucket creation — MinIO might still be booting in docker-compose
	for i := 0; i < 15; i++ {
		exists, err := client.BucketExists(ctx, cfg.Bucket)
		if err != nil {
			log.Printf("[objstore] waiting for MinIO (%d/15)... %v", i+1, err)
			time.Sleep(2 * time.Second)
			continue
		}
		if !exists {
			if err := client.MakeBucket(ctx, cfg.Bucket, minio.MakeBucketOptions{}); err != nil {
				return nil, fmt.Errorf("make bucket: %w", err)
			}
			log.Printf("[objstore] created bucket %q", cfg.Bucket)
		} else {
			log.Printf("[objstore] bucket %q already exists", cfg.Bucket)
		}
		return &ObjStore{client: client, bucket: cfg.Bucket}, nil
	}
	return nil, fmt.Errorf("minio: could not connect after retries")
}

// ─── Write / Read / Delete ──────────────────────────────────────────

// PutObject stores data in MinIO.
func (o *ObjStore) PutObject(key string, data []byte, contentType string) error {
	ctx := context.Background()
	reader := bytes.NewReader(data)
	_, err := o.client.PutObject(ctx, o.bucket, key, reader, int64(len(data)),
		minio.PutObjectOptions{ContentType: contentType})
	return err
}

// GetObject retrieves data from MinIO.
func (o *ObjStore) GetObject(key string) ([]byte, string, error) {
	ctx := context.Background()
	obj, err := o.client.GetObject(ctx, o.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, "", err
	}
	defer obj.Close()

	info, err := obj.Stat()
	if err != nil {
		return nil, "", fmt.Errorf("object not found: %s", key)
	}

	data, err := io.ReadAll(obj)
	if err != nil {
		return nil, "", err
	}

	ct := info.ContentType
	if ct == "" {
		ct = http.DetectContentType(data)
	}
	return data, ct, nil
}

// DeleteObject removes an object from MinIO.
func (o *ObjStore) DeleteObject(key string) error {
	ctx := context.Background()
	return o.client.RemoveObject(ctx, o.bucket, key, minio.RemoveObjectOptions{})
}

// ListObjects lists keys under a prefix.
func (o *ObjStore) ListObjects(prefix string) ([]string, error) {
	ctx := context.Background()
	var keys []string
	for obj := range o.client.ListObjects(ctx, o.bucket, minio.ListObjectsOptions{
		Prefix:    prefix,
		Recursive: true,
	}) {
		if obj.Err != nil {
			return nil, obj.Err
		}
		keys = append(keys, obj.Key)
	}
	return keys, nil
}

// ─── Presigned URL (for direct MinIO serving) ───────────────────────

// PresignedURL returns a presigned GET URL valid for the given duration.
func (o *ObjStore) PresignedURL(key string, expiry time.Duration) (string, error) {
	ctx := context.Background()
	u, err := o.client.PresignedGetObject(ctx, o.bucket, key, expiry, url.Values{})
	if err != nil {
		return "", err
	}
	return u.String(), nil
}

// ─── HTTP proxy serving ─────────────────────────────────────────────

// ServeObject serves an object directly via HTTP response.
func (o *ObjStore) ServeObject(w http.ResponseWriter, r *http.Request, key string) {
	ctx := r.Context()
	obj, err := o.client.GetObject(ctx, o.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer obj.Close()

	info, err := obj.Stat()
	if err != nil {
		http.NotFound(w, r)
		return
	}

	ct := info.ContentType
	if ct == "" {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Content-Length", fmt.Sprintf("%d", info.Size))
	w.Header().Set("Cache-Control", "public, max-age=86400")

	io.Copy(w, obj)
}

// ─── Folder path helper ─────────────────────────────────────────────

// SectionFolder returns the section folder path for a section slug path.
func (o *ObjStore) SectionFolder(slugPath string) string {
	return strings.ReplaceAll(slugPath, "/", "/")
}

// ─── Export / Walk ──────────────────────────────────────────────────

// WalkObjects iterates all objects in the bucket calling fn for each.
func (o *ObjStore) WalkObjects(prefix string, fn func(key string, data []byte) error) error {
	ctx := context.Background()
	for obj := range o.client.ListObjects(ctx, o.bucket, minio.ListObjectsOptions{
		Prefix:    prefix,
		Recursive: true,
	}) {
		if obj.Err != nil {
			return obj.Err
		}
		data, _, err := o.GetObject(obj.Key)
		if err != nil {
			continue
		}
		if err := fn(obj.Key, data); err != nil {
			return err
		}
	}
	return nil
}
