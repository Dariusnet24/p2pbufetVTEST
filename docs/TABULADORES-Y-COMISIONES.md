# 💰 Tabuladores, cobros y comisiones por abogado

Cada abogado tiene su **propio tabulador**. El cliente paga el precio total
**directo al abogado**; la diferencia entre ese total y la parte del abogado es
la **comisión que el abogado debe a la página**.

Ejemplo:

| Concepto | Monto |
|---|---:|
| Precio del servicio al cliente | $100.00 |
| Parte del abogado | $60.00 |
| Comisión de la página | $40.00 |

El cliente paga **$100 al abogado**. Cuando el cliente reporta el pago con su
número de comprobante, la comisión de $40 queda **pendiente de verificación**.
Cuando el administrador verifica y aprueba el pago, esos $40 pasan a ser
**deuda del abogado con la página**.

---

## 1. Flujo completo

```text
ADMIN crea el tabulador del abogado
        ↓
ABOGADO elige el servicio al generar el cobro
        ↓
CLIENTE recibe la orden y paga directo al abogado
        ↓
CLIENTE reporta el pago + número de comprobante
        ↓  comisión = PENDIENTE
ADMIN verifica y aprueba
        ↓  comisión = DEUDA
ABOGADO le paga la comisión a la página
        ↓
ADMIN marca la comisión como PAGADA
```

Si el admin rechaza el pago, la comisión pasa a `ANULADA` y no se cobra.

---

## 2. Panel del administrador

### Tabuladores

**Panel Admin → 📋 Tabuladores**

- Selecciona el abogado.
- Agrega servicios con:
  - nombre,
  - precio total al cliente,
  - parte que recibe el abogado,
  - descripción opcional.
- La comisión de la página se calcula automáticamente:
  `precio total - parte del abogado`.
- Puede editar precio, parte del abogado, nombre o descripción.
- Puede eliminar un servicio. La eliminación es **lógica**: las órdenes
  históricas conservan el nombre y los montos con los que se generaron.

### Finanzas

**Panel Admin → 💰 Finanzas**

Muestra tarjetas con:

- **Clientes por cobrar**: pagos pendientes o reportados.
- **Comisiones por confirmar**: el cliente ya reportó, falta verificar.
- **Abogados deben a la página**: comisión verificada, pendiente de cobro.
- **Cobrado a abogados**: comisiones ya pagadas.

También muestra:

- balances por abogado (por recibir, recibido, debe, pagado),
- comisiones recientes con botón **“Marcar pagada”**,
- saldos de clientes.

---

## 3. Panel del abogado

**Panel Abogado** muestra tarjetas virtuales:

- **Por recibir**: pagos reportados por clientes, pendientes de verificación.
- **Recibido**: pagos aprobados por el administrador.
- **Debes a la página**: comisiones verificadas pendientes de pago.
- **Pagado a la página**: comisiones ya liquidadas.

Además:

- **Mi tabulador de servicios** con precio, parte del abogado y comisión.
- **Comisiones y pagos de clientes** con el estado de cada una.

Al generar un cobro en un expediente:

1. El abogado elige un servicio de su tabulador.
2. Puede aumentar el monto base si el servicio es mayor; el recargo aprobado del servicio se aplica sobre ese monto.
3. Ve el desglose: cliente paga / tú recibes / página.
4. El sistema usa **los datos de cobro del plan** para que el cliente pague: plataforma en Bronce, abogado en Plata+.
5. Si no existe el servicio, debe contactar al administrador para agregarlo.

---

## 4. Panel del cliente

Muestra tarjetas con:

- **Saldo pendiente** (incluye reportados por verificar),
- **En verificación**,
- **Pagado**,
- expedientes.

El cliente paga al abogado y reporta el pago con referencia y comprobante.
No paga la comisión de la página por separado.

---

## 5. Estados de una comisión

| Estado | Significado |
|---|---|
| `PENDIENTE` | El cliente reportó el pago; falta que el admin lo verifique |
| `DEUDA` | Pago aprobado; el abogado debe la comisión a la página |
| `PAGADA` | El admin confirmó que el abogado pagó la comisión |
| `ANULADA` | El pago fue rechazado |

Solo se puede marcar como pagada una comisión en estado `DEUDA`.

---

## 6. Base de datos

- `lawyer_services`: tabulador propio de cada abogado.
- `payment_orders.service_id`, `lawyer_id`, `service_name`,
  `lawyer_amount_usd`, `platform_fee_usd`: desglose congelado al crear la
  orden.
- `lawyer_commissions`: deuda del abogado con la página, ligada a la orden.

La orden guarda una **copia** del nombre y los montos del servicio, así que
editar el tabulador después no cambia cobros anteriores.

---

## 7. API principal

### Abogado

```http
GET /api/lawyer/services
GET /api/finance/summary
```

### Cliente

```http
GET /api/finance/summary
```

### Administrador

```http
GET    /api/admin/finance
GET    /api/admin/lawyers/:id/services
POST   /api/admin/lawyers/:id/services
PUT    /api/admin/services/:id
DELETE /api/admin/services/:id
POST   /api/admin/commissions/:id/pay
```

### Generar cobro con servicio

```http
POST /api/cases/:caseId/invoices
Authorization: Bearer <abogado>

{
  "service_id": 1,
  "method": "BINANCE_PAY",
  "notes": "Opcional"
}
```

El backend toma el precio y el desglose del tabulador; el cliente y el abogado
no pueden inventar montos.

---

## 8. Verificación realizada

Se probó el flujo completo en producción con un caso temporal:

- Servicio de $100: abogado $60, página $40.
- Cliente reportó pago con comprobante.
- Comisión creada en `PENDIENTE`.
- Admin aprobó → comisión `DEUDA` por $40.
- Panel del abogado mostró “Debes a la página: $40”.
- Admin marcó pagada → `PAGADA`.
- Caso temporal borrado; servicios y comisiones de prueba eliminados.
- Datos reales intactos.
