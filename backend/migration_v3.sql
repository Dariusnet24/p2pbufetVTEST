-- ================================================================
-- ⚠️  ARCHIVO HISTÓRICO (v2 → v3)
-- Ya NO es necesario y puede fallar si las columnas ya existen.
-- Usa la migración idempotente:
--     cd backend && npm run db:migrate
-- ================================================================
-- MIGRACIÓN v2 → v3
-- Ejecuta DESPUÉS de schema.sql
-- Conserva datos existentes y agrega las nuevas estructuras
-- ================================================================

USE `p2pburot`;

-- ----------------------------------------------------------------
-- 1. Agregar nuevos valores al enum de case_type
-- ----------------------------------------------------------------
ALTER TABLE `cases`
MODIFY COLUMN `case_type` ENUM(
  'CITACION_CICPC','CITACION_FISCALIA','BLOQUEO_BANCARIO',
  'P2P_OTC_DISPUTA','BLINDAJE_CONTRACTUAL','ASESORIA_EXPRESS',
  'DESBLOQUEO_BANCARIO','ACADEMIA','ESCRITO_JUDICIAL','OTRO'
) NOT NULL DEFAULT 'OTRO';

-- ----------------------------------------------------------------
-- 2. Actualizar enum de status
-- ----------------------------------------------------------------
ALTER TABLE `cases`
MODIFY COLUMN `status` ENUM(
  'PENDIENTE_ASIGNACION','EN_REVISION','ASIGNADO','EN_PROGRESO',
  'ESPERANDO_CLIENTE','CONCLUIDO','ARCHIVADO'
) NOT NULL DEFAULT 'PENDIENTE_ASIGNACION';

-- ----------------------------------------------------------------
-- 3. Migrar casos existentes con status viejo
-- Los casos en EN_REVISION que NO tienen abogado asignado → PENDIENTE_ASIGNACION
-- ----------------------------------------------------------------
UPDATE `cases` 
   SET `status` = 'PENDIENTE_ASIGNACION'
 WHERE `status` = 'EN_REVISION'
   AND `id` NOT IN (
     SELECT DISTINCT case_id FROM case_lawyer_access WHERE is_active = 1
   );

-- ----------------------------------------------------------------
-- 4. Agregar columna is_opening_fee a payment_orders
-- ----------------------------------------------------------------
ALTER TABLE `payment_orders`
ADD COLUMN `is_opening_fee` TINYINT(1) NOT NULL DEFAULT 0 
AFTER `rate_used`;

-- ----------------------------------------------------------------
-- 5. Agregar columnas de activación a users
-- ----------------------------------------------------------------
ALTER TABLE `users`
ADD COLUMN `activation_token` VARCHAR(64) DEFAULT NULL 
  AFTER `totp_enabled`,
ADD COLUMN `activation_expires_at` DATETIME DEFAULT NULL 
  AFTER `activation_token`,
ADD INDEX `idx_users_activation_token` (`activation_token`);

-- ----------------------------------------------------------------
-- 6. Insertar setting de pagos y cobros por defecto
-- ----------------------------------------------------------------
INSERT INTO `app_settings` (`setting_key`, `value_json`, `is_encrypted`)
VALUES (
  'payments',
  '{"exchange_rate_bs_per_usd":0,
    "opening_fee_usd":10,
    "PAGO_MOVIL":{"enabled":false,
      "instructions":{"bank":"","phone":"","id_number":"","holder":""}},
    "TRANSFERENCIA":{"enabled":false,
      "instructions":{"bank":"","account_number":"","account_type":"CORRIENTE",
                      "id_number":"","holder":"","email":""}},
    "BINANCE_PAY":{"enabled":false,
      "instructions":{"binance_pay_id":"","binance_email":""}},
    "services_pricing":{
      "CITACION_CICPC":0,
      "CITACION_FISCALIA":0,
      "BLOQUEO_BANCARIO":0,
      "P2P_OTC_DISPUTA":0,
      "BLINDAJE_CONTRACTUAL":0,
      "ASESORIA_EXPRESS":50,
      "DESBLOQUEO_BANCARIO":0,
      "ACADEMIA":0,
      "ESCRITO_JUDICIAL":0,
      "OTRO":0
    }}',
  0
)
ON DUPLICATE KEY UPDATE setting_key = setting_key;
