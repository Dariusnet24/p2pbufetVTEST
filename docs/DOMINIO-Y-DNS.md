# 🌐 Dominio, DNS y el sitio “Aztlan TI”

Diagnóstico realizado el **2026-12-03** sobre `gdlegalcorp.com`.
No se modificó nada de Hostinger ni del DNS; este documento es informativo.

---

## 1. Situación actual del DNS

| Nombre | Tipo | Valor | TTL |
|---|---|---|---|
| `gdlegalcorp.com` | A | `15.235.0.129` (Hostinger/Apache) | 14400 s (4 h) |
| `www.gdlegalcorp.com` | CNAME | `y1vqknrc.up.railway.app` | 14400 s (4 h) |
| `y1vqknrc.up.railway.app` | A | `153.52.255.125` (Railway) | 60 s |
| Nameservers | NS | `ns1.servidoro.com`, `ns2.servidoro.com` | — |

- `15.235.0.129` tiene PTR `net-l.servidoro.com` (marca de Hostinger).
- El **apex** (`sin www`) está en Hostinger y solo hace una **redirección 301** a `https://www.gdlegalcorp.com/`.
- El **www** está en Railway y sirve el sitio del bufete.

---

## 2. Qué responde realmente el dominio (desde Internet)

```text
GET https://gdlegalcorp.com/
→ 301 Moved Permanently
   Server: Apache
   Location: https://www.gdlegalcorp.com/

GET https://www.gdlegalcorp.com/
→ 200 OK
   Server: railway-hikari
   <title>BUFETE_CRIPTO · Defensa Penal Financiera Blockchain</title>
```

Comprobado con `curl`, con User-Agent de Chrome y con un servicio externo
(`web_fetch`). El certificado de `www` es válido para
`www.gdlegalcorp.com`; el del apex incluye `gdlegalcorp.com` y
`*.gdlegalcorp.com` en el SAN, así que **no es un problema de SSL**.

**Conclusión: el dominio público está sirviendo el sitio correcto**, no
Aztlan TI.

---

## 3. De dónde sale “Aztlan TI”

En el mismo servidor de Hostinger (`15.235.0.129`):

```text
GET https://15.235.0.129/          (sin Host válido / IP directa)
→ 200 OK, <title>Aztlan TI | Soluciones tecnológicas</title>

GET http://15.235.0.129/  con Host: aztlanti.com
→ 200 OK, Aztlan TI
```

- **Aztlan TI es el sitio por defecto del servidor compartido de Hostinger**,
  no el “virtual host” de `gdlegalcorp.com`.
- Su web real (`aztlanti.com`) está detrás de Cloudflare en otras IPs; lo que
  aparece en `15.235.0.129` es una copia/sitio por defecto del hosting.
- Cuando la petición **no coincide** con el vhost de tu dominio (IP directa,
  URL de vista previa del panel, un Host/SNI distinto, o una entrada DNS
  antigua), Apache muestra ese sitio por defecto: Aztlan TI.

---

## 4. Causas probables de que lo veas tú

1. **Caché del navegador**: una página o un `301` visitado antes de configurar
   la redirección puede quedar cacheado. Los `301` se cachean de forma
   agresiva; hay que limpiar caché o usar incógnito.
2. **Caché DNS local/ISP**: el TTL es de 4 horas, pero algunos resolvers
   conservan registros más tiempo. Si tu PC/ISP aún resuelve `www` a
   `15.235.0.129`, verás la infraestructura de Hostinger, no Railway.
3. **URL de vista previa / IP**: si abres `https://15.235.0.129` o una URL
   temporal del panel de Hostinger, aparece Aztlan TI.
4. **Panel de Hostinger**: el “sitio web” de la cuenta puede llamarse
   *Aztlan TI* (es el sitio por defecto/proveedor). Que el panel muestre ese
   nombre no significa que el dominio público lo esté mostrando.
5. **Enlaces profundos del apex**: `https://gdlegalcorp.com/login.html` y
   `/index.html` responden **404 de Apache** (la redirección del apex solo
   cubre `/`). Si un enlace apunta al apex con ruta, no llega al sitio.

No se encontró **service worker/PWA** en la página de Aztlan que pudiera
secuestrar el dominio; el problema es de caché/DNS/vhost, no de una app
instalada.

---

## 5. Cómo confirmarlo en tu equipo

```powershell
# 1) DNS que usa tu PC
nslookup www.gdlegalcorp.com
nslookup www.gdlegalcorp.com 8.8.8.8

# 2) Redirección real
curl.exe -I https://gdlegalcorp.com/
curl.exe -I https://www.gdlegalcorp.com/
```

- Si `nslookup www` devuelve `15.235.0.129` en vez de
  `y1vqknrc.up.railway.app`, tu DNS está cacheado: prueba con
  `ipconfig /flushdns`, otro DNS (1.1.1.1/8.8.8.8) o datos móviles.
- En el navegador: **DevTools → Network → documento principal**. Si el
  `Server` es `Apache` y la IP `15.235.0.129`, estás llegando a Hostinger;
  si es `railway-hikari`, estás en Railway.
- Prueba en **incógnito** y en **otro dispositivo/red**.
- Revisa en Hostinger **hPanel → Dominios**: que `gdlegalcorp.com` tenga la
  redirección a `https://www.gdlegalcorp.com` y que `www` sea el CNAME a
  Railway. Si el “sitio” asociado se llama Aztlan TI, es el sitio por defecto
  del hosting, no el contenido de tu dominio.

---

## 6. Opciones (si quieres sacar a Hostinger del camino)

Hoy el apex depende de Hostinger solo para redirigir. Dos alternativas:

1. **Mantener Hostinger** para el apex, pero asegurar que la redirección cubra
   **todas las rutas** (no solo `/`) y que el certificado siga renovándose.
2. **Mover el DNS** a Cloudflare (o al DNS de Railway) y apuntar **apex y www**
   directamente a Railway con los registros que indique Railway para el dominio
   personalizado. Así Hostinger deja de intervenir y desaparece el sitio por
   defecto de Aztlan TI. Requiere ventana de propagación (TTL actual 4 h).

No se recomienda borrar la redirección del apex sin antes mover el DNS: si el
apex queda apuntando a `15.235.0.129` sin redirect, el visitante verá el sitio
por defecto del servidor (Aztlan TI).

---

## 7. Resumen

- El dominio **sí** está mostrando el bufete en `www` y el apex redirige bien
  desde Internet.
- Aztlan TI es el **sitio por defecto del hosting compartido**, no el sitio
  configurado para `gdlegalcorp.com`.
- Lo más probable es **caché de navegador/DNS** o una URL que no pasa por el
  vhost del dominio (IP/vista previa). Confírmalo con incógnito, datos móviles
  y DevTools antes de cambiar DNS.
