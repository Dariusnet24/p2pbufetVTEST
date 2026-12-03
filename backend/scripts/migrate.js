#!/usr/bin/env node
// backend/scripts/migrate.js
// Migración idempotente para la refactorización de almacenamiento y seguridad.
// Uso:
//   npm run db:migrate:dry   (muestra el SQL sin aplicar nada)
//   npm run db:migrate       (aplica los cambios)
//
// Es seguro ejecutarlo varias veces: comprueba information_schema antes de
// cada ALTER y nunca elimina datos.

require('dotenv').config();

const mysql = require('mysql2/promise');

const DRY_RUN = process.argv.includes('--dry-run');

function sslConfig() {
  if (String(process.env.DB_SSL).toLowerCase() !== 'true') return undefined;
  return { rejectUnauthorized: false };
}

function log(msg) {
  // eslint-disable-next-line no-console
  console.log(`${DRY_RUN ? '[dry-run] ' : ''}${msg}`);
}

async function tableExists(conn, table) {
  const [rows] = await conn.execute(
    `SELECT 1 FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1`,
    [table]
  );
  return rows.length > 0;
}

async function columnInfo(conn, table, column) {
  const [rows] = await conn.execute(
    `SELECT IS_NULLABLE, COLUMN_TYPE, COLUMN_DEFAULT FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
      LIMIT 1`,
    [table, column]
  );
  return rows[0] || null;
}

async function indexExists(conn, table, index) {
  const [rows] = await conn.execute(
    `SELECT 1 FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?
      LIMIT 1`,
    [table, index]
  );
  return rows.length > 0;
}

async function addColumn(conn, table, column, definition) {
  const existing = await columnInfo(conn, table, column);
  if (existing) {
    log(`= ${table}.${column} ya existe`);
    return false;
  }
  const sql = `ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`;
  log(`+ ${sql}`);
  if (!DRY_RUN) await conn.query(sql);
  return true;
}

async function addIndex(conn, table, index, definition) {
  if (await indexExists(conn, table, index)) {
    log(`= índice ${table}.${index} ya existe`);
    return false;
  }
  const sql = `ALTER TABLE \`${table}\` ADD ${definition}`;
  log(`+ ${sql}`);
  if (!DRY_RUN) await conn.query(sql);
  return true;
}

async function dropColumn(conn, table, column) {
  if (!(await columnInfo(conn, table, column))) {
    log(`= ${table}.${column} ya no existe`);
    return false;
  }
  const sql = `ALTER TABLE \`${table}\` DROP COLUMN \`${column}\``;
  log(`- ${sql}`);
  if (!DRY_RUN) await conn.query(sql);
  return true;
}

async function connect() {
  const base = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    multipleStatements: false,
    timezone: 'Z',
    connectTimeout: 15000
  };

  const ssl = sslConfig();
  if (!ssl) return mysql.createConnection(base);

  try {
    return await mysql.createConnection({ ...base, ssl });
  } catch (err) {
    const noSsl =
      err.code === 'HANDSHAKE_NO_SSL_SUPPORT' ||
      /does not support secure connection/i.test(err.message || '');
    if (!noSsl) throw err;

    log('⚠️ MySQL no soporta SSL; se conecta sin cifrar para la migración');
    return mysql.createConnection(base);
  }
}

async function main() {
  const conn = await connect();

  log(`Conectado a ${process.env.DB_HOST}/${process.env.DB_NAME}`);

  const requiredTables = ['users', 'cases', 'documents', 'payment_orders', 'app_settings'];
  for (const table of requiredTables) {
    if (!(await tableExists(conn, table))) {
      throw new Error(`Falta la tabla "${table}". Ejecuta schema.sql primero.`);
    }
  }

  // ------------------------------------------------------------------
  // 0) cases: cuota de almacenamiento por expediente
  // ------------------------------------------------------------------
  await addColumn(
    conn,
    'cases',
    'storage_limit_mb',
    'INT UNSIGNED NOT NULL DEFAULT 30'
  );

  // Si la columna ya existía con el default anterior (100), lo actualiza a 30
  // sin tocar los límites personalizados de cada expediente.
  const limitColumn = await columnInfo(conn, 'cases', 'storage_limit_mb');
  if (limitColumn && Number(limitColumn.COLUMN_DEFAULT) !== 30) {
    log('~ cases.storage_limit_mb: default 30 MB');
    if (!DRY_RUN) {
      await conn.query(
        'ALTER TABLE `cases` MODIFY COLUMN `storage_limit_mb` INT UNSIGNED NOT NULL DEFAULT 30'
      );
    }
  } else if (limitColumn) {
    log('= cases.storage_limit_mb ya tiene default 30 MB');
  }

  // ------------------------------------------------------------------
  // 1) users: perfil, avatar propio, revocación de sesiones, activación
  // ------------------------------------------------------------------
  await addColumn(conn, 'users', 'birth_date', 'DATE DEFAULT NULL');
  await addColumn(conn, 'users', 'avatar_url', 'VARCHAR(500) DEFAULT NULL');
  await addColumn(conn, 'users', 'avatar_delete_url', 'VARCHAR(500) DEFAULT NULL');
  await addColumn(conn, 'users', 'avatar_storage_key', 'VARCHAR(255) DEFAULT NULL');
  await addColumn(conn, 'users', 'payment_settings', 'JSON DEFAULT NULL');
  await addColumn(conn, 'users', 'token_version', 'INT UNSIGNED NOT NULL DEFAULT 0');
  await addColumn(conn, 'users', 'activation_token', 'VARCHAR(64) DEFAULT NULL');
  await addColumn(conn, 'users', 'activation_expires_at', 'DATETIME DEFAULT NULL');
  await addColumn(conn, 'users', 'password_set_at', 'DATETIME DEFAULT NULL');
  await addIndex(conn, 'users', 'idx_users_activation_token', 'KEY `idx_users_activation_token` (`activation_token`)');

  // ------------------------------------------------------------------
  // 2) documents: almacenamiento propio (sin ImgBB)
  // ------------------------------------------------------------------
  await addColumn(conn, 'documents', 'file_size_bytes', 'INT UNSIGNED DEFAULT NULL');
  await addColumn(conn, 'documents', 'storage_driver', "VARCHAR(20) DEFAULT NULL");
  await addColumn(conn, 'documents', 'storage_key', 'VARCHAR(255) DEFAULT NULL');
  await addColumn(conn, 'documents', 'sha256', 'CHAR(64) DEFAULT NULL');
  await addIndex(conn, 'documents', 'uq_docs_storage_key', 'UNIQUE KEY `uq_docs_storage_key` (`storage_key`)');
  await addIndex(conn, 'documents', 'idx_docs_storage_driver', 'KEY `idx_docs_storage_driver` (`storage_driver`)');

  // 2b) documents.doc_type: el ENUM de producción puede ser antiguo y no
  // incluir PRUEBA_CLIENTE / DOCUMENTO_ABOGADO. MySQL guarda '' en silencio
  // para valores no permitidos, rompiendo las carpetas de la bóveda.
  const REQUIRED_DOC_TYPES = [
    'CITACION_CICPC',
    'CITACION_FISCALIA',
    'COMPROBANTE_BANCARIO',
    'CONTRATO',
    'NDA',
    'ESCRITO',
    'EVIDENCIA_P2P',
    'PRUEBA_CLIENTE',
    'DOCUMENTO_ABOGADO',
    'OTRO'
  ];
  const docTypeInfo = await columnInfo(conn, 'documents', 'doc_type');
  if (docTypeInfo) {
    const missing = REQUIRED_DOC_TYPES.filter(
      (value) => !String(docTypeInfo.COLUMN_TYPE).includes(`'${value}'`)
    );

    if (missing.length) {
      log(`~ documents.doc_type añade valores: ${missing.join(', ')}`);
      if (!DRY_RUN) {
        await conn.query(
          "ALTER TABLE `documents` MODIFY COLUMN `doc_type` ENUM(" +
          REQUIRED_DOC_TYPES.map((v) => `'${v}'`).join(',') +
          ") NOT NULL DEFAULT 'OTRO'"
        );
      }
    } else {
      log('= documents.doc_type ya tiene todos los valores');
    }

    const [emptyTypes] = await conn.execute(
      "SELECT COUNT(*) AS n FROM documents WHERE doc_type = ''"
    );
    if (Number(emptyTypes[0].n) > 0) {
      log(`~ ${emptyTypes[0].n} documento(s) con doc_type vacío -> OTRO`);
      if (!DRY_RUN) {
        await conn.query("UPDATE `documents` SET `doc_type` = 'OTRO' WHERE `doc_type` = ''");
      }
    }
  }

  // 2c) Eliminar restos de ImgBB: documentos sin archivo local y columnas
  const imgbbColumn = await columnInfo(conn, 'documents', 'imgbb_url');
  if (imgbbColumn) {
    const [legacyDocs] = await conn.execute(
      `SELECT COUNT(*) AS n FROM documents
        WHERE storage_key IS NULL AND imgbb_url IS NOT NULL`
    );
    if (Number(legacyDocs[0].n) > 0) {
      log(`- Eliminando ${legacyDocs[0].n} documento(s) legado(s) sin archivo local`);
      if (!DRY_RUN) {
        await conn.query('SET FOREIGN_KEY_CHECKS = 0');
        await conn.query(
          'DELETE FROM `documents` WHERE `storage_key` IS NULL AND `imgbb_url` IS NOT NULL'
        );
        await conn.query('SET FOREIGN_KEY_CHECKS = 1');
      }
    }

    for (const column of [
      'imgbb_id',
      'imgbb_url',
      'imgbb_display_url',
      'imgbb_delete_url',
      'imgbb_thumb_url'
    ]) {
      await dropColumn(conn, 'documents', column);
    }
  } else {
    log('= documents no tiene columnas de ImgBB');
  }

  // ------------------------------------------------------------------
  // 3) payment_orders: estado CANCELADO + índices de referencia
  // ------------------------------------------------------------------
  const statusInfo = await columnInfo(conn, 'payment_orders', 'status');
  if (statusInfo && !String(statusInfo.COLUMN_TYPE).includes('CANCELADO')) {
    log('~ payment_orders.status añade el valor CANCELADO');
    if (!DRY_RUN) {
      await conn.query(
        "ALTER TABLE `payment_orders` MODIFY COLUMN `status` " +
        "ENUM('PENDIENTE','REPORTADO','APROBADO','RECHAZADO','CANCELADO','EXPIRADO') " +
        "NOT NULL DEFAULT 'PENDIENTE'"
      );
    }
  } else {
    log('= payment_orders.status ya admite CANCELADO');
  }
  await addIndex(conn, 'payment_orders', 'idx_po_reference', 'KEY `idx_po_reference` (`reference`)');
  await addIndex(conn, 'payment_orders', 'idx_po_proof', 'KEY `idx_po_proof` (`proof_document_id`)');

  // ------------------------------------------------------------------
  // 4) app_settings: configuración de pagos por defecto
  // ------------------------------------------------------------------
  const [settingsRows] = await conn.execute(
    `SELECT 1 FROM app_settings WHERE setting_key = 'payments' LIMIT 1`
  );
  if (!settingsRows.length) {
    const defaults = {
      exchange_rate_bs_per_usd: 0,
      opening_fee_usd: 10,
      PAGO_MOVIL: { enabled: false, instructions: {} },
      TRANSFERENCIA: { enabled: false, instructions: {} },
      BINANCE_PAY: { enabled: false, instructions: {} },
      services_pricing: {}
    };
    log('+ Insertando app_settings.payments por defecto');
    if (!DRY_RUN) {
      await conn.execute(
        `INSERT INTO app_settings (setting_key, value_json, is_encrypted)
         VALUES ('payments', ?, 0)`,
        [JSON.stringify(defaults)]
      );
    }
  } else {
    log('= app_settings.payments ya existe');
  }

  await conn.end();
  log('✅ Migración finalizada');
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('❌ Migración falló:', err.message);
  process.exit(1);
});
