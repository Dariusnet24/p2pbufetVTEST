# 📁 Casos: archivar, borrar y cuota de almacenamiento

Funciones exclusivas del **administrador**.

---

## 1. Archivar un caso

Desde el panel de administración o desde el detalle del expediente:

- Botón **“📦 Archivar”**.
- El caso pasa a estado `ARCHIVADO` y se registra en la bitácora.
- Cliente y abogados quedan en **solo lectura**: no pueden subir documentos.
- El admin sí puede seguir subiendo soporte si necesita corregir algo.
- No se borra ningún dato.

También se puede hacer con:

```http
PATCH /api/admin/cases/:id/archive
Authorization: Bearer <admin>
```

---

## 2. Borrar un caso y toda su data

Desde el panel de administración o el detalle del expediente:

- Botón **“🗑️ Borrar caso y toda su data”**.
- Pide confirmación escribiendo `BORRAR <código del caso>`.
- Borra en una transacción:
  - pagos (`payment_orders`) del caso,
  - documentos y **sus archivos** del volumen,
  - bitácora (`case_updates`),
  - citas (`appointments`),
  - accesos de abogados (`case_lawyer_access`),
  - el caso.
- La bitácora de auditoría (`audit_log`) se conserva como rastro de seguridad.
- Es **irreversible**.

```http
DELETE /api/admin/cases/:id
Authorization: Bearer <admin>
```

Respuesta:

```json
{
  "success": true,
  "deleted": true,
  "case_id": 12,
  "case_code": "CRIP-2026-0012",
  "documents_deleted": 3
}
```

---

## 3. Cuota de almacenamiento por caso

Cada caso tiene un límite propio (`cases.storage_limit_mb`), por defecto
**100 MB**. El plan de Railway tiene un total de 5 GB; reparte ese espacio
entre casos según lo que cobres a cada cliente.

### Cambiar el límite (admin)

- Panel de administración → tarjeta del caso → **“⚙️ Límite MB”**.
- O en el detalle del expediente → tarjeta **“💾 Almacenamiento del caso”**.
- Rango: **1 a 10240 MB**.

```http
PATCH /api/admin/cases/:id/storage-limit
Authorization: Bearer <admin>
Content-Type: application/json

{ "limit_mb": 250 }
```

Respuesta:

```json
{
  "success": true,
  "storage": {
    "case_id": 7,
    "limit_mb": 250,
    "used_bytes": 91922,
    "used_mb": 0.09,
    "remaining_mb": 249.91,
    "percent": 0
  }
}
```

### Qué ve el cliente

- En su panel, cada caso muestra `usado / límite MB`.
- En el detalle del caso hay una barra de consumo con:
  - usado,
  - límite,
  - porcentaje,
  - disponible.
- Si intenta subir un archivo que supera el límite, el backend responde
  `413 STORAGE_QUOTA_EXCEEDED` y el mensaje:

  > El expediente alcanzó su límite de almacenamiento (100 MB). Usado: 98.4 MB;
  > este archivo: 4.2 MB. Contacta al bufete para ampliar la capacidad de tu caso.

El cliente debe contactarte; tú subes el límite y él puede volver a subir.

### Reglas

- El **admin no tiene tope** (soporte/evidencia).
- Cliente y abogados sí respetan la cuota del caso.
- Los comprobantes de pago también se contabilizan.
- Si bajas el límite por debajo de lo usado, no se borra nada; solo se
  bloquean nuevas subidas hasta que lo amplíes.
- Casos `ARCHIVADO` o `CONCLUIDO` no admiten nuevas subidas (salvo admin).

---

## 4. Dónde se guarda

- `cases.storage_limit_mb` → límite del caso.
- `documents.file_size_bytes` → tamaño real de cada archivo.
- El consumo se calcula sumando los documentos del caso; no se guarda un
  contador aparte, así nunca queda desincronizado.

---

## 5. Verificación realizada

- Cuota de 1 MB + archivo de 2 MB → `413` con detalle.
- Subida pequeña → `201` y consumo actualizado.
- Archivar → `ARCHIVADO`; subida posterior del cliente → `409 CASE_CLOSED`.
- Borrar caso de prueba → `200`; caso y documento eliminados; `GET` posterior
  → `404`.
- Caso real de producción intacto.
