# 🚀 Despliegue y migración (orden exacto)

Checklist para pasar la versión actual a la **v3.0** sin perder datos ni dejar
la aplicación a medias.

---

## 0. Rotar secretos comprometidos

Los siguientes valores se compartieron en el chat y deben considerarse
**públicos**. Rótalos antes de desplegar:

| Secreto | Acción |
|---|---|
| `DB_PASSWORD` | Cámbialo en el panel del MySQL (Hostinger/otro) y en Railway |
| `JWT_SECRET` | Genera uno nuevo (invalida sesiones actuales: todos deben re-loguearse) |
| `REFRESH_TOKEN_SECRET` | Genera uno nuevo |
| `APP_ENCRYPTION_KEY` | Si cambias la clave, los settings cifrados existentes no se podrán descifrar. Rótala solo si no hay settings cifrados o vuelve a guardarlos |
| `MEDIA_URL_SECRET` | Nuevo (32+ caracteres) |
| `ZOOM_CLIENT_SECRET` | Regenéralo en Zoom Marketplace |
| `IMGBB_API_KEY` | **Elimínala** de Railway después de migrar; revócala en ImgBB |

Genera secretos con:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

> No uses el mismo secreto para JWT y refresh.

---

## 1. Backup previo

1. **Base de datos**: exporta un dump (`mysqldump` o el backup del panel) y
   guárdalo fuera del servidor.
2. **Código**: este refactor deja un respaldo `backup-original-*.zip` en la raíz
   del proyecto (antes de los cambios).
3. **Volumen** (si ya existe): `tar -czf /tmp/uploads.tgz -C /data uploads`.

---

## 2. Crear el volumen y variables del backend

1. Railway → servicio **backend** → **Settings → Volumes → New Volume**,
   mount path `/data`.
2. Variables nuevas/cambiadas:

```env
# Almacenamiento
STORAGE_DRIVER=local
STORAGE_DIR=/data/uploads
MAX_UPLOAD_MB=10
MEDIA_URL_SECRET=<nuevo-secreto-48>
PAYMENT_PROOF_REQUIRED=true

# CORS (la allowlist base ya incluye gdlegalcorp, pero sé explícito)
ALLOWED_ORIGINS=https://www.gdlegalcorp.com,https://gdlegalcorp.com,https://frontend-production-c295.up.railway.app,https://bufete-legal-crypto.up.railway.app,http://localhost:5173

# Cookies (frontend en otro dominio)
COOKIE_SAMESITE=none

# Rate limit (sube el global; 100 es muy bajo para una SPA)
RATE_LIMIT_MAX=300
```

3. **Elimina** `IMGBB_API_KEY`, `IMGBB_UPLOAD_URL`, `IMGBB_EXPIRATION` (ya no se
   usan). No borres `APP_ENCRYPTION_KEY` si tienes settings cifrados.
4. `JWT_SECRET` y `REFRESH_TOKEN_SECRET`: nuevos y distintos.
5. `FRONTEND_URL`: usa el dominio público principal
   (`https://www.gdlegalcorp.com`) para que los enlaces de activación apunten
   allí. Si lo dejas en el dominio de Railway, los correos/enlaces usarán ese
   dominio.

> La lista completa está en [`backend/.env.example`](../backend/.env.example).

---

## 3. Migrar la base de datos

El código nuevo usa columnas nuevas. La migración es **idempotente** (se puede
ejecutar varias veces) y no borra datos.

```bash
cd backend

# 1) Revisar qué haría
npm run db:migrate:dry

# 2) Aplicar
npm run db:migrate
```

Si no tienes el proyecto en local, puedes ejecutarlo con Railway CLI:

```bash
railway link          # selecciona el proyecto/servicio backend
railway run npm run db:migrate
```

La migración crea/actualiza:

- `users`: `birth_date`, `avatar_url`, `avatar_delete_url`,
  `avatar_storage_key`, `payment_settings`, `token_version`,
  `activation_token`, `activation_expires_at`, `password_set_at`.
- `documents`: `storage_driver`, `storage_key` (único), `sha256`,
  `file_size_bytes`; `imgbb_url` pasa a nullable.
- `payment_orders`: ENUM con `CANCELADO`; índices de `reference` y
  `proof_document_id`.
- `app_settings.payments` si no existe.

> Para una instalación desde cero usa `backend/schema.sql`.
> Si prefieres phpMyAdmin, revisa primero `backend/migrations/` y ejecuta solo
> las columnas que falten (el script Node es la vía recomendada).

---

## 4. Desplegar el backend

1. Sube los cambios al repositorio conectado a Railway (o `railway up`).
2. Railway ejecutará `npm install` y `node server.js`.
3. Verifica:

```bash
curl https://bufete-legal-crypto.up.railway.app/api/health
# {"status":"ok","db":"up"}

curl https://bufete-legal-crypto.up.railway.app/api/health/ready
# {"status":"ready","db":"up","storage":"up"}
```

Si `storage` sale `down`, revisa `STORAGE_DIR` y el montaje del volumen.

4. Revisa los logs: debe aparecer `Storage driver inicializado` y
   `CORS allowlist configurada`.

---

## 5. Migrar archivos antiguos de ImgBB

Con el backend ya desplegado y `STORAGE_DIR` funcionando:

```bash
cd backend
npm run migrate:imgbb -- --dry-run   # inspección
npm run migrate:imgbb                # migración real
```

Después:

- Comprueba que una imagen antigua se descarga desde el expediente.
- Confirma que `imgbb_url` quedó `NULL` para los migrados.
- Revoca la API key de ImgBB y bórrala de Railway.

---

## 6. Desplegar el frontend

1. Sube los cambios de `frontend/` (páginas estáticas + `public/js/bufete-api.js`).
2. Railway (servicio estático) debe publicar las páginas y el helper. Verifica
   que exista:

```bash
curl -I https://frontend-production-c295.up.railway.app/js/bufete-api.js
# 200
```

3. Si tu servicio usa **Vite build**, publica `dist`:
   ```env
   RAILPACK_STATIC_FILE_ROOT=dist
   ```
   El build copia `public/*` (incluido `js/bufete-api.js`) a `dist/`. Si sirves
   directamente la carpeta `public`, mantén la configuración actual.
4. Confirma que `https://www.gdlegalcorp.com` carga el panel y que las llamadas
   a la API ya no dan error CORS (DevTools → Network → preflight `204`).

---

## 7. Verificación funcional (con 2 cuentas de cliente)

| # | Prueba | Resultado esperado |
|---|---|---|
| 1 | Login cliente A | 200, `user` con `avatar_url` (si tiene) |
| 2 | Abrir caso A | 200 |
| 3 | Subir PDF al caso A | 201; descarga OK |
| 4 | Cliente B intenta `GET /api/cases/<idA>` y `/api/documents/<docA>/download` | **404** |
| 5 | Cliente A reporta pago con referencia + comprobante | 200, `REPORTADO`, `proof_document_id` |
| 6 | Admin ve el comprobante y aprueba | 200; nota en bitácora |
| 7 | Aprobar cobro de apertura | cliente pasa a `is_active=1` |
| 8 | Cancelar un cobro pendiente | `CANCELADO` (sin error SQL) |
| 9 | Cerrar sesión y volver a entrar | cookies/refresh OK |
| 10 | Cambiar contraseña | sesiones revocadas → re-login |
| 11 | `POST /api/cases/public-intake` con archivo | caso + evidencia guardada |
| 12 | Reiniciar/redeploy backend | el documento sigue descargándose (volumen) |
| 13 | Preflight desde `https://www.gdlegalcorp.com` | 204 + `Access-Control-Allow-Origin` |
| 14 | Subir `.html` renombrado `.png` | 415 |
| 15 | Subir archivo > 10 MB | 413 |

Si algo falla, revisa `request_id` en la respuesta y búscalo en los logs.

---

## 8. Post-despliegue

- [ ] `IMGBB_*` eliminado de Railway.
- [ ] Volumen adjunto y con backup programado.
- [ ] `npm run migrate:imgbb` sin pendientes.
- [ ] Todos los usuarios re-logueados (cambio de `JWT_SECRET`/issuer).
- [ ] 2FA activado para admin y abogados (recomendado).
- [ ] SMTP configurado si se quieren notificaciones.
- [ ] `npm audit` sin vulnerabilidades altas en backend/frontend (v3.0: 0).
- [ ] Revisar `audit_log` tras las primeras operaciones.

---

## 9. Rollback

1. Restaura el código anterior (backup zip o commit previo) y redespliega.
2. La migración **no elimina** columnas ni datos: la versión anterior sigue
   funcionando con las columnas extra.
3. Si migraste archivos de ImgBB, los originales siguen en ImgBB hasta que el
   script los borre; las URLs se pusieron a `NULL`, así que para revertir la
   vista antigua necesitarías restaurar el dump de BD.
4. Restaura el volumen desde el backup si hiciera falta.

---

## 10. Notas específicas de Railway

- **Un volumen = una réplica.** Si el servicio escala horizontalmente, cambia a
  `STORAGE_DRIVER=s3` (ver [guía de almacenamiento](GUIA-ALMACENAMIENTO-RAILWAY.md#3-opción-b--bucket-s3-compatible-escalable)).
- El disco del contenedor (fuera de `/data`) es **efímero**.
- Los logs van a stdout; no se escribe en disco por defecto
  (`LOG_TO_FILE=false`).
- `trust proxy` ya está configurado (`TRUST_PROXY=1`).
- El healthcheck de Railway es `/api/health` (siempre 200 mientras Express
  responda). `/api/health/ready` devuelve 503 si BD o storage fallan.

---

## 11. Errores comunes después del despliegue

### Login devuelve 500 y `/api/health` muestra `"db":"down"`

Casi siempre es la conexión a MySQL, no el login. Revisa los logs del backend:
si aparece `HANDSHAKE_NO_SSL_SUPPORT` o `Server does not support secure
connection`, el proveedor de la BD dejó de aceptar SSL aunque `DB_SSL=true`.

- Desde v3.0 el backend reintenta **sin SSL** si `DB_SSL_FALLBACK=true`
  (valor por defecto) y registra una advertencia.
- Si no quieres permitir la caída a sin cifrar, pon `DB_SSL_FALLBACK=false` y
  corrige el SSL en el proveedor.
- También puedes poner `DB_SSL=false` explícitamente mientras el proveedor
  restablece SSL.

### Login devuelve `401 TOTP_REQUIRED`

La cuenta tiene 2FA activo. Introduce el código de 6 dígitos de la app
autenticadora. Si se perdió el dispositivo, un administrador debe desactivar
2FA en la BD (`UPDATE users SET totp_enabled=0, totp_secret=NULL WHERE id=?`)
o usar el flujo de recuperación que definas.

### Login devuelve `401 Credenciales inválidas`

- Email/contraseña incorrectos, o
- la cuenta tiene `is_active = 0` (pendiente de activación/aprobación de pago).
  El administrador puede activarla desde el panel o con
  `UPDATE users SET is_active=1 WHERE id=?`.

### El dominio muestra otro sitio (Aztlan TI) o una página de Hostinger

Ver [DOMINIO-Y-DNS.md](DOMINIO-Y-DNS.md): el apex está en Hostinger solo como
redirección a `www` (Railway). Aztlan TI es el sitio por defecto del servidor
compartido y aparece cuando la petición no coincide con el vhost del dominio
(IP directa, vista previa, DNS/caché antigua).
