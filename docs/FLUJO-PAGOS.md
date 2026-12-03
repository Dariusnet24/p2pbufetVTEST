# 💳 Flujo de pagos y comprobantes

Documento de diagnóstico y contrato de la API de pagos tras la refactorización.

---

## 1. Síntoma reportado

> El cliente ingresa el número de referencia de su pago (Pago Móvil,
> Transferencia o Binance Pay), pulsa **Aceptar** y recibe un error; la
> validación falla.

## 2. Causas encontradas

### 2.1 Error de fecha → MySQL rechaza el `paid_at` (causa principal)

El frontend enviaba:

```js
body: JSON.stringify({ reference, paidAt: new Date().toISOString() })
// paidAt = "2026-12-01T05:00:00.000Z"
```

El backend lo guardaba directamente:

```sql
UPDATE payment_orders SET paid_at = ?  -- "2026-12-01T05:00:00.000Z"
```

La columna es `DATETIME` y MySQL **no acepta el sufijo `Z`** de ISO-8601. El
error (`ER_TRUNCATED_WRONG_VALUE: Incorrect datetime value`) se convertía en un
`500`, y en producción el `errorHandler` ocultaba el detalle mostrando
“Error interno del servidor”.

**Corrección**: `utils/datetime.js#toMysqlDateTime()` normaliza cualquier
`Date`, ISO-8601 o `"YYYY-MM-DD HH:mm:ss"` a UTC `"YYYY-MM-DD HH:mm:ss"`.
Además se valida que la fecha no sea futura ni tenga más de 90 días.

### 2.2 CORS bloqueaba el dominio real

`ALLOWED_ORIGINS` no incluía `https://www.gdlegalcorp.com` ni
`https://gdlegalcorp.com`. El navegador bloqueaba el `POST` antes de llegar al
backend y el callback de CORS lanzaba un `Error` que terminaba en `500`.

**Corrección**: `middlewares/cors.js` usa una allowlist que **siempre** incluye:

- `https://www.gdlegalcorp.com`
- `https://gdlegalcorp.com`
- `https://frontend-production-c295.up.railway.app`
- `https://bufete-legal-crypto.up.railway.app`
- `http://localhost:5173` (desarrollo)

`ALLOWED_ORIGINS` se **suma** a esa lista; nunca la reemplaza. Los orígenes
desconocidos se rechazan sin lanzar excepciones.

### 2.3 No existía subida de comprobante

- No había endpoint para adjuntar el comprobante.
- `payment_orders.proof_document_id` nunca se llenaba.
- El servicio externo de imágenes no aceptaba PDFs, por lo que cualquier
  comprobante PDF fallaba.

**Corrección**: `POST /api/payments/:id/report` acepta `multipart/form-data` con
`reference`, `paid_at`, `binance_pay_id` (opcional) y `proof` (imagen o PDF).
El archivo se guarda en el storage propio y queda vinculado a la orden y al caso
en una transacción.

### 2.4 `CANCELADO` no existía en el ENUM

`cancelInvoice()` escribía `status='CANCELADO'`, pero el ENUM solo tenía
`PENDIENTE, REPORTADO, APROBADO, RECHAZADO, EXPIRADO` → error de datos
truncados al cancelar un cobro.

**Corrección**: se añade `CANCELADO` (migración + schema).

### 2.5 Revisión y activación incoherentes

- Se podía aprobar/rechazar una orden en cualquier estado (incluso dos veces).
- Aprobar el cobro de apertura **no activaba** la cuenta del cliente.
- El pago de activación no comprobaba la expiración del token ni permitía
  comprobante.

**Corrección**:

- Solo se revisan órdenes en estado `REPORTADO`; el `UPDATE` va con bloqueo
  `FOR UPDATE` y la transición es atómica.
- Rechazar exige un motivo (`note`).
- Aprobar un `is_opening_fee=1` hace `UPDATE users SET is_active=1`.
- El pago de activación valida token + expiración y guarda comprobante.

### 2.6 Otras correcciones

- Referencia duplicada: una misma referencia no puede reportarse en dos pagos
  (`409 DUPLICATE_REFERENCE`).
- Orden expirada: se marca `EXPIRADO` y responde `410`.
- Orden ya cerrada: `409 ORDER_CLOSED`.
- Reportar dos veces la misma orden: permitido solo mientras siga `PENDIENTE`
  (se actualiza referencia/comprobante).
- Se registra una nota en la bitácora del caso (`REPORTADO`, `APROBADO`,
  `RECHAZADO`).
- Rate limit específico: 20 intentos / 10 min por usuario.

---

## 3. Contrato de la API

### 3.1 Crear orden (cliente)

```http
POST /api/payments
Authorization: Bearer <token>
Content-Type: application/json

{
  "concept": "Asesoría Express",
  "amount_usd": 50,
  "method": "PAGO_MOVIL",
  "case_id": 12
}
```

- `case_id` es opcional, pero si viene debe pertenecer al cliente (`403` si no).
- El método debe estar habilitado por el administrador (`400` si no).

Respuesta `201`:

```json
{
  "success": true,
  "order": {
    "id": 99,
    "method": "PAGO_MOVIL",
    "amount_usd": 50,
    "amount_bs": 1850.00,
    "rate_used": 37,
    "instructions": { "bank": "Banesco", "phone": "0414...", "id_number": "V-...", "holder": "..." },
    "expires_at": "2026-12-03T05:00:00.000Z"
  }
}
```

### 3.2 Reportar pago + comprobante (cliente)

```http
POST /api/payments/99/report
Authorization: Bearer <token>
Content-Type: multipart/form-data

reference=0123456789
paid_at=2026-12-01T05:00:00.000Z
proof=<archivo JPG/PNG/WEBP/GIF/PDF ≤ 10 MB>
```

También acepta JSON sin archivo (si `PAYMENT_PROOF_REQUIRED=false`):

```json
{ "reference": "0123456789", "paid_at": "2026-12-01T05:00:00.000Z" }
```

Respuesta `200`:

```json
{
  "success": true,
  "reported": true,
  "order_id": 99,
  "status": "REPORTADO",
  "reference": "0123456789",
  "paid_at": "2026-12-01 05:00:00",
  "proof_document_id": 321,
  "message": "Pago reportado. Un administrador verificará el comprobante."
}
```

Errores:

| Código | Cuándo |
|---|---|
| `400 INVALID_REFERENCE` | Referencia vacía o con caracteres no permitidos |
| `400 PROOF_REQUIRED` | `PAYMENT_PROOF_REQUIRED=true` y no se adjuntó archivo |
| `404` | La orden no existe o no es del usuario (no se revela) |
| `409 ORDER_CLOSED` | La orden ya fue aprobada/rechazada/cancelada |
| `409 DUPLICATE_REFERENCE` | La referencia ya se usó en otro pago |
| `410 ORDER_EXPIRED` | Pasaron 48 h desde la creación |
| `413` | Archivo > 10 MB |
| `415` | Tipo no permitido o contenido falso (magic bytes) |

### 3.3 Cobros generados desde el expediente (admin/abogado)

```http
POST /api/cases/7/invoices
Authorization: Bearer <admin o abogado asignado>
Content-Type: application/json

{
  "amount_usd": 50,
  "concept": "Asesoría Express",
  "method": "BINANCE_PAY",
  "payment_source": "admin"
}
```

- **Admin**: siempre usa los datos globales de **Config Pagos** (aunque envíe
  `payment_source: "lawyer"`), para evitar el error “El abogado no ha
  configurado sus datos de pago”.
- **Abogado**: puede usar `payment_source: "lawyer"` (sus datos de
  *Mi Perfil → Mis Datos de Cobro*) o `"admin"` (datos globales).
- Si el método elegido está deshabilitado o sin datos, responde `400` con un
  mensaje que indica exactamente qué configurar. **No se crea una orden con
  instrucciones vacías.**
- El `client_id` se toma siempre del expediente, nunca del body.
- Cancelar: `PATCH /api/cases/7/invoices/:orderId/cancel`
  (solo órdenes `PENDIENTE`; estado final `CANCELADO`).

> Si ves `Too many bind parameters` o “El abogado no ha configurado…” en
> producción, el backend desplegado es una versión anterior. Verifica que
> Railway esté desplegando el commit con `backend/services/storage/` incluido.

### 3.4 Consultar una orden

```http
GET /api/payments/99
Authorization: Bearer <token>
```

Permitido al dueño, a un admin o a un abogado con acceso al caso. Incluye
`proof` (metadatos del comprobante) y `can_report`.

### 3.5 Mis órdenes

```http
GET /api/payments/mine
```

### 3.6 Revisar (admin)

```http
POST /api/payments/99/review
Authorization: Bearer <admin>
Content-Type: application/json

{ "approve": true, "note": "Verificado en estado de cuenta" }
```

- Solo desde `REPORTADO`.
- `approve=false` exige `note`.
- Devuelve `{ order_id, status, user_activated }`.
- Si era cobro de apertura y se aprueba, activa al cliente.

### 3.7 Descargar el comprobante

```http
GET /api/documents/321/download
Authorization: Bearer <token o admin>
```

El backend verifica que el solicitante sea el dueño del pago/caso, el abogado
asignado o un admin. No hay URL pública.

### 3.8 Pago desde el enlace de activación (sin sesión)

```http
GET  /api/auth/activation-payment/:token
POST /api/auth/report-activation-payment   (multipart: token, reference, paid_at, proof)
```

El token de activación (64 hex, 7 días) se valida en cada request.

---

## 4. Flujo en el frontend

### `dashboard-client.html`

- Pestaña **Mis Pagos** → “Ver Instrucciones”.
- Modal con datos bancarios, campo de referencia y **selector de comprobante**.
- Botón **“✅ Aceptar y reportar pago”** → `POST /payments/:id/report`.
- La tabla muestra `Ref: ...` y **“📎 Ver comprobante”** cuando existe.

### `case-detail.html`

- Sección **Pagos** del expediente.
- Cliente: botón **“📎 Reportar pago”** para órdenes `PENDIENTE` (mismo modal).
- Todos: botón **“🧾 Ver comprobante”** (descarga autenticada).
- Abogado/admin: **Generar cobro** y **Cancelar** (solo `PENDIENTE`).

### `activate.html`

- Tras verificar el token, muestra las instrucciones del cobro de apertura.
- Campo de referencia + comprobante + **“Aceptar y reportar pago”**.
- El administrador recibe la orden como `REPORTADO`; al aprobarla se activa la
  cuenta.

### `dashboard-admin.html`

- Pestaña **Órdenes**: usuario, concepto, método, monto, referencia, estado.
- **Aprobar** / **Rechazar** (motivo obligatorio) y **🧾 Comprobante**.
- Aprobar el cobro de apertura activa la cuenta automáticamente.

---

## 5. Estados de una orden

```
PENDIENTE ──reportar──▶ REPORTADO ──aprobar──▶ APROBADO
    │                       │
    │                       └──rechazar──▶ RECHAZADO
    ├──cancelar (staff)──▶ CANCELADO
    └──48 h sin reportar──▶ EXPIRADO
```

---

## 6. Pruebas manuales recomendadas

1. Crear caso como cliente → se genera cobro de apertura (si está configurado).
2. Abrir “Mis Pagos” → Ver Instrucciones → adjuntar un **PDF** y una referencia
   de 6+ caracteres → debe responder “Pago reportado”.
3. Repetir con la misma referencia en otra orden → `409`.
4. Consultar la orden desde otra cuenta de cliente → `404`.
5. Abrir el comprobante como admin → descarga.
6. Rechazar sin motivo → `400`; con motivo → `RECHAZADO`.
7. Aprobar el cobro de apertura → el cliente puede iniciar sesión
   (`is_active=1`).
8. Esperar/forzar `expires_at` en el pasado → `410` y estado `EXPIRADO`.
9. Subir un archivo `.html` renombrado a `.png` → `415`.
10. Probar CORS desde `https://www.gdlegalcorp.com` → preflight `204` con
    `Access-Control-Allow-Origin`.
