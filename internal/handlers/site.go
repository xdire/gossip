package handlers

import (
	"encoding/json"
	"net/http"
	"sort"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/xdire/gossip/internal/database"
	"github.com/xdire/gossip/internal/objstore"
)

type SiteHandler struct {
	DB    *database.Store
	Store *objstore.ObjStore
}

// JSON helpers
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func readJSON(r *http.Request, v any) error {
	defer r.Body.Close()
	return json.NewDecoder(r.Body).Decode(v)
}

// ─── GET /api/site/tree ───────────────────────────────────────────────

func (h *SiteHandler) GetTree(w http.ResponseWriter, r *http.Request) {
	tree, err := h.DB.BuildTree("", 0)
	if err != nil {
		writeError(w, 500, "failed to build tree")
		return
	}
	// Filter to only enabled sections for public view
	filtered := filterEnabledTree(tree)
	writeJSON(w, 200, map[string]any{"roots": filtered})
}

func filterEnabledTree(nodes []database.TreeNode) []database.TreeNode {
	var result []database.TreeNode
	for _, n := range nodes {
		if !n.Section.Enabled {
			continue
		}
		node := database.TreeNode{
			Section:  n.Section,
			Children: filterEnabledTree(n.Children),
		}
		result = append(result, node)
	}
	return result
}

// ─── GET /api/site/section/{path...} ──────────────────────────────────

type WidgetSection struct {
	Section database.Section         `json:"section"`
	Objects []database.SectionObject `json:"objects"`
}

type SectionResponse struct {
	Section            database.Section                    `json:"section"`
	FullPath           string                              `json:"full_path"`
	Objects            []database.SectionObject            `json:"objects"`
	Children           []database.Section                  `json:"children"`
	Menus              []database.Section                  `json:"menus"`
	MenuItems          map[string][]database.SectionObject `json:"menu_items"`
	Widgets            []WidgetSection                     `json:"widgets"`
	ReferencedSections map[string]database.Section         `json:"referenced_sections"`
}

func (h *SiteHandler) GetSection(w http.ResponseWriter, r *http.Request) {
	path := chi.URLParam(r, "*")
	if path == "" {
		path = r.URL.Query().Get("path")
	}
	path = strings.TrimPrefix(path, "/")
	path = strings.TrimSuffix(path, "/")

	sec, err := h.DB.ResolvePath(path)
	if err != nil || sec == nil {
		writeError(w, 404, "section not found")
		return
	}

	if !sec.Enabled {
		writeError(w, 404, "section not found")
		return
	}

	// Get objects
	objects, _ := h.DB.ListObjects(sec.ID)
	enabledObjects := filterEnabledObjects(objects)
	sort.Slice(enabledObjects, func(i, j int) bool {
		return enabledObjects[i].SortOrder < enabledObjects[j].SortOrder
	})

	// Resolve SECTION_REF objects → referenced sections map
	referencedSections := map[string]database.Section{}
	for _, obj := range enabledObjects {
		if obj.Type == database.ObjSectionRef {
			if refSec, err := h.DB.GetSection(obj.ObjectKey); err == nil && refSec != nil {
				referencedSections[obj.ObjectKey] = *refSec
			}
		}
	}

	// Get children; split by kind
	children, _ := h.DB.ListSectionsByParent(sec.ID)
	var contentChildren []database.Section
	var widgetChildren []database.Section
	for _, c := range children {
		if !c.Enabled {
			continue
		}
		switch c.Kind {
		case database.KindWidget:
			widgetChildren = append(widgetChildren, c)
		case database.KindMenu:
			// menus resolved separately
		default:
			contentChildren = append(contentChildren, c)
		}
	}
	sort.Slice(contentChildren, func(i, j int) bool {
		return contentChildren[i].SortOrder < contentChildren[j].SortOrder
	})
	sort.Slice(widgetChildren, func(i, j int) bool {
		return widgetChildren[i].SortOrder < widgetChildren[j].SortOrder
	})

	// Load objects for each widget child
	var widgets []WidgetSection
	for _, w := range widgetChildren {
		wObjs, _ := h.DB.ListObjects(w.ID)
		var enabled []database.SectionObject
		for _, o := range wObjs {
			if o.Enabled {
				enabled = append(enabled, o)
			}
		}
		sort.Slice(enabled, func(i, j int) bool {
			return enabled[i].SortOrder < enabled[j].SortOrder
		})
		widgets = append(widgets, WidgetSection{Section: w, Objects: enabled})
	}

	// Get menus visible at this level
	menus := h.resolveMenus(sec)

	// Fetch link objects for each menu
	menuItems := map[string][]database.SectionObject{}
	for _, menu := range menus {
		items, _ := h.DB.ListObjects(menu.ID)
		var linkItems []database.SectionObject
		for _, item := range items {
			if item.Enabled && item.Type == database.ObjLink {
				linkItems = append(linkItems, item)
			}
		}
		sort.Slice(linkItems, func(i, j int) bool {
			return linkItems[i].SortOrder < linkItems[j].SortOrder
		})
		menuItems[menu.ID] = linkItems
	}

	writeJSON(w, 200, SectionResponse{
		Section:            *sec,
		FullPath:           path,
		Objects:            enabledObjects,
		Children:           contentChildren,
		Menus:              menus,
		MenuItems:          menuItems,
		Widgets:            widgets,
		ReferencedSections: referencedSections,
	})
}

func filterEnabledObjects(objs []database.SectionObject) []database.SectionObject {
	var result []database.SectionObject
	for _, obj := range objs {
		if obj.Enabled {
			result = append(result, obj)
		}
	}
	return result
}

func filterEnabledSections(secs []database.Section) []database.Section {
	var result []database.Section
	for _, sec := range secs {
		if sec.Enabled {
			result = append(result, sec)
		}
	}
	return result
}

func (h *SiteHandler) resolveMenus(sec *database.Section) []database.Section {
	// Walk up from section to root, collecting menus
	var menus []database.Section
	currentID := sec.ID
	visited := map[string]bool{}

	for currentID != "" && !visited[currentID] {
		visited[currentID] = true
		menuChildren, _ := h.DB.ListSectionsByParentAndKind(currentID, database.KindMenu)
		for _, m := range menuChildren {
			if m.Enabled {
				menus = append(menus, m)
			}
		}
		current, _ := h.DB.GetSection(currentID)
		if current == nil {
			break
		}
		currentID = current.ParentID
	}

	// Also check root-level menus
	rootMenus, _ := h.DB.ListSectionsByParentAndKind("", database.KindMenu)
	for _, m := range rootMenus {
		if m.Enabled {
			menus = append(menus, m)
		}
	}

	return deduplicateMenus(menus)
}

func deduplicateMenus(menus []database.Section) []database.Section {
	seen := map[string]bool{}
	var result []database.Section
	for _, m := range menus {
		if !seen[m.ID] {
			seen[m.ID] = true
			result = append(result, m)
		}
	}
	return result
}

// ─── GET /api/site/objects/{key...} ───────────────────────────────────

func (h *SiteHandler) ServeObject(w http.ResponseWriter, r *http.Request) {
	key := chi.URLParam(r, "*")
	h.Store.ServeObject(w, r, key)
}

// ─── POST /api/site/inquiry ───────────────────────────────────────────

type InquiryRequest struct {
	SectionID string            `json:"section_id"`
	Name      string            `json:"name"`
	Email     string            `json:"email"`
	Subject   string            `json:"subject"`
	Body      string            `json:"body"`
	Fields    map[string]string `json:"fields"`
}

func (h *SiteHandler) SubmitInquiry(w http.ResponseWriter, r *http.Request) {
	var req InquiryRequest
	if err := readJSON(r, &req); err != nil {
		writeError(w, 400, "invalid request")
		return
	}

	if req.Name == "" || req.Email == "" || req.Body == "" {
		writeError(w, 400, "name, email, and body are required")
		return
	}

	inq := &database.Inquiry{
		SectionID: req.SectionID,
		Name:      req.Name,
		Email:     req.Email,
		Subject:   req.Subject,
		Body:      req.Body,
		Fields:    req.Fields,
	}

	if err := h.DB.CreateInquiry(inq); err != nil {
		writeError(w, 500, "failed to save inquiry")
		return
	}

	writeJSON(w, 200, map[string]any{"ok": true, "message": "inquiry submitted"})
}
