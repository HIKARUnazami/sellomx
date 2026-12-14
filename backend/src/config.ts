import 'dotenv/config';

const allowLocalSimulation = process.env.ALLOW_LOCAL_SIMULATION === 'true';

export const config = {
  port: Number(process.env.PORT || 3001),
  host: process.env.HOST || '0.0.0.0',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  peyBaseUrl: (process.env.PEY_BASE_URL || 'https://api.pey.mx').replace(/\/$/, ''),
  peyApiKey: process.env.PEY_API_KEY || '',
  peyWebhookSecret: process.env.PEY_WEBHOOK_SECRET || '',
  peyBankAccountId: process.env.PEY_BANK_ACCOUNT_ID || undefined,
  allowLocalSimulation,
  hashSalt: process.env.HASH_SALT || 'sellomx-dev-salt-change-in-production',
  serverPepper: process.env.SERVER_PEPPER || process.env.HASH_SALT || 'sellomx-dev-pepper-change-in-production',
  ledgerPrivateKeyPem: (process.env.LEDGER_PRIVATE_KEY_PEM || '').replace(/\\n/g, '\n'),
  sqlitePath: process.env.SQLITE_PATH || './data/sellomx.db',
  recoveryTimelockSeconds: Number(
    process.env.RECOVERY_TIMELOCK_SECONDS || (allowLocalSimulation ? 60 : 43200)
  ),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX || 240),
  rateLimitSensitiveMax: Number(process.env.RATE_LIMIT_SENSITIVE_MAX || 10),
};
