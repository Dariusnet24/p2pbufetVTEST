// backend/utils/datetime.js
// MySQL DATETIME no acepta el sufijo "Z" de toISOString(): eso provocaba
// ER_TRUNCATED_WRONG_VALUE / "Incorrect datetime value" al reportar un pago.
// Aquí se normaliza SIEMPRE a "YYYY-MM-DD HH:mm:ss" en UTC.

const MYSQL_DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad(n) {
  return String(n).padStart(2, '0');
}

function assertSaneDate(date) {
  const year = date.getUTCFullYear();
  if (Number.isNaN(date.getTime()) || year < 1900 || year > 2200) {
    throw Object.assign(new Error('Fecha inválida'), { status: 400 });
  }
}

/**
 * Convierte Date | ISO-8601 | "YYYY-MM-DD HH:mm:ss" a DATETIME de MySQL (UTC).
 * @param {Date|string|number|null|undefined} value
 * @returns {string|null}
 */
function toMysqlDateTime(value) {
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'string' && MYSQL_DATETIME_RE.test(value.trim())) {
    const d = new Date(value.trim().replace(' ', 'T') + 'Z');
    assertSaneDate(d);
    return value.trim();
  }

  const date = value instanceof Date ? value : new Date(value);
  assertSaneDate(date);

  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  );
}

/**
 * Convierte a DATE de MySQL (YYYY-MM-DD) o null.
 */
function toMysqlDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const raw = String(value).trim().slice(0, 10);
  if (!DATE_ONLY_RE.test(raw)) {
    throw Object.assign(new Error('Fecha inválida'), { status: 400 });
  }
  const d = new Date(raw + 'T00:00:00Z');
  assertSaneDate(d);
  // Rechaza fechas imposibles como 2026-02-31
  if (d.toISOString().slice(0, 10) !== raw) {
    throw Object.assign(new Error('Fecha inválida'), { status: 400 });
  }
  return raw;
}

function nowMysql() {
  return toMysqlDateTime(new Date());
}

module.exports = { toMysqlDateTime, toMysqlDate, nowMysql };
