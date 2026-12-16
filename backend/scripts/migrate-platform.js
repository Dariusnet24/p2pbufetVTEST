// backend/scripts/migrate-platform.js
// Migración de la plataforma: planes, membresías, KYC, referidos,
// pre-aceptación, chat, alertas, notificaciones y políticas.
// Idempotente. Ejecutar con las variables DB_* del entorno.
const crypto = require('crypto');
const mysql = require('mysql2/promise');

function envBool(name, fallback = false) {
  const v = process.env[name];
  if (v === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}

async function connect() {
  const ssl = envBool('DB_SSL', false) ? { rejectUnauthorized: false } : undefined;
  const base = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'p2pburot',
    connectTimeout: 15000
  };
  try {
    return await mysql.createConnection({ ...base, ...(ssl ? { ssl } : {}) });
  } catch (err) {
    if (ssl && ['HANDSHAKE_NO_SSL_SUPPORT', 'ECONNRESET'].includes(err.code)) {
      console.warn('SSL no disponible; reintentando sin SSL');
      return mysql.createConnection(base);
    }
    throw err;
  }
}

async function hasColumn(conn, table, column) {
  const [rows] = await conn.query(
    `SELECT 1 FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [table, column]
  );
  return rows.length > 0;
}

async function addColumn(conn, table, column, definition) {
  if (await hasColumn(conn, table, column)) {
    console.log(`= ${table}.${column} ya existe`);
    return false;
  }
  await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  console.log(`+ ${table}.${column}`);
  return true;
}

async function hasIndex(conn, table, indexName) {
  const [rows] = await conn.query(
    `SELECT 1 FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [table, indexName]
  );
  return rows.length > 0;
}

async function addIndex(conn, table, indexName, definition) {
  if (await hasIndex(conn, table, indexName)) return;
  await conn.query(`ALTER TABLE \`${table}\` ADD ${definition}`);
  console.log(`+ índice ${table}.${indexName}`);
}

const PLANS = [
  {
    code: 'BRONCE', name: 'Bronce', monthly: 30, quarterly: 90, annual: 365,
    maxMarkup: 40, emailAccounts: 0, storage: 30, sort: 1,
    features: {
      payment_route: 'platform',
      support: '48 horas hábiles',
      visibility: 'Estándar',
      corporate_email: false
    }
  },
  {
    code: 'PLATA', name: 'Plata', monthly: 150, quarterly: 420, annual: 1500,
    maxMarkup: 25, emailAccounts: 1, storage: 60, sort: 2,
    features: {
      payment_route: 'lawyer',
      support: '24 horas',
      visibility: 'Prioritaria',
      corporate_email: true
    }
  },
  {
    code: 'ORO', name: 'Oro', monthly: 300, quarterly: 850, annual: 3000,
    maxMarkup: 15, emailAccounts: 3, storage: 120, sort: 3,
    features: {
      payment_route: 'lawyer',
      support: '12 horas',
      visibility: 'Destacada',
      corporate_email: true
    }
  },
  {
    code: 'DIAMANTE', name: 'Diamante', monthly: 1000, quarterly: 2850, annual: 10000,
    maxMarkup: 0, emailAccounts: 5, storage: 250, sort: 4,
    features: {
      payment_route: 'lawyer',
      support: 'Ejecutivo dedicado',
      visibility: 'Máxima',
      corporate_email: true
    }
  }
];

const POLICIES = [
  {
    slug: 'terminos-clientes',
    title: 'Términos y condiciones para clientes',
    audience: 'CLIENT',
    content: `BUFETE CRIPTO — TÉRMINOS PARA CLIENTES\n\n1. Servicio. La plataforma conecta clientes con abogados verificados y ofrece herramientas de gestión documental, comunicación y pago.\n\n2. Precio final. El cliente paga el precio final mostrado por el servicio. El precio final incluye la remuneración del abogado y el cargo de gestión de la plataforma. El desglose interno es confidencial.\n\n3. Asignación. El cliente puede solicitar un abogado mediante su ID único. El abogado debe aceptar el caso; si rechaza o no responde en el plazo, el caso pasa a la cola de asignación administrada por la plataforma.\n\n4. Pre-aceptación. Antes de aceptar, el abogado solo recibe un resumen sin datos personales ni documentos. El cliente acepta que su caso sea revisado de esa forma.\n\n5. Documentos y confidencialidad. Los documentos se almacenan en un espacio privado. El acceso se otorga después de la aceptación del caso y se conserva para el cliente incluso después del cierre, salvo obligaciones legales.\n\n6. KYC. El cliente debe completar la verificación de identidad antes de operar. La información KYC es confidencial y se usa para prevención de fraude y cumplimiento.\n\n7. Pagos. Los pagos deben reportarse con referencia y comprobante. La plataforma puede verificar y aprobar o rechazar el pago.\n\n8. Contacto fuera de la plataforma. El cliente y el abogado se comprometen a mantener la comunicación y pagos dentro de la plataforma. El intento de desviar operaciones puede ser sancionado.\n\n9. Uso indebido. No se permite usar la plataforma para actividades ilícitas, suplantación, acoso o fraude.\n\n10. Modificaciones. La plataforma puede actualizar estos términos; las versiones nuevas se publicarán y podrán requerir nueva aceptación.`
  },
  {
    slug: 'terminos-abogados',
    title: 'Términos y condiciones para abogados',
    audience: 'LAWYER',
    content: `BUFETE CRIPTO — TÉRMINOS PARA ABOGADOS\n\n1. Registro. El abogado debe aportar datos veraces, licencia profesional, especialidades, documentos, fotos y video KYC. La plataforma puede aprobar, rechazar o solicitar información adicional.\n\n2. Tabulador. El abogado envía su tabulador con precios base. La plataforma calcula el recargo del cliente según el plan y el tipo de servicio. Todo servicio y precio debe ser aprobado por el administrador antes de publicarse.\n\n3. Precio base. El precio base del abogado no se descuenta. El recargo se suma al precio final del cliente. El plan establece el tope máximo de recargo y cada servicio tiene su rango mínimo y máximo.\n\n4. Planes y membresías. El abogado paga la membresía del plan elegido. Los planes superiores reducen el recargo máximo y pueden incluir correo corporativo. El incumplimiento puede suspender nuevos cobros y el correo.\n\n5. Cobro. En Bronce el cliente paga a la plataforma y la plataforma paga al abogado su precio base. En Plata, Oro y Diamante el cliente paga directo al abogado y el abogado paga a la plataforma el recargo correspondiente.\n\n6. Pre-aceptación. El abogado recibe un resumen del caso y debe aceptar o rechazar dentro del plazo. No puede acceder a datos personales, documentos ni contacto del cliente antes de aceptar.\n\n7. Confidencialidad. El precio base, los rangos de recargo y la información interna son confidenciales. El abogado no debe revelar el desglose al cliente ni intentar cobrar por fuera de la plataforma.\n\n8. Documentos. El abogado solo accede a documentos de casos aceptados. Su acceso termina cuando el caso se cierra o se revoca.\n\n9. KYC y cumplimiento. El abogado debe mantener su KYC vigente y cumplir las normas profesionales y de prevención de lavado de dinero.\n\n10. Sanciones. El incumplimiento puede generar suspensión, pérdida del plan, bloqueo de cobros, cierre de la cuenta y acciones legales.`
  },
  {
    slug: 'politica-privacidad',
    title: 'Política de privacidad y tratamiento de datos',
    audience: 'ALL',
    content: `BUFETE CRIPTO — POLÍTICA DE PRIVACIDAD\n\nRecopilamos datos de identidad, contacto, documentos, video KYC, información profesional, datos de casos, mensajes y registros de pago con el fin de prestar el servicio, verificar identidad, prevenir fraude y cumplir obligaciones legales.\n\nLos datos se almacenan con medidas de seguridad técnicas y organizativas. El acceso se limita a personal autorizado. Los datos KYC y los documentos del caso se mantienen separados.\n\nEl titular puede solicitar acceso, corrección, exportación o eliminación cuando legalmente proceda. Algunos datos deben conservarse por plazos legales o para la defensa de reclamaciones.\n\nNo vendemos datos personales. Podemos compartir información con proveedores de infraestructura, abogados asignados (solo después de aceptar el caso), autoridades competentes y cuando sea necesario para el servicio.\n\nPara ejercer derechos o presentar consultas, contacta al administrador de la plataforma.`
  },
  {
    slug: 'politica-kyc',
    title: 'Política KYC y prevención de lavado de dinero',
    audience: 'ALL',
    content: `BUFETE CRIPTO — POLÍTICA KYC / AML\n\nLa plataforma exige verificación de identidad a clientes y abogados. La verificación puede incluir documento de identidad, selfie, video, comprobante de residencia, licencia profesional y datos de la firma.\n\nLos documentos KYC son revisados por administradores autorizados. El estado puede ser pendiente, en revisión, requiere información, aprobado o rechazado. La plataforma puede solicitar información adicional o rechazar una solicitud.\n\nLa información KYC se conserva de forma privada y cifrada, con acceso auditado. No se muestra a clientes ni a otros abogados. Se conserva durante la relación y por el plazo legal aplicable.\n\nLos usuarios deben mantener sus datos actualizados y reportar cambios relevantes. La falsificación de documentos o la suplantación de identidad causará rechazo, suspensión y posibles acciones legales.`
  },
  {
    slug: 'politica-pagos',
    title: 'Política de pagos, membresías, recargos y reembolsos',
    audience: 'ALL',
    content: `BUFETE CRIPTO — POLÍTICA DE PAGOS\n\nLos precios se expresan en USD. Los pagos en bolívares se convierten según la tasa indicada por la plataforma. El cliente debe reportar la referencia y el comprobante.\n\nEl precio final de un servicio incluye el precio base del abogado y el recargo de la plataforma. El cliente solo ve el precio final. El abogado recibe su precio base.\n\nEn Bronce la plataforma recibe el pago y paga al abogado su base; la plataforma retiene el recargo. En Plata, Oro y Diamante el cliente paga al abogado y el abogado paga el recargo a la plataforma.\n\nLas membresías se pagan por adelantado. La falta de pago puede suspender nuevos cobros y el correo corporativo. Los servicios rechazados no generan comisión. Los reembolsos o contracargos se ajustan contra el abogado y/o la plataforma según el caso.\n\nLos comprobantes falsos, duplicados o alterados serán rechazados y pueden causar suspensión.`
  },
  {
    slug: 'politica-asignacion',
    title: 'Política de asignación de casos y pre-aceptación',
    audience: 'ALL',
    content: `BUFETE CRIPTO — POLÍTICA DE ASIGNACIÓN\n\nEl cliente puede abrir un caso y elegir un abogado mediante su ID único o dejar que la plataforma lo asigne. El abogado recibe un resumen sin datos personales ni documentos y debe aceptar o rechazar en el plazo configurado (24 a 72 horas).\n\nSi el abogado acepta, obtiene acceso al expediente. Si rechaza o no responde, el caso pasa a la cola de asignación y el administrador busca un abogado especializado. Todo abogado asignado debe aceptar antes de recibir acceso.\n\nLos intentos de contacto fuera de la plataforma, las ofertas directas o el desvío de clientes pueden ser sancionados. La plataforma puede revisar mensajes y alertas para proteger a los usuarios.`
  },
  {
    slug: 'politica-uso-aceptable',
    title: 'Política de uso aceptable',
    audience: 'ALL',
    content: `BUFETE CRIPTO — USO ACEPTABLE\n\nNo se permite: fraude, suplantación, acoso, amenazas, contenido ilegal, difusión de datos personales sin consentimiento, intentos de acceso no autorizado, envío de malware, uso de la plataforma para actividades contrarias a la ley o intentos de eludir las comisiones y controles de seguridad.\n\nEl incumplimiento puede causar suspensión inmediata, cierre de la cuenta y reporte a las autoridades competentes.`
  },
  {
    slug: 'politica-app',
    title: 'Política de la aplicación móvil Android',
    audience: 'ALL',
    content: `BUFETE CRIPTO — APLICACIÓN MÓVIL\n\nLa aplicación Android se distribuye como aplicación web instalable (PWA). Requiere conexión segura HTTPS y un navegador compatible. La app permite consultar casos, documentos, pagos, notificaciones y KYC.\n\nLa instalación es opcional. La app no almacena documentos sensibles completos en el dispositivo. Las sesiones pueden cerrarse remotamente. El uso de cámara requiere permiso expreso del usuario para KYC y documentos.\n\nAlgunas funciones pueden variar según la versión de Android y el navegador. La versión web completa sigue disponible en la PC.`
  },
  {
    slug: 'politica-seguridad',
    title: 'Política de seguridad, backups y retención',
    audience: 'ALL',
    content: `BUFETE CRIPTO — SEGURIDAD Y RETENCIÓN\n\nLa plataforma aplica control de acceso por roles, autenticación, registro de auditoría, cifrado en tránsito y almacenamiento privado. Los documentos del caso son accesibles solo por el cliente, los abogados con acceso activo y administradores autorizados.\n\nEl cliente conserva acceso de solo lectura a sus documentos después del cierre, salvo obligaciones legales. Los abogados pierden el acceso operativo al cerrarse el caso.\n\nSe realizan copias de seguridad y se conservan registros según las obligaciones legales y de defensa de reclamaciones. Los datos KYC se rigen por su propia política.`
  }
];

async function main() {
  const conn = await connect();
  console.log(`Conectado a ${process.env.DB_HOST}/${process.env.DB_NAME}`);

  // ---------------- users ----------------
  const kycWasNew = await addColumn(conn, 'users', 'kyc_status',
    "ENUM('NO_INICIADO','PENDIENTE','EN_REVISION','REQUIERE_INFO','APROBADO','RECHAZADO') NOT NULL DEFAULT 'NO_INICIADO'");
  await addColumn(conn, 'users', 'plan_code', "VARCHAR(20) NOT NULL DEFAULT 'BRONCE'");
  await addColumn(conn, 'users', 'lawyer_public_id', 'VARCHAR(20) DEFAULT NULL');
  await addColumn(conn, 'users', 'preferred_lawyer_id', 'BIGINT UNSIGNED DEFAULT NULL');
  await addColumn(conn, 'users', 'corporate_email', 'VARCHAR(180) DEFAULT NULL');
  await addColumn(conn, 'users', 'email_accounts', 'INT UNSIGNED NOT NULL DEFAULT 0');
  await addColumn(conn, 'users', 'membership_expires_at', 'DATETIME DEFAULT NULL');
  await addColumn(conn, 'users', 'specialties', 'VARCHAR(255) DEFAULT NULL');
  await addColumn(conn, 'users', 'bio', 'TEXT DEFAULT NULL');
  await addColumn(conn, 'users', 'firm_name', 'VARCHAR(150) DEFAULT NULL');
  await addColumn(conn, 'users', 'bar_license', 'VARCHAR(80) DEFAULT NULL');
  await addIndex(conn, 'users', 'idx_users_public_id', 'UNIQUE KEY `idx_users_public_id` (`lawyer_public_id`)');
  await addIndex(conn, 'users', 'idx_users_plan', 'KEY `idx_users_plan` (`plan_code`)');

  // Los usuarios existentes se consideran verificados por migración; los
  // nuevos usuarios deben enviar KYC. Solo se hace al crear la columna.
  if (kycWasNew) {
    await conn.query("UPDATE users SET kyc_status = 'APROBADO' WHERE kyc_status = 'NO_INICIADO'");
    console.log('~ usuarios existentes marcados APROBADO (grandfathering)');
  }

  // IDs públicos para abogados existentes
  const [lawyers] = await conn.query(
    "SELECT id FROM users WHERE role = 'lawyer' AND (lawyer_public_id IS NULL OR lawyer_public_id = '')"
  );
  for (const lawyer of lawyers) {
    let code;
    do {
      code = 'ABG-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      const [dup] = await conn.query('SELECT 1 FROM users WHERE lawyer_public_id = ? LIMIT 1', [code]);
      if (!dup.length) break;
    } while (true);
    await conn.query('UPDATE users SET lawyer_public_id = ? WHERE id = ?', [code, lawyer.id]);
    console.log(`+ ID público ${code} para abogado ${lawyer.id}`);
  }

  // ---------------- cases ----------------
  await addColumn(conn, 'cases', 'referral_lawyer_id', 'BIGINT UNSIGNED DEFAULT NULL');
  await addColumn(conn, 'cases', 'referral_code', 'VARCHAR(20) DEFAULT NULL');
  await addColumn(conn, 'cases', 'source', "ENUM('DIRECTO','REFERIDO','COLA') NOT NULL DEFAULT 'DIRECTO'");
  await addIndex(conn, 'cases', 'idx_cases_referral', 'KEY `idx_cases_referral` (`referral_lawyer_id`)');

  // ---------------- lawyer_services ----------------
  await addColumn(conn, 'lawyer_services', 'base_price_usd', 'DECIMAL(12,2) DEFAULT NULL');
  await addColumn(conn, 'lawyer_services', 'service_type', "VARCHAR(30) NOT NULL DEFAULT 'OTRO'");
  await addColumn(conn, 'lawyer_services', 'min_markup_pct', 'DECIMAL(6,2) DEFAULT NULL');
  await addColumn(conn, 'lawyer_services', 'max_markup_pct', 'DECIMAL(6,2) DEFAULT NULL');
  await addColumn(conn, 'lawyer_services', 'markup_pct', 'DECIMAL(6,2) DEFAULT NULL');
  await addColumn(conn, 'lawyer_services', 'approval_status',
    "ENUM('PENDIENTE','APROBADO','RECHAZADO','INACTIVO') NOT NULL DEFAULT 'APROBADO'");
  await addColumn(conn, 'lawyer_services', 'admin_note', 'VARCHAR(500) DEFAULT NULL');
  await conn.query(
    `UPDATE lawyer_services
        SET base_price_usd = COALESCE(base_price_usd, lawyer_amount_usd),
            markup_pct = COALESCE(markup_pct,
              CASE WHEN price_usd > 0 THEN ROUND((platform_fee_usd / price_usd) * 100, 2) ELSE 0 END)
      WHERE base_price_usd IS NULL OR markup_pct IS NULL`
  );

  await addColumn(conn, 'payment_orders', 'payment_route',
    "ENUM('PLATFORM','LAWYER') NOT NULL DEFAULT 'LAWYER'");
  await conn.query(
    "UPDATE payment_orders SET payment_route = 'PLATFORM' WHERE is_opening_fee = 1 AND payment_route = 'LAWYER'"
  );

  // ---------------- new tables ----------------
  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`plans\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`code\` VARCHAR(30) NOT NULL,
      \`name\` VARCHAR(80) NOT NULL,
      \`monthly_price\` DECIMAL(12,2) NOT NULL,
      \`quarterly_price\` DECIMAL(12,2) NOT NULL,
      \`annual_price\` DECIMAL(12,2) NOT NULL,
      \`max_markup_pct\` DECIMAL(6,2) NOT NULL DEFAULT 0,
      \`email_accounts\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`storage_limit_mb\` INT UNSIGNED NOT NULL DEFAULT 30,
      \`features\` JSON DEFAULT NULL,
      \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`sort_order\` INT NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_plans_code\` (\`code\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`memberships\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`user_id\` BIGINT UNSIGNED NOT NULL,
      \`plan_code\` VARCHAR(30) NOT NULL,
      \`cycle\` ENUM('MONTHLY','QUARTERLY','ANNUAL') NOT NULL DEFAULT 'MONTHLY',
      \`amount_usd\` DECIMAL(12,2) NOT NULL,
      \`status\` ENUM('PENDIENTE','PAGADA','VENCIDA','CANCELADA') NOT NULL DEFAULT 'PENDIENTE',
      \`starts_at\` DATETIME DEFAULT NULL,
      \`expires_at\` DATETIME DEFAULT NULL,
      \`paid_at\` DATETIME DEFAULT NULL,
      \`reference\` VARCHAR(120) DEFAULT NULL,
      \`created_by\` BIGINT UNSIGNED DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_memberships_user\` (\`user_id\`),
      KEY \`idx_memberships_status\` (\`status\`),
      CONSTRAINT \`fk_memberships_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`kyc_submissions\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`user_id\` BIGINT UNSIGNED NOT NULL,
      \`role\` ENUM('client','lawyer','admin') NOT NULL,
      \`status\` ENUM('NO_INICIADO','PENDIENTE','EN_REVISION','REQUIERE_INFO','APROBADO','RECHAZADO') NOT NULL DEFAULT 'PENDIENTE',
      \`full_name\` VARCHAR(150) DEFAULT NULL,
      \`document_type\` VARCHAR(30) DEFAULT NULL,
      \`document_number\` VARCHAR(50) DEFAULT NULL,
      \`phone\` VARCHAR(30) DEFAULT NULL,
      \`address\` VARCHAR(300) DEFAULT NULL,
      \`professional_data\` JSON DEFAULT NULL,
      \`document_keys\` JSON DEFAULT NULL,
      \`video_key\` VARCHAR(255) DEFAULT NULL,
      \`photo_key\` VARCHAR(255) DEFAULT NULL,
      \`notes\` TEXT,
      \`review_note\` TEXT,
      \`submitted_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`reviewed_at\` DATETIME DEFAULT NULL,
      \`reviewer_id\` BIGINT UNSIGNED DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_kyc_user\` (\`user_id\`),
      KEY \`idx_kyc_status\` (\`status\`),
      KEY \`idx_kyc_role\` (\`role\`),
      CONSTRAINT \`fk_kyc_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_kyc_reviewer\` FOREIGN KEY (\`reviewer_id\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`policies\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`slug\` VARCHAR(80) NOT NULL,
      \`title\` VARCHAR(200) NOT NULL,
      \`audience\` ENUM('ALL','CLIENT','LAWYER') NOT NULL DEFAULT 'ALL',
      \`content\` MEDIUMTEXT NOT NULL,
      \`version\` VARCHAR(20) NOT NULL DEFAULT '1',
      \`is_published\` TINYINT(1) NOT NULL DEFAULT 1,
      \`updated_by\` BIGINT UNSIGNED DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_policies_slug\` (\`slug\`),
      CONSTRAINT \`fk_policies_user\` FOREIGN KEY (\`updated_by\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`policy_acceptances\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`user_id\` BIGINT UNSIGNED NOT NULL,
      \`policy_id\` BIGINT UNSIGNED NOT NULL,
      \`version\` VARCHAR(20) NOT NULL,
      \`ip_address\` VARCHAR(45) DEFAULT NULL,
      \`accepted_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_policy_acceptance\` (\`user_id\`, \`policy_id\`, \`version\`),
      CONSTRAINT \`fk_pa_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_pa_policy\` FOREIGN KEY (\`policy_id\`) REFERENCES \`policies\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`case_preacceptances\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`case_id\` BIGINT UNSIGNED NOT NULL,
      \`lawyer_id\` BIGINT UNSIGNED NOT NULL,
      \`status\` ENUM('PENDIENTE','ACEPTADO','RECHAZADO','EXPIRADO') NOT NULL DEFAULT 'PENDIENTE',
      \`summary\` JSON DEFAULT NULL,
      \`expires_at\` DATETIME NOT NULL,
      \`responded_at\` DATETIME DEFAULT NULL,
      \`reason\` VARCHAR(600) DEFAULT NULL,
      \`created_by\` BIGINT UNSIGNED DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_preaccept_case\` (\`case_id\`),
      KEY \`idx_preaccept_lawyer\` (\`lawyer_id\`, \`status\`),
      CONSTRAINT \`fk_preaccept_case\` FOREIGN KEY (\`case_id\`) REFERENCES \`cases\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_preaccept_lawyer\` FOREIGN KEY (\`lawyer_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`case_messages\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`case_id\` BIGINT UNSIGNED NOT NULL,
      \`sender_id\` BIGINT UNSIGNED NOT NULL,
      \`content\` TEXT NOT NULL,
      \`flagged\` TINYINT(1) NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_messages_case\` (\`case_id\`, \`created_at\`),
      CONSTRAINT \`fk_messages_case\` FOREIGN KEY (\`case_id\`) REFERENCES \`cases\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_messages_sender\` FOREIGN KEY (\`sender_id\`) REFERENCES \`users\`(\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`chat_alerts\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`case_id\` BIGINT UNSIGNED NOT NULL,
      \`message_id\` BIGINT UNSIGNED NOT NULL,
      \`sender_id\` BIGINT UNSIGNED NOT NULL,
      \`reason\` VARCHAR(255) NOT NULL,
      \`matched_text\` VARCHAR(500) DEFAULT NULL,
      \`status\` ENUM('NUEVO','REVISADO') NOT NULL DEFAULT 'NUEVO',
      \`reviewed_by\` BIGINT UNSIGNED DEFAULT NULL,
      \`reviewed_at\` DATETIME DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_alerts_status\` (\`status\`),
      KEY \`idx_alerts_case\` (\`case_id\`),
      CONSTRAINT \`fk_alert_case\` FOREIGN KEY (\`case_id\`) REFERENCES \`cases\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_alert_message\` FOREIGN KEY (\`message_id\`) REFERENCES \`case_messages\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`lawyer_payouts\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`order_id\` BIGINT UNSIGNED NOT NULL,
      \`lawyer_id\` BIGINT UNSIGNED NOT NULL,
      \`case_id\` BIGINT UNSIGNED DEFAULT NULL,
      \`amount_usd\` DECIMAL(12,2) NOT NULL,
      \`status\` ENUM('PENDIENTE','PAGADA','ANULADA') NOT NULL DEFAULT 'PENDIENTE',
      \`paid_at\` DATETIME DEFAULT NULL,
      \`reference\` VARCHAR(120) DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_payout_order\` (\`order_id\`),
      KEY \`idx_payout_lawyer\` (\`lawyer_id\`, \`status\`),
      CONSTRAINT \`fk_payout_order\` FOREIGN KEY (\`order_id\`) REFERENCES \`payment_orders\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_payout_lawyer\` FOREIGN KEY (\`lawyer_id\`) REFERENCES \`users\`(\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`notifications\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`user_id\` BIGINT UNSIGNED NOT NULL,
      \`type\` VARCHAR(50) NOT NULL,
      \`title\` VARCHAR(200) NOT NULL,
      \`body\` VARCHAR(1000) DEFAULT NULL,
      \`link\` VARCHAR(300) DEFAULT NULL,
      \`is_read\` TINYINT(1) NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_notifications_user\` (\`user_id\`, \`is_read\`),
      CONSTRAINT \`fk_notifications_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // ---------------- seed plans ----------------
  for (const p of PLANS) {
    await conn.query(
      `INSERT INTO plans
        (code, name, monthly_price, quarterly_price, annual_price, max_markup_pct,
         email_accounts, storage_limit_mb, features, is_active, sort_order)
       VALUES (?,?,?,?,?,?,?,?,?,1,?)
       ON DUPLICATE KEY UPDATE
         name = VALUES(name),
         monthly_price = VALUES(monthly_price),
         quarterly_price = VALUES(quarterly_price),
         annual_price = VALUES(annual_price),
         max_markup_pct = VALUES(max_markup_pct),
         email_accounts = VALUES(email_accounts),
         storage_limit_mb = VALUES(storage_limit_mb),
         features = VALUES(features),
         sort_order = VALUES(sort_order)`,
      [p.code, p.name, p.monthly, p.quarterly, p.annual, p.maxMarkup,
        p.emailAccounts, p.storage, JSON.stringify(p.features), p.sort]
    );
  }
  console.log('= planes base cargados');

  // ---------------- seed policies ----------------
  for (const p of POLICIES) {
    await conn.query(
      `INSERT INTO policies (slug, title, audience, content, version, is_published)
       VALUES (?,?,?,?,'1',1)
       ON DUPLICATE KEY UPDATE slug = slug`,
      [p.slug, p.title, p.audience, p.content]
    );
  }
  console.log('= políticas base cargadas');

  await conn.end();
  console.log('✅ Migración de plataforma finalizada');
}

main().catch((err) => {
  console.error(err.code || '', err.message);
  process.exit(1);
});
