// frontend/src/pages/ClientDashboard.jsx
import React, { useEffect, useState } from 'react';
import api from '../api/axiosClient.js';
import { useAuth } from '../context/AuthContext.jsx';

const CASE_STATUS_LABELS = {
  EN_REVISION: '🔍 En revisión',
  ESCRITO_REDACTADO: '📝 Escrito redactado',
  ASISTENCIA_PROGRAMADA: '📅 Asistencia programada',
  EN_ESPERA_RESPUESTA: '⏳ En espera de respuesta',
  CONCLUIDO: '✅ Concluido',
  ARCHIVADO: '📦 Archivado'
};

const METHOD_LABELS = {
  PAGO_MOVIL: '📱 Pago Móvil',
  TRANSFERENCIA: '🏦 Transferencia',
  BINANCE_PAY: '🪙 Binance Pay'
};

export default function ClientDashboard() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState('appointments');
  const [appointments, setAppointments] = useState([]);
  const [cases, setCases] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [newOrder, setNewOrder] = useState({
    concept: '', amount_usd: '', method: 'PAGO_MOVIL'
  });

  async function refresh() {
    setLoading(true);
    try {
      const [a, c, o] = await Promise.all([
        api.get('/appointments'),
        api.get('/cases'),
        api.get('/payments/mine')
      ]);
      setAppointments(a.data.appointments || []);
      setCases(c.data.cases || []);
      setOrders(o.data.orders || []);
    } catch (e) {
      setErr(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  async function uploadDoc(e, { caseId, appointmentId, docType }) {
    const file = e.target.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('doc_type', docType);
    if (caseId) fd.append('case_id', caseId);
    if (appointmentId) fd.append('appointment_id', appointmentId);

    try {
      await api.post('/documents/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      alert('Documento subido a la bóveda segura.');
      refresh();
    } catch (e2) {
      alert('Error: ' + (e2.response?.data?.error || e2.message));
    }
  }

  async function createPayment(e) {
    e.preventDefault();
    try {
      const { data } = await api.post('/payments', {
        concept: newOrder.concept,
        amount_usd: Number(newOrder.amount_usd),
        method: newOrder.method
      });
      alert(`Orden creada. Instrucciones:\n${
        JSON.stringify(data.order.instructions, null, 2)
      }`);
      setNewOrder({ concept: '', amount_usd: '', method: 'PAGO_MOVIL' });
      refresh();
    } catch (e2) {
      alert('Error: ' + (e2.response?.data?.error || e2.message));
    }
  }

  return (
    <main className="dashboard">
      <header className="dashboard__header">
        <div>
          <h1>Mi Panel Legal</h1>
          <p className="dashboard__subtitle">
            Bienvenido, {user?.email} · Rol: {user?.role}
          </p>
        </div>
        <button className="btn btn--ghost" onClick={logout}>Cerrar sesión</button>
      </header>

      <nav className="dashboard__tabs">
        <button className={tab === 'appointments' ? 'tab tab--active' : 'tab'}
          onClick={() => setTab('appointments')}>
          📅 Citas ({appointments.length})
        </button>
        <button className={tab === 'cases' ? 'tab tab--active' : 'tab'}
          onClick={() => setTab('cases')}>
          📁 Expedientes ({cases.length})
        </button>
        <button className={tab === 'vault' ? 'tab tab--active' : 'tab'}
          onClick={() => setTab('vault')}>
          🔐 Bóveda
        </button>
        <button className={tab === 'payments' ? 'tab tab--active' : 'tab'}
          onClick={() => setTab('payments')}>
          💳 Pagos ({orders.length})
        </button>
      </nav>

      {loading && <p className="dashboard__loading">Cargando…</p>}
      {err && <p className="dashboard__error">⚠️ {err}</p>}

      {tab === 'appointments' && (
        <section className="dashboard__grid">
          {appointments.map((a) => (
            <article key={a.id} className="appt-card">
              <header className="appt-card__header">
                <span className={`badge ${
                  a.appointment_type === 'ZOOM'
                    ? 'badge--info' : 'badge--warn'
                }`}>
                  {a.appointment_type === 'ZOOM' ? '🖥️ Zoom' : '🏛️ Presencial'}
                </span>
                <span className="badge badge--ok">{a.status}</span>
              </header>
              <h3 className="appt-card__title">{a.title}</h3>
              <ul className="appt-card__meta">
                <li>📅 {new Date(a.scheduled_at).toLocaleString('es-VE')}</li>
                {a.zoom_url && (
                  <li>
                    <a href={a.zoom_url} target="_blank" rel="noreferrer">
                      🔗 Entrar a Zoom
                    </a>
                  </li>
                )}
                {a.agency_name && <li>🏢 {a.agency_name}</li>}
                {a.agency_address && <li>📍 {a.agency_address}</li>}
              </ul>
              <label className="btn btn--ghost">
                📎 Subir citación
                <input type="file" hidden
                  onChange={(e) => uploadDoc(e, {
                    appointmentId: a.id,
                    caseId: a.case_id,
                    docType: a.agency_name?.includes('CICPC')
                      ? 'CITACION_CICPC'
                      : 'CITACION_FISCALIA'
                  })}
                />
              </label>
            </article>
          ))}
          {appointments.length === 0 && <p>No hay citas.</p>}
        </section>
      )}

      {tab === 'cases' && (
        <section className="dashboard__list">
          {cases.map((c) => (
            <article key={c.id} className="case-row">
              <h3>{c.case_code} — {c.title}</h3>
              <p className="case-row__meta">
                {CASE_STATUS_LABELS[c.status] || c.status} ·
                Prioridad: <b>{c.priority}</b> ·
                Actualizado: {new Date(c.updated_at).toLocaleDateString('es-VE')}
              </p>
            </article>
          ))}
          {cases.length === 0 && <p>No hay expedientes.</p>}
        </section>
      )}

      {tab === 'vault' && (
        <section className="dashboard__vault">
          <p className="vault-notice">
            🔒 Solo tú, tu abogado asignado y el administrador pueden ver los
            documentos. Se almacenan vía ImgBB con cifrado en tránsito.
          </p>
          <label className="btn btn--primary">
            ⬆️ Subir documento a bóveda
            <input type="file" hidden
              onChange={(e) => uploadDoc(e, {
                caseId: cases[0]?.id,
                docType: 'OTRO'
              })}
            />
          </label>
        </section>
      )}

      {tab === 'payments' && (
        <section className="dashboard__payments">
          <h2>Nueva orden de pago</h2>
          <form onSubmit={createPayment} className="payment-form">
            <input
              placeholder="Concepto (ej. Asesoría Express)"
              value={newOrder.concept}
              onChange={(e) => setNewOrder({ ...newOrder, concept: e.target.value })}
              required
            />
            <input
              type="number" min="1" step="0.01"
              placeholder="Monto USD"
              value={newOrder.amount_usd}
              onChange={(e) => setNewOrder({ ...newOrder, amount_usd: e.target.value })}
              required
            />
            <select
              value={newOrder.method}
              onChange={(e) => setNewOrder({ ...newOrder, method: e.target.value })}
            >
              <option value="PAGO_MOVIL">Pago Móvil</option>
              <option value="TRANSFERENCIA">Transferencia</option>
              <option value="BINANCE_PAY">Binance Pay</option>
            </select>
            <button className="btn btn--primary" type="submit">
              Generar orden
            </button>
          </form>

          <h2>Mis órdenes</h2>
          <ul className="orders-list">
            {orders.map((o) => (
              <li key={o.id} className="order-row">
                <span className="badge badge--info">
                  {METHOD_LABELS[o.method]}
                </span>
                <b>${o.amount_usd}</b> — {o.concept}
                <span className="badge badge--warn">{o.status}</span>
              </li>
            ))}
            {orders.length === 0 && <li>Sin órdenes registradas.</li>}
          </ul>
        </section>
      )}
    </main>
  );
}