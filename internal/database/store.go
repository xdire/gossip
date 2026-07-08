package database

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/dgraph-io/badger/v4"
	"github.com/google/uuid"
)

// Prefixes for key namespacing
const (
	PrefixSection  = "sec:"
	PrefixObject   = "obj:"
	PrefixInquiry  = "inq:"
	PrefixAuthCode = "auth_code:"
	PrefixSlugMap  = "slug:"
)

// ─── Domain types (DB-native, mapped to/from proto) ────────────────────

type SectionKind int

const (
	KindPage    SectionKind = 1
	KindMenu    SectionKind = 2
	KindArticle SectionKind = 3
	KindWidget  SectionKind = 4
	KindForm    SectionKind = 5
)

type MenuPlacement int

const (
	PlacementTop    MenuPlacement = 1
	PlacementLeft   MenuPlacement = 2
	PlacementRight  MenuPlacement = 3
	PlacementFooter MenuPlacement = 4
)

type Section struct {
	ID            string            `json:"id" yaml:"id"`
	ParentID      string            `json:"parent_id" yaml:"parent_id"`
	Slug          string            `json:"slug" yaml:"slug"`
	Title         string            `json:"title" yaml:"title"`
	Kind          SectionKind       `json:"kind" yaml:"kind"`
	SortOrder     int               `json:"sort_order" yaml:"sort_order"`
	Enabled       bool              `json:"enabled" yaml:"enabled"`
	Attributes    map[string]string `json:"attributes" yaml:"attributes"`
	MenuPlacement MenuPlacement     `json:"menu_placement,omitempty" yaml:"menu_placement,omitempty"`
	CreatedAt     time.Time         `json:"created_at" yaml:"created_at"`
	UpdatedAt     time.Time         `json:"updated_at" yaml:"updated_at"`
}

type ObjectType int

const (
	ObjImage      ObjectType = 1
	ObjTextBlock  ObjectType = 2
	ObjHTML       ObjectType = 3
	ObjFile       ObjectType = 4
	ObjLink       ObjectType = 5
	ObjSectionRef ObjectType = 6 // object_key holds referenced section ID
)

type SectionObject struct {
	ID          string            `json:"id" yaml:"id"`
	SectionID   string            `json:"section_id" yaml:"section_id"`
	ObjectKey   string            `json:"object_key" yaml:"object_key"`
	Type        ObjectType        `json:"type" yaml:"type"`
	Name        string            `json:"name" yaml:"name"`
	ContentType string            `json:"content_type" yaml:"content_type"`
	SizeBytes   int64             `json:"size_bytes" yaml:"size_bytes"`
	SortOrder   int               `json:"sort_order" yaml:"sort_order"`
	Enabled     bool              `json:"enabled" yaml:"enabled"`
	Attributes  map[string]string `json:"attributes" yaml:"attributes"`
	CreatedAt   time.Time         `json:"created_at" yaml:"created_at"`
	UpdatedAt   time.Time         `json:"updated_at" yaml:"updated_at"`
}

type Inquiry struct {
	ID        string            `json:"id" yaml:"id"`
	SectionID string            `json:"section_id" yaml:"section_id"`
	Name      string            `json:"name" yaml:"name"`
	Email     string            `json:"email" yaml:"email"`
	Subject   string            `json:"subject" yaml:"subject"`
	Body      string            `json:"body" yaml:"body"`
	Fields    map[string]string `json:"fields" yaml:"fields"`
	Read      bool              `json:"read" yaml:"read"`
	CreatedAt time.Time         `json:"created_at" yaml:"created_at"`
}

// SectionMeta is the YAML-serializable snapshot
type SectionMeta struct {
	Section  Section         `json:"section" yaml:"section"`
	Objects  []SectionObject `json:"objects" yaml:"objects"`
	Children []SectionMeta   `json:"children,omitempty" yaml:"children,omitempty"`
}

// ─── Store ────────────────────────────────────────────────────────────

type Store struct {
	db *badger.DB
}

func Open(path string, memTableSize int64) (*Store, error) {
	opts := badger.DefaultOptions(path)
	opts.MemTableSize = memTableSize
	opts.ValueLogFileSize = 64 << 20 // 64MB value log files
	opts.NumCompactors = 2
	opts.NumMemtables = 1
	opts.NumLevelZeroTables = 1
	opts.NumLevelZeroTablesStall = 2
	opts.Logger = nil // quiet

	db, err := badger.Open(opts)
	if err != nil {
		return nil, fmt.Errorf("badger open: %w", err)
	}

	s := &Store{db: db}
	go s.gcLoop()
	return s, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) gcLoop() {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		for {
			if s.db.IsClosed() {
				return
			}
			err := s.db.RunValueLogGC(0.5)
			if err != nil {
				break
			}
		}
	}
}

// ─── Generic helpers ──────────────────────────────────────────────────

func (s *Store) put(key string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return s.db.Update(func(txn *badger.Txn) error {
		return txn.Set([]byte(key), data)
	})
}

func (s *Store) putWithTTL(key string, v any, ttl time.Duration) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return s.db.Update(func(txn *badger.Txn) error {
		e := badger.NewEntry([]byte(key), data).WithTTL(ttl)
		return txn.SetEntry(e)
	})
}

func get[T any](s *Store, key string) (*T, error) {
	var result T
	err := s.db.View(func(txn *badger.Txn) error {
		item, err := txn.Get([]byte(key))
		if err != nil {
			return err
		}
		return item.Value(func(val []byte) error {
			return json.Unmarshal(val, &result)
		})
	})
	if err == badger.ErrKeyNotFound {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &result, nil
}

func (s *Store) delete(key string) error {
	return s.db.Update(func(txn *badger.Txn) error {
		return txn.Delete([]byte(key))
	})
}

func scan[T any](s *Store, prefix string) ([]T, error) {
	var results []T
	err := s.db.View(func(txn *badger.Txn) error {
		opts := badger.DefaultIteratorOptions
		opts.Prefix = []byte(prefix)
		it := txn.NewIterator(opts)
		defer it.Close()
		for it.Seek([]byte(prefix)); it.ValidForPrefix([]byte(prefix)); it.Next() {
			var v T
			err := it.Item().Value(func(val []byte) error {
				return json.Unmarshal(val, &v)
			})
			if err != nil {
				return err
			}
			results = append(results, v)
		}
		return nil
	})
	return results, err
}

// ─── Section CRUD ─────────────────────────────────────────────────────

func (s *Store) CreateSection(sec *Section) error {
	if sec.ID == "" {
		sec.ID = uuid.New().String()
	}
	now := time.Now().UTC()
	sec.CreatedAt = now
	sec.UpdatedAt = now
	if sec.Attributes == nil {
		sec.Attributes = make(map[string]string)
	}

	// Store section
	if err := s.put(PrefixSection+sec.ID, sec); err != nil {
		return err
	}

	// Store slug mapping for path resolution
	path := s.buildSlugPath(sec)
	return s.put(PrefixSlugMap+path, sec.ID)
}

func (s *Store) GetSection(id string) (*Section, error) {
	return get[Section](s, PrefixSection+id)
}

func (s *Store) UpdateSection(sec *Section) error {
	sec.UpdatedAt = time.Now().UTC()
	if err := s.put(PrefixSection+sec.ID, sec); err != nil {
		return err
	}
	path := s.buildSlugPath(sec)
	return s.put(PrefixSlugMap+path, sec.ID)
}

func (s *Store) DeleteSection(id string) error {
	sec, err := s.GetSection(id)
	if err != nil || sec == nil {
		return err
	}
	path := s.buildSlugPath(sec)
	_ = s.delete(PrefixSlugMap + path)
	// Delete child sections
	children, _ := s.ListSectionsByParent(id)
	for _, child := range children {
		_ = s.DeleteSection(child.ID)
	}
	// Delete objects
	objects, _ := s.ListObjects(id)
	for _, obj := range objects {
		_ = s.DeleteObject(obj.ID)
	}
	return s.delete(PrefixSection + id)
}

func (s *Store) ListSectionsByParent(parentID string) ([]Section, error) {
	all, err := scan[Section](s, PrefixSection)
	if err != nil {
		return nil, err
	}
	var filtered []Section
	for _, sec := range all {
		if sec.ParentID == parentID {
			filtered = append(filtered, sec)
		}
	}
	return filtered, nil
}

func (s *Store) ListSectionsByKind(kind SectionKind) ([]Section, error) {
	all, err := scan[Section](s, PrefixSection)
	if err != nil {
		return nil, err
	}
	var filtered []Section
	for _, sec := range all {
		if sec.Kind == kind {
			filtered = append(filtered, sec)
		}
	}
	return filtered, nil
}

func (s *Store) ListSectionsByParentAndKind(parentID string, kind SectionKind) ([]Section, error) {
	all, err := scan[Section](s, PrefixSection)
	if err != nil {
		return nil, err
	}
	var filtered []Section
	for _, sec := range all {
		match := true
		if parentID != "" && sec.ParentID != parentID {
			match = false
		}
		if kind != 0 && sec.Kind != kind {
			match = false
		}
		if match {
			filtered = append(filtered, sec)
		}
	}
	return filtered, nil
}

func (s *Store) ResolvePath(slugPath string) (*Section, error) {
	var sectionID string
	err := s.db.View(func(txn *badger.Txn) error {
		item, err := txn.Get([]byte(PrefixSlugMap + slugPath))
		if err != nil {
			return err
		}
		return item.Value(func(val []byte) error {
			return json.Unmarshal(val, &sectionID)
		})
	})
	if err == badger.ErrKeyNotFound {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return s.GetSection(sectionID)
}

func (s *Store) AllSections() ([]Section, error) {
	return scan[Section](s, PrefixSection)
}

// buildSlugPath constructs the full slug path for a section
func (s *Store) buildSlugPath(sec *Section) string {
	parts := []string{sec.Slug}
	parentID := sec.ParentID
	for parentID != "" {
		parent, err := s.GetSection(parentID)
		if err != nil || parent == nil {
			break
		}
		parts = append([]string{parent.Slug}, parts...)
		parentID = parent.ParentID
	}
	return strings.Join(parts, "/")
}

// ─── Object CRUD ──────────────────────────────────────────────────────

func (s *Store) CreateObject(obj *SectionObject) error {
	if obj.ID == "" {
		obj.ID = uuid.New().String()
	}
	now := time.Now().UTC()
	obj.CreatedAt = now
	obj.UpdatedAt = now
	if obj.Attributes == nil {
		obj.Attributes = make(map[string]string)
	}
	return s.put(PrefixObject+obj.ID, obj)
}

func (s *Store) GetObject(id string) (*SectionObject, error) {
	return get[SectionObject](s, PrefixObject+id)
}

func (s *Store) UpdateObject(obj *SectionObject) error {
	obj.UpdatedAt = time.Now().UTC()
	return s.put(PrefixObject+obj.ID, obj)
}

func (s *Store) DeleteObject(id string) error {
	return s.delete(PrefixObject + id)
}

func (s *Store) ListObjects(sectionID string) ([]SectionObject, error) {
	all, err := scan[SectionObject](s, PrefixObject)
	if err != nil {
		return nil, err
	}
	var filtered []SectionObject
	for _, obj := range all {
		if obj.SectionID == sectionID {
			filtered = append(filtered, obj)
		}
	}
	return filtered, nil
}

// FindSectionRefsByTarget returns all ObjSectionRef objects pointing to targetID across all sections.
func (s *Store) FindSectionRefsByTarget(targetID string) ([]SectionObject, error) {
	all, err := scan[SectionObject](s, PrefixObject)
	if err != nil {
		return nil, err
	}
	var result []SectionObject
	for _, obj := range all {
		if obj.Type == ObjSectionRef && obj.ObjectKey == targetID {
			result = append(result, obj)
		}
	}
	return result, nil
}

// ─── Inquiry CRUD ─────────────────────────────────────────────────────

func (s *Store) CreateInquiry(inq *Inquiry) error {
	if inq.ID == "" {
		inq.ID = uuid.New().String()
	}
	inq.CreatedAt = time.Now().UTC()
	if inq.Fields == nil {
		inq.Fields = make(map[string]string)
	}
	return s.put(PrefixInquiry+inq.ID, inq)
}

func (s *Store) ListInquiries(sectionID string, limit, offset int) ([]Inquiry, int, error) {
	all, err := scan[Inquiry](s, PrefixInquiry)
	if err != nil {
		return nil, 0, err
	}
	var filtered []Inquiry
	for _, inq := range all {
		if sectionID == "" || inq.SectionID == sectionID {
			filtered = append(filtered, inq)
		}
	}
	total := len(filtered)
	if offset >= total {
		return nil, total, nil
	}
	end := offset + limit
	if end > total {
		end = total
	}
	return filtered[offset:end], total, nil
}

func (s *Store) MarkInquiryRead(id string, read bool) error {
	inq, err := get[Inquiry](s, PrefixInquiry+id)
	if err != nil || inq == nil {
		return err
	}
	inq.Read = read
	return s.put(PrefixInquiry+id, inq)
}

// ─── Auth Code (TTL) ──────────────────────────────────────────────────

type AuthCode struct {
	Code      string    `json:"code"`
	Login     string    `json:"login"`
	CreatedAt time.Time `json:"created_at"`
}

func (s *Store) StoreAuthCode(login, code string, ttl time.Duration) error {
	ac := AuthCode{
		Code:      code,
		Login:     login,
		CreatedAt: time.Now().UTC(),
	}
	return s.putWithTTL(PrefixAuthCode+login, ac, ttl)
}

func (s *Store) GetAuthCode(login string) (*AuthCode, error) {
	return get[AuthCode](s, PrefixAuthCode+login)
}

func (s *Store) DeleteAuthCode(login string) error {
	return s.delete(PrefixAuthCode + login)
}

// ─── Tree building ────────────────────────────────────────────────────

type TreeNode struct {
	Section  Section    `json:"section"`
	Children []TreeNode `json:"children,omitempty"`
}

func (s *Store) BuildTree(parentID string, depth int) ([]TreeNode, error) {
	children, err := s.ListSectionsByParent(parentID)
	if err != nil {
		return nil, err
	}
	sortSections(children)
	var nodes []TreeNode
	for _, sec := range children {
		node := TreeNode{Section: sec}
		if depth == 0 || depth > 1 {
			nextDepth := 0
			if depth > 1 {
				nextDepth = depth - 1
			}
			node.Children, err = s.BuildTree(sec.ID, nextDepth)
			if err != nil {
				return nil, err
			}
		}
		nodes = append(nodes, node)
	}
	return nodes, nil
}

func sortSections(secs []Section) {
	for i := 0; i < len(secs); i++ {
		for j := i + 1; j < len(secs); j++ {
			if secs[i].SortOrder > secs[j].SortOrder {
				secs[i], secs[j] = secs[j], secs[i]
			}
		}
	}
}

// ─── Section Meta builder ─────────────────────────────────────────────

func (s *Store) BuildSectionMeta(sectionID string) (*SectionMeta, error) {
	sec, err := s.GetSection(sectionID)
	if err != nil || sec == nil {
		return nil, err
	}
	objects, err := s.ListObjects(sectionID)
	if err != nil {
		return nil, err
	}
	children, err := s.ListSectionsByParent(sectionID)
	if err != nil {
		return nil, err
	}
	sortSections(children)

	meta := &SectionMeta{
		Section: *sec,
		Objects: objects,
	}
	for _, child := range children {
		childMeta, err := s.BuildSectionMeta(child.ID)
		if err != nil {
			return nil, err
		}
		if childMeta != nil {
			meta.Children = append(meta.Children, *childMeta)
		}
	}
	return meta, nil
}
