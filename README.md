# SelloMX — Blindaje Transaccional CoDi® sobre la API Oficial de Pey

**SelloMX** es una capa de seguridad operativa para cobros delegados con **CoDi® (0% comisión)** sobre la API oficial de **Pey** (`https://api.pey.mx`). Protege a comercios mexicanos contra pagos duplicados, fraudes de comprobante, robo del teléfono en calle y descontrol contable, con **liquidación directa a la cuenta bancaria del comercio**, **privacidad por diseño bajo LFPDPPP con identificadores anonimizados** y **consumo directo de la API oficial de Pey**.

- **Aplicación web en producción:** https://sellomx.vercel.app
- **Salud y llave pública Ed25519 del backend:** https://sellomx-backend-production.up.railway.app/api/health
- **Corte de turno CEP / CFDI 4.0 (CSV en vivo):** https://sellomx-backend-production.up.railway.app/api/reports/shift-cut?format=csv

## 4 Problemáticas Reales de México que Resuelve SelloMX

1. **Conciliación de caja por turno/terminal y CFDI 4.0 (Forma de pago `03`):** descarga en 1 clic del corte de cobros CoDi (`GET /api/reports/shift-cut`) con Clave de Rastreo Banxico (**CEP**), forma de pago `03` (*Transferencia electrónica de fondos*), CSV UTF-8 con protección anti-inyección de fórmulas y resumen JSON firmado con `Ed25519` — eliminando horas de cruce manual al cierre de caja.
2. **Confirmación ciega para empleados sin acceso a la banca del dueño:** el repartidor o cajero recibe luz verde en vivo (`Cobro confirmado · Puedes entregar`) mediante SSE y webhook firmado, sin ver jamás el saldo de la cuenta bancaria ni poder mover fondos.
3. **Inmunidad ante *QR-Jacking* (*quishing* físico en mostradores y mesas):** al sustituir QRs estáticos impresos por códigos CoDi efímeros y dinámicos (vigencia mínima de 360 s en producción, monto exacto y referencia numérica), es imposible desviar pagos pegando calcomanías falsas sobre el mostrador.
4. **Confianza verificable en comercio social (WhatsApp e Instagram — 46.7% de fraudes en México, ENVIPE 2026):** comprobante auditable encadenado al CEP de Banxico y firmado criptográficamente en `SHA-256 + Ed25519`, respaldado por liquidación bancaria directa entre comprador y comercio.

## Garantías de Producto y Arquitectura

### 1. Backend (`backend/`) — Node.js 22 + TypeScript + Fastify + SQLite WAL
- **Emisión y confirmación CoDi®:** integración directa con `POST /codi/qr`, `POST /codi/pn` y receptor `POST /api/webhooks/pey` validado mediante firma HMAC-SHA256 en tiempo constante (`timingSafeEqual`) y ventana anti-replay (`±300 s`).
- **Control atómico anti-doble-pago:** procesamiento dentro de transacciones `BEGIN IMMEDIATE`; detiene pagos repetidos sobre un mismo QR vigente (`DUPLICATE_FLAGGED`) y abre expediente de conciliación CEP (`GET /api/incidents/duplicates`).
- **Corte de turno CEP para CFDI 4.0 (solo lectura):** endpoint `GET /api/reports/shift-cut` con salida JSON firmada en `Ed25519` y exportación CSV compatible con Excel México (BOM UTF-8 + sanitización contra fórmulas maliciosas).
- **Separación de roles y políticas por giro:** perfiles `ADMIN_OFFICE` vs. `FIELD_TERMINAL` (`POST /api/sessions/:id/pair-terminal`), límites operativos por sector (`GET /api/policies/sectors`) y hash irreversible con `scrypt` + `SERVER_PEPPER`.
- **Bitácora inmutable encadenada:** registros `SHA-256 + Ed25519` vinculados al `trackingKey` SPEI (CEP), verificables desde `/api/health` y `/api/ledger`.
- **Kill-Switch y recuperación en 3 niveles:** revocación instantánea de terminales y cobros pendientes con protección anti-replay (`±60 s`, tabla `signed_action_nonces`), PIN silencioso de emergencia y recuperación directa por persona de confianza, validación bancaria de `$0.01 MXN` o hoja impresa.
- **Eventos en vivo y seguridad HTTP:** stream SSE (`/api/events`) push-only con CORS estricto (`ALLOWED_ORIGINS`), `@fastify/helmet` y CSP de producción sin orígenes locales.

### 2. Frontend (`frontend/`) — React + TypeScript + Vite + Tailwind CSS
- Interfaz en español cotidiano con **Modo demo segura** (oculta folios y códigos sensibles en pantalla).
- **Oficina (Dueño):** selección de giro, bóveda local `.sellokey` cifrada en el navegador (`ECDSA P-256` + `PBKDF2-SHA256` 600k iteraciones + `AES-256-GCM`), persona de confianza, hoja impresa de emergencia y bloqueo inmediato.
- **Celular de reparto o caja:** emisión de cobros QR / aviso al celular dentro de topes de oficina, confirmación ciega en tiempo real, descarga en 1 clic del **Corte CEP (CSV)** y conciliación de pagos repetidos.

## Inicio rápido y pruebas locales (26/26 PASS)

```bash
# 1. Backend + Suite completa (8 E2E + 18 Adversariales + Benchmark SLA)
cd backend
cp .env.example .env
npm install
npm run build
node test/e2e.test.mjs
node test/adversarial.test.mjs

# 2. Frontend (en otra terminal)
cd ../frontend
cp .env.example .env
npm install
npm run build
npm run dev
```

## Despliegue en producción
- **Backend:** **Railway** mediante [`backend/railway.json`](backend/railway.json) (`rootDirectory: backend`, volumen persistente recomendado en `/data` para SQLite).
- **Frontend:** **Vercel** mediante [`frontend/vercel.json`](frontend/vercel.json) (`rootDirectory: frontend`, CSP estricto apuntando a producción).

## Aviso de independencia
Proyecto independiente desarrollado para el **Hackatón México 2026** (`hackatonmexico.com`). SelloMX no es un producto oficial de Banco de México ni de Pey; opera consumiendo la API pública oficial de Pey conforme a sus términos de servicio.
