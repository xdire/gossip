import React, { useEffect, useState } from 'react';
import { adminApi } from '../hooks/api';
import { TreeNode, Section, SectionKind } from '../types/models';

const kindLabel: Record<number, string> = {
  1: 'Page', 2: 'Menu', 3: 'Article', 4: 'Widget', 5: 'Form',
};

interface Props {
  title?: string;
  filterKind?: SectionKind;
  onSelect: (section: Section, path: string) => void;
  onClose: () => void;
}

export default function SectionPickerModal({ title, filterKind, onSelect, onClose }: Props) {
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    adminApi.getTree()
      .then(d => { setTree(d.roots || []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title || 'Browse Site Structure'}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {loading ? (
            <p className="text-muted text-center" style={{ padding: 'var(--space-lg)' }}>Loading...</p>
          ) : tree.length === 0 ? (
            <p className="text-muted text-center" style={{ padding: 'var(--space-lg)' }}>No sections found.</p>
          ) : (
            <PickerNodes
              nodes={tree}
              filterKind={filterKind}
              onSelect={onSelect}
              path=""
              depth={0}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function PickerNodes({
  nodes, filterKind, onSelect, path, depth,
}: {
  nodes: TreeNode[];
  filterKind?: SectionKind;
  onSelect: (section: Section, path: string) => void;
  path: string;
  depth: number;
}) {
  return (
    <>
      {nodes.map(node => {
        const nodePath = path ? `${path}/${node.section.slug}` : node.section.slug;
        const selectable = !filterKind || node.section.kind === filterKind;
        const kLabel = kindLabel[node.section.kind] || 'page';
        return (
          <div key={node.section.id}>
            <div
              className={`picker-item ${selectable ? 'picker-selectable' : 'picker-dim'}`}
              style={{ paddingLeft: depth * 16 + 8 }}
              onClick={() => selectable && onSelect(node.section, `/${nodePath}`)}
            >
              <span
                className={`badge badge-${kLabel.toLowerCase()}`}
                style={{ fontSize: '0.66rem', flexShrink: 0 }}
              >
                {kLabel}
              </span>
              <span style={{ fontWeight: 500, flex: 1 }}>
                {node.section.title || node.section.slug}
              </span>
              <span className="text-muted" style={{ fontSize: '0.78rem' }}>
                /{nodePath}
              </span>
              {!node.section.enabled && (
                <span className="text-muted" style={{ fontSize: '0.7rem', marginLeft: 4 }}>
                  draft
                </span>
              )}
            </div>
            {node.children && node.children.length > 0 && (
              <PickerNodes
                nodes={node.children}
                filterKind={filterKind}
                onSelect={onSelect}
                path={nodePath}
                depth={depth + 1}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
