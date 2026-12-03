// backend/utils/sanitize.js
// Defensa en profundidad contra XSS almacenado: el backend guarda texto plano
// (sin etiquetas HTML) y el frontend escapa al renderizar.

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

function stripTags(str = '') {
  return String(str).replace(/<[^>]*>/g, '');
}

/**
 * Limpia texto libre de usuario:
 * - elimina etiquetas y caracteres de control
 * - conserva saltos de línea y tabulaciones
 * - recorta y limita la longitud
 * @param {*} value
 * @param {number} maxLength
 * @returns {string}
 */
function cleanText(value, maxLength = 5000) {
  if (value === null || value === undefined) return '';
  const text = String(value)
    // Caracteres de control (excepto \n, \r, \t)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/[<>]/g, '')
    .trim();

  return text.slice(0, Math.max(1, maxLength));
}

/**
 * Nombre de archivo seguro para mostrar / Content-Disposition.
 * No se usa como ruta en disco (la key es aleatoria).
 */
function sanitizeFilename(name, fallback = 'archivo') {
  const parts = String(name || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .split(/[\\/]+/)
    .filter((p) => p && p !== '.' && p !== '..');

  const base = (parts.pop() || '').trim();
  const cleaned = base
    .replace(/[^A-Za-z0-9._()\- áéíóúÁÉÍÓÚñÑüÜ]/g, '_')
    .replace(/^\.+/, '');

  return (cleaned || fallback).slice(0, 200);
}

/**
 * Sanitiza recursivamente strings de un objeto JSON (settings).
 */
function sanitizeDeep(value, depth = 0) {
  if (depth > 4) return null;
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return cleanText(value, 500);
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((v) => sanitizeDeep(v, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 50)) {
      if (!/^[A-Za-z0-9_.-]{1,64}$/.test(k)) continue;
      // Anti prototype-pollution
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = sanitizeDeep(v, depth + 1);
    }
    return out;
  }
  return null;
}

function trimAll(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    out[k] = typeof v === 'string' ? v.trim() : v;
  }
  return out;
}

module.exports = {
  escapeHtml,
  stripTags,
  cleanText,
  sanitizeFilename,
  sanitizeDeep,
  trimAll
};
