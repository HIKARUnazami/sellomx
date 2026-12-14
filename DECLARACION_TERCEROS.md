# Declaración de Componentes y Licencias de Terceros

## 1. Implementación original del proyecto
El código fuente de SelloMX (`backend/` y `frontend/`), la integración con el API de Pey (`POST /codi/qr`, `POST /codi/pn`, `Standard Webhooks`), el catálogo de políticas por giro, la separación de roles Oficina vs. Terminal de Calle, las transacciones atómicas de idempotencia anti-doble-pago (`BEGIN IMMEDIATE`), el módulo de solo lectura **Corte de turno CEP para CFDI 4.0** (`GET /api/reports/shift-cut`), la bitácora encadenada `SHA-256 + Ed25519`, la bóveda local `.sellokey` (`ECDSA P-256 + PBKDF2-SHA256 + AES-256-GCM`), el protocolo Kill-Switch con protección anti-replay, el flujo de recuperación en 3 niveles y las suites de pruebas automatizadas (`e2e.test.mjs` y `adversarial.test.mjs`) fueron desarrollados íntegramente para este proyecto durante el Hackatón México 2026.

## 2. Librerías de código abierto y servicios externos
Todas las dependencias declaradas en el proyecto se utilizan bajo sus licencias originales:

- **Backend (`backend/package.json`)**
  - `fastify`, `@fastify/cors`, `@fastify/helmet`, `@fastify/rate-limit` (MIT) — servidor HTTP, cabeceras de seguridad y limitación de tasa.
  - `standardwebhooks` (MIT) y `node:crypto` (Node.js) — verificación HMAC-SHA256 en tiempo constante (`timingSafeEqual`), `HKDF-SHA256`, `scryptSync`, `Ed25519`, `ECDSA P-256` y `SHA-256`.
  - `better-sqlite3` (MIT) — motor SQLite embebido en modo WAL con transacciones `BEGIN IMMEDIATE`.
  - `ulid`, `zod`, `dotenv`, `typescript`, `tsx` (MIT / BSD) — identificadores ordenables, validación de esquemas y compilación.
- **Frontend (`frontend/package.json`)**
  - `react`, `react-dom`, `vite`, `tailwindcss`, `lucide-react` (MIT / ISC) — interfaz web y sistema visual.
  - `qrcode.react` (ISC) — renderizado de códigos QR en el navegador.
  - Web Crypto API (estándar W3C del navegador) — generación, cifrado y firma local de la llave `.sellokey`.
- **Servicios de infraestructura**
  - **API CoDi® de Pey (`https://api.pey.mx`)** sobre CoDi® / SPEI® de Banxico, consumida conforme a sus Términos y Condiciones.
  - Alojamiento HTTPS gestionado (**Railway** para el backend y **Vercel** para el frontend).
- **Herramientas de apoyo**
  - Durante el desarrollo se utilizó asistencia de herramientas de IA para revisión de arquitectura, pruebas de regresión y documentación; la compilación, ejecución y verificación integral del sistema fue realizada por el equipo autor.
