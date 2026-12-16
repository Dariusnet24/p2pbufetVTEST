# 🏛️ Plataforma Legal Cripto-P2P — Bufete Cripto

Backend Node.js/Express + MySQL y frontend estático (HTML/JS + React opcional),
desplegado en **Railway**.

> **v3.1 (sin almacenamiento externo)**:
> los documentos de los clientes se guardan en un **volumen persistente de
> Railway** (o en un bucket S3-compatible), con descarga autenticada y
> verificación de propiedad en **cada** request. No se usa ningún servicio
> externo de imágenes.

## Stack

| Capa | Tecnología |
|---|---|
| API | Node.js 20 + Express 4 + MySQL 8.4 (Railway, red privada) |
| Frontend | HTML/JS estático (Vite para el build) + React opcional |
| Almacenamiento | Disco persistente de Railway (`STORAGE_DRIVER=local`) o S3 (`s3`) |
| Autenticación | JWT de acceso (8 h) + refresh en cookie HttpOnly + TOTP 2FA |
| PDFs | Plantillas Handlebars (Puppeteer opcional, ver nota de seguridad) |
| Videollamadas | Zoom API |
| Deploy | Railway (backend + frontend estático) |

## Documentación

- **[Guía de almacenamiento en Railway](docs/GUIA-ALMACENAMIENTO-RAILWAY.md)** — pasos detallados para crear el volumen, variables y código.
- **[Flujo de pagos y comprobantes](docs/FLUJO-PAGOS.md)** — diagnóstico del error de validación y nuevo contrato de la API.
- **[Auditoría de seguridad y aislamiento](docs/AUDITORIA-SEGURIDAD.md)** — hallazgos, correcciones y riesgos residuales (OWASP Top 10).
- **[Despliegue y migración](docs/DESPLIEGUE-Y-MIGRACION.md)** — orden exacto de pasos, variables y checklist de verificación.
- **[Dominio, DNS y Aztlan TI](docs/DOMINIO-Y-DNS.md)** — por qué aparece el sitio por defecto de Hostinger y cómo diagnosticar caché/DNS.
- **[Casos: archivar, borrar y cuota](docs/CASOS-Y-CUOTA.md)** — botones de admin, borrado total y límites de MB por expediente.
- **[Tabuladores y comisiones](docs/TABULADORES-Y-COMISIONES.md)** — precios por abogado, reparto abogado/página y deudas.
- **[Plataforma completa](docs/PLATAFORMA-COMPLETA.md)** — KYC, planes, referidos, pre-aceptación, chat, políticas y app Android.
- **[Variables de entorno](backend/.env.example)** — plantilla completa.

## Estructura

```
backend/
  config/            env, db, storage
  controllers/       auth, cases, documents, payments, users, admin, appointments, zoom
  middlewares/       auth, cors, rbac, caseAccess, upload, rateLimiter, errorHandler, auditLog
  services/          auth, user, case, document, payment, storage/, settings, pdf, zoom
  scripts/           migrate.js, smoke.js, check-syntax.js
  test/              pruebas unitarias (node:test)
  migrations/        SQL de referencia
frontend/
  public/            páginas estáticas (login, paneles, expediente, activación)
  public/js/         cliente API compartido + escape anti-XSS
  src/               app React opcional (Vite)
```

## Arranque local

```bash
# Backend
cd backend
cp .env.example .env          # completa MySQL, JWT_SECRET, STORAGE_DIR...
npm install
npm run db:migrate            # aplica columnas de almacenamiento/seguridad
npm run dev                   # http://localhost:8080

# Frontend estático (sirve la carpeta public)
cd frontend
npx serve public -l 5173
# alternativa: python -m http.server 5173 --directory public
```

En local `STORAGE_DIR=./storage` y `STORAGE_DRIVER=local` funcionan sin
configuración adicional. El login del backend espera el frontend en
`http://localhost:5173`.

## Scripts del backend

| Comando | Descripción |
|---|---|
| `npm run dev` | Servidor con recarga |
| `npm start` | Servidor de producción |
| `npm test` | Pruebas unitarias (node:test) |
| `npm run test:smoke` | Prueba de humo HTTP (CORS, headers, 401, 404) sin BD |
| `npm run check` | Verifica sintaxis de todos los JS |
| `npm run db:migrate` | Migración idempotente de BD |
| `npm run db:migrate:dry` | Muestra el SQL sin aplicar |

## Seguridad en una línea

- **Anti-IDOR**: toda ruta con `case_id`, `document_id` u `order_id` verifica
  que el usuario sea el cliente dueño, el abogado asignado (`case_lawyer_access`)
  o un admin.
- **Archivos**: validación por firma binaria (magic bytes), nombre aleatorio,
  almacenamiento privado, descarga por endpoint autenticado, `Content-Disposition`
  y `X-Content-Type-Options: nosniff`.
- **CORS**: allowlist con `https://www.gdlegalcorp.com`, `https://gdlegalcorp.com`
  y el frontend de Railway.
- **Tokens**: tipo `access`/`refresh` separados, `token_version` para revocar
  sesiones, refresh en cookie `HttpOnly` + `Secure` + `SameSite=None`.
- **Cabeceras**: Helmet (CSP, HSTS, nosniff, frameguard, referrer-policy).
- **Subidas**: multer 2.x, límite 10 MB, MIME + magic bytes, rate limit por usuario.

## Aviso importante sobre los secretos

Las credenciales que se compartieron en el chat (contraseña de MySQL, `JWT_SECRET`,
`REFRESH_TOKEN_SECRET`, claves de Zoom) deben considerarse **comprometidas**.
Rótalas antes de desplegar. Ver la sección 0 de
[DESPLIEGUE-Y-MIGRACION](docs/DESPLIEGUE-Y-MIGRACION.md).
