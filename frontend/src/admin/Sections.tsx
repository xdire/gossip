import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminApi } from '../hooks/api';
import { Section, SectionKind, MenuPlacement, TreeNode } from '../types/models';

const kindOptions = [
  { value: SectionKind.PAGE, label: 'Page' },
  { value: SectionKind.MENU, label: 'Menu' },
  { value: SectionKind.ARTICLE, label: 'Article' },
  { value: SectionKind.WIDGET, label: 'Widget' },
  { value: SectionKind.FORM, label: 'Form' },
];

const placementOptions = [
  { value: 0, label: 'None' },
  { value: MenuPlacement.TOP, label: 'Top Header' },
  { value: MenuPlacement.LEFT, label: 'Left Column' },
  { value: MenuPlacement.RIGHT, label: 'Right Column' },
  { value: MenuPlacement.FOOTER, label: 'Footer' },
];

export default function AdminSections() {
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    title: '', slug: '', kind: SectionKind.PAGE,
    parent_id: '', enabled: true, menu_placement: 0,
  });
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();

  const loadTree = () => {
    adminApi.getTree().then(data => setTree(data.roots || []));
  };

  useEffect(() => { loadTree(); }, []);

  const handleCreate = async () => {
    if (!form.slug) return;
    setSaving(true);
    try {
      const sec = await adminApi.createSection({
        title: form.title,
        slug: form.slug,
        kind: form.kind,
        parent_id: form.parent_id,
        enabled: form.enabled,
        menu_placement: form.menu_placement || undefined,
        attributes: {},
      });
      setShowCreate(false);
      setForm({ title: '', slug: '', kind: SectionKind.PAGE, parent_id: '', enabled: true, menu_placement: 0 });
      loadTree();
      navigate(`/admin/sections/${sec.id}`);
    } catch (err) {
      alert('Failed to create section');
    }
    setSaving(false);
  };

  const handleReorder = async (ids: string[]) => {
    await adminApi.reorderSections(ids);
    loadTree();
  };

  const flatSections = flattenTree(tree);

  return (
    <div>
      <div className="admin-header">
        <h1>Sections</h1>
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          + New Section
        </button>
      </div>

      {showCreate && (
        <div className="card card-elevated mb-lg" style={{ borderLeft: '3px solid var(--sunset-coral)' }}>
          <h3 style={{ marginBottom: 'var(--space-md)', color: 'var(--dusk-plum)' }}>Create Section</h3>
          <div className="row">
            <div className="col-6">
              <div className="form-group">
                <label>Title</label>
                <input className="form-input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="My Page" />
              </div>
            </div>
            <div className="col-6">
              <div className="form-group">
                <label>Slug (URL path segment)</label>
                <input className="form-input" value={form.slug}
                  onChange={e => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                  placeholder="my-page" />
              </div>
            </div>
            <div className="col-4">
              <div className="form-group">
                <label>Type</label>
                <select className="form-input" value={form.kind} onChange={e => setForm({ ...form, kind: Number(e.target.value) })}>
                  {kindOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            </div>
            <div className="col-4">
              <div className="form-group">
                <label>Parent Section</label>
                <select className="form-input" value={form.parent_id} onChange={e => setForm({ ...form, parent_id: e.target.value })}>
                  <option value="">(Root level)</option>
                  {flatSections.map(s => (
                    <option key={s.id} value={s.id}>{'  '.repeat(s._depth || 0)}{s.title || s.slug}</option>
                  ))}
                </select>
              </div>
            </div>
            {form.kind === SectionKind.MENU && (
              <div className="col-4">
                <div className="form-group">
                  <label>Placement</label>
                  <select className="form-input" value={form.menu_placement} onChange={e => setForm({ ...form, menu_placement: Number(e.target.value) })}>
                    {placementOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              </div>
            )}
          </div>
          <div className="flex gap-sm">
            <button className="btn btn-primary" onClick={handleCreate} disabled={saving}>
              {saving ? 'Creating...' : 'Create'}
            </button>
            <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="card">
        {tree.length === 0 ? (
          <p className="text-muted text-center" style={{ padding: 'var(--space-xl)' }}>
            No sections yet. Click "New Section" to start building your site.
          </p>
        ) : (
          <SectionTree nodes={tree} onSelect={id => navigate(`/admin/sections/${id}`)} onReorder={handleReorder} />
        )}
      </div>
    </div>
  );
}

function SectionTree({ nodes, onSelect, onReorder, depth = 0 }: {
  nodes: TreeNode[];
  onSelect: (id: string) => void;
  onReorder: (ids: string[]) => void;
  depth?: number;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const kindBadge: Record<number, string> = {
    1: 'badge-page', 2: 'badge-menu', 3: 'badge-article', 4: 'badge-widget', 5: 'badge-form',
  };
  const kindLabel: Record<number, string> = {
    1: 'Page', 2: 'Menu', 3: 'Article', 4: 'Widget', 5: 'Form',
  };

  const handleDrop = (targetId: string) => {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setDragOverId(null);
      return;
    }
    const ids = nodes.map(n => n.section.id);
    const fromIdx = ids.indexOf(dragId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const newIds = [...ids];
    newIds.splice(fromIdx, 1);
    newIds.splice(toIdx, 0, dragId);
    setDragId(null);
    setDragOverId(null);
    onReorder(newIds);
  };

  return (
    <div>
      {nodes.map(node => (
        <div
          key={node.section.id}
          draggable
          onDragStart={e => { e.stopPropagation(); setDragId(node.section.id); e.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDragOverId(node.section.id); }}
          onDragLeave={e => { e.stopPropagation(); setDragOverId(null); }}
          onDrop={e => { e.preventDefault(); e.stopPropagation(); handleDrop(node.section.id); }}
          style={{ opacity: dragId === node.section.id ? 0.4 : 1 }}
        >
          <div
            className="tree-item"
            style={{
              paddingLeft: `${depth * 24 + 12}px`,
              borderLeft: dragOverId === node.section.id ? '2px solid var(--sunset-coral)' : '2px solid transparent',
              transition: 'border-color 0.1s',
            }}
            onClick={() => onSelect(node.section.id)}
          >
            <span style={{ cursor: 'grab', padding: '0 6px', opacity: 0.3, fontSize: '1rem', userSelect: 'none' }}
              onMouseDown={e => e.stopPropagation()}>
              ⠿
            </span>
            <span style={{ opacity: 0.4, fontSize: '0.8rem', width: 16 }}>
              {(node.children?.length ?? 0) > 0 ? '▾' : '·'}
            </span>
            <span style={{ flex: 1 }}>
              <strong>{node.section.title || node.section.slug}</strong>
              <span className="text-muted text-sm" style={{ marginLeft: 8 }}>/{node.section.slug}</span>
            </span>
            <span className={`badge ${kindBadge[node.section.kind] || ''}`}>
              {kindLabel[node.section.kind] || '?'}
            </span>
            {!node.section.enabled && <span className="badge" style={{ background: '#eee', color: '#999' }}>Draft</span>}
          </div>
          {node.children && node.children.length > 0 && (
            <SectionTree nodes={node.children} onSelect={onSelect} onReorder={onReorder} depth={depth + 1} />
          )}
        </div>
      ))}
    </div>
  );
}

function flattenTree(nodes: TreeNode[], depth = 0): (Section & { _depth?: number })[] {
  const result: (Section & { _depth?: number })[] = [];
  for (const node of nodes) {
    result.push({ ...node.section, _depth: depth });
    if (node.children) {
      result.push(...flattenTree(node.children, depth + 1));
    }
  }
  return result;
}
