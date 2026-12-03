// backend/utils/sanitize.js
function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripTags(str = '') {
  return String(str).replace(/<[^>]*>/g, '');
}

function trimAll(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    out[k] = typeof v === 'string' ? v.trim() : v;
  }
  return out;
}

module.exports = { escapeHtml, stripTags, trimAll };