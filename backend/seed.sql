-- ================================================================
-- SEED INICIAL · Cambia las contraseñas en producción
-- Usa la misma base de datos que schema.sql (p2pburot) o ajusta aquí.
-- ================================================================
USE `p2pburot`;

-- Admin por defecto · contraseña: Admin123!Crypto (bcrypt 12 rounds)
-- ⚠️ Cámbiala inmediatamente tras el primer login.
INSERT INTO `users` (`email`,`password_hash`,`full_name`,`role`,`is_active`)
VALUES (
  'admin@bufete.com',
  '$2b$12$8ZyQ8x9zFZ4W7dQ3Yk1V5uI4oN8qP2wX6sB3mH9tG7cK1lL5nJ2oQ',
  'Administrador Sistema',
  'admin',
  1
)
ON DUPLICATE KEY UPDATE `email` = `email`;

-- Setting de pagos por defecto (rate en 0 hasta que admin lo configure)
INSERT INTO `app_settings` (`setting_key`,`value_json`,`is_encrypted`)
VALUES (
  'payments',
  '{"exchange_rate_bs_per_usd":0,
    "PAGO_MOVIL":{"enabled":false,
      "instructions":{"bank":"","phone":"","id_number":"","holder":""}},
    "TRANSFERENCIA":{"enabled":false,
      "instructions":{"bank":"","account_number":"","account_type":"CORRIENTE",
                      "id_number":"","holder":"","email":""}},
    "BINANCE_PAY":{"enabled":false,
      "instructions":{"binance_pay_id":"","binance_email":"",
                      "note":"Indica tu Binance Pay ID en la referencia"}}}',
  0
)
ON DUPLICATE KEY UPDATE `setting_key` = `setting_key`;