// frontend/src/App.jsx
import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import ClientDashboard from './pages/ClientDashboard.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';

function Protected({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="loading">Cargando…</div>;
  if (!user) return <Navigate to="/" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const { user } = useAuth();

  return (
    <Routes>
      <Route path="/" element={
        user
          ? <Navigate to={
              user.role === 'admin' ? '/admin' : '/dashboard'
            } replace />
          : <div className="landing">
              <h1>Bufete Legal Cripto-P2P</h1>
              <p>Blindaje legal y defensa operativa P2P/OTC.</p>
            </div>
      } />
      <Route
        path="/dashboard"
        element={
          <Protected roles={['client', 'lawyer']}>
            <ClientDashboard />
          </Protected>
        }
      />
      <Route
        path="/admin"
        element={
          <Protected roles={['admin']}>
            <AdminDashboard />
          </Protected>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}