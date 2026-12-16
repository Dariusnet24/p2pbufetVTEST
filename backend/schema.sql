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
  `plan_code`       VARCHAR(20) NOT NULL DEFAULT 'BRONCE',
  `kyc_status`      ENUM('NO_INICIADO','PENDIENTE','EN_REVISION','REQUIERE_INFO','APROBADO','RECHAZADO')
                    NOT NULL DEFAULT 'NO_INICIADO',
  `lawyer_public_id` VARCHAR(20) DEFAULT NULL,
  `preferred_lawyer_id` BIGINT UNSIGNED DEFAULT NULL,
  `corporate_email` VARCHAR(180) DEFAULT NULL,
  `email_accounts`  INT UNSIGNED NOT NULL DEFAULT 0,
  `membership_expires_at` DATETIME DEFAULT NULL,
  `specialties`     VARCHAR(255) DEFAULT NULL,
  `bio`             TEXT,
  `firm_name`       VARCHAR(150) DEFAULT NULL,
  `bar_license`     VARCHAR(80) DEFAULT NULL,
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
  UNIQUE KEY `idx_users_public_id` (`lawyer_public_id`),
  KEY `idx_users_role` (`role`),
  KEY `idx_users_plan` (`plan_code`),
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
  `referral_lawyer_id` BIGINT UNSIGNED DEFAULT NULL,
  `referral_code`  VARCHAR(20) DEFAULT NULL,
  `source`         ENUM('DIRECTO','REFERIDO','COLA') NOT NULL DEFAULT 'DIRECTO',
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
  `base_price_usd`    DECIMAL(12,2) DEFAULT NULL,
  `service_type`      VARCHAR(30) NOT NULL DEFAULT 'OTRO',
  `min_markup_pct`    DECIMAL(6,2) DEFAULT NULL,
  `max_markup_pct`    DECIMAL(6,2) DEFAULT NULL,
  `markup_pct`        DECIMAL(6,2) DEFAULT NULL,
  `approval_status`   ENUM('PENDIENTE','APROBADO','RECHAZADO','INACTIVO') NOT NULL DEFAULT 'APROBADO',
  `admin_note`        VARCHAR(500) DEFAULT NULL,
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
  `payment_route`     ENUM('PLATFORM','LAWYER') NOT NULL DEFAULT 'LAWYER',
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

-- ----------------------------------------------------------------
-- 10. PLANS / MEMBERSHIPS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `plans` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(30) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `monthly_price` DECIMAL(12,2) NOT NULL,
  `quarterly_price` DECIMAL(12,2) NOT NULL,
  `annual_price` DECIMAL(12,2) NOT NULL,
  `max_markup_pct` DECIMAL(6,2) NOT NULL DEFAULT 0,
  `email_accounts` INT UNSIGNED NOT NULL DEFAULT 0,
  `storage_limit_mb` INT UNSIGNED NOT NULL DEFAULT 30,
  `features` JSON DEFAULT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_plans_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `memberships` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `plan_code` VARCHAR(30) NOT NULL,
  `cycle` ENUM('MONTHLY','QUARTERLY','ANNUAL') NOT NULL DEFAULT 'MONTHLY',
  `amount_usd` DECIMAL(12,2) NOT NULL,
  `status` ENUM('PENDIENTE','PAGADA','VENCIDA','CANCELADA') NOT NULL DEFAULT 'PENDIENTE',
  `starts_at` DATETIME DEFAULT NULL,
  `expires_at` DATETIME DEFAULT NULL,
  `paid_at` DATETIME DEFAULT NULL,
  `reference` VARCHAR(120) DEFAULT NULL,
  `created_by` BIGINT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_memberships_user` (`user_id`),
  KEY `idx_memberships_status` (`status`),
  CONSTRAINT `fk_memberships_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 11. KYC
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `kyc_submissions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `role` ENUM('client','lawyer','admin') NOT NULL,
  `status` ENUM('NO_INICIADO','PENDIENTE','EN_REVISION','REQUIERE_INFO','APROBADO','RECHAZADO') NOT NULL DEFAULT 'PENDIENTE',
  `full_name` VARCHAR(150) DEFAULT NULL,
  `document_type` VARCHAR(30) DEFAULT NULL,
  `document_number` VARCHAR(50) DEFAULT NULL,
  `phone` VARCHAR(30) DEFAULT NULL,
  `address` VARCHAR(300) DEFAULT NULL,
  `professional_data` JSON DEFAULT NULL,
  `document_keys` JSON DEFAULT NULL,
  `video_key` VARCHAR(255) DEFAULT NULL,
  `photo_key` VARCHAR(255) DEFAULT NULL,
  `notes` TEXT,
  `review_note` TEXT,
  `submitted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `reviewed_at` DATETIME DEFAULT NULL,
  `reviewer_id` BIGINT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_kyc_user` (`user_id`),
  KEY `idx_kyc_status` (`status`),
  KEY `idx_kyc_role` (`role`),
  CONSTRAINT `fk_kyc_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_kyc_reviewer` FOREIGN KEY (`reviewer_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 12. POLICIES
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `policies` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(80) NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `audience` ENUM('ALL','CLIENT','LAWYER') NOT NULL DEFAULT 'ALL',
  `content` MEDIUMTEXT NOT NULL,
  `version` VARCHAR(20) NOT NULL DEFAULT '1',
  `is_published` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_by` BIGINT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_policies_slug` (`slug`),
  CONSTRAINT `fk_policies_user` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `policy_acceptances` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `policy_id` BIGINT UNSIGNED NOT NULL,
  `version` VARCHAR(20) NOT NULL,
  `ip_address` VARCHAR(45) DEFAULT NULL,
  `accepted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_policy_acceptance` (`user_id`, `policy_id`, `version`),
  CONSTRAINT `fk_pa_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_pa_policy` FOREIGN KEY (`policy_id`) REFERENCES `policies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------
-- 13. PRE-ACEPTACIONES / CHAT / ALERTAS / PAGOS A ABOGADOS / NOTIFICACIONES
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `case_preacceptances` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `case_id` BIGINT UNSIGNED NOT NULL,
  `lawyer_id` BIGINT UNSIGNED NOT NULL,
  `status` ENUM('PENDIENTE','ACEPTADO','RECHAZADO','EXPIRADO') NOT NULL DEFAULT 'PENDIENTE',
  `summary` JSON DEFAULT NULL,
  `expires_at` DATETIME NOT NULL,
  `responded_at` DATETIME DEFAULT NULL,
  `reason` VARCHAR(600) DEFAULT NULL,
  `created_by` BIGINT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_preaccept_case` (`case_id`),
  KEY `idx_preaccept_lawyer` (`lawyer_id`, `status`),
  CONSTRAINT `fk_preaccept_case` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_preaccept_lawyer` FOREIGN KEY (`lawyer_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `case_messages` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `case_id` BIGINT UNSIGNED NOT NULL,
  `sender_id` BIGINT UNSIGNED NOT NULL,
  `content` TEXT NOT NULL,
  `flagged` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_messages_case` (`case_id`, `created_at`),
  CONSTRAINT `fk_messages_case` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_messages_sender` FOREIGN KEY (`sender_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `chat_alerts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `case_id` BIGINT UNSIGNED NOT NULL,
  `message_id` BIGINT UNSIGNED NOT NULL,
  `sender_id` BIGINT UNSIGNED NOT NULL,
  `reason` VARCHAR(255) NOT NULL,
  `matched_text` VARCHAR(500) DEFAULT NULL,
  `status` ENUM('NUEVO','REVISADO') NOT NULL DEFAULT 'NUEVO',
  `reviewed_by` BIGINT UNSIGNED DEFAULT NULL,
  `reviewed_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_alerts_status` (`status`),
  KEY `idx_alerts_case` (`case_id`),
  CONSTRAINT `fk_alert_case` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_alert_message` FOREIGN KEY (`message_id`) REFERENCES `case_messages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lawyer_payouts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `order_id` BIGINT UNSIGNED NOT NULL,
  `lawyer_id` BIGINT UNSIGNED NOT NULL,
  `case_id` BIGINT UNSIGNED DEFAULT NULL,
  `amount_usd` DECIMAL(12,2) NOT NULL,
  `status` ENUM('PENDIENTE','PAGADA','ANULADA') NOT NULL DEFAULT 'PENDIENTE',
  `paid_at` DATETIME DEFAULT NULL,
  `reference` VARCHAR(120) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_payout_order` (`order_id`),
  KEY `idx_payout_lawyer` (`lawyer_id`, `status`),
  CONSTRAINT `fk_payout_order` FOREIGN KEY (`order_id`) REFERENCES `payment_orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_payout_lawyer` FOREIGN KEY (`lawyer_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `type` VARCHAR(50) NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `body` VARCHAR(1000) DEFAULT NULL,
  `link` VARCHAR(300) DEFAULT NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user` (`user_id`, `is_read`),
  CONSTRAINT `fk_notifications_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
