# 📦 Guía: almacenamiento de archivos en Railway

Esta guía explica cómo dejar de usar **ImgBB** y guardar los documentos de los
clientes (PDFs, imágenes, comprobantes, avatares) dentro de Railway, de forma
**privada, persistente y escalable**.

---

## 1. Por qué se elimina ImgBB

ImgBB es un servicio de **imágenes públicas**. Para un bufete legal implica:

| Problema | Impacto |
|---|---|
| Cualquiera con la URL ve el archivo | Filtración de cédulas, comprobantes, citaciones |
| No acepta PDFs | La subida de escritos/citaciones fallaba |
| El borrado depende de una URL externa | Archivos huérfanos y sin control |
| Sin registro de quién accedió | Imposible auditar accesos |
| Sin control de cuotas ni retención | Riesgo de disponibilidad |

La nueva arquitectura guarda los archivos en un almacenamiento **propio** y la
base de datos solo conserva una **clave opaca** (`documents.storage_key`). Nunca
se expone una URL pública.

---

## 2. Opción A — Volumen persistente de Railway (recomendada para empezar)

Railway permite montar un **volumen** (disco) dentro del contenedor del backend.
Los datos sobreviven a los despliegues.

### 2.1 Crear el volumen

1. Entra a [Railway](https://railway.app) → tu proyecto.
2. Abre el servicio **backend** (`bufete-legal-crypto`).
3. Ve a **Settings → Volumes** (o **Data → Volumes**, según la versión del panel).
4. Pulsa **+ New Volume**.
5. Configura:
   - **Mount path**: `/data`
   - **Size**: el mínimo disponible (puedes ampliarlo después).
6. Guarda. Railway **redesplegará** el servicio automáticamente.

> ⚠️ Un volumen se monta en **un solo servicio**. No se puede compartir entre
> backend y frontend, ni entre varias réplicas del mismo servicio.
> Si necesitas más de una réplica, usa la Opción B (S3).

### 2.2 Configurar variables en el servicio backend

En **Variables** añade/actualiza:

```env
STORAGE_DRIVER=local
STORAGE_DIR=/data/uploads
MAX_UPLOAD_MB=10
```

- `STORAGE_DIR` **debe** estar dentro del mount path (`/data/...`).
  Si lo dejas fuera, los archivos se guardan en el disco efímero y se pierden
  en cada despliegue.
- `MEDIA_URL_SECRET` (recomendado): secreto aleatorio de 32+ caracteres para
  firmar las URLs de avatares. Si no se define, se usa `APP_ENCRYPTION_KEY`.

### 2.3 Verificar que el volumen está montado

En Railway → servicio backend → **Shell** (o `railway run bash`):

```bash
df -h | grep /data
ls -la /data
```

Debe aparecer el montaje y la carpeta `uploads` se crea sola en la primera
subida. También puedes consultar:

```bash
curl https://TU-BACKEND.up.railway.app/api/health/ready
# {"status":"ready","db":"up","storage":"up"}
```

### 2.4 Persistencia y límites

| Aspecto | Comportamiento |
|---|---|
| ¿Sobrevive a un deploy? | ✅ Sí |
| ¿Sobrevive a un restart/crash? | ✅ Sí |
| ¿Sobrevive si se borra el volumen? | ❌ No |
| ¿Sobrevive si se borra el servicio? | ❌ No (el volumen se elimina) |
| ¿Se comparte entre réplicas? | ❌ No (1 réplica por volumen) |
| ¿Se puede ampliar? | ✅ En la configuración del volumen |

**Backups**: programa copias del volumen (ver sección 7). Un volumen no es un
backup por sí mismo.

---

## 3. Opción B — Bucket S3-compatible (escalable)

Para varias réplicas, grandes volúmenes o backup automático, usa un bucket
S3-compatible: **Railway Storage Bucket (Tigris)**, AWS S3, Cloudflare R2,
Backblaze B2, MinIO, etc.

### 3.1 Crear el bucket

1. Railway → **+ New** → **Bucket** (Storage Bucket) o usa tu proveedor S3.
2. Crea el bucket, por ejemplo `bufete-documentos`.
3. Genera credenciales de acceso (access key / secret key) con permiso
   `PutObject`, `GetObject`, `DeleteObject`, `HeadBucket`.
4. Anota el **endpoint** S3 (p. ej. `https://xxxx.t3.storage.dev`) y la región
   (`auto` en Tigris).

### 3.2 Variables

```env
STORAGE_DRIVER=s3
S3_BUCKET=bufete-documentos
S3_ENDPOINT=https://TU-ENDPOINT-S3
S3_REGION=auto
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
S3_FORCE_PATH_STYLE=true
# Cifrado en reposo (AES256 por defecto)
S3_SSE=AES256
```

El SDK ya está declarado en `optionalDependencies` (`@aws-sdk/client-s3`). Si tu
build lo omitió:

```bash
cd backend && npm install @aws-sdk/client-s3
```

### 3.3 Ventajas

- Varias réplicas del backend sin perder archivos.
- Escalado prácticamente ilimitado.
- Versionado, lifecycle y replicación del proveedor.
- Backups fuera del servidor.

---

## 4. Cómo está implementado en el código

### 4.1 Fachada única

`backend/services/storage/index.js` expone:

```js
const storage = require('./services/storage');

const saved = await storage.save({
  buffer: req.file.buffer,
  mimeType: req.file.mimetype,   // ya validado por firma binaria
  kind: 'documents'              // documents | avatars | receipts | intake
});
// saved = { driver, key, size, sha256, mimeType }

const { stream, size } = await storage.open(saved.key);
await storage.remove(saved.key);
```

Los drivers están en `services/storage/local.driver.js` y
`services/storage/s3.driver.js`. El resto de la aplicación **no conoce rutas ni
proveedores**.

### 4.2 Estructura de claves

```
documents/2026/12/3f2b8c1e-9a44-4d3c-8f11-2b7a9e6d5c10.pdf
avatars/2026/12/8c1d...e2.png
```

- Año/mes para organización y futuras políticas de retención.
- UUID aleatorio: el nombre original **nunca** se usa como ruta (anti
  path-traversal y anti colisiones).
- Extensión derivada del MIME real, no del nombre enviado.
- En local, permisos `0600` y escritura atómica (`tmp` + `rename`).

### 4.3 Base de datos

Columnas nuevas en `documents` (migración `npm run db:migrate`):

| Columna | Uso |
|---|---|
| `storage_driver` | `local` o `s3` |
| `storage_key` | Clave opaca (única) |
| `sha256` | Huella del contenido (integridad) |
| `file_size_bytes` | Tamaño exacto |
| `imgbb_url` | Solo legado; pasa a `NULL` al migrar |

### 4.4 Subida

`POST /api/documents/upload` (multipart, campo `file`):

1. `uploadLimiter` (20/15 min por usuario).
2. `multer` 2.x: máximo 10 MB, 1 archivo, MIME declarado permitido.
3. `verifyFileSignature`: valida **magic bytes** (PDF, JPEG, PNG, WEBP, GIF) y
   rechaza archivos disfrazados (`415`).
4. `assertCaseAccessFromBody`: verifica que el `case_id` sea del cliente, de un
   abogado asignado o de un admin.
5. `document.service.createDocument`: guarda el archivo y luego inserta la fila.
   Si la BD falla, borra el archivo (sin huérfanos).
6. Registra `DOCUMENTO` en la bitácora del caso.

### 4.5 Descarga

`GET /api/documents/:id/download`:

- `auth` (Bearer) + **verificación de propiedad en cada request**.
- Stream del archivo desde el volumen/bucket.
- Cabeceras: `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`,
  `Content-Security-Policy: default-src 'none'; sandbox`,
  `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`.
- Nunca se devuelve `storage_key` ni una URL pública en el JSON.

El frontend descarga con `fetch` + `Authorization`, crea un `blob:` y lo muestra
en un visor modal (imágenes) o lo descarga (PDFs). Ver
`frontend/public/js/bufete-api.js`.

### 4.6 Comprobantes de pago

`POST /api/payments/:id/report` (multipart, campo `proof`) guarda el comprobante
**en la misma transacción** que actualiza la orden:

1. `SELECT ... FOR UPDATE` de la orden (bloqueo).
2. Verifica dueño, estado y expiración.
3. Guarda el archivo y crea el documento (`COMPROBANTE_BANCARIO`) vinculado al
   caso y al cliente.
4. `UPDATE payment_orders SET status='REPORTADO', reference=?, paid_at=?,
   proof_document_id=?`.
5. Si algo falla: `ROLLBACK` + borrado del archivo.

### 4.7 Avatares

Se guardan en `avatars/...` y se sirven con **URL firmada y caducable**:

```
/api/media/avatar/42?exp=1767...&sig=...
```

La firma HMAC-SHA256 se valida en el backend; si expira o se manipula → `403`.
Esto permite usar `<img src>` sin exponer el archivo de forma permanente.

---

## 5. Variables de entorno relacionadas

| Variable | Obligatoria | Descripción |
|---|---|---|
| `STORAGE_DRIVER` | No (`local`) | `local` o `s3` |
| `STORAGE_DIR` | Sí con `local` | Ruta dentro del volumen, ej. `/data/uploads` |
| `MAX_UPLOAD_MB` | No (`10`) | Tamaño máximo por archivo |
| `MEDIA_URL_SECRET` | Recomendado | Secreto para URLs firmadas de avatares |
| `MEDIA_URL_TTL_SECONDS` | No (`604800`) | Vigencia de la URL de avatar |
| `S3_BUCKET` / `S3_ENDPOINT` / `S3_REGION` | Sí con `s3` | Configuración del bucket |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Sí con `s3` | Credenciales |
| `S3_FORCE_PATH_STYLE` | No (`true`) | Requerido por Tigris/MinIO |
| `S3_SSE` | No (`AES256`) | Cifrado en reposo |
| `PAYMENT_PROOF_REQUIRED` | No (`false`) | `true` exige comprobante al reportar |

---

## 6. Migrar los archivos que ya están en ImgBB

La migración es **idempotente** y no borra nada hasta confirmar la copia.

```bash
cd backend

# 1) Ver qué se migraría (sin escribir)
npm run migrate:imgbb -- --dry-run

# 2) Migrar (documentos + avatares)
npm run migrate:imgbb

# 3) Limitar el lote si hay muchos
npm run migrate:imgbb -- --limit=25
```

El script:

1. Descarga cada imagen desde `imgbb_url`.
2. Verifica que sea una imagen/PDF real.
3. La guarda en el storage propio.
4. Actualiza `storage_driver`, `storage_key`, `sha256`, `file_size_bytes`.
5. Pone a `NULL` las columnas de ImgBB (deja de ser pública).
6. Intenta borrarla de ImgBB (best-effort).

Los documentos históricos que no se hayan migrado responden `410 Gone` con un
mensaje que indica ejecutar el script.

> Un archivo subido **antes** de desplegar la v3 se guardó en ImgBB, no en
> Railway: su fila tiene `imgbb_url` y `storage_key = NULL`. Que ayer se viera
> no significa que estuviera en el volumen; se veía con la URL pública de
> ImgBB desde el frontend antiguo. La descarga autenticada nueva (`/documents/:id/download`)
> rechaza esos registros con `410` hasta migrarlos. Si son imágenes de prueba y
> no las necesitas, puedes borrar esos documentos (`DELETE /api/documents/:id`
> con un usuario autorizado) en lugar de migrarlos.

> ImgBB nunca almacenó PDFs: si un PDF “se subió” antes, en realidad falló.
> Los clientes deben volver a subirlo (la nueva bóveda ya acepta PDF).

---

## 7. Backups

### Volumen

```bash
# Desde el shell del servicio (o railway run)
tar -czf /tmp/documentos-$(date +%F).tar.gz -C /data uploads
```

Descarga el `.tar.gz` y guárdalo fuera de Railway (S3, Google Drive, etc.).
Programa una tarea semanal; el volumen no reemplaza un backup.

### S3

Activa **versionado** y una regla de lifecycle (p. ej. retención 90 días) en el
proveedor. Si usas Tigris, puedes replicar el bucket a otra región.

---

## 8. Límites y buenas prácticas

- **Tamaño**: 10 MB por archivo (`MAX_UPLOAD_MB`). Aumentarlo también requiere
  ajustar límites de proxy/multer y considerar costos.
- **Tipos**: JPG, PNG, WEBP, GIF y PDF. No se aceptan SVG/HTML/ejecutables
  (riesgo de XSS).
- **Antivirus** (opcional pero recomendado en producción legal): escanear con
  ClamAV en un worker antes de marcar el documento como visible.
- **Retención**: define cuánto tiempo conservar documentos de casos concluidos.
- **Cifrado**: el volumen de Railway está cifrado a nivel de disco; para
  defensa en profundidad puedes cifrar el archivo antes de guardarlo
  (`APP_ENCRYPTION_KEY` + AES-256-GCM), pero complica la descarga. El bucket S3
  permite SSE.
- **No usar el volumen para logs**: los logs van a stdout (Railway los captura).
  `LOG_TO_FILE=false` por defecto.
- **Un solo backend con volumen**: si Railway escala a 2 réplicas, cada una
  tendrá su propio `/data` y los archivos se “perderán” según a cuál llegue la
  request. Usa S3 o mantén 1 réplica.

---

## 9. Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| `EACCES` al guardar | El volumen no está montado en esa ruta o permisos | Verifica `df -h`, usa `/data/uploads`, revisa permisos del montaje |
| Los archivos desaparecen tras deploy | `STORAGE_DIR` fuera del volumen o volumen no adjunto | Corrige `STORAGE_DIR` y redespliega |
| `410 Gone` al abrir documento | Documento histórico en ImgBB | `npm run migrate:imgbb` |
| `413` al subir | Supera `MAX_UPLOAD_MB` | Reduce el archivo o sube el límite |
| `415` | MIME/firma no permitida o archivo disfrazado | Usa JPG/PNG/WEBP/GIF/PDF reales |
| `503` en `/health/ready` | Storage no escribible o BD caída | Revisa logs del backend y el montaje |
| `403` en avatar | URL firmada expirada | Recarga la página (se firma de nuevo) |

---

## 10. Checklist de aceptación

- [ ] Volumen creado con mount path `/data`.
- [ ] `STORAGE_DRIVER=local`, `STORAGE_DIR=/data/uploads`.
- [ ] `MAX_UPLOAD_MB=10`, `MEDIA_URL_SECRET` definido.
- [ ] `npm run db:migrate` ejecutado sin errores.
- [ ] `npm run migrate:imgbb` ejecutado (0 pendientes).
- [ ] Subida de PDF y de imagen funciona.
- [ ] Descarga funciona solo con el usuario dueño; otro cliente recibe 404.
- [ ] Comprobante de pago queda vinculado a la orden y al caso.
- [ ] Tras un redeploy, el documento sigue descargándose.
- [ ] `IMGBB_API_KEY` eliminada de Railway.
