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
  const [payOrder, setPayOrder] = useState(null);
  const [reference, setReference] = useState('');
  const [proofFile, setProofFile] = useState(null);
  const [reporting, setReporting] = useState(false);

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
    if (file.size > 10 * 1024 * 1024) {
      alert('El archivo supera 10 MB.');
      return;
    }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('doc_type', docType);
    if (caseId) fd.append('case_id', caseId);
    if (appointmentId) fd.append('appointment_id', appointmentId);

    try {
      await api.post('/documents/upload', fd);
      alert('Documento subido a la bóveda segura.');
      refresh();
    } catch (e2) {
      alert('Error: ' + (e2.response?.data?.error || e2.message));
    }
  }

  async function reportPayment(e) {
    e.preventDefault();
    if (!payOrder) return;
    if (reference.trim().length < 4) {
      alert('Ingresa un número de referencia válido.');
      return;
    }

    const fd = new FormData();
    fd.append('reference', reference.trim());
    fd.append('paid_at', new Date().toISOString());
    if (proofFile) fd.append('proof', proofFile);

    setReporting(true);
    try {
      await api.post(`/payments/${payOrder.id}/report`, fd);
      alert('Pago reportado. El administrador verificará el comprobante.');
      setPayOrder(null);
      setReference('');
      setProofFile(null);
      refresh();
    } catch (e2) {
      alert('No se pudo reportar el pago: ' + (e2.response?.data?.error || e2.message));
    } finally {
      setReporting(false);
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
    } catch (e2) {
      alert('No se pudo abrir el comprobante: ' + (e2.response?.data?.error || e2.message));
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
            documentos. Se almacenan en el volumen privado del bufete y se
            descargan con verificación de permisos en cada solicitud.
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
                {o.reference && (
                  <span className="mono" style={{ fontSize: '0.75rem' }}>
                    Ref: {o.reference}
                  </span>
                )}
                {o.status === 'PENDIENTE' && (
                  <button className="btn btn--primary" type="button"
                    onClick={() => { setPayOrder(o); setReference(''); setProofFile(null); }}>
                    📎 Reportar pago
                  </button>
                )}
                {o.proof_document_id && (
                  <button className="btn btn--ghost" type="button"
                    onClick={() => openProof(o.proof_document_id)}>
                    🧾 Ver comprobante
                  </button>
                )}
              </li>
            ))}
            {orders.length === 0 && <li>Sin órdenes registradas.</li>}
          </ul>

          {payOrder && (
            <form onSubmit={reportPayment} className="payment-form">
              <h3>Reportar pago #{payOrder.id}</h3>
              <p>
                Monto: <b>${payOrder.amount_usd}</b> · {METHOD_LABELS[payOrder.method]}
              </p>
              <input
                placeholder="Número de referencia / ID de transacción"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                minLength={4}
                maxLength={120}
                required
              />
              <label>
                Comprobante (imagen o PDF, máx. 10 MB)
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                  onChange={(e) => setProofFile(e.target.files[0] || null)}
                />
              </label>
              <button className="btn btn--primary" type="submit" disabled={reporting}>
                {reporting ? 'Enviando…' : '✅ Aceptar y reportar'}
              </button>
              <button className="btn btn--ghost" type="button"
                onClick={() => { setPayOrder(null); setReference(''); setProofFile(null); }}>
                Cancelar
              </button>
            </form>
          )}
        </section>
      )}
    </main>
  );
}