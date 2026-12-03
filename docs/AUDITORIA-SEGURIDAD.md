# 🔐 Auditoría de seguridad y aislamiento de datos

**Alcance**: revisión manual de todo el backend (`controllers`, `services`,
`middlewares`, `routes`, `config`, `utils`) y del frontend (`public/*.html`,
`src/*.jsx`, cliente Axios), con foco en aislamiento entre clientes
(anti-IDOR), OWASP Top 10 y el flujo de pagos/archivos.

**Fecha**: 2026-12-01 · **Versión**: 3.1

> **Nota v3.1**: el servicio externo de imágenes (ImgBB) fue **eliminado por
> completo** del código, del esquema y de la base de datos. Las menciones de
> este informe son históricas y explican por qué se removió.

---

## 1. Resumen ejecutivo

| Severidad | Encontradas | Corregidas | Residuales |
|---|---|---|---|
| Crítica | 2 | 2 | 0 |
| Alta | 6 | 6 | 0 |
| Media | 9 | 9 | 0 |
| Baja / informativa | 6 | 5 | 1 |

El fallo más grave era que **los documentos se alojaban en un servicio externo
de imágenes**: cualquiera con la URL podía verlos.

Tras la refactorización:

- Todos los recursos (caso, documento, pago, cita) se resuelven contra la BD y
  se comparan con el usuario autenticado.
- Los archivos viven en un almacenamiento privado y se descargan con
  `Authorization: Bearer` + verificación en **cada** request.
- El backend sanitiza el texto y el frontend escapa al renderizar (doble
  defensa XSS).
- CORS, Helmet, rate limiting, validación de archivos y manejo de errores están
  endurecidos.

---

## 2. Hallazgos y correcciones

### 2.1 Críticos

| # | Hallazgo | Dónde | Impacto | Corrección |
|---|---|---|---|---|
| C1 | Documentos en un servicio externo de imágenes con URL pública y `delete_url` expuesta en el JSON del expediente | servicio externo (eliminado), `case.service.getCaseFullDetail` | Cualquier persona con el enlace ve/borra pruebas de un cliente; filtración masiva | Storage propio; el JSON devuelve solo metadatos; descarga autenticada; datos heredados eliminados |
| C2 | Subida/borrado/movimiento de documentos sin verificación robusta de propiedad (y `c.lawyer_id` inexistente → 500) | `document.controller.js`, servicio externo (eliminado) | Un usuario podía intentar operar sobre documentos ajenos; errores 500 | `document.service.js` centraliza `canAccess/canDelete/canManage`; 404 para recursos ajenos; sin columnas inexistentes |

### 2.2 Altos

| # | Hallazgo | Dónde | Impacto | Corrección |
|---|---|---|---|---|
| H1 | Citas Zoom: `case_id/client_id` tomados del body; `/appointments` sin verificación de caso | `appointment.controller.js`, `routes/appointment.routes.js` | Un abogado podía crear citas en expedientes ajenos y ver datos del cliente | `assertCaseAccess`/`assertCaseAccessFromBody`; el caso y el cliente salen de `req.case` |
| H2 | Cobros: `client_id` arbitrario en el body al generar factura | `routes/case.routes.js`, `payment.service.createLawyerInvoice` | Generar cobros a usuarios arbitrarios | `client_id` se toma siempre del expediente |
| H3 | CORS sin `gdlegalcorp.com` y con callback que lanzaba error → 500 | `server.js` | El frontend real no podía llamar a la API | Allowlist con dominios del bufete + Railway; rechazo silencioso |
| H4 | XSS almacenado: `innerHTML` con títulos, descripciones, bitácora, nombres, settings | `case-detail.html`, `dashboard-*.html`, `profile.html` | Robo de token (localStorage), acciones en nombre de la víctima | `cleanText` en backend + `esc()`/`safeUrl()` en frontend; CSP de API; JSON escapado |
| H5 | Validación de pago rota: `paid_at` ISO con `Z` → MySQL 1292; sin endpoint de comprobante; ENUM sin `CANCELADO` | `payment.service.js`, `auth.controller.js` | El cliente no podía reportar pagos; cancelar fallaba | `toMysqlDateTime`, endpoint multipart transaccional, ENUM corregido |
| H6 | Sesiones: refresh en cookie `SameSite=strict` (no viaja entre dominios), sin endpoint `/auth/refresh` ni revocación | `auth.controller.js`, `auth.service.js`, `cookies.js` | Sesión de 8 h sin renovación; no se podía cerrar sesión globalmente | `/auth/refresh` + rotación, `token_version`, logout, cookie configurable |

### 2.3 Medios

| # | Hallazgo | Corrección |
|---|---|---|
| M1 | `multer@1.4.5-lts.1` con vulnerabilidades conocidas | `multer@^2.0.2` |
| M2 | Confianza en `file.mimetype` (HTML/SVG disfrazado de imagen) | Validación por **magic bytes**; solo JPG/PNG/WEBP/GIF/PDF |
| M3 | Cambio de contraseña / desactivación 2FA no invalidaban sesiones | `token_version++` y limpieza de cookie |
| M4 | Activación: token sin comprobar expiración en el pago; actualizaba todas las órdenes pendientes; sin comprobante ni rate limit | Validación de token + expiración, orden concreta, comprobante, `activationLimiter` |
| M5 | `LIMIT ${Number(...)}` con `NaN` en auditoría/órdenes | `parseInt` + clamp 1..500 |
| M6 | `users.payment_settings` aceptaba cualquier JSON (prototype pollution, HTML) | `sanitizeDeep`, whitelist de claves, límite 20 KB, solo lawyer/admin |
| M7 | Admin podía desactivarse a sí mismo o dejar el sistema sin admins | Bloqueo de auto-desactivación y del último admin |
| M8 | Intake público permitía crear casos para emails existentes (spam/cobros) | Límite 5/h por IP + 5 casos/día por cliente; sin token para usuarios existentes |
| M9 | Errores filtraban mensajes internos (`me` devolvía `err.message`) | `errorHandler` central; 5xx genéricos en producción; `request_id` |

### 2.4 Bajos / informativos

| # | Hallazgo | Estado |
|---|---|---|
| L1 | JWT sin `algorithms`, `issuer`, `audience` ni `type` | Corregido (`HS256`, iss/aud, access vs refresh) |
| L2 | Rate limits solo por IP; global 100/15 min podía bloquear oficinas | Clave por usuario + límites por ruta + default 300 |
| L3 | `trust proxy` fijo en 1 | Configurable (`TRUST_PROXY`) |
| L4 | `DB_SSL` con `rejectUnauthorized:false` | Se admite `DB_SSL_CA`; recomendación de fijarla |
| L5 | Secretos compartidos en el chat (JWT, DB, Zoom) | **Acción humana: rotarlos** (ver despliegue) |
| L6 | 2FA no obligatorio para admins (`require2FAIfSensitive` sin usar) | Residual: se recomienda activarlo en rutas admin |
| L7 | CSP del frontend estático: usa Tailwind por CDN y scripts inline | Residual: self-host de Tailwind y CSP con hashes/nonces |

---

## 3. Matriz de aislamiento (anti-IDOR)

| Recurso | Cliente | Abogado | Admin | Implementación |
|---|---|---|---|---|
| Caso (`/cases/:id`) | Solo si `cases.client_id = user.id` | Solo con `case_lawyer_access` activo y no revocado | Todos | `assertCaseAccess` → 404 si no |
| Bitácora interna | No (`is_internal=0`) | Sí | Sí | `getCaseFullDetail` |
| Documento (descarga) | Dueño del caso y `is_visible_to_client=1`, o si lo subió él | Con acceso al caso | Todos | `document.service.canAccess` |
| Documento (borrar) | Dueño del caso o quien lo subió | Quien lo subió | Todos | `canDelete` |
| Documento (mover) | Dueño del caso o quien lo subió | Quien lo subió | Todos | `canManage` |
| Documento (subir) | Solo a su caso | Solo a casos asignados | Cualquier caso | `assertCaseAccessFromBody` |
| Pago (reportar/ver) | Solo `payment_orders.user_id = user.id` | Solo si el caso está asignado | Todos | `payment.service.getOrderForUser` / `reportPayment` |
| Pago (revisar) | No | No | Sí | `requireRole('admin')` |
| Cita (crear/editar) | No | Solo casos asignados | Cualquier caso | `assertCaseAccess` + `req.case` |
| Avatar | Propio | Propio | Propio | URL firmada HMAC |
| Usuarios (/admin) | No | No | Sí | `requireRole('admin')` |
| Settings de pago del abogado | No | Propio | Propio | `requireRole('lawyer','admin')` + `req.user.id` |

**Regla de oro aplicada**: ante un recurso ajeno se responde **404**, no 403,
para no confirmar su existencia (evita enumeración).

---

## 4. OWASP Top 10 (2021)

| Categoría | Estado | Medidas |
|---|---|---|
| A01 Control de acceso roto | ✅ Corregido | Matriz anterior, `case_lawyer_access`, 404, `req.user` siempre desde el token |
| A02 Fallos criptográficos | ⚠️ Parcial | bcrypt 12, AES-256-GCM para settings, HMAC para URLs; falta CA de BD y cifrado en reposo propio |
| A03 Inyección | ✅ | Consultas parametrizadas; `LIMIT` saneado; sanitización de texto; sin `eval` |
| A04 Diseño inseguro | ✅ Mejorado | Estados de pago, transacciones, expiración, referencia única |
| A05 Configuración insegura | ✅ Mejorado | Helmet, CORS allowlist, `no-store`, errores genéricos, límites de subida |
| A06 Componentes vulnerables | ✅ | `npm audit` = **0 vulnerabilidades** en backend y frontend (producción). `puppeteer-core` pasó a instalación opcional porque arrastraba `tar`/`extract-zip`/`basic-ftp` vulnerables y el render de PDFs no se usa en las rutas actuales |
| A07 Fallos de identificación | ✅ Mejorado | Tipos de token, refresh rotado, revocación, 2FA, rate limit login, mensajes genéricos |
| A08 Fallos de integridad | ✅ | `sha256` de archivos, magic bytes, transacciones |
| A09 Fallos de logging | ✅ Mejorado | `audit_log`, logs estructurados con `request_id`, sin datos sensibles |
| A10 SSRF | ✅ | No se consumen URLs del usuario ni se descargan archivos de terceros |

---

## 5. Controles añadidos

### Cabeceras (Helmet)

`Content-Security-Policy` restrictiva, `Strict-Transport-Security`,
`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy:
no-referrer`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`.
Además `Cache-Control: no-store` en toda la API.

### Subidas

- Límite 10 MB (`MAX_UPLOAD_MB`), 1 archivo, 25 campos.
- MIME declarado + firma binaria real.
- Nombre de archivo saneado; ruta aleatoria; sin ejecutables/SVG.
- Escritura atómica y permisos `0600` en local.
- Descarga con `Content-Disposition` y `nosniff`.

### Rate limiting

| Ruta | Límite |
|---|---|
| Global | 300 / 15 min por usuario/IP |
| Login | 10 / 15 min por IP (solo fallos) |
| Refresh | 60 / 15 min |
| Subidas | 20 / 15 min por usuario |
| Pagos | 20 / 10 min por usuario |
| Descargas | 120 / min por usuario |
| Activación | 20 / 15 min |
| Intake público | 5 / hora por IP |

### Logs y auditoría

`audit_log` registra login, descargas, subidas, movimientos, pagos, revisión de
pagos y acciones admin. Los logs no incluyen contraseñas, tokens ni contenido de
documentos.

---

## 6. Riesgos residuales y recomendaciones

1. **Token en `localStorage`**: si se explota un XSS, el token es robable.
   Recomendación: migrar el access token a cookie `HttpOnly` o reducir su vida a
   15–30 min (el refresh ya está en cookie HttpOnly).
2. **CSP del frontend**: las páginas usan Tailwind por CDN y scripts inline, lo
   que impide una CSP estricta. Self-host de Tailwind + nonces/hashes.
3. **Antivirus**: no se escanean los archivos. Para un bufete, añadir ClamAV en
   un worker y cuarentena antes de publicar el documento.
4. **Verificación de pagos manual**: un comprobante puede ser falsificado.
   Recomendación: conciliación bancaria, referencias únicas (ya aplicado) o
   integración con API del banco/Binance.
5. **2FA no obligatorio**: activar `require2FAIfSensitive` en rutas de admin y
   abogados.
6. **Copias de seguridad**: el volumen no es backup. Programar `tar` + descarga
   o replicación S3.
7. **Escalado**: con volumen, una sola réplica. Migrar a S3 para escalar.
8. **Rotación de secretos**: los del chat deben rotarse (ver
   [DESPLIEGUE](DESPLIEGUE-Y-MIGRACION.md#0-rotar-secretos-comprometidos)).
9. **Email**: `SMTP_*` vacío; no hay verificación de correo ni notificaciones.
   Configurar SMTP y verificación antes de producción plena.
10. **Auditoría de accesos fallidos**: hoy solo se auditan acciones exitosas.
    Añadir `action='DENIED'` si se requiere trazabilidad legal completa.

---

## 7. Verificación realizada

```bash
cd backend
npm test          # 20 pruebas unitarias (firma de archivos, fechas, URLs firmadas, storage, CORS, sanitización)
npm run test:smoke # 11 comprobaciones HTTP: CORS, headers, 401, 404, firma inválida
npm run check      # sintaxis de 54 archivos
```

Resultado: **20/20 pruebas**, **11/11 smoke checks**, sintaxis OK y
`npm audit --omit=dev` con **0 vulnerabilidades** en backend y frontend.

> Nota: `puppeteer-core` ya no se instala por defecto. Si se habilita la
> generación de PDFs, hazlo con Node >= 22.12 y `puppeteer-core@^25` (versión
> sin las dependencias transitivas vulnerables detectadas).

Pruebas manuales pendientes en el entorno real (requieren BD y dos cuentas):
IDOR entre clientes, descarga de comprobante, aprobación de pago de apertura,
persistencia tras redeploy. Ver checklist en
[GUIA-ALMACENAMIENTO](GUIA-ALMACENAMIENTO-RAILWAY.md#10-checklist-de-aceptación)
y [FLUJO-PAGOS](FLUJO-PAGOS.md#6-pruebas-manuales-recomendadas).
