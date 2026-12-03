// backend/test/datetime.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { toMysqlDateTime, toMysqlDate } = require('../utils/datetime');

test('convierte ISO con Z a DATETIME de MySQL (sin Z)', () => {
  assert.equal(
    toMysqlDateTime('2026-12-01T05:10:20.000Z'),
    '2026-12-01 05:10:20'
  );
});

test('acepta Date y conserva UTC', () => {
  const date = new Date('2026-01-02T03:04:05Z');
  assert.equal(toMysqlDateTime(date), '2026-01-02 03:04:05');
});

test('acepta DATETIME ya normalizado', () => {
  assert.equal(toMysqlDateTime('2026-01-02 03:04:05'), '2026-01-02 03:04:05');
});

test('rechaza fechas inválidas', () => {
  assert.throws(() => toMysqlDateTime('no-es-fecha'), (err) => err.status === 400);
  assert.throws(() => toMysqlDate('2026-02-31'), (err) => err.status === 400);
  assert.equal(toMysqlDate('2026-02-28'), '2026-02-28');
  assert.equal(toMysqlDateTime(null), null);
});
