#!/usr/bin/env node
// backend/scripts/smoke.js
// Prueba de humo SIN base de datos: arranca Express en un puerto efímero y
// verifica CORS, cabeceras de seguridad, autenticación y rutas 404.
// `bcrypt` se sustituye por un stub para poder ejecutar en cualquier Node.

const http = require('node:http');
const path = require('node:path');
const os = require('node:os');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-'.padEnd(48, 'x');
process.env.REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || 'refresh-secret-'.padEnd(48, 'y');
process.env.MEDIA_URL_SECRET = process.env.MEDIA_URL_SECRET || 'media-secret-'.padEnd(48, 'z');
process.env.APP_ENCRYPTION_KEY = process.env.APP_ENCRYPTION_KEY || 'a'.repeat(64);
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.DB_PORT || '3399';
process.env.DB_USER = process.env.DB_USER || 'test';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test';
process.env.DB_NAME = process.env.DB_NAME || 'test';
process.env.STORAGE_DIR = process.env.STORAGE_DIR || path.join(os.tmpdir(), 'bufete-smoke-storage');
process.env.ALLOWED_ORIGINS = 'https://www.gdlegalcorp.com';

// Stub de bcrypt (módulo nativo) para no requerir compilación.
const Module = require('node:module');
const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'bcrypt') {
    return {
      hash: async () => '$2b$12$stub',
      compare: async () => true
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { app } = require('../server');

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  // eslint-disable-next-line no-console
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function request(server, { method = 'GET', path: urlPath, headers = {}, body = null }) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: urlPath, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, body: text, json });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

(async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const health = await request(server, { path: '/api/health' });
    check('GET /api/health responde 200', health.status === 200 && health.json?.status === 'ok');

    const unauth = await request(server, { path: '/api/documents/1/download' });
    check('descarga sin token => 401', unauth.status === 401 && Boolean(unauth.json?.error));
    check('respuesta API sin caché', String(unauth.headers['cache-control'] || '').includes('no-store'));

    check(
      'cabecera X-Content-Type-Options',
      unauth.headers['x-content-type-options'] === 'nosniff'
    );
    check(
      'Content-Security-Policy presente',
      Boolean(unauth.headers['content-security-policy'])
    );

    const preflight = await request(server, {
      method: 'OPTIONS',
      path: '/api/auth/login',
      headers: {
        Origin: 'https://www.gdlegalcorp.com',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,authorization'
      }
    });
    check(
      'preflight gdlegalcorp.com permitido',
      preflight.status === 204 &&
        preflight.headers['access-control-allow-origin'] === 'https://www.gdlegalcorp.com'
    );

    const evil = await request(server, {
      method: 'OPTIONS',
      path: '/api/auth/login',
      headers: {
        Origin: 'https://evil.example.com',
        'Access-Control-Request-Method': 'POST'
      }
    });
    check(
      'preflight de origen desconocido bloqueado',
      !evil.headers['access-control-allow-origin']
    );

    const corsGet = await request(server, {
      path: '/api/health',
      headers: { Origin: 'https://gdlegalcorp.com' }
    });
    check(
      'GET con Origin permitido devuelve ACAO',
      corsGet.headers['access-control-allow-origin'] === 'https://gdlegalcorp.com'
    );

    const badLogin = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'no-es-email', password: '123' })
    });
    check('login inválido => 400', badLogin.status === 400);

    const badSig = await request(server, { path: '/api/media/avatar/1?exp=1&sig=abc' });
    check('avatar con firma inválida => 403', badSig.status === 403);

    const missing = await request(server, { path: '/api/no-existe' });
    check('ruta inexistente => 404 JSON', missing.status === 404 && missing.json?.error);

    const failed = results.filter((r) => !r.ok);
    // eslint-disable-next-line no-console
    console.log(
      `\n${results.length - failed.length}/${results.length} comprobaciones OK`
    );
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    await new Promise((resolve) => server.close(resolve));
    setTimeout(() => process.exit(process.exitCode || 0), 300).unref();
  }
})().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('❌ Smoke test falló:', err);
  process.exit(1);
});
