import React from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

export default function AdminLayout() {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <h2>✦ Gossip</h2>
        <nav style={{ flex: 1 }}>
          <NavLink to="/admin" end className={({ isActive }) => isActive ? 'active' : ''}>
            ◈ Dashboard
          </NavLink>
          <NavLink to="/admin/sections" className={({ isActive }) => isActive ? 'active' : ''}>
            ◇ Sections
          </NavLink>
          <NavLink to="/admin/inquiries" className={({ isActive }) => isActive ? 'active' : ''}>
            ◆ Inquiries
          </NavLink>
        </nav>

        <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: 'var(--space-md)' }}>
          <a href="/" target="_blank" rel="noopener" style={{ display: 'block', marginBottom: '0.5rem' }}>
            ↗ View Site
          </a>
          <button onClick={handleLogout} className="btn btn-ghost" style={{ color: 'var(--dusk-lavender)', width: '100%', justifyContent: 'flex-start' }}>
            ← Sign Out
          </button>
        </div>
      </aside>

      <main className="admin-main">
        <Outlet />
      </main>
    </div>
  );
}
