# 🚀 Plataforma completa: planes, KYC, referidos, chat, políticas y app Android

Esta guía resume las funcionalidades agregadas a producción.

---

## 1. KYC de clientes y abogados

- Cliente y abogado pueden enviar su verificación desde **/verificacion.html**.
- Se suben documentos (imagen/PDF), video KYC y foto opcional.
- Los archivos se guardan con clave privada (`kyc/...`) y **no se exponen** al cliente ni a otros abogados.
- El administrador revisa en **Panel Admin → 🪪 KYC**:
  - aprobar,
  - rechazar,
  - pedir información,
  - ver documentos, video y foto.
- Los usuarios registrados antes de la migración quedaron **aprobados por grandfathering** para no detener la operación. Los nuevos usuarios deben completar KYC.
- Un cliente sin KYC aprobado no puede abrir casos; un abogado sin KYC aprobado no puede recibir casos.

> Si quieres que los abogados existentes vuelvan a verificar, se puede pedir una nueva verificación desde administración.

---

## 2. Planes y membresías

Planes cargados:

| Plan | Mensual | Trimestral | Anual | Recargo máximo | Correos |
|---|---:|---:|---:|---:|---:|
| Bronce | $30 | $90 | $365 | 40% | 0 |
| Plata | $150 | $420 | $1.500 | 25% | 1 |
| Oro | $300 | $850 | $3.000 | 15% | 3 |
| Diamante | $1.000 | $2.850 | $10.000 | 0% | 5 |

Desde **Panel Admin → 🏅 Planes** se pueden:

- crear, editar, activar o desactivar planes;
- crear membresías para un abogado;
- marcar una membresía como pagada (activa el plan y vence según el ciclo);
- asignar correo corporativo y número de buzones.

El **correo corporativo** queda registrado en el perfil del abogado (solo Plata, Oro o Diamante). La creación real del buzón depende del proveedor de correo que se conecte (Google Workspace, Zoho, Microsoft 365, etc.). Esta parte deja el contrato/registro listo.

---

## 3. Tabulador y precios

Modelo aplicado:

```text
precio base del abogado + recargo de la plataforma = precio final del cliente
```

- El abogado envía servicios con su **precio base** desde la app o el panel.
- El sistema calcula el rango de recargo según:
  - plan del abogado,
  - tipo de servicio,
  - precio base.
- El administrador **aprueba** el servicio y fija el recargo final dentro del rango.
- El cliente solo ve el **precio final**.
- Servicios pendientes aparecen en **Panel Admin → 📋 Tabuladores**.
- Si un abogado no tiene el servicio, lo solicita al administrador.
- Al generar un cobro, el abogado puede aumentar el monto base de un servicio aprobado (por ejemplo, un caso más grande); el sistema aplica el mismo recargo aprobado y muestra cuánto paga el cliente y cuánto recibe el abogado. No puede bajar del precio base del tabulador.

Rangos iniciales:

| Tipo | Mínimo | Máximo |
|---|---:|---:|
| Consulta / asesoría | 1% | 40% |
| Trámite / escrito | 5% | 25% |
| Presencial | 5% | 20% |
| Litigio / alta cuantía | 5% | 8% |
| Urgencia | 5% | 15% |
| Otro | 1% | 40% |

El tope del plan siempre manda. Ejemplo Bronce: base $60 + 20% = cliente $72; abogado $60; página $12.

---

## 4. Bronce vs. Plata+

- **Bronce:** el cliente paga a la plataforma; la plataforma retiene su recargo y **paga al abogado su base**. El admin ve “Por pagar a abogados Bronce” y puede marcar el pago.
- **Plata, Oro y Diamante:** el cliente paga directo al abogado; el abogado paga el recargo a la página. El admin ve “Comisiones por cobrar”.
- **Diamante:** recargo 0%; solo membresía.

Se agregó la tabla `lawyer_payouts` para los pagos que la plataforma debe transferir a abogados Bronce.

---

## 5. ID único de abogado y referidos

- Cada abogado tiene un ID público tipo `ABG-XXXXXXXX`.
- El cliente puede ingresar el ID al abrir un caso o guardarlo como abogado preferido.
- Los casos referidos entran en **pre-aceptación** para ese abogado.
- Si el abogado rechaza o vence el plazo, el caso pasa a la cola general.
- El administrador ve la cola y puede pre-asignar a un abogado.

### Pre-aceptación

- El abogado solo ve un resumen: tipo, prioridad, descripción general, cantidad de documentos y KYC del cliente como “Verificado”.
- No ve nombre, correo, teléfono, dirección ni documentos antes de aceptar.
- Tiempo límite: 48 horas por defecto (configurable entre 24 y 72 con `PREACCEPT_HOURS`).
- Al aceptar obtiene acceso al expediente; al rechazar vuelve a la cola.
- El administrador recibe notificación de rechazos y vencimientos.

---

## 6. Chat del caso y alertas

En el detalle del expediente hay un chat cliente–abogado–admin.

- Se guarda todo el historial.
- Si se detectan teléfonos, correos, WhatsApp, Telegram o frases como “pago directo”, “por fuera”, “llámame”, etc., se crea una **alerta** visible en **Panel Admin → 🚨 Alertas**.
- El administrador puede marcarla como revisada.
- El chat indica que es un canal monitoreado por seguridad.

---

## 7. Políticas administrables

**Panel Admin → 📜 Políticas** permite crear, editar, publicar, versionar y eliminar políticas.

Políticas iniciales:

- Términos para clientes.
- Términos para abogados.
- Privacidad.
- KYC / AML.
- Pagos, membresías, recargos y reembolsos.
- Asignación de casos y pre-aceptación.
- Uso aceptable.
- App móvil.
- Seguridad, backups y retención.

El público las lee en **/politicas.html**. Los usuarios pueden aceptar cada política; el panel de la app avisa cuáles están pendientes.

---

## 8. Documentos 24/7

- Documentos privados con descarga autenticada.
- El cliente conserva acceso de solo lectura después del cierre.
- El abogado solo accede a documentos de casos aceptados.
- La app tiene una pestaña **Docs** que lista todos los documentos accesibles.
- El endpoint `/api/documents/mine` alimenta la app y el panel.

---

## 9. App Android / PWA

- URL: **/app.html**
- Manifest: `/manifest.webmanifest`
- Service worker: `/sw.js`
- Instalación Android: botón **📲 Instalar app** (o el botón del navegador).
- Diseño móvil propio, oscuro, con navegación inferior:
  - Inicio
  - Casos
  - Docs
  - Pagos
  - Perfil
- Incluye:
  - tarjetas de saldo/deuda,
  - pre-aceptaciones con contador,
  - aceptar/rechazar caso,
  - abrir caso y chatear,
  - documentos,
  - notificaciones,
  - KYC,
  - abogado preferido,
  - planes/membresía,
  - envío de servicios.
- La app **no cachea API autenticada**; el service worker solo guarda el shell.
- La app está pensada para Android; iOS y Play Store quedan para una fase posterior.

---

## 10. Paneles

### Administrador

Nuevas pestañas:

- 🪪 KYC
- 🏅 Planes
- 📜 Políticas
- 🚨 Alertas
- 💰 Finanzas con pagos a abogados Bronce
- 📋 Tabuladores con servicios pendientes
- Casos con cola, origen y pre-aceptación

### Abogado

- Pre-aceptaciones con contador.
- Tarjetas de saldo/comisión.
- Tabulador aprobado.
- Envío de servicios.
- KYC/membresía.
- Chat del caso.

### Cliente

- Tarjetas de saldo.
- Nuevo caso con ID de abogado.
- Abogado preferido.
- KYC.
- Chat.
- App Android.

---

## 11. Verificación realizada en producción

Se probó:

- Registro público de abogado con KYC → cuenta creada, KYC pendiente.
- Envío de KYC de cliente → documento/video guardados; admin vio y aprobó.
- Servicio enviado por abogado → pendiente; admin aprobó con recargo.
- Caso referido con ID → pre-aceptación; abogado no tuvo acceso antes de aceptar.
- Chat con correo/teléfono → alerta creada y revisada.
- Servicio Bronce $60 + 20% → cliente $72; pago a plataforma; payout al abogado.
- Membresía Plata + servicio $60 + 25% → comisión $15; admin marcó pagada.
- Casos, servicios y pruebas temporales eliminados; el caso real 7 quedó intacto.

---

## 12. Pendientes manuales

1. Cargar los tabuladores reales de cada abogado.
2. Cada abogado debe configurar **Mi Perfil → Mis Datos de Cobro** para cobros directos (Plata+).
3. Los abogados/clientes nuevos deben completar KYC.
4. Definir dominio/proveedor de correo corporativo y crear los buzones reales.
5. Revisar las políticas con un abogado/contador antes de publicarlas como definitivas.
6. Probar la instalación PWA en un Android real con Chrome.
7. Activar backups/PITR de la base de datos.

> Los usuarios existentes quedaron con KYC aprobado por migración. Los nuevos deben verificarse.
