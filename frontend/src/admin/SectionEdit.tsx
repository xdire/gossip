import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { adminApi, siteApi } from '../hooks/api';
import { Section, SectionObject, SectionKind, ObjectType, MenuPlacement } from '../types/models';

const kindLabel: Record<number, string> = {
  1: 'Page', 2: 'Menu', 3: 'Article', 4: 'Widget', 5: 'Form',
};

const quillModules = {
  toolbar: [
    [{ header: [1, 2, 3, 4, false] }],
    ['bold', 'italic', 'underline', 'strike'],
    [{ color: [] }, { background: [] }],
    [{ list: 'ordered' }, { list: 'bullet' }],
    [{ indent: '-1' }, { indent: '+1' }],
    [{ align: [] }],
    ['blockquote', 'code-block'],
    ['link', 'image', 'video'],
    ['clean'],
  ],
  clipboard: { matchVisual: false },
};

const quillFormats = [
  'header', 'bold', 'italic', 'underline', 'strike',
  'color', 'background', 'list', 'bullet', 'indent', 'align',
  'blockquote', 'code-block', 'link', 'image', 'video',
];

export default function AdminSectionEdit() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [section, setSection] = useState<Section | null>(null);
  const [objects, setObjects] = useState<SectionObject[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingContent, setEditingContent] = useState<{ obj: SectionObject; content: string } | null>(null);
  const [showAddAttr, setShowAddAttr] = useState(false);
  const [newAttrKey, setNewAttrKey] = useState('');
  const [newAttrVal, setNewAttrVal] = useState('');
  const [textBlockName, setTextBlockName] = useState('');
  const [useRawEditor, setUseRawEditor] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const quillRef = useRef<ReactQuill>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const sec = await adminApi.getSection(id);
      setSection(sec);
      const { objects: objs } = await adminApi.listObjects(id);
      setObjects(objs || []);
    } catch { }
    setLoading(false);
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const handleSave = async () => {
    if (!section) return;
    setSaving(true);
    try {
      await adminApi.updateSection(section.id, section);
    } catch (e: any) {
      alert(e.message);
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!section || !window.confirm('Delete this section and all children?')) return;
    await adminApi.deleteSection(section.id);
    navigate('/admin/sections');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !id) return;
    try {
      await adminApi.uploadFile(id, file);
      load();
    } catch { alert('Upload failed'); }
    e.target.value = '';
  };

  const handleCreateTextBlock = async () => {
    if (!id || !textBlockName) return;
    await adminApi.createTextBlock(id, textBlockName, '<p>New content</p>');
    setTextBlockName('');
    load();
  };

  const handleDeleteObject = async (objId: string) => {
    if (!window.confirm('Delete this object?')) return;
    await adminApi.deleteObject(objId);
    load();
  };

  const handleToggleObject = async (obj: SectionObject) => {
    await adminApi.updateObject(obj.id, { ...obj, enabled: !obj.enabled });
    load();
  };

  const handleEditContent = async (obj: SectionObject) => {
    const data = await adminApi.getObjectContent(obj.id);
    setEditingContent({ obj: data.object, content: data.content });
    setUseRawEditor(false);
  };

  const handleSaveContent = async () => {
    if (!editingContent) return;
    await adminApi.updateObjectContent(editingContent.obj.id, editingContent.content);
    setEditingContent(null);
    load();
  };

  const insertImageIntoEditor = (imgUrl: string, altText: string) => {
    if (useRawEditor) {
      const tag = `<img src="${imgUrl}" alt="${altText}" />`;
      setEditingContent(prev => prev ? { ...prev, content: prev.content + '\n' + tag } : null);
    } else {
      const quill = quillRef.current?.getEditor();
      if (quill) {
        const range = quill.getSelection(true);
        quill.insertEmbed(range.index, 'image', imgUrl);
        quill.setSelection(range.index + 1, 0);
      }
    }
  };

  const handleAddAttribute = () => {
    if (!section || !newAttrKey) return;
    setSection({ ...section, attributes: { ...section.attributes, [newAttrKey]: newAttrVal } });
    setNewAttrKey('');
    setNewAttrVal('');
    setShowAddAttr(false);
  };

  const handleRemoveAttribute = (key: string) => {
    if (!section) return;
    const attrs = { ...section.attributes };
    delete attrs[key];
    setSection({ ...section, attributes: attrs });
  };

  if (loading) return <p className="text-muted">Loading...</p>;
  if (!section) return <p className="text-muted">Section not found.</p>;

  const imageObjects = objects.filter(o => o.type === ObjectType.IMAGE);
  const isMenu = section.kind === SectionKind.MENU;

  return (
    <div>
      <div className="admin-header">
        <div>
          <h1>{section.title || section.slug}</h1>
          <span className={`badge badge-${kindLabel[section.kind]?.toLowerCase() || 'page'}`} style={{ marginTop: 4 }}>
            {kindLabel[section.kind]}
          </span>
        </div>
        <div className="flex gap-sm">
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
          <button className="btn btn-danger btn-sm" onClick={handleDelete}>Delete</button>
        </div>
      </div>

      {/* Content Editor Overlay */}
      {editingContent && (
        <div className="card card-elevated mb-lg" style={{ borderLeft: '3px solid var(--sunset-coral)' }}>
          <div className="flex justify-between items-center mb-md">
            <h3 style={{ color: 'var(--dusk-plum)' }}>Edit: {editingContent.obj.name}</h3>
            <div className="flex gap-sm">
              <button
                className={`btn btn-sm ${useRawEditor ? 'btn-secondary' : 'btn-ghost'}`}
                onClick={() => setUseRawEditor(!useRawEditor)}
              >
                {useRawEditor ? '✎ Visual' : '⟨/⟩ HTML'}
              </button>
              <button className="btn btn-primary btn-sm" onClick={handleSaveContent}>Save Content</button>
              <button className="btn btn-secondary btn-sm" onClick={() => setEditingContent(null)}>Cancel</button>
            </div>
          </div>
          <div className="editor-area">
            <div className="editor-main">
              {useRawEditor ? (
                <textarea
                  className="form-input"
                  style={{ minHeight: 400, fontFamily: 'monospace', fontSize: '0.85rem' }}
                  value={editingContent.content}
                  onChange={e => setEditingContent({ ...editingContent, content: e.target.value })}
                />
              ) : (
                <div className="quill-wrapper">
                  <ReactQuill
                    ref={quillRef}
                    theme="snow"
                    value={editingContent.content}
                    onChange={content => setEditingContent({ ...editingContent, content })}
                    modules={quillModules}
                    formats={quillFormats}
                    style={{ minHeight: 350 }}
                    placeholder="Start writing..."
                  />
                </div>
              )}
            </div>
            {imageObjects.length > 0 && (
              <div className="editor-sidebar">
                <h4 style={{ fontSize: '0.85rem', color: 'var(--earth)', marginBottom: 'var(--space-sm)' }}>
                  Click to insert image
                </h4>
                <div className="image-panel">
                  {imageObjects.map(img => (
                    <div
                      key={img.id}
                      className="image-panel-item"
                      title={`Insert: ${img.name}`}
                      onClick={() => insertImageIntoEditor(siteApi.objectUrl(img.object_key), img.name)}
                    >
                      <img src={siteApi.objectUrl(img.object_key)} alt={img.name} loading="lazy" />
                      <div className="text-sm" style={{ padding: '4px 8px', color: 'var(--earth)' }}>{img.name}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="row">
        <div className="col-8">
          {/* Properties */}
          <div className="card mb-lg">
            <h3 style={{ marginBottom: 'var(--space-md)', color: 'var(--dusk-plum)' }}>Properties</h3>
            <div className="row">
              <div className="col-6">
                <div className="form-group">
                  <label>Title</label>
                  <input className="form-input" value={section.title}
                    onChange={e => setSection({ ...section, title: e.target.value })} />
                </div>
              </div>
              <div className="col-6">
                <div className="form-group">
                  <label>Slug</label>
                  <input className="form-input" value={section.slug}
                    onChange={e => setSection({ ...section, slug: e.target.value })} />
                </div>
              </div>
            </div>
            <div className="form-group">
              <label className="flex items-center gap-sm">
                <input type="checkbox" className="toggle" checked={section.enabled}
                  onChange={e => setSection({ ...section, enabled: e.target.checked })} />
                Enabled (visible on public site)
              </label>
            </div>
            {isMenu && (
              <div className="form-group">
                <label>Menu Placement</label>
                <select className="form-input" value={section.menu_placement || 0}
                  onChange={e => setSection({ ...section, menu_placement: Number(e.target.value) as MenuPlacement })}>
                  <option value={0}>None</option>
                  <option value={1}>Top Header</option>
                  <option value={2}>Left Column</option>
                  <option value={3}>Right Column</option>
                  <option value={4}>Footer</option>
                </select>
              </div>
            )}
          </div>

          {/* Menu: Link items panel */}
          {isMenu ? (
            <MenuItemsPanel sectionId={section.id} objects={objects} onReload={load} />
          ) : (
            /* Non-menu: Objects panel */
            <div className="card">
              <div className="flex justify-between items-center mb-md">
                <h3 style={{ color: 'var(--dusk-plum)' }}>Objects ({objects.length})</h3>
                <div className="flex gap-sm">
                  <button className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
                    ↑ Upload File
                  </button>
                  <input ref={fileRef} type="file" hidden onChange={handleFileUpload} />
                </div>
              </div>

              <div className="flex gap-sm mb-md">
                <input className="form-input" style={{ flex: 1 }} placeholder="New text block name..."
                  value={textBlockName} onChange={e => setTextBlockName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleCreateTextBlock()} />
                <button className="btn btn-secondary btn-sm" onClick={handleCreateTextBlock}>+ Text Block</button>
              </div>

              {objects.length === 0 ? (
                <p className="text-muted text-center" style={{ padding: 'var(--space-lg)' }}>
                  No objects. Upload files or create text blocks.
                </p>
              ) : (
                objects.map(obj => (
                  <div key={obj.id} className="object-item">
                    {obj.type === ObjectType.IMAGE ? (
                      <img className="object-thumb" src={siteApi.objectUrl(obj.object_key)} alt={obj.name} />
                    ) : (
                      <div className="object-thumb" style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: '0.7rem', color: 'var(--earth)',
                      }}>
                        {obj.type === ObjectType.TEXT_BLOCK ? 'TXT' : obj.type === ObjectType.HTML ? 'HTML' : 'FILE'}
                      </div>
                    )}
                    <div className="object-info">
                      <div className="name">{obj.name}</div>
                      <div className="meta">
                        {obj.content_type} · {(obj.size_bytes / 1024).toFixed(1)}KB
                        {!obj.enabled && ' · Disabled'}
                      </div>
                    </div>
                    <div className="flex gap-sm">
                      {(obj.type === ObjectType.TEXT_BLOCK || obj.type === ObjectType.HTML) && (
                        <button className="btn btn-ghost btn-sm" onClick={() => handleEditContent(obj)}>Edit</button>
                      )}
                      <button className="btn btn-ghost btn-sm" onClick={() => handleToggleObject(obj)}>
                        {obj.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}
                        onClick={() => handleDeleteObject(obj.id)}>×</button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Attributes Sidebar */}
        <div className="col-4">
          <div className="card">
            <div className="flex justify-between items-center mb-md">
              <h3 style={{ color: 'var(--dusk-plum)', fontSize: '1rem' }}>Display Attributes</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowAddAttr(true)}>+</button>
            </div>
            <p className="text-muted text-sm mb-md">
              KV pairs controlling how this section renders.
            </p>

            {Object.entries(section.attributes || {}).map(([key, val]) => (
              <div key={key} className="flex items-center gap-sm mb-sm" style={{ fontSize: '0.85rem' }}>
                <code style={{ background: 'var(--sand)', padding: '2px 6px', borderRadius: 4 }}>{key}</code>
                <span style={{ flex: 1 }}>
                  <input className="form-input" style={{ padding: '4px 8px', fontSize: '0.85rem' }}
                    value={val}
                    onChange={e => setSection({
                      ...section,
                      attributes: { ...section.attributes, [key]: e.target.value },
                    })} />
                </span>
                <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)', padding: '2px 6px' }}
                  onClick={() => handleRemoveAttribute(key)}>×</button>
              </div>
            ))}

            {showAddAttr && (
              <div className="mt-md" style={{ borderTop: '1px solid var(--sand)', paddingTop: 'var(--space-md)' }}>
                <div className="form-group">
                  <input className="form-input" placeholder="Key (e.g. col-size)" value={newAttrKey}
                    onChange={e => setNewAttrKey(e.target.value)} />
                </div>
                <div className="form-group">
                  <input className="form-input" placeholder="Value (e.g. 6)" value={newAttrVal}
                    onChange={e => setNewAttrVal(e.target.value)} />
                </div>
                <div className="flex gap-sm">
                  <button className="btn btn-primary btn-sm" onClick={handleAddAttribute}>Add</button>
                  <button className="btn btn-secondary btn-sm" onClick={() => setShowAddAttr(false)}>Cancel</button>
                </div>
              </div>
            )}

            {Object.keys(section.attributes || {}).length === 0 && !showAddAttr && (
              <p className="text-muted text-sm text-center">No attributes set</p>
            )}
          </div>

          {!isMenu && (
            <div className="card mt-md">
              <h4 style={{ fontSize: '0.85rem', color: 'var(--earth)', marginBottom: 'var(--space-sm)' }}>Quick Attributes</h4>
              <div className="flex gap-sm" style={{ flexWrap: 'wrap' }}>
                {[
                  { k: 'col-size', v: '6' },
                  { k: 'col-size', v: '4' },
                  { k: 'col-size', v: '12' },
                  { k: 'layout', v: 'grid' },
                  { k: 'layout', v: 'list' },
                  { k: 'bg-style', v: 'gradient-sunset' },
                  { k: 'bg-style', v: 'gradient-dusk' },
                  { k: 'max-width', v: '800px' },
                ].map((attr, i) => (
                  <button key={i} className="btn btn-ghost btn-sm"
                    style={{ fontSize: '0.75rem', padding: '3px 8px' }}
                    onClick={() => setSection({
                      ...section,
                      attributes: { ...section.attributes, [attr.k]: attr.v },
                    })}>
                    {attr.k}={attr.v}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Menu Items Panel ─────────────────────────────────────────────────

function MenuItemsPanel({ sectionId, objects, onReload }: {
  sectionId: string;
  objects: SectionObject[];
  onReload: () => void;
}) {
  const linkItems = objects.filter(o => o.type === ObjectType.LINK).sort((a, b) => a.sort_order - b.sort_order);
  const [newName, setNewName] = useState('');
  const [newHref, setNewHref] = useState('/');
  const [newDesc, setNewDesc] = useState('');
  const [adding, setAdding] = useState(false);

  const handleAdd = async () => {
    if (!newName.trim() || !newHref.trim()) return;
    setAdding(true);
    try {
      const attrs: Record<string, string> = {};
      if (newDesc.trim()) attrs.description = newDesc.trim();
      await adminApi.createLinkObject(sectionId, newName.trim(), newHref.trim(), attrs);
      setNewName('');
      setNewHref('/');
      setNewDesc('');
      onReload();
    } catch { alert('Failed to add menu item'); }
    setAdding(false);
  };

  const handleDelete = async (objId: string) => {
    if (!window.confirm('Remove this menu item?')) return;
    await adminApi.deleteObject(objId);
    onReload();
  };

  return (
    <div className="card">
      <h3 style={{ color: 'var(--dusk-plum)', marginBottom: 'var(--space-sm)' }}>Menu Items</h3>
      <p className="text-muted text-sm mb-md">
        Add navigation links. Use site paths like <code>/skills</code> or full URLs like <code>https://example.com</code>.
      </p>

      {/* Add form */}
      <div className="card" style={{ background: 'var(--sand)', marginBottom: 'var(--space-md)' }}>
        <div className="row">
          <div className="col-4">
            <div className="form-group">
              <label>Label</label>
              <input className="form-input" placeholder="Skills" value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAdd()} />
            </div>
          </div>
          <div className="col-4">
            <div className="form-group">
              <label>URL / Path</label>
              <input className="form-input" placeholder="/skills or https://..." value={newHref}
                onChange={e => setNewHref(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAdd()} />
            </div>
          </div>
          <div className="col-4">
            <div className="form-group">
              <label>Description (optional)</label>
              <input className="form-input" placeholder="Short description" value={newDesc}
                onChange={e => setNewDesc(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAdd()} />
            </div>
          </div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={handleAdd} disabled={adding || !newName || !newHref}>
          {adding ? 'Adding...' : '+ Add Link'}
        </button>
      </div>

      {/* Existing items */}
      {linkItems.length === 0 ? (
        <p className="text-muted text-center" style={{ padding: 'var(--space-lg)' }}>
          No links yet. Add one above.
        </p>
      ) : (
        linkItems.map((item, i) => (
          <div key={item.id} className="object-item">
            <div style={{
              width: 32, height: 32, borderRadius: 'var(--radius-sm)',
              background: 'var(--sunset-peach)', display: 'flex', alignItems: 'center',
              justifyContent: 'center', fontSize: '1rem', flexShrink: 0,
            }}>
              🔗
            </div>
            <div className="object-info">
              <div className="name">{item.name}</div>
              <div className="meta">
                <code style={{ fontSize: '0.8rem' }}>{item.object_key}</code>
                {item.attributes?.description && (
                  <span style={{ marginLeft: 8 }}>{item.attributes.description}</span>
                )}
              </div>
            </div>
            <div className="flex gap-sm">
              <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}
                onClick={() => handleDelete(item.id)}>×</button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
