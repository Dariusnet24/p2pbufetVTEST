// backend/test/paymentSql.test.js
// Regresión: cada `pool.execute` debe tener exactamente tantos `?` como
// parámetros. El bug original era `VALUES (?,?,?,?,0)` con 5 parámetros
// ("Too many bind parameters: expected at most 4, received 5").

const test = require('node:test');
const assert = require('node:assert/strict');

const { pool } = require('../config/db');
const paySvc = require('../services/payment.service');

const paymentsSetting = {
  exchange_rate_bs_per_usd: 36.5,
  opening_fee_usd: 10,
  PAGO_MOVIL: {
    enabled: true,
    instructions: {
      bank: 'Banesco',
      phone: '04141234567',
      id_number: 'V-12345678',
      holder: 'Bufete Cripto'
    }
  },
  TRANSFERENCIA: { enabled: false, instructions: {} },
  BINANCE_PAY: { enabled: false, instructions: {} }
};

const originalExecute = pool.execute;

function bindCount(sql) {
  return (String(sql).match(/\?/g) || []).length;
}

test.before(() => {
  pool.execute = async (sql, params = []) => {
    assert.equal(
      params.length,
      bindCount(sql),
      `Placeholders/parámetros no coinciden.\nSQL: ${sql}\nParams: ${params.length}`
    );

    if (/INSERT INTO payment_orders/i.test(sql)) return [{ insertId: 99 }];
    if (/INSERT INTO case_updates/i.test(sql)) return [{ insertId: 1 }];
    if (/UPDATE payment_orders/i.test(sql)) return [{ affectedRows: 1 }];
    if (/FROM payment_orders WHERE id/i.test(sql)) {
      return [[{
        id: 4,
        case_id: 6,
        status: 'PENDIENTE',
        concept: 'Asesoría',
        amount_usd: 50,
        method: 'PAGO_MOVIL'
      }]];
    }
    if (/FROM cases/i.test(sql)) {
      return [[{ id: 7, client_id: 10, case_code: 'CRIP-2026-0007' }]];
    }
    if (/FROM app_settings/i.test(sql)) {
      return [[{ value_json: JSON.stringify(paymentsSetting), is_encrypted: 0 }]];
    }
    if (/FROM case_lawyer_access/i.test(sql)) return [[{ 1: 1 }]];

    return [[]];
  };
});

test.after(async () => {
  pool.execute = originalExecute;
  await pool.end().catch(() => {});
});

test('createLawyerInvoice (admin) no desajusta placeholders', async () => {
  const order = await paySvc.createLawyerInvoice({
    caseId: 7,
    lawyerId: 1,
    amountUsd: 50,
    concept: 'Asesoría Express',
    method: 'PAGO_MOVIL',
    payment_source: 'admin',
    notes: 'prueba'
  });

  assert.equal(order.id, 99);
  assert.equal(order.amount_usd, 50);
  assert.equal(order.instructions.bank, 'Banesco');
});

test('cancelInvoice no desajusta placeholders', async () => {
  const result = await paySvc.cancelInvoice(4, {
    caseId: 6,
    userId: 1,
    role: 'admin'
  });

  assert.equal(result.cancelled, true);
  assert.equal(result.order_id, 4);
});
