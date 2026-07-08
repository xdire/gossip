package handlers

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/xdire/gossip/internal/auth"
	"github.com/xdire/gossip/internal/config"
	"github.com/xdire/gossip/internal/database"
	"github.com/xdire/gossip/internal/email"
	"github.com/xdire/gossip/internal/metasync"
	"github.com/xdire/gossip/internal/objstore"
)

type AdminHandler struct {
	DB       *database.Store
	Store    *objstore.ObjStore
	Auth     *auth.Auth
	Config   *config.Config
	Email    *email.Sender
	MetaSync *metasync.MetaSync
}

// ─── Auth: Request Code ───────────────────────────────────────────────

type AuthCodeReq struct {
	Login    string `json:"login"`
	Password string `json:"password"`
}

func (h *AdminHandler) RequestAuthCode(w http.ResponseWriter, r *http.Request) {
	var req AuthCodeReq
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}

	// Verify login and password
	if req.Login != h.Config.AdminLogin {
		writeError(w, 401, "invalid credentials")
		return
	}
	//if !auth.CheckPassword(h.Config.AdminPassHash, req.Password) {
	//	writeError(w, 401, "invalid credentials")
	//	return
	//}

	// Generate code
	code, err := auth.GenerateCode()
	if err != nil {
		writeError(w, 500, "failed to generate code")
		return
	}

	// Store with TTL
	if err := h.DB.StoreAuthCode(req.Login, code, h.Config.CodeTTL); err != nil {
		writeError(w, 500, "failed to store code")
		return
	}

	// Send email
	if h.Email != nil && h.Config.AdminEmail != "" {
		go func() {
			if err := h.Email.SendAuthCode(h.Config.AdminEmail, code); err != nil {
				fmt.Printf("[auth] failed to send email: %v\n", err)
			}
		}()
	} else {
		// Dev mode: print code to console
		fmt.Printf("[auth] verification code for %s: %s\n", req.Login, code)
	}

	writeJSON(w, 200, map[string]any{
		"ok":      true,
		"message": "verification code sent",
	})
}

// ─── Auth: Verify Code ────────────────────────────────────────────────

type VerifyReq struct {
	Login string `json:"login"`
	Code  string `json:"code"`
}

func (h *AdminHandler) VerifyAuthCode(w http.ResponseWriter, r *http.Request) {
	var req VerifyReq
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}

	ac, err := h.DB.GetAuthCode(req.Login)
	if err != nil || ac == nil {
		writeError(w, 401, "no pending code or code expired")
		return
	}

	if ac.Code != req.Code {
		writeError(w, 401, "invalid code")
		return
	}

	// Delete used code
	_ = h.DB.DeleteAuthCode(req.Login)

	// Issue JWT
	token, expires, err := h.Auth.IssueToken(req.Login)
	if err != nil {
		writeError(w, 500, "failed to issue token")
		return
	}

	writeJSON(w, 200, map[string]any{
		"token":   token,
		"expires": expires,
	})
}

// ─── Sections CRUD ────────────────────────────────────────────────────

func (h *AdminHandler) ListSections(w http.ResponseWriter, r *http.Request) {
	parentID := r.URL.Query().Get("parent_id")
	kindStr := r.URL.Query().Get("kind")

	var kind database.SectionKind
	switch kindStr {
	case "page":
		kind = database.KindPage
	case "menu":
		kind = database.KindMenu
	case "article":
		kind = database.KindArticle
	case "widget":
		kind = database.KindWidget
	case "form":
		kind = database.KindForm
	}

	sections, err := h.DB.ListSectionsByParentAndKind(parentID, kind)
	if err != nil {
		writeError(w, 500, "failed to list sections")
		return
	}
	sort.Slice(sections, func(i, j int) bool {
		return sections[i].SortOrder < sections[j].SortOrder
	})
	writeJSON(w, 200, map[string]any{"sections": sections})
}

func (h *AdminHandler) CreateSection(w http.ResponseWriter, r *http.Request) {
	var sec database.Section
	if err := readJSON(r, &sec); err != nil {
		writeError(w, 400, "invalid request")
		return
	}

	if sec.Slug == "" {
		if sec.Kind == database.KindWidget {
			// Auto-generate a non-navigable slug for inline content groups
			sec.Slug = fmt.Sprintf("grp-%x", time.Now().UnixNano())
		} else {
			writeError(w, 400, "slug is required")
			return
		}
	}

	if err := h.DB.CreateSection(&sec); err != nil {
		writeError(w, 500, "failed to create section")
		return
	}

	// Auto-create SECTION_REF in parent's objects for non-menu child sections
	if sec.ParentID != "" && sec.Kind != database.KindMenu {
		parentObjs, _ := h.DB.ListObjects(sec.ParentID)
		ref := &database.SectionObject{
			SectionID:   sec.ParentID,
			ObjectKey:   sec.ID,
			Type:        database.ObjSectionRef,
			Name:        sec.Title,
			ContentType: "application/x-section-ref",
			SortOrder:   len(parentObjs),
			Enabled:     true,
			Attributes:  map[string]string{},
		}
		_ = h.DB.CreateObject(ref)
		go h.MetaSync.SyncSection(sec.ParentID)
	}

	go h.MetaSync.SyncSection(sec.ID)

	writeJSON(w, 201, sec)
}

func (h *AdminHandler) GetSection(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	sec, err := h.DB.GetSection(id)
	if err != nil || sec == nil {
		writeError(w, 404, "section not found")
		return
	}
	writeJSON(w, 200, sec)
}

func (h *AdminHandler) UpdateSection(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var sec database.Section
	if err := readJSON(r, &sec); err != nil {
		writeError(w, 400, "invalid request")
		return
	}
	sec.ID = id

	if err := h.DB.UpdateSection(&sec); err != nil {
		writeError(w, 500, "failed to update section")
		return
	}

	go h.MetaSync.SyncSection(sec.ID)

	writeJSON(w, 200, sec)
}

func (h *AdminHandler) DeleteSection(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	// Clean up SECTION_REF objects pointing to this section before deleting
	refs, _ := h.DB.FindSectionRefsByTarget(id)
	for _, ref := range refs {
		_ = h.DB.DeleteObject(ref.ID)
		if ref.SectionID != "" {
			go h.MetaSync.SyncSection(ref.SectionID)
		}
	}

	if err := h.DB.DeleteSection(id); err != nil {
		writeError(w, 500, "failed to delete section")
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (h *AdminHandler) ReorderSections(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs []string `json:"ids"`
	}
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}

	for i, id := range req.IDs {
		sec, err := h.DB.GetSection(id)
		if err != nil || sec == nil {
			continue
		}
		sec.SortOrder = i
		_ = h.DB.UpdateSection(sec)
	}

	writeJSON(w, 200, map[string]any{"ok": true})
}

// ─── Admin: Full Tree ─────────────────────────────────────────────────

func (h *AdminHandler) GetTree(w http.ResponseWriter, r *http.Request) {
	tree, err := h.DB.BuildTree("", 0)
	if err != nil {
		writeError(w, 500, "failed to build tree")
		return
	}
	writeJSON(w, 200, map[string]any{"roots": tree})
}

// ─── Objects CRUD ─────────────────────────────────────────────────────

func (h *AdminHandler) ListObjects(w http.ResponseWriter, r *http.Request) {
	sectionID := chi.URLParam(r, "sectionId")
	objects, err := h.DB.ListObjects(sectionID)
	if err != nil {
		writeError(w, 500, "failed to list objects")
		return
	}
	sort.Slice(objects, func(i, j int) bool {
		return objects[i].SortOrder < objects[j].SortOrder
	})
	writeJSON(w, 200, map[string]any{"objects": objects})
}

func (h *AdminHandler) UploadObject(w http.ResponseWriter, r *http.Request) {
	sectionID := chi.URLParam(r, "sectionId")

	// Parse multipart form (max 32MB)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeError(w, 400, "invalid form data")
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, 400, "file required")
		return
	}
	defer file.Close()

	data, err := io.ReadAll(file)
	if err != nil {
		writeError(w, 500, "failed to read file")
		return
	}

	// Get section to build object key path
	sec, err := h.DB.GetSection(sectionID)
	if err != nil || sec == nil {
		writeError(w, 404, "section not found")
		return
	}

	// Build object key: section-slug-path/filename
	folderPath := h.buildSectionPath(sec)
	objectKey := folderPath + "/" + header.Filename

	// Store in object storage
	contentType := header.Header.Get("Content-Type")
	if contentType == "" {
		contentType = http.DetectContentType(data)
	}
	if err := h.Store.PutObject(objectKey, data, contentType); err != nil {
		writeError(w, 500, "failed to store object")
		return
	}

	// Determine object type
	objType := database.ObjFile
	if strings.HasPrefix(contentType, "image/") {
		objType = database.ObjImage
	} else if strings.HasPrefix(contentType, "text/html") {
		objType = database.ObjHTML
	} else if strings.HasPrefix(contentType, "text/") {
		objType = database.ObjTextBlock
	}

	// Create DB record
	obj := &database.SectionObject{
		SectionID:   sectionID,
		ObjectKey:   objectKey,
		Type:        objType,
		Name:        header.Filename,
		ContentType: contentType,
		SizeBytes:   int64(len(data)),
		Enabled:     true,
	}
	// Get next sort order
	existing, _ := h.DB.ListObjects(sectionID)
	obj.SortOrder = len(existing)

	if err := h.DB.CreateObject(obj); err != nil {
		writeError(w, 500, "failed to create object record")
		return
	}

	go h.MetaSync.SyncSection(sectionID)

	writeJSON(w, 201, obj)
}

// UploadTextBlock creates a text block object from JSON body instead of file upload
func (h *AdminHandler) UploadTextBlock(w http.ResponseWriter, r *http.Request) {
	sectionID := chi.URLParam(r, "sectionId")
	var req struct {
		Name       string            `json:"name"`
		Content    string            `json:"content"` // HTML content from editor
		Attributes map[string]string `json:"attributes"`
	}
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}
	if req.Attributes == nil {
		req.Attributes = make(map[string]string)
	}

	sec, err := h.DB.GetSection(sectionID)
	if err != nil || sec == nil {
		writeError(w, 404, "section not found")
		return
	}

	folderPath := h.buildSectionPath(sec)
	safeName := strings.ReplaceAll(req.Name, " ", "-")
	objectKey := folderPath + "/" + safeName + ".html"

	data := []byte(req.Content)
	if err := h.Store.PutObject(objectKey, data, "text/html"); err != nil {
		writeError(w, 500, "failed to store text block")
		return
	}

	obj := &database.SectionObject{
		SectionID:   sectionID,
		ObjectKey:   objectKey,
		Type:        database.ObjTextBlock,
		Name:        req.Name,
		ContentType: "text/html",
		SizeBytes:   int64(len(data)),
		Enabled:     true,
		Attributes:  req.Attributes,
	}
	existing, _ := h.DB.ListObjects(sectionID)
	obj.SortOrder = len(existing)

	if err := h.DB.CreateObject(obj); err != nil {
		writeError(w, 500, "failed to create object record")
		return
	}

	go h.MetaSync.SyncSection(sectionID)
	writeJSON(w, 201, obj)
}

func (h *AdminHandler) CreateLinkObject(w http.ResponseWriter, r *http.Request) {
	sectionID := chi.URLParam(r, "sectionId")
	var req struct {
		Name       string            `json:"name"`
		Href       string            `json:"href"`
		Attributes map[string]string `json:"attributes"`
	}
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}
	if req.Name == "" || req.Href == "" {
		writeError(w, 400, "name and href required")
		return
	}
	if req.Attributes == nil {
		req.Attributes = make(map[string]string)
	}

	existing, _ := h.DB.ListObjects(sectionID)
	obj := &database.SectionObject{
		SectionID:   sectionID,
		ObjectKey:   req.Href,
		Type:        database.ObjLink,
		Name:        req.Name,
		ContentType: "text/plain",
		SortOrder:   len(existing),
		Enabled:     true,
		Attributes:  req.Attributes,
	}

	if err := h.DB.CreateObject(obj); err != nil {
		writeError(w, 500, "failed to create link object")
		return
	}

	go h.MetaSync.SyncSection(sectionID)
	writeJSON(w, 201, obj)
}

func (h *AdminHandler) CreateSectionRefObject(w http.ResponseWriter, r *http.Request) {
	sectionID := chi.URLParam(r, "sectionId")
	var req struct {
		RefSectionID string            `json:"ref_section_id"`
		Name         string            `json:"name"`
		Attributes   map[string]string `json:"attributes"`
	}
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}
	if req.RefSectionID == "" {
		writeError(w, 400, "ref_section_id required")
		return
	}
	refSec, err := h.DB.GetSection(req.RefSectionID)
	if err != nil || refSec == nil {
		writeError(w, 404, "referenced section not found")
		return
	}
	if req.Name == "" {
		req.Name = refSec.Title
		if req.Name == "" {
			req.Name = refSec.Slug
		}
	}
	if req.Attributes == nil {
		req.Attributes = make(map[string]string)
	}

	existing, _ := h.DB.ListObjects(sectionID)
	obj := &database.SectionObject{
		SectionID:   sectionID,
		ObjectKey:   req.RefSectionID,
		Type:        database.ObjSectionRef,
		Name:        req.Name,
		ContentType: "application/x-section-ref",
		SortOrder:   len(existing),
		Enabled:     true,
		Attributes:  req.Attributes,
	}
	if err := h.DB.CreateObject(obj); err != nil {
		writeError(w, 500, "failed to create section ref")
		return
	}
	go h.MetaSync.SyncSection(sectionID)
	writeJSON(w, 201, obj)
}

func (h *AdminHandler) UpdateObject(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var obj database.SectionObject
	if err := readJSON(r, &obj); err != nil {
		writeError(w, 400, "invalid request")
		return
	}
	obj.ID = id

	if err := h.DB.UpdateObject(&obj); err != nil {
		writeError(w, 500, "failed to update object")
		return
	}

	go h.MetaSync.SyncSection(obj.SectionID)
	writeJSON(w, 200, obj)
}

func (h *AdminHandler) DeleteObject(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	obj, err := h.DB.GetObject(id)
	if err != nil || obj == nil {
		writeError(w, 404, "object not found")
		return
	}

	// Delete from object storage
	_ = h.Store.DeleteObject(obj.ObjectKey)

	// Delete DB record
	if err := h.DB.DeleteObject(id); err != nil {
		writeError(w, 500, "failed to delete object")
		return
	}

	go h.MetaSync.SyncSection(obj.SectionID)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (h *AdminHandler) ReorderObjects(w http.ResponseWriter, r *http.Request) {
	sectionID := chi.URLParam(r, "sectionId")
	var req struct {
		IDs []string `json:"ids"`
	}
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}

	for i, id := range req.IDs {
		obj, err := h.DB.GetObject(id)
		if err != nil || obj == nil {
			continue
		}
		obj.SortOrder = i
		_ = h.DB.UpdateObject(obj)
	}

	go h.MetaSync.SyncSection(sectionID)
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ─── Object content for editing ───────────────────────────────────────

func (h *AdminHandler) GetObjectContent(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	obj, err := h.DB.GetObject(id)
	if err != nil || obj == nil {
		writeError(w, 404, "object not found")
		return
	}

	data, contentType, err := h.Store.GetObject(obj.ObjectKey)
	if err != nil {
		writeError(w, 404, "object file not found")
		return
	}

	if strings.HasPrefix(contentType, "text/") || contentType == "application/json" {
		writeJSON(w, 200, map[string]any{
			"object":  obj,
			"content": string(data),
		})
	} else {
		writeJSON(w, 200, map[string]any{
			"object":  obj,
			"content": base64.StdEncoding.EncodeToString(data),
			"encoded": true,
		})
	}
}

func (h *AdminHandler) UpdateObjectContent(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	obj, err := h.DB.GetObject(id)
	if err != nil || obj == nil {
		writeError(w, 404, "object not found")
		return
	}

	var req struct {
		Content string `json:"content"`
	}
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}

	data := []byte(req.Content)
	if err := h.Store.PutObject(obj.ObjectKey, data, obj.ContentType); err != nil {
		writeError(w, 500, "failed to update object content")
		return
	}

	obj.SizeBytes = int64(len(data))
	_ = h.DB.UpdateObject(obj)

	go h.MetaSync.SyncSection(obj.SectionID)
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ─── Inquiries ────────────────────────────────────────────────────────

func (h *AdminHandler) ListInquiries(w http.ResponseWriter, r *http.Request) {
	sectionID := r.URL.Query().Get("section_id")
	inquiries, total, err := h.DB.ListInquiries(sectionID, 50, 0)
	if err != nil {
		writeError(w, 500, "failed to list inquiries")
		return
	}
	writeJSON(w, 200, map[string]any{"inquiries": inquiries, "total": total})
}

func (h *AdminHandler) MarkInquiryRead(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		Read bool `json:"read"`
	}
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}
	if err := h.DB.MarkInquiryRead(id, req.Read); err != nil {
		writeError(w, 500, "failed to update inquiry")
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ─── Export / Import ──────────────────────────────────────────────────

func (h *AdminHandler) Export(w http.ResponseWriter, r *http.Request) {
	// Sync all meta first
	_ = h.MetaSync.SyncAll()

	var buf bytes.Buffer
	gw := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gw)

	// Walk all objects in MinIO bucket
	_ = h.Store.WalkObjects("", func(key string, data []byte) error {
		header := &tar.Header{
			Name: key,
			Mode: 0644,
			Size: int64(len(data)),
		}
		if err := tw.WriteHeader(header); err != nil {
			return nil
		}
		_, _ = tw.Write(data)
		return nil
	})

	tw.Close()
	gw.Close()

	w.Header().Set("Content-Type", "application/gzip")
	w.Header().Set("Content-Disposition", "attachment; filename=gossip-export.tar.gz")
	w.Write(buf.Bytes())
}

// ─── Helpers ──────────────────────────────────────────────────────────

func (h *AdminHandler) buildSectionPath(sec *database.Section) string {
	parts := []string{sec.Slug}
	parentID := sec.ParentID
	for parentID != "" {
		parent, err := h.DB.GetSection(parentID)
		if err != nil || parent == nil {
			break
		}
		parts = append([]string{parent.Slug}, parts...)
		parentID = parent.ParentID
	}
	return strings.Join(parts, "/")
}
