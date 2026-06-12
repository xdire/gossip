import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminApi } from '../hooks/api';
import { TreeNode, SectionKind } from '../types/models';

const kindLabel: Record<number, string> = {
  [SectionKind.PAGE]: 'Page',
  [SectionKind.MENU]: 'Menu',
  [SectionKind.ARTICLE]: 'Article',
  [SectionKind.WIDGET]: 'Widget',
  [SectionKind.FORM]: 'Form',
};

const kindBadge: Record<number, string> = {
  [SectionKind.PAGE]: 'badge-page',
  [SectionKind.MENU]: 'badge-menu',
  [SectionKind.ARTICLE]: 'badge-article',
  [SectionKind.WIDGET]: 'badge-widget',
  [SectionKind.FORM]: 'badge-form',
};

export default function AdminDashboard() {
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    adminApi.getTree().then(data => {
      setTree(data.roots || []);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const countNodes = (nodes: TreeNode[]): number => {
    return nodes.reduce((sum, n) => sum + 1 + countNodes(n.children || []), 0);
  };

  return (
    <div>
      <div className="admin-header">
        <h1>Dashboard</h1>
        <button className="btn btn-primary" onClick={() => navigate('/admin/sections')}>
          + New Section
        </button>
      </div>

      <div className="row">
        <div className="col-4">
          <div className="card gradient-card">
            <div className="text-muted text-sm">Total Sections</div>
            <div style={{ fontSize: '2rem', fontWeight: 700, fontFamily: 'var(--font-display)', color: 'var(--dusk-plum)' }}>
              {loading ? '...' : countNodes(tree)}
            </div>
          </div>
        </div>
        <div className="col-4">
          <div className="card gradient-card">
            <div className="text-muted text-sm">Root Sections</div>
            <div style={{ fontSize: '2rem', fontWeight: 700, fontFamily: 'var(--font-display)', color: 'var(--sunset-coral)' }}>
              {loading ? '...' : tree.length}
            </div>
          </div>
        </div>
        <div className="col-4">
          <div className="card" style={{ background: 'linear-gradient(135deg, var(--dusk-lavender) 0%, var(--dusk-violet) 100%)', color: 'white' }}>
            <div style={{ opacity: 0.8, fontSize: '0.85rem' }}>Quick Actions</div>
            <div className="mt-sm flex gap-sm" style={{ flexWrap: 'wrap' }}>
              <a href={adminApi.exportUrl()} className="btn btn-sm" style={{ background: 'rgba(255,255,255,0.2)', color: 'white' }}>
                Export Backup
              </a>
            </div>
          </div>
        </div>
      </div>

      <div className="card mt-lg">
        <h3 style={{ marginBottom: 'var(--space-md)', color: 'var(--dusk-plum)' }}>Site Tree</h3>
        {loading ? (
          <p className="text-muted">Loading...</p>
        ) : tree.length === 0 ? (
          <div className="text-center" style={{ padding: 'var(--space-xl)' }}>
            <p className="text-muted mb-md">No sections yet. Create your first page to get started.</p>
            <button className="btn btn-primary" onClick={() => navigate('/admin/sections')}>
              Create First Section
            </button>
          </div>
        ) : (
          <TreeView nodes={tree} onSelect={id => navigate(`/admin/sections/${id}`)} />
        )}
      </div>
    </div>
  );
}

function TreeView({ nodes, onSelect, depth = 0 }: { nodes: TreeNode[]; onSelect: (id: string) => void; depth?: number }) {
  return (
    <div>
      {nodes.map(node => (
        <div key={node.section.id}>
          <div
            className="tree-item"
            style={{ paddingLeft: `${depth * 20 + 12}px` }}
            onClick={() => onSelect(node.section.id)}
          >
            <span style={{ opacity: 0.4, fontSize: '0.75rem' }}>
              {(node.children?.length ?? 0) > 0 ? '▾' : '·'}
            </span>
            <span style={{ flex: 1, fontWeight: depth === 0 ? 500 : 400 }}>
              {node.section.title || node.section.slug}
            </span>
            <span className={`badge ${kindBadge[node.section.kind] || 'badge-page'}`}>
              {kindLabel[node.section.kind] || 'Unknown'}
            </span>
            {!node.section.enabled && (
              <span className="badge" style={{ background: '#eee', color: '#999' }}>Draft</span>
            )}
          </div>
          {node.children && node.children.length > 0 && (
            <TreeView nodes={node.children} onSelect={onSelect} depth={depth + 1} />
          )}
        </div>
      ))}
    </div>
  );
}
