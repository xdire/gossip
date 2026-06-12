import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { siteApi } from '../hooks/api';
import {
  TreeNode, Section, SectionObject, SectionKind,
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

  const topMenus = menus.filter(m => m.menu_placement === MenuPlacement.TOP);
  const leftMenus = menus.filter(m => m.menu_placement === MenuPlacement.LEFT);
  const rightMenus = menus.filter(m => m.menu_placement === MenuPlacement.RIGHT);
  const footerMenus = menus.filter(m => m.menu_placement === MenuPlacement.FOOTER);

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
              <TopMenu
                key={menu.id}
                menu={menu}
                items={menuItems[menu.id] || []}
                navigate={navigate}
              />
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
              {section.kind !== SectionKind.MENU && (
                <div className="mb-lg">
                  <h1 style={{ color: 'var(--dusk-plum)' }}>{section.title}</h1>
                </div>
              )}

              {objects.map(obj => (
                <RenderObject key={obj.id} obj={obj} />
              ))}

              {children.length > 0 && (
                <div className="row mt-lg">
                  {children.map(child => (
                    <ChildTile key={child.id} section={child} navigate={navigate} basePath={fullPath} />
                  ))}
                </div>
              )}

              {section.kind === SectionKind.FORM && (
                <InquiryForm sectionId={section.id} />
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

// ─── Object Renderer ──────────────────────────────────────────────────

function RenderObject({ obj }: { obj: SectionObject }) {
  const [content, setContent] = useState<string | null>(null);

  useEffect(() => {
    if (obj.type === ObjectType.TEXT_BLOCK || obj.type === ObjectType.HTML) {
      fetch(siteApi.objectUrl(obj.object_key))
        .then(r => r.text())
        .then(setContent)
        .catch(() => {});
    }
  }, [obj]);

  const colClass = obj.attributes?.['col-size'] ? `col-${obj.attributes['col-size']}` : '';

  if (obj.type === ObjectType.IMAGE) {
    return (
      <div className={`content-block ${colClass}`}>
        <img
          src={siteApi.objectUrl(obj.object_key)}
          alt={obj.name}
          style={{ maxWidth: obj.attributes?.['max-width'] || '100%', borderRadius: 'var(--radius-md)' }}
        />
      </div>
    );
  }

  if ((obj.type === ObjectType.TEXT_BLOCK || obj.type === ObjectType.HTML) && content) {
    return (
      <div
        className={`content-block text-block ${colClass}`}
        dangerouslySetInnerHTML={{ __html: content }}
      />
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
        {section.attributes?.['description'] && (
          <p className="text-sm mt-sm" style={{ color: bgStyle ? 'rgba(255,255,255,0.8)' : 'var(--earth)' }}>
            {section.attributes['description']}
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
          style={{ display: 'block', padding: '4px 0', fontSize: '0.9rem' }}
        >
          {item.name}
          {item.attributes?.description && (
            <span style={{ display: 'block', fontSize: '0.75rem', opacity: 0.6 }}>
              {item.attributes.description}
            </span>
          )}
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
          style={{ color: 'var(--dusk-lavender)' }}
        >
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
