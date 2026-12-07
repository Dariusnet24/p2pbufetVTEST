-- ================================================================
-- Migración v3.0 · almacenamiento propio + seguridad
-- Fecha: 2026-12-01
--
-- ⚠️  REFERENCIA PARA phpMyAdmin.
--     Estas sentencias NO son idempotentes: si una columna ya existe,
--     el ALTER falla. La vía recomendada es:
--
--         cd backend && npm run db:migrate
--
--     (el script Node comprueba information_schema antes de cada cambio).
--
--     Si usas este archivo, ejecuta solo las líneas de las columnas que
--     falten y haz un backup antes.
-- ================================================================

USE `p2pburot`;

-- ------------------------------------------------------------------
-- 0) CASES: límite de almacenamiento por expediente
-- ------------------------------------------------------------------
ALTER TABLE `cases`
  ADD COLUMN `storage_limit_mb` INT UNSIGNED NOT NULL DEFAULT 30;

-- ------------------------------------------------------------------
-- 1) USERS: perfil, avatar propio, revocación de sesiones, activación
-- ------------------------------------------------------------------
ALTER TABLE `users`
  ADD COLUMN `birth_date` DATE DEFAULT NULL,
  ADD COLUMN `avatar_url` VARCHAR(500) DEFAULT NULL,
  ADD COLUMN `avatar_delete_url` VARCHAR(500) DEFAULT NULL,
  ADD COLUMN `avatar_storage_key` VARCHAR(255) DEFAULT NULL,
  ADD COLUMN `payment_settings` JSON DEFAULT NULL,
  ADD COLUMN `token_version` INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN `activation_token` VARCHAR(64) DEFAULT NULL,
  ADD COLUMN `activation_expires_at` DATETIME DEFAULT NULL,
  ADD COLUMN `password_set_at` DATETIME DEFAULT NULL,
  ADD INDEX `idx_users_activation_token` (`activation_token`);

-- ------------------------------------------------------------------
-- 2) DOCUMENTS: almacenamiento propio (sin servicios externos)
-- ------------------------------------------------------------------
ALTER TABLE `documents`
  ADD COLUMN `file_size_bytes` INT UNSIGNED DEFAULT NULL,
  ADD COLUMN `storage_driver` VARCHAR(20) DEFAULT NULL,
  ADD COLUMN `storage_key` VARCHAR(255) DEFAULT NULL,
  ADD COLUMN `sha256` CHAR(64) DEFAULT NULL,
  ADD UNIQUE KEY `uq_docs_storage_key` (`storage_key`),
  ADD KEY `idx_docs_storage_driver` (`storage_driver`);

-- 2b) Completar el ENUM de doc_type (algunas BD antiguas no tienen
--     PRUEBA_CLIENTE / DOCUMENTO_ABOGADO y MySQL guarda '' en silencio).
ALTER TABLE `documents`
  MODIFY COLUMN `doc_type` ENUM(
    'CITACION_CICPC','CITACION_FISCALIA','COMPROBANTE_BANCARIO',
    'CONTRATO','NDA','ESCRITO','EVIDENCIA_P2P','PRUEBA_CLIENTE',
    'DOCUMENTO_ABOGADO','OTRO'
  ) NOT NULL DEFAULT 'OTRO';

UPDATE `documents` SET `doc_type` = 'OTRO' WHERE `doc_type` = '';

-- ------------------------------------------------------------------
-- 3) PAYMENT_ORDERS: estado CANCELADO + índices
-- ------------------------------------------------------------------
ALTER TABLE `payment_orders`
  MODIFY COLUMN `status` ENUM(
    'PENDIENTE','REPORTADO','APROBADO','RECHAZADO','CANCELADO','EXPIRADO'
  ) NOT NULL DEFAULT 'PENDIENTE',
  ADD KEY `idx_po_reference` (`reference`),
  ADD KEY `idx_po_proof` (`proof_document_id`);

-- ------------------------------------------------------------------
-- 4) Configuración de pagos por defecto (si no existe)
-- ------------------------------------------------------------------
INSERT INTO `app_settings` (`setting_key`, `value_json`, `is_encrypted`)
VALUES (
  'payments',
  JSON_OBJECT(
    'exchange_rate_bs_per_usd', 0,
    'opening_fee_usd', 10,
    'PAGO_MOVIL', JSON_OBJECT('enabled', FALSE, 'instructions', JSON_OBJECT()),
    'TRANSFERENCIA', JSON_OBJECT('enabled', FALSE, 'instructions', JSON_OBJECT()),
    'BINANCE_PAY', JSON_OBJECT('enabled', FALSE, 'instructions', JSON_OBJECT()),
    'services_pricing', JSON_OBJECT()
  ),
  0
)
ON DUPLICATE KEY UPDATE `setting_key` = `setting_key`;

-- ------------------------------------------------------------------
-- 5) Tabuladores por abogado y comisiones de la plataforma
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `lawyer_services` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `lawyer_id` BIGINT UNSIGNED NOT NULL,
  `name` VARCHAR(150) NOT NULL,
  `description` VARCHAR(500) DEFAULT NULL,
  `price_usd` DECIMAL(12,2) NOT NULL,
  `lawyer_amount_usd` DECIMAL(12,2) NOT NULL,
  `platform_fee_usd` DECIMAL(12,2) NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_lawyer_services_lawyer` (`lawyer_id`, `is_active`),
  CONSTRAINT `fk_lawyer_services_user`
    FOREIGN KEY (`lawyer_id`) REFERENCES `users`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `payment_orders`
  ADD COLUMN `service_id` BIGINT UNSIGNED DEFAULT NULL,
  ADD COLUMN `lawyer_id` BIGINT UNSIGNED DEFAULT NULL,
  ADD COLUMN `service_name` VARCHAR(150) DEFAULT NULL,
  ADD COLUMN `lawyer_amount_usd` DECIMAL(12,2) DEFAULT NULL,
  ADD COLUMN `platform_fee_usd` DECIMAL(12,2) DEFAULT NULL,
  ADD KEY `idx_po_service` (`service_id`),
  ADD KEY `idx_po_lawyer` (`lawyer_id`);

CREATE TABLE IF NOT EXISTS `lawyer_commissions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `order_id` BIGINT UNSIGNED NOT NULL,
  `lawyer_id` BIGINT UNSIGNED NOT NULL,
  `case_id` BIGINT UNSIGNED DEFAULT NULL,
  `service_id` BIGINT UNSIGNED DEFAULT NULL,
  `service_name` VARCHAR(150) DEFAULT NULL,
  `gross_amount` DECIMAL(12,2) NOT NULL,
  `lawyer_amount` DECIMAL(12,2) NOT NULL,
  `platform_amount` DECIMAL(12,2) NOT NULL,
  `status` ENUM('PENDIENTE','DEUDA','PAGADA','ANULADA') NOT NULL DEFAULT 'PENDIENTE',
  `reported_at` DATETIME DEFAULT NULL,
  `confirmed_at` DATETIME DEFAULT NULL,
  `paid_at` DATETIME DEFAULT NULL,
  `payment_reference` VARCHAR(120) DEFAULT NULL,
  `notes` VARCHAR(500) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_commission_order` (`order_id`),
  KEY `idx_commissions_lawyer` (`lawyer_id`, `status`),
  KEY `idx_commissions_case` (`case_id`),
  CONSTRAINT `fk_commission_order`
    FOREIGN KEY (`order_id`) REFERENCES `payment_orders`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_commission_lawyer`
    FOREIGN KEY (`lawyer_id`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_commission_case`
    FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_commission_service`
    FOREIGN KEY (`service_id`) REFERENCES `lawyer_services`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
