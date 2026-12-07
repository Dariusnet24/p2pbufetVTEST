-- ================================================================
-- PLATAFORMA LEGAL CRIPTO-P2P · Schema v3.0
-- Roles estrictos + asignación explícita + cobros + estados
-- ================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;
SET time_zone = '+00:00';

CREATE DATABASE IF NOT EXISTS `p2pburot`
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `p2pburot`;

-- ----------------------------------------------------------------
-- 1. USERS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `users` (
  `id`              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `email`           VARCHAR(180) NOT NULL,
  `password_hash`   VARCHAR(255) NOT NULL,
  `full_name`       VARCHAR(150) NOT NULL,
  `phone`           VARCHAR(30)  DEFAULT NULL,
  `document_id`     VARCHAR(40)  DEFAULT NULL,
  `birth_date`      DATE         DEFAULT NULL,
  `avatar_url`      VARCHAR(500) DEFAULT NULL,
  `avatar_delete_url` VARCHAR(500) DEFAULT NULL,
  `avatar_storage_key` VARCHAR(255) DEFAULT NULL,
  `payment_settings` JSON        DEFAULT NULL,
  `role`            ENUM('client','lawyer','admin') NOT NULL DEFAULT 'client',
  `is_active`       TINYINT(1) NOT NULL DEFAULT 1,
  `totp_secret`     VARCHAR(64)  DEFAULT NULL,
  `totp_enabled`    TINYINT(1) NOT NULL DEFAULT 0,
  `token_version`   INT UNSIGNED NOT NULL DEFAULT 0
                    COMMENT 'se incrementa para revocar todos los JWT',
  `activation_token` VARCHAR(64) DEFAULT NULL,
  `activation_expires_at` DATETIME DEFAULT NULL,
  `password_set_at` DATETIME DEFAULT NULL,
  `last_login_at`   DATETIME DEFAULT NULL,
  `created_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`),
  KEY `idx_users_role` (`role`),
  KEY `idx_users_active` (`is_active`),
  KEY `idx_users_activation_token` (`activation_token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 2. CASES (con estados del pipeline)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `cases` (
  `id`             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `case_code`      VARCHAR(30) NOT NULL,
  `client_id`      BIGINT UNSIGNED NOT NULL,
  `title`          VARCHAR(200) NOT NULL,
  `description`    TEXT,
  `case_type`      ENUM(
                     'CITACION_CICPC',
                     'CITACION_FISCALIA',
                     'BLOQUEO_BANCARIO',
                     'P2P_OTC_DISPUTA',
                     'BLINDAJE_CONTRACTUAL',
                     'ASESORIA_EXPRESS',
                     'DESBLOQUEO_BANCARIO',
                     'ACADEMIA',
                     'ESCRITO_JUDICIAL',
                     'OTRO'
                   ) NOT NULL DEFAULT 'OTRO',
  `priority`       ENUM('low','medium','high','critical') NOT NULL DEFAULT 'medium',
  `status`         ENUM(
                     'PENDIENTE_ASIGNACION',
                     'EN_REVISION',
                     'ASIGNADO',
                     'EN_PROGRESO',
                     'ESPERANDO_CLIENTE',
                     'CONCLUIDO',
                     'ARCHIVADO'
                   ) NOT NULL DEFAULT 'PENDIENTE_ASIGNACION',
  `is_classified`  TINYINT(1) NOT NULL DEFAULT 1,
  `storage_limit_mb` INT UNSIGNED NOT NULL DEFAULT 30,
  `opened_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `closed_at`      DATETIME DEFAULT NULL,
  `created_at`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cases_code` (`case_code`),
  KEY `idx_cases_client` (`client_id`),
  KEY `idx_cases_status` (`status`),
  KEY `idx_cases_priority` (`priority`),
  CONSTRAINT `fk_cases_client`
    FOREIGN KEY (`client_id`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 3. CASE_LAWYER_ACCESS (asignaciones explícitas admin → abogado)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `case_lawyer_access` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `case_id`     BIGINT UNSIGNED NOT NULL,
  `lawyer_id`   BIGINT UNSIGNED NOT NULL,
  `granted_by`  BIGINT UNSIGNED NOT NULL COMMENT 'admin que otorgó acceso',
  `is_lead`     TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = abogado principal',
  `granted_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `revoked_at`  DATETIME DEFAULT NULL,
  `is_active`   TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_case_lawyer` (`case_id`, `lawyer_id`),
  KEY `idx_cla_lawyer` (`lawyer_id`),
  KEY `idx_cla_active` (`is_active`),
  CONSTRAINT `fk_cla_case`
    FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_cla_lawyer`
    FOREIGN KEY (`lawyer_id`) REFERENCES `users`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_cla_granted_by`
    FOREIGN KEY (`granted_by`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 4. CASE_UPDATES (bitácora)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `case_updates` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `case_id`    BIGINT UNSIGNED NOT NULL,
  `author_id`  BIGINT UNSIGNED NOT NULL,
  `update_type` ENUM('NOTA','CAMBIO_ESTATUS','ESCRITO','LLAMADA','REUNION','DOCUMENTO','ASIGNACION')
                 NOT NULL DEFAULT 'NOTA',
  `content`    TEXT NOT NULL,
  `is_internal` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_updates_case` (`case_id`),
  CONSTRAINT `fk_updates_case`
    FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_updates_author`
    FOREIGN KEY (`author_id`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 5. APPOINTMENTS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `appointments` (
  `id`              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `case_id`         BIGINT UNSIGNED DEFAULT NULL,
  `client_id`       BIGINT UNSIGNED NOT NULL,
  `lawyer_id`       BIGINT UNSIGNED DEFAULT NULL,
  `appointment_type` ENUM('ZOOM','PRESENCIAL_CICPC_FISCALIA',
                          'PRESENCIAL_BANCO','PRESENCIAL_SEDE')
                    NOT NULL,
  `title`           VARCHAR(200) NOT NULL,
  `zoom_url`        VARCHAR(500) DEFAULT NULL,
  `zoom_meeting_id` VARCHAR(80)  DEFAULT NULL,
  `zoom_password`   VARCHAR(80)  DEFAULT NULL,
  `agency_name`     VARCHAR(200) DEFAULT NULL,
  `agency_address`  VARCHAR(300) DEFAULT NULL,
  `agency_city`     VARCHAR(100) DEFAULT NULL,
  `scheduled_at`    DATETIME NOT NULL,
  `duration_min`    SMALLINT UNSIGNED NOT NULL DEFAULT 60,
  `status`          ENUM('PROGRAMADA','CONFIRMADA','EN_CURSO','COMPLETADA',
                         'REPROGRAMADA','CANCELADA','NO_ASISTIO')
                    NOT NULL DEFAULT 'PROGRAMADA',
  `notes`           TEXT,
  `created_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_appt_client`  (`client_id`),
  KEY `idx_appt_lawyer`  (`lawyer_id`),
  KEY `idx_appt_case`    (`case_id`),
  KEY `idx_appt_date`    (`scheduled_at`),
  CONSTRAINT `fk_appt_case`
    FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_appt_client`
    FOREIGN KEY (`client_id`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_appt_lawyer`
    FOREIGN KEY (`lawyer_id`) REFERENCES `users`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 6. DOCUMENTS (siempre vinculados a un caso)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `documents` (
  `id`             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `case_id`        BIGINT UNSIGNED DEFAULT NULL,
  `appointment_id` BIGINT UNSIGNED DEFAULT NULL,
  `uploaded_by`    BIGINT UNSIGNED NOT NULL,
  `doc_type`       ENUM('CITACION_CICPC','CITACION_FISCALIA','COMPROBANTE_BANCARIO',
                        'CONTRATO','NDA','ESCRITO','EVIDENCIA_P2P',
                        'PRUEBA_CLIENTE','DOCUMENTO_ABOGADO','OTRO')
                    NOT NULL DEFAULT 'OTRO',
  `original_name`  VARCHAR(255) NOT NULL,
  `mime_type`      VARCHAR(100) NOT NULL,
  `file_size_kb`   INT UNSIGNED DEFAULT NULL,
  `file_size_bytes` INT UNSIGNED DEFAULT NULL,
  -- Almacenamiento propio (Railway Volume / S3). La key es opaca.
  `storage_driver` VARCHAR(20)  DEFAULT NULL,
  `storage_key`    VARCHAR(255) DEFAULT NULL,
  `sha256`         CHAR(64)     DEFAULT NULL,
  `is_visible_to_client` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_docs_storage_key` (`storage_key`),
  KEY `idx_docs_case`        (`case_id`),
  KEY `idx_docs_uploader`    (`uploaded_by`),
  CONSTRAINT `fk_docs_case`
    FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_docs_appt`
    FOREIGN KEY (`appointment_id`) REFERENCES `appointments`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_docs_uploader`
    FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 7. LAWYER_SERVICES (tabulador propio de cada abogado)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `lawyer_services` (
  `id`                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `lawyer_id`         BIGINT UNSIGNED NOT NULL,
  `name`              VARCHAR(150) NOT NULL,
  `description`       VARCHAR(500) DEFAULT NULL,
  `price_usd`         DECIMAL(12,2) NOT NULL,
  `lawyer_amount_usd` DECIMAL(12,2) NOT NULL,
  `platform_fee_usd`  DECIMAL(12,2) NOT NULL,
  `is_active`         TINYINT(1) NOT NULL DEFAULT 1,
  `created_at`        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                      ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_lawyer_services_lawyer` (`lawyer_id`, `is_active`),
  CONSTRAINT `fk_lawyer_services_user`
    FOREIGN KEY (`lawyer_id`) REFERENCES `users`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 8. PAYMENT_ORDERS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `payment_orders` (
  `id`                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`           BIGINT UNSIGNED NOT NULL,
  `case_id`           BIGINT UNSIGNED DEFAULT NULL,
  `concept`           VARCHAR(200) NOT NULL,
  `method`            ENUM('PAGO_MOVIL','TRANSFERENCIA','BINANCE_PAY') NOT NULL,
  `amount_usd`        DECIMAL(12,2) NOT NULL,
  `amount_bs`         DECIMAL(14,2) DEFAULT NULL,
  `rate_used`         DECIMAL(12,4) DEFAULT NULL,
  `is_opening_fee`    TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = cobro de apertura',
  `status`            ENUM('PENDIENTE','REPORTADO','APROBADO','RECHAZADO','CANCELADO','EXPIRADO')
                      NOT NULL DEFAULT 'PENDIENTE',
  `service_id`        BIGINT UNSIGNED DEFAULT NULL,
  `lawyer_id`         BIGINT UNSIGNED DEFAULT NULL,
  `service_name`      VARCHAR(150) DEFAULT NULL,
  `lawyer_amount_usd` DECIMAL(12,2) DEFAULT NULL,
  `platform_fee_usd`  DECIMAL(12,2) DEFAULT NULL,
  `payment_instructions` JSON NULL,
  `reference`         VARCHAR(120) DEFAULT NULL,
  `binance_pay_id`    VARCHAR(60)  DEFAULT NULL,
  `proof_document_id` BIGINT UNSIGNED DEFAULT NULL,
  `paid_at`           DATETIME DEFAULT NULL,
  `reported_at`       DATETIME DEFAULT NULL,
  `reviewed_by`       BIGINT UNSIGNED DEFAULT NULL,
  `reviewed_at`       DATETIME DEFAULT NULL,
  `review_note`       TEXT,
  `expires_at`        DATETIME DEFAULT NULL,
  `created_at`        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                      ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_po_user`   (`user_id`),
  KEY `idx_po_case`   (`case_id`),
  KEY `idx_po_status` (`status`),
  KEY `idx_po_reference` (`reference`),
  KEY `idx_po_proof`  (`proof_document_id`),
  KEY `idx_po_service` (`service_id`),
  KEY `idx_po_lawyer` (`lawyer_id`),
  CONSTRAINT `fk_po_user`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_po_case`
    FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_po_reviewer`
    FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_po_service`
    FOREIGN KEY (`service_id`) REFERENCES `lawyer_services`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_po_lawyer`
    FOREIGN KEY (`lawyer_id`) REFERENCES `users`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 9. LAWYER_COMMISSIONS (deuda del abogado con la plataforma)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `lawyer_commissions` (
  `id`                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `order_id`          BIGINT UNSIGNED NOT NULL,
  `lawyer_id`         BIGINT UNSIGNED NOT NULL,
  `case_id`           BIGINT UNSIGNED DEFAULT NULL,
  `service_id`        BIGINT UNSIGNED DEFAULT NULL,
  `service_name`      VARCHAR(150) DEFAULT NULL,
  `gross_amount`      DECIMAL(12,2) NOT NULL,
  `lawyer_amount`     DECIMAL(12,2) NOT NULL,
  `platform_amount`   DECIMAL(12,2) NOT NULL,
  `status`            ENUM('PENDIENTE','DEUDA','PAGADA','ANULADA')
                      NOT NULL DEFAULT 'PENDIENTE',
  `reported_at`       DATETIME DEFAULT NULL,
  `confirmed_at`      DATETIME DEFAULT NULL,
  `paid_at`           DATETIME DEFAULT NULL,
  `payment_reference` VARCHAR(120) DEFAULT NULL,
  `notes`             VARCHAR(500) DEFAULT NULL,
  `created_at`        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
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

-- ----------------------------------------------------------------
-- 8. APP_SETTINGS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `app_settings` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `setting_key`   VARCHAR(80) NOT NULL,
  `value_json`    MEDIUMTEXT NOT NULL,
  `is_encrypted`  TINYINT(1) NOT NULL DEFAULT 0,
  `updated_by`    BIGINT UNSIGNED DEFAULT NULL,
  `created_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                  ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_settings_key` (`setting_key`),
  CONSTRAINT `fk_settings_user`
    FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 9. AUDIT_LOG
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `audit_log` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`    BIGINT UNSIGNED DEFAULT NULL,
  `action`     VARCHAR(80) NOT NULL,
  `entity`     VARCHAR(50) DEFAULT NULL,
  `entity_id`  BIGINT UNSIGNED DEFAULT NULL,
  `ip_address` VARCHAR(45) DEFAULT NULL,
  `user_agent` VARCHAR(255) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_user`   (`user_id`),
  KEY `idx_audit_date`   (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
