package metasync

import (
	"fmt"
	"strings"

	"gopkg.in/yaml.v3"

	"github.com/xdire/gossip/internal/database"
	"github.com/xdire/gossip/internal/objstore"
)

// MetaSync keeps _meta.yaml files in object storage in sync with DB records
type MetaSync struct {
	db    *database.Store
	store *objstore.ObjStore
}

func New(db *database.Store, store *objstore.ObjStore) *MetaSync {
	return &MetaSync{db: db, store: store}
}

// SyncSection writes the _meta.yaml for a section and all ancestors up to root
func (ms *MetaSync) SyncSection(sectionID string) error {
	meta, err := ms.db.BuildSectionMeta(sectionID)
	if err != nil || meta == nil {
		return err
	}

	// Build the folder path from slugs
	folderPath := ms.buildFolderPath(&meta.Section)

	// Marshal to YAML
	data, err := yaml.Marshal(meta)
	if err != nil {
		return fmt.Errorf("yaml marshal: %w", err)
	}

	// Write _meta.yaml into the section's folder
	key := folderPath + "/_meta.yaml"
	return ms.store.PutObject(key, data, "application/yaml")
}

// SyncAll syncs all root-level sections recursively
func (ms *MetaSync) SyncAll() error {
	roots, err := ms.db.ListSectionsByParent("")
	if err != nil {
		return err
	}
	for _, root := range roots {
		if err := ms.syncRecursive(root.ID); err != nil {
			return err
		}
	}
	return nil
}

func (ms *MetaSync) syncRecursive(sectionID string) error {
	if err := ms.SyncSection(sectionID); err != nil {
		return err
	}
	children, err := ms.db.ListSectionsByParent(sectionID)
	if err != nil {
		return err
	}
	for _, child := range children {
		if err := ms.syncRecursive(child.ID); err != nil {
			return err
		}
	}
	return nil
}

// ImportFromMeta reads _meta.yaml files from the object store and recreates
// database records (used for restoring from backup)
func (ms *MetaSync) ImportFromMeta(folderPath string) error {
	key := folderPath + "/_meta.yaml"
	data, _, err := ms.store.GetObject(key)
	if err != nil {
		return nil // no _meta.yaml, skip
	}

	var meta database.SectionMeta
	if err := yaml.Unmarshal(data, &meta); err != nil {
		return fmt.Errorf("yaml unmarshal %s: %w", key, err)
	}

	return ms.importMeta(&meta)
}

func (ms *MetaSync) importMeta(meta *database.SectionMeta) error {
	// Create section in DB
	sec := meta.Section
	if err := ms.db.CreateSection(&sec); err != nil {
		return err
	}

	// Create objects
	for _, obj := range meta.Objects {
		obj := obj
		if err := ms.db.CreateObject(&obj); err != nil {
			return err
		}
	}

	// Recurse into children
	for _, child := range meta.Children {
		child := child
		if err := ms.importMeta(&child); err != nil {
			return err
		}
	}
	return nil
}

func (ms *MetaSync) buildFolderPath(sec *database.Section) string {
	parts := []string{sec.Slug}
	parentID := sec.ParentID
	for parentID != "" {
		parent, err := ms.db.GetSection(parentID)
		if err != nil || parent == nil {
			break
		}
		parts = append([]string{parent.Slug}, parts...)
		parentID = parent.ParentID
	}
	return strings.Join(parts, "/")
}
