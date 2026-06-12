import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import AdminLogin from './admin/Login';
import AdminLayout from './admin/Layout';
import AdminDashboard from './admin/Dashboard';
import AdminSections from './admin/Sections';
import AdminSectionEdit from './admin/SectionEdit';
import AdminInquiries from './admin/Inquiries';
import SiteShell from './site/SiteShell';
import './styles/global.css';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { authenticated } = useAuth();
  if (!authenticated) return <Navigate to="/admin/login" replace />;
  return <>{children}</>;
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Admin routes */}
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin" element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }>
            <Route index element={<AdminDashboard />} />
            <Route path="sections" element={<AdminSections />} />
            <Route path="sections/:id" element={<AdminSectionEdit />} />
            <Route path="inquiries" element={<AdminInquiries />} />
          </Route>

          {/* Public site - catch-all */}
          <Route path="*" element={<SiteShell />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
