import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { adminApi, siteApi } from '../hooks/api';
import { Section, SectionObject, SectionKind, ObjectType, MenuPlacement } from '../types/models';
import SectionPickerModal from './SectionPickerModal';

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

const blockTypeDefaults: Record<string, string> = {
  heading:    '<h2>Heading</h2>',
  subheading: '<h3>Subheading</h3>',
  quote:      '<blockquote>Quote text here...</blockquote>',
  code:       '<pre><code>// code here</code></pre>',
  text:       '<p>New content</p>',
};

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
  const [blockType, setBlockType] = useState('text');
  const [childTitle, setChildTitle] = useState('');
  const [childKind, setChildKind] = useState<SectionKind>(SectionKind.ARTICLE);
  const [useRawEditor, setUseRawEditor] = useState(false);
  const [showRefPicker, setShowRefPicker] = useState(false);
  const [dragObjId, setDragObjId] = useState<string | null>(null);
  const [dragObjOverId, setDragObjOverId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const quillRef = useRef<ReactQuill>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const sec = await adminApi.getSection(id);
      setSection(sec);
      const { objects: objs } = await adminApi.listObjects(id);
      setObjects((objs || []).sort((a, b) => a.sort_order - b.sort_order));
    } catch { }
    setLoading(false);
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const handleSave = async () => {
    if (!section) return;
    setSaving(true);
    try { await adminApi.updateSection(section.id, section); }
    catch (e: any) { alert(e.message); }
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
    try { await adminApi.uploadFile(id, file); load(); }
    catch { alert('Upload failed'); }
    e.target.value = '';
  };

  const handleCreateTextBlock = async () => {
    if (!id || !textBlockName) return;
    const content = blockTypeDefaults[blockType] || '<p>New content</p>';
    const attrs: Record<string, string> = isArticle ? { 'block-type': blockType } : {};
    await adminApi.createTextBlock(id, textBlockName, content, attrs);
    setTextBlockName('');
    load();
  };

  const handleCreateChildSection = async () => {
    if (!id || !childTitle.trim()) return;
    const title = childTitle.trim();
    const isGroup = childKind === SectionKind.WIDGET;
    const slug = isGroup
      ? '' // backend auto-generates slug for KindWidget
      : title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    try {
      await adminApi.createSection({
        title, slug, kind: childKind, parent_id: id, enabled: !isGroup, attributes: {},
      });
      setChildTitle('');
      load();
    } catch (e: any) { alert(e.message || 'Failed to create'); }
  };

  const handleAddRef = async (refSection: Section, _path: string) => {
    if (!id) return;
    setShowRefPicker(false);
    try {
      await adminApi.createSectionRef(id, refSection.id, refSection.title || refSection.slug);
      load();
    } catch (e: any) { alert(e.message || 'Failed to add reference'); }
  };

  const handleDeleteObject = async (obj: SectionObject) => {
    const msg = obj.type === ObjectType.SECTION_REF
      ? 'Unlink this section reference? The referenced section itself will NOT be deleted.'
      : 'Delete this object?';
    if (!window.confirm(msg)) return;
    await adminApi.deleteObject(obj.id);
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

  const handleObjDrop = async (targetId: string) => {
    if (!dragObjId || dragObjId === targetId || !id) {
      setDragObjId(null); setDragObjOverId(null); return;
    }
    const ids = objects.map(o => o.id);
    const fromIdx = ids.indexOf(dragObjId);
    const toIdx   = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const newIds = [...ids];
    newIds.splice(fromIdx, 1);
    newIds.splice(toIdx, 0, dragObjId);
    const reordered = newIds.map(oid => objects.find(o => o.id === oid)!).filter(Boolean);
    setObjects(reordered);
    setDragObjId(null); setDragObjOverId(null);
    try { await adminApi.reorderObjects(id, newIds); }
    catch { load(); }
  };

  const handleAddAttribute = () => {
    if (!section || !newAttrKey) return;
    setSection({ ...section, attributes: { ...section.attributes, [newAttrKey]: newAttrVal } });
    setNewAttrKey(''); setNewAttrVal(''); setShowAddAttr(false);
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
  const isMenu    = section.kind === SectionKind.MENU;
  const isArticle = section.kind === SectionKind.ARTICLE;
  const isPage    = section.kind === SectionKind.PAGE;
  const isWidget  = section.kind === SectionKind.WIDGET;
  const canAddChildren = isPage || isArticle || isWidget;

  const quickAttrs: { k: string; v: string; label?: string }[] = isPage || isWidget
    ? [
        { k: 'layout', v: 'grid',       label: 'Grid' },
        { k: 'layout', v: 'jumbotron',  label: 'Jumbotron' },
        { k: 'layout', v: 'horizontal', label: 'Horizontal' },
        { k: 'layout', v: 'list',       label: 'List' },
        { k: 'layout', v: 'row',        label: 'Row' },
        { k: 'col-size', v: '3',  label: 'Width ¼' },
        { k: 'col-size', v: '4',  label: 'Width ⅓' },
        { k: 'col-size', v: '6',  label: 'Width ½' },
        { k: 'col-size', v: '12', label: 'Width full' },
        { k: 'bg-style', v: 'gradient-sunset', label: 'Sunset bg' },
        { k: 'bg-style', v: 'gradient-dusk',   label: 'Dusk bg' },
      ]
    : isArticle
    ? [
        { k: 'max-width', v: '760px' },
        { k: 'max-width', v: '900px' },
        { k: 'bg-style', v: 'gradient-sunset', label: 'Sunset bg' },
      ]
    : [
        { k: 'col-size', v: '6' }, { k: 'col-size', v: '4' }, { k: 'col-size', v: '12' },
        { k: 'layout', v: 'grid' }, { k: 'layout', v: 'list' },
        { k: 'bg-style', v: 'gradient-sunset' }, { k: 'bg-style', v: 'gradient-dusk' },
      ];

  return (
    <div>
      {showRefPicker && (
        <SectionPickerModal
          title="Select section to reference"
          onSelect={handleAddRef}
          onClose={() => setShowRefPicker(false)}
        />
      )}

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

      {editingContent && (
        <div className="card card-elevated mb-lg" style={{ borderLeft: '3px solid var(--sunset-coral)' }}>
          <div className="flex justify-between items-center mb-md">
            <h3 style={{ color: 'var(--dusk-plum)' }}>Edit: {editingContent.obj.name}</h3>
            <div className="flex gap-sm">
              <button
                className={`btn btn-sm ${useRawEditor ? 'btn-secondary' : 'btn-ghost'}`}
                onClick={() => setUseRawEditor(!useRawEditor)}>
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
                    <div key={img.id} className="image-panel-item"
                      title={`Insert: ${img.name}`}
                      onClick={() => insertImageIntoEditor(siteApi.objectUrl(img.object_key), img.name)}>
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

          {isMenu ? (
            <MenuItemsPanel sectionId={section.id} objects={objects} onReload={load} />
          ) : (
            <div className="card">
              <div className="flex justify-between items-center mb-md">
                <h3 style={{ color: 'var(--dusk-plum)' }}>Content ({objects.length})</h3>
                <button className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
                  ↑ Upload {isArticle ? 'Image' : 'File'}
                </button>
                <input ref={fileRef} type="file" hidden
                  accept={isArticle ? 'image/*' : undefined}
                  onChange={handleFileUpload} />
              </div>

              {isArticle && (
                <div className="flex items-center gap-sm mb-md" style={{ flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--earth)', flexShrink: 0 }}>Block type:</span>
                  {['text', 'heading', 'subheading', 'quote', 'code'].map(bt => (
                    <button key={bt}
                      className={`btn btn-sm ${blockType === bt ? 'btn-primary' : 'btn-ghost'}`}
                      style={{ fontSize: '0.75rem', padding: '3px 10px', textTransform: 'capitalize' }}
                      onClick={() => setBlockType(bt)}>
                      {bt}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex gap-sm mb-sm">
                <input className="form-input" style={{ flex: 1 }}
                  placeholder={isArticle ? `New ${blockType} block...` : 'New text block name...'}
                  value={textBlockName}
                  onChange={e => setTextBlockName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleCreateTextBlock()} />
                <button className="btn btn-secondary btn-sm" onClick={handleCreateTextBlock}
                  disabled={!textBlockName.trim()}>
                  {isArticle ? `+ ${blockType.charAt(0).toUpperCase() + blockType.slice(1)}` : '+ Text Block'}
                </button>
              </div>

              {canAddChildren && (
                <div className="flex gap-sm mb-sm" style={{ flexWrap: 'wrap' }}>
                  <input className="form-input" style={{ flex: 1, minWidth: 120 }}
                    placeholder="Child section title..."
                    value={childTitle}
                    onChange={e => setChildTitle(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleCreateChildSection()} />
                  <select className="form-input" style={{ width: 130 }}
                    value={childKind}
                    onChange={e => setChildKind(Number(e.target.value) as SectionKind)}>
                    <option value={SectionKind.WIDGET}>Group (inline)</option>
                    <option value={SectionKind.ARTICLE}>Article</option>
                    <option value={SectionKind.PAGE}>Sub-page</option>
                  </select>
                  <button className="btn btn-secondary btn-sm" onClick={handleCreateChildSection}
                    disabled={!childTitle.trim()}>+ Add</button>
                </div>
              )}

              <div className="mb-md">
                <button className="btn btn-ghost btn-sm"
                  style={{ border: '1.5px dashed var(--stone)', width: '100%', justifyContent: 'center', color: 'var(--dusk-violet)' }}
                  onClick={() => setShowRefPicker(true)}>
                  + Link existing section
                </button>
              </div>

              {objects.length === 0 ? (
                <p className="text-muted text-center" style={{ padding: 'var(--space-lg)' }}>
                  No content yet. Add text blocks, upload files, or create child sections.
                </p>
              ) : (
                objects.map(obj => (
                  <div
                    key={obj.id}
                    draggable
                    onDragStart={e => { e.stopPropagation(); setDragObjId(obj.id); e.dataTransfer.effectAllowed = 'move'; }}
                    onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDragObjOverId(obj.id); }}
                    onDragLeave={e => { e.stopPropagation(); setDragObjOverId(null); }}
                    onDrop={e => { e.preventDefault(); e.stopPropagation(); handleObjDrop(obj.id); }}
                    style={{
                      opacity: dragObjId === obj.id ? 0.4 : 1,
                      borderLeft: dragObjOverId === obj.id ? '2px solid var(--sunset-coral)' : '2px solid transparent',
                      transition: 'border-color 0.1s',
                    }}
                  >
                    <ObjectRow
                      obj={obj}
                      isArticle={isArticle}
                      onEdit={() => handleEditContent(obj)}
                      onToggle={() => handleToggleObject(obj)}
                      onDelete={() => handleDeleteObject(obj)}
                      onNavigate={sectionId => navigate(`/admin/sections/${sectionId}`)}
                    />
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <div className="col-4">
          <div className="card">
            <div className="flex justify-between items-center mb-md">
              <h3 style={{ color: 'var(--dusk-plum)', fontSize: '1rem' }}>Display Attributes</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowAddAttr(true)}>+</button>
            </div>
            <p className="text-muted text-sm mb-md">
              <strong>layout</strong> — how children/objects display inside this section.<br />
              <strong>col-size</strong> — this section's width in its parent's grid.
            </p>

            {Object.entries(section.attributes || {}).map(([key, val]) => (
              <div key={key} className="flex items-center gap-sm mb-sm" style={{ fontSize: '0.85rem' }}>
                <code style={{ background: 'var(--sand)', padding: '2px 6px', borderRadius: 4, flexShrink: 0 }}>{key}</code>
                <input className="form-input" style={{ padding: '4px 8px', fontSize: '0.85rem', flex: 1 }}
                  value={val}
                  onChange={e => setSection({ ...section, attributes: { ...section.attributes, [key]: e.target.value } })} />
                <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)', padding: '2px 6px', flexShrink: 0 }}
                  onClick={() => handleRemoveAttribute(key)}>×</button>
              </div>
            ))}

            {showAddAttr && (
              <div className="mt-md" style={{ borderTop: '1px solid var(--sand)', paddingTop: 'var(--space-md)' }}>
                <div className="form-group">
                  <input className="form-input" placeholder="Key (e.g. layout)" value={newAttrKey}
                    onChange={e => setNewAttrKey(e.target.value)} />
                </div>
                <div className="form-group">
                  <input className="form-input" placeholder="Value (e.g. grid)" value={newAttrVal}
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

          {!isMenu && quickAttrs.length > 0 && (
            <div className="card mt-md">
              <h4 style={{ fontSize: '0.85rem', color: 'var(--earth)', marginBottom: 'var(--space-sm)' }}>
                Quick Attributes
              </h4>
              <div className="flex gap-sm" style={{ flexWrap: 'wrap' }}>
                {quickAttrs.map((attr, i) => (
                  <button key={i} className="btn btn-ghost btn-sm"
                    style={{ fontSize: '0.75rem', padding: '3px 8px' }}
                    onClick={() => setSection({ ...section, attributes: { ...section.attributes, [attr.k]: attr.v } })}>
                    {attr.label || `${attr.k}=${attr.v}`}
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

// ─── Object Row ───────────────────────────────────────────────────────

function ObjectRow({ obj, isArticle, onEdit, onToggle, onDelete, onNavigate }: {
  obj: SectionObject;
  isArticle: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onNavigate: (sectionId: string) => void;
}) {
  const isSectionRef = obj.type === ObjectType.SECTION_REF;
  const isLink       = obj.type === ObjectType.LINK;

  return (
    <div className="object-item">
      <span style={{ cursor: 'grab', padding: '0 6px', opacity: 0.3, fontSize: '1rem', userSelect: 'none', flexShrink: 0 }}>⠿</span>
      {obj.type === ObjectType.IMAGE ? (
        <img className="object-thumb" src={siteApi.objectUrl(obj.object_key)} alt={obj.name} />
      ) : (
        <div className="object-thumb" style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.65rem', color: 'var(--earth)',
          background: isSectionRef ? '#e8f4fd' : isLink ? '#fef3e2' : undefined,
        }}>
          {isSectionRef ? '§' : isLink ? '↗' : obj.type === ObjectType.TEXT_BLOCK ? 'TXT' : obj.type === ObjectType.HTML ? 'HTML' : 'FILE'}
        </div>
      )}
      <div className="object-info">
        <div className="name">
          {isArticle && obj.attributes?.['block-type'] && (
            <span className={`block-badge block-badge-${obj.attributes['block-type']}`}>
              {obj.attributes['block-type']}
            </span>
          )}
          {isSectionRef && <span className="block-badge" style={{ background: '#e8f4fd', color: '#2980b9' }}>ref</span>}
          {isLink && <span className="block-badge" style={{ background: '#fef3e2', color: '#e67e22' }}>link</span>}
          {obj.name}
        </div>
        <div className="meta">
          {isSectionRef
            ? `→ id: ${obj.object_key.slice(0, 16)}…`
            : isLink
            ? obj.object_key
            : `${obj.content_type} · ${(obj.size_bytes / 1024).toFixed(1)}KB`}
          {!obj.enabled && ' · Disabled'}
        </div>
      </div>
      <div className="flex gap-sm">
        {isSectionRef && (
          <button className="btn btn-ghost btn-sm"
            onClick={() => onNavigate(obj.object_key)}>
            Open →
          </button>
        )}
        {(obj.type === ObjectType.TEXT_BLOCK || obj.type === ObjectType.HTML) && (
          <button className="btn btn-ghost btn-sm" onClick={onEdit}>Edit</button>
        )}
        {!isSectionRef && (
          <button className="btn btn-ghost btn-sm" onClick={onToggle}>
            {obj.enabled ? 'Hide' : 'Show'}
          </button>
        )}
        <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={onDelete}>
          {isSectionRef ? 'Unlink' : '×'}
        </button>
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
  const [newIcon, setNewIcon] = useState('');
  const [adding, setAdding] = useState(false);
  const [showPicker, setShowPicker] = useState(false);

  const handleAdd = async () => {
    if (!newName.trim() || !newHref.trim()) return;
    setAdding(true);
    try {
      const attrs: Record<string, string> = {};
      if (newDesc.trim()) attrs.description = newDesc.trim();
      if (newIcon.trim()) attrs.icon = newIcon.trim();
      await adminApi.createLinkObject(sectionId, newName.trim(), newHref.trim(), attrs);
      setNewName(''); setNewHref('/'); setNewDesc(''); setNewIcon('');
      onReload();
    } catch { alert('Failed to add menu item'); }
    setAdding(false);
  };

  const handleDelete = async (objId: string) => {
    if (!window.confirm('Remove this menu item?')) return;
    await adminApi.deleteObject(objId);
    onReload();
  };

  const handlePickSection = (sec: Section, path: string) => {
    setNewHref(path);
    if (!newName.trim()) setNewName(sec.title || sec.slug);
    setShowPicker(false);
  };

  return (
    <div className="card">
      {showPicker && (
        <SectionPickerModal
          title="Browse Site — Pick a Link Target"
          onSelect={handlePickSection}
          onClose={() => setShowPicker(false)}
        />
      )}

      <h3 style={{ color: 'var(--dusk-plum)', marginBottom: 'var(--space-sm)' }}>Menu Items</h3>
      <p className="text-muted text-sm mb-md">
        Add navigation links. Use site paths like <code>/skills</code> or full URLs. Click 🗂 to browse the site tree.
      </p>

      <div className="card mb-md" style={{ background: 'var(--sand)' }}>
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
              <div className="flex gap-sm">
                <input className="form-input" style={{ flex: 1 }} placeholder="/skills" value={newHref}
                  onChange={e => setNewHref(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAdd()} />
                <button className="btn btn-ghost btn-sm" title="Browse site structure"
                  onClick={() => setShowPicker(true)}
                  style={{ flexShrink: 0, fontSize: '1rem', padding: '0 10px' }}>
                  🗂
                </button>
              </div>
            </div>
          </div>
          <div className="col-4">
            <div className="form-group">
              <label>Icon (emoji)</label>
              <input className="form-input" placeholder="🔗" value={newIcon}
                onChange={e => setNewIcon(e.target.value)} maxLength={8}
                onKeyDown={e => e.key === 'Enter' && handleAdd()} />
            </div>
          </div>
        </div>
        <div className="form-group">
          <label>Description (optional)</label>
          <input className="form-input" placeholder="Short description" value={newDesc}
            onChange={e => setNewDesc(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleAdd()} />
        </div>
        <button className="btn btn-primary btn-sm" onClick={handleAdd}
          disabled={adding || !newName.trim() || !newHref.trim()}>
          {adding ? 'Adding...' : '+ Add Link'}
        </button>
      </div>

      {linkItems.length === 0 ? (
        <p className="text-muted text-center" style={{ padding: 'var(--space-lg)' }}>No links yet.</p>
      ) : (
        linkItems.map(item => (
          <div key={item.id} className="object-item">
            <div style={{
              width: 36, height: 36, borderRadius: 'var(--radius-sm)',
              background: 'var(--sunset-peach)', display: 'flex', alignItems: 'center',
              justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0,
            }}>
              {item.attributes?.icon || '🔗'}
            </div>
            <div className="object-info">
              <div className="name">{item.name}</div>
              <div className="meta">
                <code style={{ fontSize: '0.8rem' }}>{item.object_key}</code>
                {item.attributes?.description && <span style={{ marginLeft: 8 }}>{item.attributes.description}</span>}
              </div>
            </div>
            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}
              onClick={() => handleDelete(item.id)}>×</button>
          </div>
        ))
      )}
    </div>
  );
}
