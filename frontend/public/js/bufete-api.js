/* frontend/public/js/bufete-api.js
 * Cliente API compartido por las páginas estáticas.
 * - URL base configurable (window.BUFETE_API_URL o localStorage)
 * - Access token Bearer + refresh automático con cookie HttpOnly
 * - Descarga autenticada de documentos (blob) y visor seguro
 * - Helpers de escape para evitar XSS al renderizar datos del servidor
 */
(function () {
  'use strict';

  const LOCAL_API = 'http://localhost:8080/api';
  const PROD_API = 'https://bufete-legal-crypto.up.railway.app/api';

  function resolveBase() {
    const fromWindow = typeof window.BUFETE_API_URL === 'string' ? window.BUFETE_API_URL.trim() : '';
    let stored = '';
    try { stored = (localStorage.getItem('bufete_api_url') || '').trim(); } catch (e) { /* noop */ }
    const raw = fromWindow || stored || (window.location.hostname === 'localhost' ? LOCAL_API : PROD_API);
    return raw.replace(/\/+$/, '');
  }

  const API_BASE = resolveBase();
  const API_ORIGIN = API_BASE.replace(/\/api$/, '');

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(value) {
    if (!value) return '';
    try {
      const url = new URL(String(value), window.location.origin);
      return (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : '';
    } catch (e) {
      return '';
    }
  }

  function mediaUrl(value) {
    if (!value || typeof value !== 'string') return '';
    if (/^https?:\/\//i.test(value)) return value;
    if (value.startsWith('/api')) return API_ORIGIN + value;
    return value;
  }

  function getToken() {
    try { return localStorage.getItem('token'); } catch (e) { return null; }
  }

  function getUser() {
    try {
      const raw = localStorage.getItem('user');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function saveSession(accessToken, user) {
    try {
      if (accessToken) localStorage.setItem('token', accessToken);
      if (user) localStorage.setItem('user', JSON.stringify(user));
    } catch (e) { /* noop */ }
  }

  function clearSession() {
    try {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    } catch (e) { /* noop */ }
  }

  let refreshPromise = null;

  async function refresh() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      try {
        const res = await fetch(API_BASE + '/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-Requested-With': 'XMLHttpRequest' }
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (data && data.access_token) {
          saveSession(data.access_token, data.user);
          return data.access_token;
        }
        return null;
      } catch (e) {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }

  function redirectToLogin() {
    clearSession();
    const p = window.location.pathname;
    if (p !== '/login.html' && p !== '/activate.html') {
      window.location.href = '/login.html';
    }
  }

  /**
   * Petición JSON autenticada con refresh automático.
   */
  async function request(path, options) {
    const opts = options || {};
    const method = opts.method || 'GET';
    const headers = Object.assign({}, opts.headers || {});
    let body = opts.body;

    if (body !== undefined && body !== null && !(body instanceof FormData)) {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      if (typeof body !== 'string') body = JSON.stringify(body);
    }

    async function doFetch(authToken) {
      const finalHeaders = Object.assign({}, headers);
      if (authToken) finalHeaders.Authorization = 'Bearer ' + authToken;
      return fetch(API_BASE + path, {
        method: method,
        headers: finalHeaders,
        body: body,
        credentials: 'include'
      });
    }

    let res = await doFetch(getToken());

    if (res.status === 401 && opts.retry !== false) {
      const newToken = await refresh();
      if (newToken) {
        res = await doFetch(newToken);
      }
      if (res.status === 401) {
        if (opts.skipAuthRedirect !== true) redirectToLogin();
        const err = new Error('Sesión expirada');
        err.status = 401;
        throw err;
      }
    }

    if (opts.raw === true) {
      if (!res.ok) {
        let data = null;
        try { data = await res.json(); } catch (e) { /* noop */ }
        const err = new Error((data && data.error) || 'Error al descargar el archivo');
        err.status = res.status;
        throw err;
      }
      return res;
    }

    let data = null;
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await res.json().catch(() => null);
    }

    if (!res.ok) {
      const err = new Error((data && data.error) || 'Error de conexión con el servidor');
      err.status = res.status;
      err.code = data && data.code;
      err.details = data && data.details;
      throw err;
    }

    return data;
  }

  function loginRedirectIfNeeded(err) {
    if (err && err.status === 401) redirectToLogin();
  }

  async function upload(path, formData) {
    return request(path, { method: 'POST', body: formData });
  }

  /**
   * Descarga un documento con Authorization y devuelve un blob URL.
   */
  async function documentBlobUrl(documentId, inline) {
    const query = inline ? '?disposition=inline' : '';
    const res = await request('/documents/' + encodeURIComponent(documentId) + '/download' + query, { raw: true });
    const blob = await res.blob();
    return { url: URL.createObjectURL(blob), blob: blob };
  }

  function ensureViewer() {
    let overlay = document.getElementById('bufeteDocViewer');
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'bufeteDocViewer';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:9999;display:none;align-items:center;justify-content:center;padding:2rem;';
    overlay.innerHTML =
      '<button type="button" aria-label="Cerrar" style="position:absolute;top:1rem;right:1rem;width:44px;height:44px;border-radius:50%;border:none;font-size:1.6rem;cursor:pointer;background:#fff;">&times;</button>' +
      '<img id="bufeteDocViewerImg" alt="Documento" style="max-width:100%;max-height:90vh;border-radius:8px;box-shadow:0 20px 60px rgba(0,0,0,.5);" />' +
      '<div id="bufeteDocViewerMsg" style="color:#fff;font-family:monospace;font-size:.9rem;"></div>';
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.tagName === 'BUTTON') {
        overlay.style.display = 'none';
        const img = document.getElementById('bufeteDocViewerImg');
        if (img && img.dataset.objectUrl) {
          URL.revokeObjectURL(img.dataset.objectUrl);
          img.removeAttribute('data-object-url');
        }
      }
    });
    document.body.appendChild(overlay);
    return overlay;
  }

  /**
   * Abre un documento por ID respetando permisos del backend.
   */
  async function openDocumentById(documentId, mimeHint, name) {
    if (!documentId) return;
    const meta = mimeHint ? null : await request('/documents/' + encodeURIComponent(documentId));
    const mime = mimeHint || (meta && meta.document && meta.document.mime_type) || '';
    const filename = name || (meta && meta.document && meta.document.original_name) || 'documento';

    try {
      if (mime.indexOf('image/') === 0) {
        const blob = await documentBlobUrl(documentId, true);
        const overlay = ensureViewer();
        const img = document.getElementById('bufeteDocViewerImg');
        if (img.dataset.objectUrl) URL.revokeObjectURL(img.dataset.objectUrl);
        img.src = blob.url;
        img.dataset.objectUrl = blob.url;
        img.style.display = 'block';
        document.getElementById('bufeteDocViewerMsg').textContent = '';
        overlay.style.display = 'flex';
        return;
      }

      const blob = await documentBlobUrl(documentId, false);
      const a = document.createElement('a');
      a.href = blob.url;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(blob.url); }, 60000);
    } catch (err) {
      if (err.status === 401) return;
      alert('No se pudo abrir el documento: ' + err.message);
    }
  }

  /**
   * Devuelve una URL de blob para miniaturas (se revoca al descargar la página).
   */
  async function previewUrl(documentId) {
    const blob = await documentBlobUrl(documentId, true);
    window.addEventListener('beforeunload', function () { URL.revokeObjectURL(blob.url); });
    return blob.url;
  }

  function logout() {
    try {
      fetch(API_BASE + '/auth/logout', {
        method: 'POST',
        credentials: 'include',
        keepalive: true
      }).catch(function () {});
    } catch (e) { /* noop */ }
    clearSession();
    window.location.href = '/login.html';
  }

  window.BufeteAPI = {
    API_BASE: API_BASE,
    API_ORIGIN: API_ORIGIN,
    request: request,
    upload: upload,
    refresh: refresh,
    getToken: getToken,
    getUser: getUser,
    saveSession: saveSession,
    clearSession: clearSession,
    logout: logout,
    documentBlobUrl: documentBlobUrl,
    openDocumentById: openDocumentById,
    previewUrl: previewUrl,
    mediaUrl: mediaUrl,
    esc: esc,
    safeUrl: safeUrl,
    loginRedirectIfNeeded: loginRedirectIfNeeded
  };

  // Alias global usada por las plantillas
  window.esc = esc;
})();
