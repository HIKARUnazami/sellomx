export interface SectorPolicy {
  sectorId: string;
  label: string;
  priority: 'P1_BEACHHEAD' | 'P2_EXPANSION';
  viabilityScore: number;
  maxTxAmountMxn: number;
  hourlyLimitMxn: number;
  ttlSeconds: number;
  defaultChannel: 'QR' | 'PUSH';
  description: string;
}

export const SECTOR_POLICIES: readonly SectorPolicy[] = [
  {
    sectorId: 'SEC_REPARTO',
    label: 'Restaurantes, cafeterías y reparto propio',
    priority: 'P1_BEACHHEAD',
    viabilityScore: 86,
    maxTxAmountMxn: 1500,
    hourlyLimitMxn: 4500,
    ttlSeconds: 360,
    defaultChannel: 'QR',
    description: 'Cobro contra entrega en ruta con terminales delegadas acotadas y respaldo .sellokey en sucursal.',
  },
  {
    sectorId: 'SEC_SERVICIOS',
    label: 'Servicios técnicos, clínicas y talleres',
    priority: 'P1_BEACHHEAD',
    viabilityScore: 84,
    maxTxAmountMxn: 5000,
    hourlyLimitMxn: 12000,
    ttlSeconds: 420,
    defaultChannel: 'QR',
    description: 'Tickets medios y altos con validación CEP inmediata para evitar comprobantes apócrifos.',
  },
  {
    sectorId: 'SEC_EVENTOS',
    label: 'Eventos, taquillas y talleres con cupo limitado',
    priority: 'P1_BEACHHEAD',
    viabilityScore: 81,
    maxTxAmountMxn: 2000,
    hourlyLimitMxn: 8000,
    ttlSeconds: 360,
    defaultChannel: 'QR',
    description: 'Idempotencia estricta ante escaneos concurrentes de un mismo QR en filas o accesos.',
  },
  {
    sectorId: 'SEC_SOCIAL',
    label: 'Comercio social por mensajería',
    priority: 'P2_EXPANSION',
    viabilityScore: 72,
    maxTxAmountMxn: 2500,
    hourlyLimitMxn: 7500,
    ttlSeconds: 360,
    defaultChannel: 'PUSH',
    description: 'Prioriza notificación Push a 10 dígitos para ventas remotas sin depender de capturas.',
  },
  {
    sectorId: 'SEC_CAMPO_B2B',
    label: 'Flotillas, preventa y cobranza B2B en campo',
    priority: 'P2_EXPANSION',
    viabilityScore: 69,
    maxTxAmountMxn: 8000,
    hourlyLimitMxn: 20000,
    ttlSeconds: 480,
    defaultChannel: 'PUSH',
    description: 'Topes máximos dentro del estándar CoDi con separación estricta entre tesorería y ruta.',
  },
] as const;

export function getSectorPolicy(sectorId?: string): SectorPolicy {
  return SECTOR_POLICIES.find((s) => s.sectorId === sectorId) ?? SECTOR_POLICIES[0];
}
