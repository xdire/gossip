import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { siteApi } from '../hooks/api';
import {
  TreeNode, Section, SectionObject, SectionKind, WidgetSection,
  ObjectType, MenuPlacement,
} from '../types/models';

export default function SiteShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [section, setSection] = useState<Section | null>(null);
  const [fullPath, setFullPath] = useState<string>('');
  const [objects, setObjects] = useState<SectionObject[]>([]);
  const [children, setChildren] = useState<Section[]>([]);
  const [menus, setMenus] = useState<Section[]>([]);
  const [menuItems, setMenuItems] = useState<Record<string, SectionObject[]>>({});
  const [widgets, setWidgets] = useState<WidgetSection[]>([]);
  const [refSections, setRefSections] = useState<Record<string, Section>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    siteApi.getTree().then(data => setTree(data.roots || [])).catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const path = location.pathname === '/' ? '' : location.pathname.slice(1).replace(/\/$/, '');

    const applyData = (data: any) => {
      setSection(data.section);
      setFullPath(data.full_path || '');
      setObjects(data.objects || []);
      setChildren(data.children || []);
      setMenus(data.menus || []);
      setMenuItems(data.menu_items || {});
      setWidgets(data.widgets || []);
      setRefSections(data.referenced_sections || {});
      setLoading(false);
    };

    if (!path) {
      siteApi.getSection('home').then(applyData).catch(() => {
        setSection(null);
        setLoading(false);
      });
    } else {
      siteApi.getSection(path).then(applyData).catch(() => {
        setError('Page not found');
        setLoading(false);
      });
    }
  }, [location.pathname]);

  const topMenus    = menus.filter(m => m.menu_placement === MenuPlacement.TOP);
  const leftMenus   = menus.filter(m => m.menu_placement === MenuPlacement.LEFT);
  const rightMenus  = menus.filter(m => m.menu_placement === MenuPlacement.RIGHT);
  const footerMenus = menus.filter(m => m.menu_placement === MenuPlacement.FOOTER);

  // Top-level nav: root pages/articles from tree (no menus, no widgets)
  const navItems = tree.filter(n =>
    n.section.kind === SectionKind.PAGE || n.section.kind === SectionKind.ARTICLE
  );

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="site-header">
        <div className="container">
          <a href="/" className="site-logo" onClick={e => { e.preventDefault(); navigate('/'); }}>
            ✦ Gossip
          </a>
          <nav className="site-nav">
            {navItems.map(n => (
              <a key={n.section.id} href={`/${n.section.slug}`}
                onClick={e => { e.preventDefault(); navigate(`/${n.section.slug}`); }}>
                {n.section.title || n.section.slug}
              </a>
            ))}
            {topMenus.map(menu => (
              <TopMenu key={menu.id} menu={menu} items={menuItems[menu.id] || []} navigate={navigate} />
            ))}
          </nav>
        </div>
      </header>

      <div className="container" style={{ flex: 1, paddingTop: 'var(--space-xl)', paddingBottom: 'var(--space-xl)' }}>
        {loading ? (
          <div className="text-center" style={{ padding: 'var(--space-2xl)' }}>
            <p className="text-muted">Loading...</p>
          </div>
        ) : error ? (
          <div className="text-center" style={{ padding: 'var(--space-2xl)' }}>
            <h2 style={{ color: 'var(--dusk-plum)', marginBottom: 'var(--space-md)' }}>404</h2>
            <p className="text-muted">{error}</p>
          </div>
        ) : !section ? (
          <div className="site-hero gradient-hero" style={{ borderRadius: 'var(--radius-lg)', padding: 'var(--space-2xl)' }}>
            <h1>Welcome to Gossip</h1>
            <p>A lightweight blogging engine. Configure your homepage by creating a section with slug "home".</p>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 'var(--space-xl)' }}>
            {leftMenus.length > 0 && (
              <aside style={{ width: 220, flexShrink: 0 }}>
                {leftMenus.map(m => (
                  <SideMenu key={m.id} menu={m} items={menuItems[m.id] || []} navigate={navigate} />
                ))}
              </aside>
            )}

            <div style={{ flex: 1, minWidth: 0 }}>
              {section.kind === SectionKind.ARTICLE ? (
                <ArticleView
                  section={section}
                  objects={objects}
                  widgets={widgets}
                  refSections={refSections}
                  navigate={navigate}
                  basePath={fullPath}
                />
              ) : section.kind === SectionKind.FORM ? (
                <>
                  <h1 style={{ color: 'var(--dusk-plum)', marginBottom: 'var(--space-lg)' }}>{section.title}</h1>
                  <InquiryForm sectionId={section.id} />
                </>
              ) : (
                /* PAGE, WIDGET, other — accumulation layout */
                <PageView
                  section={section}
                  objects={objects}
                  children={children}
                  widgets={widgets}
                  refSections={refSections}
                  navigate={navigate}
                  basePath={fullPath}
                />
              )}
            </div>

            {rightMenus.length > 0 && (
              <aside style={{ width: 220, flexShrink: 0 }}>
                {rightMenus.map(m => (
                  <SideMenu key={m.id} menu={m} items={menuItems[m.id] || []} navigate={navigate} />
                ))}
              </aside>
            )}
          </div>
        )}
      </div>

      <footer style={{
        background: 'var(--dusk-deep)', color: 'var(--dusk-lavender)',
        padding: 'var(--space-xl) 0', textAlign: 'center', fontSize: '0.85rem',
      }}>
        <div className="container">
          {footerMenus.map(m => (
            <FooterMenu key={m.id} menu={m} items={menuItems[m.id] || []} navigate={navigate} />
          ))}
          <p style={{ opacity: 0.5, marginTop: 'var(--space-md)' }}>Powered by Gossip</p>
        </div>
      </footer>
    </div>
  );
}

// ─── Page View (accumulation element) ────────────────────────────────

function PageView({ section, objects, children, widgets, refSections, navigate, basePath }: {
  section: Section;
  objects: SectionObject[];
  children: Section[];
  widgets: WidgetSection[];
  refSections: Record<string, Section>;
  navigate: (p: string) => void;
  basePath: string;
}) {
  const layout = section.attributes?.['layout'] || 'grid';

  // Build widget lookup from pre-loaded widget sections
  const widgetMap: Record<string, WidgetSection> = {};
  for (const w of widgets) widgetMap[w.section.id] = w;

  // Children not already covered by a SECTION_REF in the objects list (backwards compat)
  const coveredIds = new Set(objects.filter(o => o.type === ObjectType.SECTION_REF).map(o => o.object_key));
  const uncoveredChildren = children.filter(c => !coveredIds.has(c.id));

  return (
    <div>
      <h1 style={{ color: 'var(--dusk-plum)', marginBottom: 'var(--space-lg)' }}>{section.title}</h1>

      {/* Render objects in order. Widget refs interrupt the grid flow; grid resumes after. */}
      <ContentFlow
        objects={objects}
        widgetMap={widgetMap}
        refSections={refSections}
        navigate={navigate}
        basePath={basePath}
        layout={layout}
      />

      {/* Backwards compat: children not yet in the objects list */}
      {uncoveredChildren.length > 0 && (
        <PageChildren
          children={uncoveredChildren}
          layout={layout}
          navigate={navigate}
          basePath={basePath}
        />
      )}
    </div>
  );
}

// ─── Content Flow (ordered objects with inline widget interruptions) ──

function ContentFlow({ objects, widgetMap, refSections, navigate, basePath, layout }: {
  objects: SectionObject[];
  widgetMap: Record<string, WidgetSection>;
  refSections: Record<string, Section>;
  navigate: (p: string) => void;
  basePath: string;
  layout: string;
}) {
  if (objects.length === 0) return null;

  // Split objects into segments: consecutive non-widget items form a "grid" segment;
  // widget refs each form a standalone "full" segment.
  type Segment = { type: 'grid'; items: SectionObject[] } | { type: 'full'; obj: SectionObject };
  const segments: Segment[] = [];
  let gridBuf: SectionObject[] = [];

  for (const obj of objects) {
    const isWidgetRef =
      obj.type === ObjectType.SECTION_REF &&
      refSections[obj.object_key]?.kind === SectionKind.WIDGET;

    if (isWidgetRef) {
      if (gridBuf.length > 0) { segments.push({ type: 'grid', items: gridBuf }); gridBuf = []; }
      segments.push({ type: 'full', obj });
    } else {
      gridBuf.push(obj);
    }
  }
  if (gridBuf.length > 0) segments.push({ type: 'grid', items: gridBuf });

  return (
    <>
      {segments.map((seg, i) => {
        if (seg.type === 'full') {
          const refSec = refSections[seg.obj.object_key];
          if (!refSec) return null;
          const widget = widgetMap[refSec.id];
          if (!widget) return null;
          return (
            <WidgetGroup
              key={seg.obj.id}
              widget={widget}
              refSections={refSections}
              navigate={navigate}
              basePath={basePath}
            />
          );
        }
        // Grid segment
        return (
          <div key={i} className={layout === 'grid' || layout === 'row' ? 'row' : ''} style={{ marginBottom: 'var(--space-md)' }}>
            {seg.items.map(obj => (
              <RenderObjectInFlow
                key={obj.id}
                obj={obj}
                refSections={refSections}
                navigate={navigate}
                basePath={basePath}
                layout={layout}
              />
            ))}
          </div>
        );
      })}
    </>
  );
}

// Renders a single non-widget object within a flow segment (handles SECTION_REF → tile)
function RenderObjectInFlow({ obj, refSections, navigate, basePath, layout }: {
  obj: SectionObject;
  refSections: Record<string, Section>;
  navigate: (p: string) => void;
  basePath: string;
  layout: string;
}) {
  if (obj.type === ObjectType.SECTION_REF) {
    const refSec = refSections[obj.object_key];
    if (!refSec || refSec.kind === SectionKind.WIDGET) return null;
    return <ChildTile section={refSec} navigate={navigate} basePath={basePath} />;
  }
  return (
    <RenderObject
      obj={obj}
      refSections={refSections}
      navigate={navigate}
      basePath={basePath}
    />
  );
}

// ─── Widget Group (inline content group, not navigable) ──────────────

function WidgetGroup({ widget, refSections, navigate, basePath }: {
  widget: WidgetSection;
  refSections: Record<string, Section>;
  navigate: (p: string) => void;
  basePath: string;
}) {
  const layout = widget.section.attributes?.['layout'] || 'row';
  const bgStyle = widget.section.attributes?.['bg-style'] || '';

  return (
    <div className={`widget-group ${bgStyle}`} style={{ marginBottom: 'var(--space-xl)' }}>
      {widget.section.title && (
        <h3 className="widget-group-title">{widget.section.title}</h3>
      )}
      <div className={layout === 'row' || layout === 'grid' ? 'row' : ''}>
        {widget.objects.map(obj => (
          <RenderObject
            key={obj.id}
            obj={obj}
            refSections={refSections}
            navigate={navigate}
            basePath={basePath}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Article View (Medium-style) ─────────────────────────────────────

function ArticleView({ section, objects, widgets, refSections, navigate, basePath }: {
  section: Section;
  objects: SectionObject[];
  widgets: WidgetSection[];
  refSections: Record<string, Section>;
  navigate: (p: string) => void;
  basePath: string;
}) {
  const maxWidth = section.attributes?.['max-width'] || '760px';
  return (
    <article className="article-view" style={{ maxWidth }}>
      <header className="article-header">
        <h1 className="article-title">{section.title}</h1>
        {section.created_at && (
          <time className="article-date">
            {new Date(section.created_at).toLocaleDateString('en-US', {
              year: 'numeric', month: 'long', day: 'numeric',
            })}
          </time>
        )}
      </header>
      <div className="article-body">
        {objects.map(obj => (
          <ArticleBlock key={obj.id} obj={obj} refSections={refSections} navigate={navigate} basePath={basePath} />
        ))}
        {widgets.map(w => (
          <WidgetGroup key={w.section.id} widget={w} refSections={refSections} navigate={navigate} basePath={basePath} />
        ))}
      </div>
    </article>
  );
}

function ArticleBlock({ obj, refSections, navigate, basePath }: {
  obj: SectionObject;
  refSections: Record<string, Section>;
  navigate: (p: string) => void;
  basePath: string;
}) {
  const [content, setContent] = useState<string | null>(null);
  const blockType = obj.attributes?.['block-type'] || 'text';

  useEffect(() => {
    if (obj.type === ObjectType.TEXT_BLOCK || obj.type === ObjectType.HTML) {
      fetch(siteApi.objectUrl(obj.object_key))
        .then(r => r.text())
        .then(setContent)
        .catch(() => {});
    }
  }, [obj.object_key, obj.type]);

  if (obj.type === ObjectType.SECTION_REF) {
    const ref = refSections[obj.object_key];
    if (!ref) return null;
    return <SectionRefCard section={ref} navigate={navigate} basePath={basePath} />;
  }

  if (obj.type === ObjectType.IMAGE) {
    return (
      <figure className="article-figure">
        <img src={siteApi.objectUrl(obj.object_key)} alt={obj.name} />
        {obj.name && <figcaption>{obj.name}</figcaption>}
      </figure>
    );
  }

  if (!content) return null;

  return (
    <div
      className={`article-block article-block-${blockType}`}
      dangerouslySetInnerHTML={{ __html: content }}
    />
  );
}

// ─── Section Reference Card ───────────────────────────────────────────

function SectionRefCard({ section, navigate, basePath }: {
  section: Section;
  navigate: (p: string) => void;
  basePath: string;
}) {
  const kindLabel: Record<number, string> = { 1: 'Page', 3: 'Article', 4: 'Group' };
  const navPath = basePath ? `/${basePath}/${section.slug}` : `/${section.slug}`;
  return (
    <div className="section-ref-card" onClick={() => navigate(navPath)}>
      <div className="section-ref-kind">{kindLabel[section.kind] || 'Section'}</div>
      <h3 className="section-ref-title">{section.title || section.slug}</h3>
      {section.attributes?.description && (
        <p className="section-ref-desc">{section.attributes.description}</p>
      )}
    </div>
  );
}

// ─── Page Children with layout modes ─────────────────────────────────

function PageChildren({ children, layout, navigate, basePath }: {
  children: Section[];
  layout: string;
  navigate: (p: string) => void;
  basePath: string;
}) {
  const navTo = (slug: string) => basePath ? `/${basePath}/${slug}` : `/${slug}`;

  if (children.length === 0) return null;

  if (layout === 'jumbotron') {
    const [hero, ...rest] = children;
    return (
      <div className="mt-lg">
        {hero && (
          <div className="jumbotron-hero" onClick={() => navigate(navTo(hero.slug))}>
            <h2>{hero.title}</h2>
            {hero.attributes?.description && <p>{hero.attributes.description}</p>}
          </div>
        )}
        {rest.length > 0 && (
          <div className="row mt-lg">
            {rest.map(child => (
              <ChildTile key={child.id} section={child} navigate={navigate} basePath={basePath} />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (layout === 'horizontal') {
    return (
      <div className="horizontal-scroll mt-lg">
        {children.map(child => (
          <div key={child.id} className="horizontal-card" onClick={() => navigate(navTo(child.slug))}>
            <h3>{child.title}</h3>
            {child.attributes?.description && <p>{child.attributes.description}</p>}
          </div>
        ))}
      </div>
    );
  }

  if (layout === 'list') {
    return (
      <div className="list-layout mt-lg">
        {children.map(child => (
          <div key={child.id} className="card card-elevated list-layout-item"
            onClick={() => navigate(navTo(child.slug))}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <h3>{child.title}</h3>
              <span className="text-muted text-sm">→</span>
            </div>
            {child.attributes?.description && (
              <p style={{ marginTop: 'var(--space-xs)', color: 'var(--earth)' }}>{child.attributes.description}</p>
            )}
          </div>
        ))}
      </div>
    );
  }

  if (layout === 'single') {
    return (
      <div style={{ marginTop: 'var(--space-lg)' }}>
        {children.map(child => (
          <div key={child.id} className="card card-elevated mb-md"
            style={{ cursor: 'pointer' }}
            onClick={() => navigate(navTo(child.slug))}>
            <h2 style={{ color: 'var(--dusk-plum)' }}>{child.title}</h2>
            {child.attributes?.description && (
              <p style={{ color: 'var(--earth)', marginTop: 'var(--space-sm)' }}>
                {child.attributes.description}
              </p>
            )}
          </div>
        ))}
      </div>
    );
  }

  // Default: grid — col-size on each child controls column width
  return (
    <div className="row mt-lg">
      {children.map(child => (
        <ChildTile key={child.id} section={child} navigate={navigate} basePath={basePath} />
      ))}
    </div>
  );
}

// ─── Object Renderer ──────────────────────────────────────────────────

function RenderObject({ obj, refSections, navigate, basePath }: {
  obj: SectionObject;
  refSections: Record<string, Section>;
  navigate: (p: string) => void;
  basePath: string;
}) {
  const [content, setContent] = useState<string | null>(null);
  const colSize = obj.attributes?.['col-size'];
  const colClass = colSize ? `col-${colSize}` : 'col-12';

  useEffect(() => {
    if (obj.type === ObjectType.TEXT_BLOCK || obj.type === ObjectType.HTML) {
      fetch(siteApi.objectUrl(obj.object_key))
        .then(r => r.text())
        .then(setContent)
        .catch(() => {});
    }
  }, [obj.object_key, obj.type]);

  if (obj.type === ObjectType.SECTION_REF) {
    const ref = refSections[obj.object_key];
    if (!ref) return null;
    return (
      <div className={colClass}>
        <SectionRefCard section={ref} navigate={navigate} basePath={basePath} />
      </div>
    );
  }

  if (obj.type === ObjectType.IMAGE) {
    return (
      <div className={colClass}>
        <div className="content-block">
          <img
            src={siteApi.objectUrl(obj.object_key)}
            alt={obj.name}
            style={{ maxWidth: obj.attributes?.['max-width'] || '100%', borderRadius: 'var(--radius-md)', width: '100%' }}
          />
        </div>
      </div>
    );
  }

  if ((obj.type === ObjectType.TEXT_BLOCK || obj.type === ObjectType.HTML) && content) {
    return (
      <div className={colClass}>
        <div className="content-block text-block" dangerouslySetInnerHTML={{ __html: content }} />
      </div>
    );
  }

  return null;
}

// ─── Child Section Tile ───────────────────────────────────────────────

function ChildTile({ section, navigate, basePath }: {
  section: Section;
  navigate: (p: string) => void;
  basePath: string;
}) {
  const colSize = section.attributes?.['col-size'] || '4';
  const bgStyle = section.attributes?.['bg-style'] || '';
  const navPath = basePath ? `/${basePath}/${section.slug}` : `/${section.slug}`;

  return (
    <div className={`col-${colSize}`}>
      <div
        className={`card card-elevated ${bgStyle}`}
        style={{ cursor: 'pointer', minHeight: 120 }}
        onClick={() => navigate(navPath)}
      >
        <h3 style={{ fontSize: '1.1rem', color: bgStyle ? 'white' : 'var(--dusk-plum)' }}>
          {section.title}
        </h3>
        {section.attributes?.description && (
          <p className="text-sm mt-sm" style={{ color: bgStyle ? 'rgba(255,255,255,0.8)' : 'var(--earth)' }}>
            {section.attributes.description}
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Menu Components ──────────────────────────────────────────────────

function resolveNavTarget(item: SectionObject, navigate: (p: string) => void) {
  const href = item.object_key;
  if (href.startsWith('http://') || href.startsWith('https://')) {
    window.open(href, '_blank', 'noopener');
  } else {
    navigate(href.startsWith('/') ? href : `/${href}`);
  }
}

function TopMenu({ menu, items, navigate }: {
  menu: Section;
  items: SectionObject[];
  navigate: (p: string) => void;
}) {
  if (!items.length) return null;
  return (
    <>
      {items.map(item => (
        <a
          key={item.id}
          href={item.object_key}
          title={item.attributes?.description}
          onClick={e => { e.preventDefault(); resolveNavTarget(item, navigate); }}
        >
          {item.attributes?.icon && <span className="menu-item-icon">{item.attributes.icon}</span>}
          {item.name}
        </a>
      ))}
    </>
  );
}

function SideMenu({ menu, items, navigate }: {
  menu: Section;
  items: SectionObject[];
  navigate: (p: string) => void;
}) {
  return (
    <div className="card mb-md">
      <h4 style={{ fontSize: '0.9rem', color: 'var(--dusk-plum)', marginBottom: 'var(--space-sm)' }}>
        {menu.title}
      </h4>
      {items.length === 0 && (
        <p style={{ fontSize: '0.85rem', color: 'var(--earth)', opacity: 0.6 }}>No items</p>
      )}
      {items.map(item => (
        <a
          key={item.id}
          href={item.object_key}
          onClick={e => { e.preventDefault(); resolveNavTarget(item, navigate); }}
          style={{ display: 'flex', alignItems: 'flex-start', gap: 6, padding: '5px 0', fontSize: '0.9rem' }}
        >
          {item.attributes?.icon && (
            <span style={{ fontSize: '1rem', flexShrink: 0, marginTop: 1 }}>{item.attributes.icon}</span>
          )}
          <span style={{ flex: 1 }}>
            {item.name}
            {item.attributes?.description && (
              <span style={{ display: 'block', fontSize: '0.75rem', opacity: 0.6 }}>
                {item.attributes.description}
              </span>
            )}
          </span>
        </a>
      ))}
    </div>
  );
}

function FooterMenu({ menu, items, navigate }: {
  menu: Section;
  items: SectionObject[];
  navigate: (p: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div style={{ display: 'inline-flex', gap: 'var(--space-lg)', marginBottom: 'var(--space-sm)' }}>
      {items.map(item => (
        <a
          key={item.id}
          href={item.object_key}
          onClick={e => { e.preventDefault(); resolveNavTarget(item, navigate); }}
          style={{ color: 'var(--dusk-lavender)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
        >
          {item.attributes?.icon && <span>{item.attributes.icon}</span>}
          {item.name}
        </a>
      ))}
    </div>
  );
}

// ─── Inquiry Form ─────────────────────────────────────────────────────

function InquiryForm({ sectionId }: { sectionId: string }) {
  const [form, setForm] = useState({ name: '', email: '', subject: '', body: '' });
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await siteApi.submitInquiry({ section_id: sectionId, ...form });
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (submitted) {
    return (
      <div className="card text-center" style={{ padding: 'var(--space-2xl)', background: 'var(--sunset-cream)' }}>
        <h2 style={{ color: 'var(--dusk-plum)' }}>Thank you!</h2>
        <p className="text-muted mt-sm">Your inquiry has been submitted.</p>
      </div>
    );
  }

  return (
    <form className="inquiry-form card" onSubmit={handleSubmit}>
      <h2>Get in Touch</h2>
      <div className="row">
        <div className="col-6">
          <div className="form-group">
            <label>Name</label>
            <input className="form-input" required value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })} />
          </div>
        </div>
        <div className="col-6">
          <div className="form-group">
            <label>Email</label>
            <input className="form-input" type="email" required value={form.email}
              onChange={e => setForm({ ...form, email: e.target.value })} />
          </div>
        </div>
      </div>
      <div className="form-group">
        <label>Subject</label>
        <input className="form-input" value={form.subject}
          onChange={e => setForm({ ...form, subject: e.target.value })} />
      </div>
      <div className="form-group">
        <label>Message</label>
        <textarea className="form-input" required rows={5} value={form.body}
          onChange={e => setForm({ ...form, body: e.target.value })} />
      </div>
      {error && <p className="error-msg mb-md">{error}</p>}
      <button className="btn btn-primary btn-lg" type="submit">Send Inquiry</button>
    </form>
  );
}
