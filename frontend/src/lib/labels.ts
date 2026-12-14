export function formatSessionStatus(status?: string): {
  label: string;
  tone: 'ok' | 'err' | 'muted';
} {
  if (!status) {
    return { label: 'Sin configurar', tone: 'muted' };
  }
  switch (status) {
    case 'ACTIVE':
      return { label: 'Activa', tone: 'ok' };
    case 'REVOKED_KILLSWITCH':
      return { label: 'Bloqueada por emergencia', tone: 'err' };
    case 'DURESS_LOCKED':
      return { label: 'Bloqueada por clave silenciosa', tone: 'err' };
    case 'REVOKED_CLABE_RECOVERY':
      return { label: 'Bloqueada por recuperación bancaria', tone: 'err' };
    default:
      return { label: 'Bloqueada', tone: 'err' };
  }
}

export function formatIntentStatus(status: string): string {
  switch (status) {
    case 'PENDING':
      return 'Esperando confirmación del banco';
    case 'SETTLED':
      return 'Cobro confirmado · Puedes entregar';
    case 'DUPLICATE_FLAGGED':
      return 'Pago repetido detenido · No entregar dos veces';
    case 'BLOCKED_REVOKED':
      return 'Cobro detenido por bloqueo de emergencia';
    case 'CLABE_RECOVERY_VERIFIED':
      return 'Verificación bancaria completada';
    case 'EXPIRED':
      return 'Tiempo agotado';
    default:
      return 'En proceso';
  }
}

export function formatLedgerStatus(status: string): string {
  switch (status) {
    case 'SETTLED':
      return 'Cobro confirmado';
    case 'DUPLICATE_FLAGGED':
      return 'Pago repetido detenido';
    case 'BLOCKED_REVOKED':
      return 'Cobro bloqueado';
    case 'CLABE_RECOVERY_VERIFIED':
      return 'Verificación bancaria';
    default:
      return 'Movimiento registrado';
  }
}

export function formatIncidentStatus(status: string): string {
  switch (status) {
    case 'OPEN':
      return 'Pendiente de devolver';
    case 'REFUND_CONFIRMED_BY_MERCHANT':
      return 'Devolución confirmada';
    default:
      return status;
  }
}

export function formatActorLabel(actor?: string): string {
  if (actor === 'GUARDIAN_KEY') return 'llave de persona de confianza';
  return 'llave del dueño';
}

export function formatModeLabel(mode: string): string {
  if (mode === 'PEY_PRODUCTION') return 'Conectado a Pey';
  if (mode === 'LOCAL_SIMULATION') return 'Modo de prueba';
  return 'Conectando';
}

export function formatFriendlyError(rawMessage: string): string {
  if (!rawMessage) return 'No se pudo completar la operación. Inténtalo de nuevo';
  if (rawMessage.includes('REVOKED_KILLSWITCH')) {
    return 'Esta cuenta fue bloqueada por emergencia. No se pueden crear nuevos cobros';
  }
  if (rawMessage.includes('DURESS_LOCKED') || rawMessage.includes('protocolo de seguridad')) {
    return 'Operación detenida por clave silenciosa de emergencia';
  }
  if (rawMessage.includes('REVOKED_CLABE_RECOVERY')) {
    return 'Esta cuenta fue bloqueada durante una recuperación bancaria';
  }
  if (rawMessage.includes('REPLAY_DETECTED')) {
    return 'Esta autorización ya fue utilizada antes. Genera una nueva';
  }
  if (rawMessage.includes('HTTP 403') || rawMessage.includes('Acceso denegado')) {
    return 'Esta acción solo está permitida desde el perfil Oficina (Dueño)';
  }
  if (rawMessage.includes('Credencial de terminal')) {
    return 'Este celular ya no tiene permiso para cobrar o su enlace venció';
  }
  if (rawMessage.includes('excede el tope efímero')) {
    return 'El monto supera el límite máximo permitido por cada cobro';
  }
  if (rawMessage.includes('Límite horario')) {
    return 'Se alcanzó el límite máximo de cobros por hora';
  }
  return rawMessage;
}
