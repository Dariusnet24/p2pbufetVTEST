// frontend/src/pages/AdminDashboard.jsx
import React, { useEffect, useState } from 'react';
import api from '../api/axiosClient.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function AdminDashboard() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState('metrics');
  const [metrics, setMetrics] = useState(null);
  const [users, setUsers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [settings, setSettings] = useState(null);
  const [audit, setAudit] = useState([]);
  const [err, setErr] = useState(null);

  async function loadAll() {
    try {
      const [m, u, o, s, a] = await Promise.all([
        api.get('/admin/metrics'),
        api.get('/admin/users'),
        api.get('/payments'),
        api.get('/admin/settings/payments'),
        api.get('/admin/audit-log?limit=100')
      ]);
      setMetrics(m.data.metrics);
      setUsers(u.data.users);
      setOrders(o.data.orders);
      setSettings(s.data.value);
      setAudit(a.data.audit);
    } catch (e) {
      setErr(e.response?.data?.error || e.message);
    }
  }

  useEffect(() => { loadAll(); }, []);

  async function savePayments(newVal) {
    try {
      await api.put('/admin/settings/payments', { value: newVal });
      setSettings(newVal);
      alert('Configuración de pagos guardada');
    } catch (e) {
      alert('Error: ' + (e.response?.data?.error || e.message));
    }
  }

  async function reviewOrder(orderId, approve) {
    let note = '';
    if (approve) {
      note = prompt('Nota de aprobación (opcional):') || '';
    } else {
      note = prompt('Motivo del rechazo (obligatorio):') || '';
      if (!note.trim()) {
        alert('Debes indicar el motivo del rechazo.');
        return;
      }
    }
    try {
      await api.post(`/payments/${orderId}/review`, { approve, note });
      loadAll();
    } catch (e) {
      alert('Error: ' + (e.response?.data?.error || e.message));
    }
  }

  async function openProof(documentId) {
    try {
      const res = await api.get(`/documents/${documentId}/download`, {
        responseType: 'blob'
      });
      const url = URL.createObjectURL(res.data);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      alert('No se pudo abrir el comprobante: ' + (e.response?.data?.error || e.message));
    }
  }

  if (!settings) return <p className="loading">Cargando panel admin…</p>;

  return (
    <main className="dashboard">
      <header className="dashboard__header">
        <div>
          <h1>Panel Administrador</h1>
          <p className="dashboard__subtitle">{user?.email}</p>
        </div>
        <button className="btn btn--ghost" onClick={logout}>Cerrar sesión</button>
      </header>

      <nav className="dashboard__tabs">
        {['metrics','users','orders','settings','audit'].map((t) => (
          <button key={t}
            className={tab === t ? 'tab tab--active' : 'tab'}
            onClick={() => setTab(t)}>
            {t === 'metrics' && '📊 Métricas'}
            {t === 'users' && '👥 Usuarios'}
            {t === 'orders' && '💳 Órdenes'}
            {t === 'settings' && '⚙️ Configuración'}
            {t === 'audit' && '🔒 Auditoría'}
          </button>
        ))}
      </nav>

      {err && <p className="dashboard__error">⚠️ {err}</p>}

      {tab === 'metrics' && metrics && (
        <section className="metrics-grid">
          {Object.entries(metrics).map(([k, v]) => (
            <div key={k} className="metric-card">
              <span className="metric-card__label">{k}</span>
              <span className="metric-card__value">{v}</span>
            </div>
          ))}
        </section>
      )}

      {tab === 'users' && (
        <section className="dashboard__list">
          <table className="table">
            <thead>
              <tr>
                <th>ID</th><th>Email</th><th>Nombre</th><th>Rol</th>
                <th>2FA</th><th>Activo</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.id}</td>
                  <td>{u.email}</td>
                  <td>{u.full_name}</td>
                  <td>{u.role}</td>
                  <td>{u.totp_enabled ? '✅' : '❌'}</td>
                  <td>{u.is_active ? '✅' : '🚫'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'orders' && (
        <section className="dashboard__list">
          <table className="table">
            <thead>
              <tr>
                <th>ID</th><th>Usuario</th><th>Concepto</th>
                <th>Método</th><th>USD</th><th>Estado</th><th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td>{o.id}</td>
                  <td>{o.email}</td>
                  <td>{o.concept}</td>
                  <td>{o.method}</td>
                  <td>${o.amount_usd}</td>
                  <td>{o.status}</td>
                  <td>
                    {o.status === 'REPORTADO' && (
                      <>
                        <button className="btn btn--primary"
                          onClick={() => reviewOrder(o.id, true)}>
                          Aprobar
                        </button>
                        <button className="btn btn--ghost"
                          onClick={() => reviewOrder(o.id, false)}>
                          Rechazar
                        </button>
                      </>
                    )}
                    {o.proof_document_id && (
                      <button className="btn btn--ghost"
                        onClick={() => openProof(o.proof_document_id)}>
                        🧾 Comprobante
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'settings' && (
        <section className="settings-editor">
          <h2>Configuración de Pagos</h2>
          <p>
            Tasa Bs/USD:
            <input type="number" step="0.01" value={settings.exchange_rate_bs_per_usd}
              onChange={(e) => setSettings({
                ...settings,
                exchange_rate_bs_per_usd: Number(e.target.value)
              })}
            />
          </p>

          {['PAGO_MOVIL','TRANSFERENCIA','BINANCE_PAY'].map((m) => (
            <fieldset key={m}>
              <legend>{m}</legend>
              <label>
                <input type="checkbox" checked={settings[m].enabled}
                  onChange={(e) => setSettings({
                    ...settings,
                    [m]: { ...settings[m], enabled: e.target.checked }
                  })}
                />
                Habilitado
              </label>
              {Object.entries(settings[m].instructions || {}).map(([k, v]) => (
                <label key={k} style={{ display: 'block' }}>
                  {k}:
                  <input value={v}
                    onChange={(e) => setSettings({
                      ...settings,
                      [m]: {
                        ...settings[m],
                        instructions: {
                          ...settings[m].instructions,
                          [k]: e.target.value
                        }
                      }
                    })}
                  />
                </label>
              ))}
            </fieldset>
          ))}

          <button className="btn btn--primary" onClick={() => savePayments(settings)}>
            Guardar configuración
          </button>
        </section>
      )}

      {tab === 'audit' && (
        <section className="dashboard__list">
          <table className="table">
            <thead>
              <tr>
                <th>Fecha</th><th>Usuario</th><th>Acción</th>
                <th>Entidad</th><th>ID</th><th>IP</th>
              </tr>
            </thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id}>
                  <td>{new Date(a.created_at).toLocaleString('es-VE')}</td>
                  <td>{a.email || '—'}</td>
                  <td>{a.action}</td>
                  <td>{a.entity || '—'}</td>
                  <td>{a.entity_id || '—'}</td>
                  <td>{a.ip_address}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </main>
  );
}