# 🏛️ Plataforma Legal Cripto-P2P

Bufete especializado en Criptoactivos, Comercio P2P/OTC y Derecho Penal Financiero.

## Stack
- **Backend**: Node.js 20 + Express + MySQL 8
- **Frontend**: React 18 + Vite
- **Storage**: ImgBB API
- **Video**: Zoom API
- **PDF**: Puppeteer + Handlebars
- **Pagos**: Pago Móvil / Transferencia / Binance Pay (propio)
- **Deploy**: Railway

## Setup local
1. `cd backend && cp .env.example .env`
2. Completar variables (MySQL, IMGBB_API_KEY, JWT_SECRET, etc.)
3. Importar `backend/sql/schema.sql` y `seed.sql` vía phpMyAdmin
4. `npm install` en backend y frontend
5. `npm run dev` en ambos

## Deploy en Railway
1. Crear proyecto con **Addon MySQL**
2. Añadir 2 servicios: backend (root: `backend/`) y frontend static (root: `frontend/`)
3. Configurar variables de entorno desde el panel
4. Deploy automático desde GitHub

## Seguridad
Ver `backend/middlewares/securityHeaders.js` para CSP/HSTS.
Todos los casos son confidenciales; el filtrado por `client_id/lawyer_id` es obligatorio.
