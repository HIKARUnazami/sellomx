# SelloMX — Capa de Seguridad Transaccional Efímera sobre CoDi® y API de Pey

Plataforma de blindaje transaccional para cobros delegados con CoDi®, control automático anti-doble-pago, bitácora auditable encadenada contra el CEP de Banxico y bloqueo inmediato de emergencia (*Kill-Switch*), integrada con el API oficial de **Pey** (`https://api.pey.mx`).

## Arquitectura

### 1. Backend (`backend/`) — Node.js 22 + TypeScript + Fastify + SQLite WAL
- **Emisión y confirmación CoDi®:** integración con `POST /codi/qr`, `POST /codi/pn` y receptor `POST /api/webhooks/pey` con validación de firma HMAC-SHA256 en tiempo constante (`timingSafeEqual`) y ventana anti-replay (`±300 s`).
- **Control atómico anti-doble-pago:** procesamiento dentro de transacciones `BEGIN IMMEDIATE`; bloquea pagos duplicados sobre un mismo código vigente (`DUPLICATE_FLAGGED`) y genera expediente de conciliación CEP (`GET /api/incidents/duplicates`).
- **Separación de roles y políticas por giro:** perfiles `ADMIN_OFFICE` vs. `FIELD_TERMINAL` (`POST /api/sessions/:id/pair-terminal`), límites operativos por sector (`GET /api/policies/sectors`) y hash irreversible con `scrypt` + `SERVER_PEPPER` (sin PII en texto claro).
- **Bitácora inmutable encadenada:** registros `SHA-256 + Ed25519` vinculados al `trackingKey` SPEI (CEP), verificables desde `/api/health`.
- **Kill-Switch y recuperación:** revocación instantánea de terminales y órdenes pendientes con protección anti-replay (`±60 s`, tabla `signed_action_nonces`) y recuperación en 3 niveles (persona de confianza, validación bancaria de `$0.01 MXN` y hoja impresa).
- **Eventos en vivo:** stream SSE (`/api/events`) push-only con lista estricta de orígenes CORS (`ALLOWED_ORIGINS`) y cabeceras de seguridad (`@fastify/helmet`).

### 2. Frontend (`frontend/`) — React + TypeScript + Vite + Tailwind CSS
- Interfaz diseñada para operación diaria en español claro, con **Modo presentación segura** (oculta folios y códigos sensibles en pantalla).
- **Oficina (Dueño):** selección de giro, bóveda local `.sellokey` cifrada en el navegador (`ECDSA P-256` + `PBKDF2-SHA256` 600k iteraciones + `AES-256-GCM`), registro de persona de confianza, hoja impresa de emergencia y bloqueo inmediato.
- **Celular de reparto o caja:** emisión de cobros QR / notificación push dentro de topes de oficina, PIN silencioso de emergencia, historial de cobros verificados y conciliación CEP.

## Inicio rápido en local

### Requisitos
- Node.js `>= 22.0.0`
- Credenciales de Pey en `backend/.env` (ver [`backend/.env.example`](backend/.env.example)) y `VITE_API_BASE_URL` en `frontend/.env` (ver [`frontend/.env.example`](frontend/.env.example)).

### Instalación y ejecución
```bash
# 1. Backend
cd backend
cp .env.example .env
npm install
npm run build
npm start

# 2. Frontend (en otra terminal)
cd ../frontend
cp .env.example .env
npm install
npm run dev
```

## Pruebas locales
```bash
cd backend
npm run build
npm test
node test/adversarial.test.mjs

cd ../frontend
npm run build
```

## Despliegue en producción
- **Backend:** configurado para **Railway** mediante [`backend/railway.json`](backend/railway.json) (`rootDirectory: backend`, volumen persistente recomendado en `/data` para SQLite).
- **Frontend:** configurado para **Vercel** mediante [`frontend/vercel.json`](frontend/vercel.json) (`rootDirectory: frontend`, definiendo únicamente `VITE_API_BASE_URL`).

## Aviso de independencia
Proyecto independiente desarrollado para el **Hackatón México 2026** (`hackatonmexico.com`). SelloMX no es un producto oficial de Banco de México ni de Pey; consume la infraestructura pública del API de Pey conforme a sus términos de servicio.
