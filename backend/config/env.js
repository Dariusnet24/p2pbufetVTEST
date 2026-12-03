// backend/config/env.js
const { z } = require('zod');
const logger = require('../utils/logger');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  PORT: z.string().default('8080'),

  DB_HOST: z.string().min(1),
  DB_PORT: z.string().default('3306'),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_NAME: z.string().min(1),
  DB_SSL: z.string().optional(),

  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default('8h'),

  IMGBB_API_KEY: z.string().min(10),
  APP_ENCRYPTION_KEY: z.string().length(64),

  FRONTEND_URL: z.string().url().optional(),
  ALLOWED_ORIGINS: z.string().optional()
});

function validateEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    // 🔥 Ya no apagamos el servidor. Solo mostramos un error en los logs.
    logger.error(
      { errors: parsed.error.flatten().fieldErrors }, 
      '⚠️ Advertencia: Faltan variables de entorno o están mal configuradas. El servidor arrancará, pero algunas funciones fallarán.'
    );
    // process.exit(1); // <-- ELIMINADO: No tumbamos el servidor
  }
  return process.env; // Retornamos las variables tal cual
}

module.exports = { validateEnv };
