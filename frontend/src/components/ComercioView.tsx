import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  FileCheck2,
  QrCode,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { formatIncidentStatus, formatIntentStatus, formatLedgerStatus, formatSessionStatus } from '../lib/labels';
import {
  DuplicateIncident,
  IntentItem,
  LedgerBlock,
  LedgerIntegrity,
  PairedTerminalData,
  SessionState,
  UserRole,
} from '../lib/types';

interface ComercioViewProps {
  role: UserRole;
  mode: string;
  session: SessionState | null;
  pairedTerminal: PairedTerminalData | null;
  onBindPairingPayload: (rawPayload: string) => void;
  channel: 'QR' | 'PUSH';
  onChannelChange: (c: 'QR' | 'PUSH') => void;
  amount: string;
  onAmountChange: (v: string) => void;
  concept: string;
  onConceptChange: (v: string) => void;
  phonePush: string;
  onPhonePushChange: (v: string) => void;
  duressCheckPin: string;
  onDuressCheckPinChange: (v: string) => void;
  onCreateIntent: (e: React.FormEvent) => void;
  activeIntent: IntentItem | null;
  onSimulateWebhook: (kind: 'SETTLED' | 'DUPLICATE') => void;
  blocks: LedgerBlock[];
  integrity: LedgerIntegrity;
  onRefreshLedger: () => void;
  onDownloadShiftCutCsv: () => void;
  incidents: DuplicateIncident[];
  onResolveIncident: (incidentId: string) => void;
  loading: boolean;
  onGoEscudo: () => void;
}

const QUICK_AMOUNTS = ['0.01', '25.00', '100.00'];

function formatCountdown(secondsLeft: number): string {
  const clamped = Math.max(0, secondsLeft);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getStatusPill(status: string): { label: string; classes: string } {
  const label = formatIntentStatus(status);
  switch (status) {
    case 'SETTLED':
    case 'CLABE_RECOVERY_VERIFIED':
      return { label, classes: 'border-[#0F5132]/25 bg-[#ECF5F0] text-[#0F5132]' };
    case 'DUPLICATE_FLAGGED':
      return { label, classes: 'border-[#B45309]/25 bg-[#FFFBEB] text-[#B45309]' };
    case 'BLOCKED_REVOKED':
      return { label, classes: 'border-[#B91C1C]/25 bg-[#FEF2F2] text-[#B91C1C]' };
    case 'EXPIRED':
      return { label, classes: 'border-stone-900/15 bg-[#EFECE5] text-[#57534E]' };
    default:
      return { label, classes: 'border-stone-900/15 bg-[#FAFAF7] text-[#57534E]' };
  }
}

export function ComercioView({
  role,
  mode,
  session,
  pairedTerminal,
  onBindPairingPayload,
  channel,
  onChannelChange,
  amount,
  onAmountChange,
  concept,
  onConceptChange,
  phonePush,
  onPhonePushChange,
  duressCheckPin,
  onDuressCheckPinChange,
  onCreateIntent,
  activeIntent,
  onSimulateWebhook,
  blocks,
  integrity,
  onRefreshLedger,
  onDownloadShiftCutCsv,
  incidents,
  onResolveIncident,
  loading,
  onGoEscudo,
}: ComercioViewProps) {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [ledgerView, setLedgerView] = useState<'chain' | 'table'>('chain');
  const [showDuressTester, setShowDuressTester] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState<string | null>(null);
  const [pairingInput, setPairingInput] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const settledBlocks = blocks.filter((b) => b.event_status === 'SETTLED');
  const settledTotalMxn = settledBlocks.reduce((acc, b) => acc + b.amount_mxn, 0);
  const duplicateCount = blocks.filter((b) => b.event_status === 'DUPLICATE_FLAGGED').length;

  const secondsRemaining = activeIntent ? Math.max(0, activeIntent.expiresAt - nowSec) : 0;
  const ttlPercent = activeIntent ? Math.min(100, Math.max(0, (secondsRemaining / 360) * 100)) : 0;
  const statusPill = activeIntent ? getStatusPill(activeIntent.status) : null;
  const canIssueCharge = role === 'ADMIN_OFFICE' ? Boolean(session) : Boolean(pairedTerminal);
  const isSessionLocked = Boolean(session && session.status !== 'ACTIVE');
  const lockedStatusLabel = session ? formatSessionStatus(session.status).label : '';

  function handleCopyTracking(key: string) {
    navigator.clipboard?.writeText(key).catch(() => {});
    setCopiedTracking(key);
    window.setTimeout(() => setCopiedTracking((prev) => (prev === key ? null : prev)), 1500);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-900/10 pb-4">
        <div>
          <h1 className="text-[28px] font-medium leading-[1.15] tracking-[-0.02em] text-[#171614]">
            {role === 'FIELD_TERMINAL' ? 'Cobros en calle o reparto' : 'Cobros e historial'}
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Códigos CoDi dinámicos contra calcomanías falsas, confirmación ciega en vivo para tu equipo y corte listo para CFDI 4.0
          </p>
        </div>
        {!session && role === 'ADMIN_OFFICE' && (
          <button
            type="button"
            onClick={onGoEscudo}
            className="h-9 rounded-lg border border-stone-900/15 bg-white px-3 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx"
          >
            Activar negocio primero
          </button>
        )}
      </div>

      {role === 'FIELD_TERMINAL' && !pairedTerminal && (
        <div className="rounded-[14px] border border-stone-900/10 bg-white p-5 space-y-3">
          <p className="text-sm font-medium text-[#171614]">Conectar este celular con tu oficina</p>
          <p className="text-xs text-[#57534E]">
            Pega aquí el código de acceso que te compartió la oficina. Este celular nunca guarda la llave maestra del dueño.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={pairingInput}
              onChange={(e) => setPairingInput(e.target.value)}
              placeholder="Pega aquí el código de acceso"
              className="h-9 flex-1 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-xs text-[#171614]"
            />
            <button
              type="button"
              onClick={() => {
                onBindPairingPayload(pairingInput);
                setPairingInput('');
              }}
              className="h-9 rounded-lg bg-[#0F5132] px-4 text-xs font-medium text-white hover:bg-[#0B3D26]"
            >
              Conectar celular
            </button>
          </div>
        </div>
      )}

      {/* 3 tarjetas KPI */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-[14px] border border-stone-900/10 bg-white p-5">
          <p className="text-xs font-medium text-[#57534E]">Total cobrado</p>
          <p className="mt-2 text-[28px] font-medium leading-none tracking-[-0.02em] text-[#171614] tabular-nums">
            ${settledTotalMxn.toFixed(2)} <span className="text-sm font-normal text-[#57534E]">MXN</span>
          </p>
          <p className="mt-2 text-xs text-[#78716C] tabular-nums">
            {settledBlocks.length} {settledBlocks.length === 1 ? 'cobro confirmado' : 'cobros confirmados'} · sin comisión
          </p>
        </div>

        <div className="rounded-[14px] border border-stone-900/10 bg-white p-5">
          <p className="text-xs font-medium text-[#57534E]">Pagos repetidos detenidos</p>
          <p
            className={`mt-2 text-[28px] font-medium leading-none tracking-[-0.02em] tabular-nums ${
              duplicateCount > 0 ? 'text-[#B45309]' : 'text-[#171614]'
            }`}
          >
            {duplicateCount}
          </p>
          <p className="mt-2 text-xs text-[#78716C]">
            {duplicateCount > 0 ? 'Entregas duplicadas evitadas' : 'Sin cobros repetidos'}
          </p>
        </div>

        <div className="rounded-[14px] border border-stone-900/10 bg-white p-5">
          <p className="text-xs font-medium text-[#57534E]">Respaldo de comprobantes</p>
          <p
            className={`mt-2 flex items-center gap-2 text-[24px] font-medium leading-none tracking-[-0.02em] ${
              integrity.valid ? 'text-[#0F5132]' : 'text-[#B91C1C]'
            }`}
          >
            {integrity.valid ? (
              <CheckCircle2 className="h-5 w-5 shrink-0" strokeWidth={1.6} />
            ) : (
              <ShieldAlert className="h-5 w-5 shrink-0" strokeWidth={1.6} />
            )}
            <span>{integrity.valid ? 'Verificado' : 'Con alteración'}</span>
          </p>
          <p className="mt-2 text-xs text-[#78716C] tabular-nums">
            {integrity.totalBlocks} {integrity.totalBlocks === 1 ? 'registro verificado' : 'registros verificados'}
          </p>
        </div>
      </div>

      {/* Emisor y Comprobante CoDi */}
      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={onCreateIntent}
          className="lg:col-span-5 flex flex-col justify-between rounded-[14px] border border-stone-900/10 bg-white p-6 space-y-5"
        >
          <div className="space-y-4">
            <h2 className="text-base font-medium text-[#171614]">Nuevo cobro CoDi</h2>

            {isSessionLocked && (
              <div className="rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] p-3 text-xs text-[#B91C1C] space-y-1">
                <p className="font-semibold">Cobros bloqueados ({lockedStatusLabel})</p>
                <p className="leading-relaxed">
                  {role === 'ADMIN_OFFICE'
                    ? 'Esta cuenta está bloqueada. Ningún equipo puede generar cobros CoDi hasta iniciar una nueva sesión.'
                    : 'Esta terminal fue revocada por la oficina. Cualquier intento de cobro será rechazado por el servidor.'}
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1 rounded-lg border border-stone-900/10 bg-[#EFECE5] p-1">
              <button
                type="button"
                onClick={() => onChannelChange('QR')}
                className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ease-sellomx ${
                  channel === 'QR' ? 'bg-white text-[#171614] border border-stone-900/10' : 'text-[#57534E] hover:text-[#171614]'
                }`}
              >
                <QrCode className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>Código QR</span>
              </button>
              <button
                type="button"
                onClick={() => onChannelChange('PUSH')}
                className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ease-sellomx ${
                  channel === 'PUSH' ? 'bg-white text-[#171614] border border-stone-900/10' : 'text-[#57534E] hover:text-[#171614]'
                }`}
              >
                <Smartphone className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>Aviso al celular</span>
              </button>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="amount-input" className="text-xs font-medium text-[#57534E]">
                  Monto a cobrar (MXN)
                </label>
                <div className="flex items-center gap-1">
                  {QUICK_AMOUNTS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onAmountChange(preset)}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors ease-sellomx ${
                        amount === preset
                          ? 'border-[#0F5132]/40 bg-[#ECF5F0] text-[#0F5132]'
                          : 'border-stone-900/10 bg-[#FAFAF7] text-[#57534E] hover:text-[#171614]'
                      }`}
                    >
                      ${preset}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="amount-input"
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => onAmountChange(e.target.value)}
                className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-sm text-[#171614] tabular-nums focus:border-[#0F5132] focus:bg-white focus:outline-none"
                required
              />
            </div>

            <div>
              <label htmlFor="concept-input" className="mb-1.5 block text-xs font-medium text-[#57534E]">
                Concepto o descripción
              </label>
              <input
                id="concept-input"
                value={concept}
                onChange={(e) => onConceptChange(e.target.value)}
                className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-sm text-[#171614] focus:border-[#0F5132] focus:bg-white focus:outline-none"
                required
              />
            </div>

            {channel === 'PUSH' && (
              <div>
                <label htmlFor="push-phone-input" className="mb-1.5 block text-xs font-medium text-[#57534E]">
                  Celular del cliente (10 dígitos)
                </label>
                <input
                  id="push-phone-input"
                  value={phonePush}
                  onChange={(e) => onPhonePushChange(e.target.value)}
                  maxLength={10}
                  className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-sm text-[#171614] tabular-nums focus:border-[#0F5132] focus:bg-white focus:outline-none"
                  required
                />
              </div>
            )}

            <div className="border-t border-stone-900/10 pt-3">
              <button
                type="button"
                onClick={() => setShowDuressTester((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-medium text-[#57534E] hover:text-[#171614] transition-colors ease-sellomx"
              >
                <span>Usar PIN silencioso de emergencia (opcional)</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ease-sellomx ${showDuressTester ? 'rotate-180' : ''}`}
                  strokeWidth={1.5}
                />
              </button>
              {showDuressTester && (
                <div className="mt-2.5 space-y-1.5">
                  <input
                    type="password"
                    placeholder="Solo úsalo bajo amenaza para bloquear el celular"
                    value={duressCheckPin}
                    onChange={(e) => onDuressCheckPinChange(e.target.value)}
                    className="h-9 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-xs text-[#171614] focus:border-[#B91C1C] focus:bg-white focus:outline-none"
                  />
                  <p className="text-[11px] text-[#78716C]">
                    Déjalo vacío para un cobro normal. Si coincide con tu PIN de emergencia, bloquea este equipo de inmediato.
                  </p>
                </div>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !canIssueCharge || (isSessionLocked && role === 'ADMIN_OFFICE')}
            className={
              isSessionLocked && role === 'ADMIN_OFFICE'
                ? 'h-11 w-full rounded-lg bg-[#B91C1C] px-4 text-sm font-medium text-white disabled:opacity-60'
                : isSessionLocked && role === 'FIELD_TERMINAL'
                ? 'h-11 w-full rounded-lg border border-[#B91C1C]/40 bg-[#FEF2F2] px-4 text-sm font-medium text-[#B91C1C] hover:bg-red-100/70 transition-colors ease-sellomx disabled:opacity-40'
                : 'h-11 w-full rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#0B3D26] active:scale-[0.99] transition-[background-color,transform] ease-sellomx disabled:opacity-40'
            }
          >
            {loading
              ? 'Creando cobro...'
              : isSessionLocked && role === 'ADMIN_OFFICE'
              ? `Cobros bloqueados (${lockedStatusLabel})`
              : isSessionLocked && role === 'FIELD_TERMINAL'
              ? 'Probar cobro con terminal bloqueada'
              : 'Crear cobro CoDi (6 minutos)'}
          </button>
        </form>

        {/* Tarjeta de cobro CoDi */}
        <div className="lg:col-span-7 overflow-hidden rounded-[14px] border border-stone-900/10 bg-white flex flex-col justify-between">
          {activeIntent ? (
            <>
              <div>
                <div className="security-slip-bg border-b border-stone-900/10 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#57534E]">Cobro CoDi® de un solo uso</p>
                    <p className="mt-1 font-mono text-xs text-[#78716C] tabular-nums">
                      Folio CoDi: {activeIntent.codiQrId} · Referencia: {activeIntent.numRef}
                    </p>
                  </div>
                  {statusPill && (
                    <span className={`rounded-md border px-2.5 py-1 text-xs font-medium ${statusPill.classes}`}>
                      {statusPill.label}
                    </span>
                  )}
                </div>

                <div className="p-6 grid gap-6 sm:grid-cols-12 items-center">
                  <div className="sm:col-span-6 flex flex-col items-center justify-center rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-4">
                    {activeIntent.channel === 'QR' ? (
                      <>
                        <div className="rounded-lg bg-white p-2 border border-stone-900/10">
                          <QRCodeSVG
                            value={activeIntent.qrPayload || activeIntent.codiQrId || 'CoDi'}
                            size={220}
                            level="L"
                            includeMargin
                          />
                        </div>
                        <p className="mt-2.5 text-center text-[11px] leading-snug text-[#57534E]">
                          Escanéalo desde la sección <strong className="font-medium text-[#171614]">CoDi®</strong> de tu app bancaria (no con la cámara normal).
                        </p>
                      </>
                    ) : (
                      <div className="flex h-[196px] flex-col items-center justify-center text-center space-y-2">
                        <Smartphone className="h-10 w-10 text-[#0F5132]" strokeWidth={1.5} />
                        <p className="text-sm font-medium text-[#171614]">Aviso enviado al celular</p>
                        <p className="font-mono text-xs text-[#57534E] tabular-nums">{activeIntent.qrPayload}</p>
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-6 space-y-4">
                    <div>
                      <p className="text-xs text-[#57534E]">{activeIntent.concept}</p>
                      <p className="mt-1 text-[32px] font-medium leading-none tracking-[-0.02em] text-[#171614] tabular-nums">
                        ${activeIntent.amountMxn.toFixed(2)}{' '}
                        <span className="text-base font-normal text-[#57534E]">MXN</span>
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#57534E]">Tiempo restante</span>
                        <span
                          className={`font-mono font-medium tabular-nums ${
                            secondsRemaining <= 30 && activeIntent.status === 'PENDING'
                              ? 'text-[#B45309]'
                              : 'text-[#171614]'
                          }`}
                        >
                          {activeIntent.status === 'PENDING' ? formatCountdown(secondsRemaining) : 'Finalizado'}
                        </span>
                      </div>
                      <div className="h-[3px] w-full overflow-hidden rounded-full bg-stone-900/10">
                        <div
                          className={`h-full rounded-full transition-[width] ease-sellomx ${
                            secondsRemaining <= 30 ? 'bg-[#B45309]' : 'bg-[#0F5132]'
                          }`}
                          style={{ width: `${activeIntent.status === 'PENDING' ? ttlPercent : 0}%` }}
                        />
                      </div>
                    </div>

                    <div className="rounded-lg border border-stone-900/10 bg-[#FAFAF7] p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#57534E]">Código de seguridad único</span>
                        <span className="font-mono text-[#0F5132]">{activeIntent.hkdfKeyFingerprint.slice(0, 16)}...</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#57534E]">Intentos repetidos</span>
                        <span className="font-mono text-[#171614] tabular-nums">
                          {activeIntent.duplicateAttempts ?? 0}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {mode === 'LOCAL_SIMULATION' && (
                <div className="border-t border-stone-900/10 bg-[#FAFAF7] px-6 py-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#78716C]">Modo de prueba local (no aparece en producción)</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onSimulateWebhook('SETTLED')}
                      className="h-8 rounded-lg border border-stone-900/15 bg-white px-3 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx disabled:opacity-40"
                    >
                      Probar pago normal
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onSimulateWebhook('DUPLICATE')}
                      className="h-8 rounded-lg border border-[#B45309]/30 bg-[#FFFBEB] px-3 text-xs font-medium text-[#B45309] hover:bg-amber-100/70 transition-colors ease-sellomx disabled:opacity-40"
                    >
                      Probar pago repetido en el mismo QR
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center p-8 text-center">
              <QrCode className="h-8 w-8 text-[#78716C]" strokeWidth={1.5} />
              <p className="mt-3 text-sm font-medium text-[#171614]">Aún no hay ningún cobro activo</p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#57534E]">
                Escribe el monto y concepto a la izquierda para mostrar el código QR o enviar el aviso al celular de tu cliente.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Pagos repetidos por revisar (Solo Oficina) */}
      {role === 'ADMIN_OFFICE' && incidents.length > 0 && (
        <div className="rounded-[14px] border border-stone-900/10 bg-white p-6 space-y-4">
          <div className="border-b border-stone-900/10 pb-3">
            <h2 className="text-base font-medium text-[#171614]">Pagos repetidos por revisar</h2>
            <p className="mt-0.5 text-xs text-[#57534E]">
              Detuvimos la segunda entrega de estos cobros. Usa la clave Banxico (CEP) para devolver el excedente desde tu banco.
            </p>
          </div>
          <div className="space-y-2.5">
            {incidents.map((inc) => (
              <div
                key={inc.incident_id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-3.5 text-xs"
              >
                <div className="space-y-1">
                  <p className="font-medium text-[#171614]">
                    ${inc.amount_mxn.toFixed(2)} MXN · Clave Banxico (CEP): <span className="font-mono">{inc.tracking_key_spei}</span>
                  </p>
                  <p className="text-[11px] text-[#78716C]">
                    1.er cobro confirmado · 2.º pago retenido ({formatIncidentStatus(inc.status)})
                  </p>
                </div>
                {inc.status === 'OPEN' ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => onResolveIncident(inc.incident_id)}
                    className="h-8 shrink-0 rounded-lg border border-[#0F5132]/30 bg-white px-3 text-xs font-medium text-[#0F5132] hover:bg-[#ECF5F0]"
                  >
                    Ya devolví el excedente
                  </button>
                ) : (
                  <span className="rounded-md border border-[#0F5132]/25 bg-[#ECF5F0] px-2.5 py-1 text-xs font-medium text-[#0F5132]">
                    {formatIncidentStatus(inc.status)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Historial de cobros verificados */}
      <div className="rounded-[14px] border border-stone-900/10 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-900/10 pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-medium text-[#171614]">
              <FileCheck2 className="h-4 w-4 text-[#0F5132]" strokeWidth={1.5} />
              <span>Historial de cobros verificados (CEP Banxico)</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#57534E]">
              Comprobantes sellados con clave oficial Banxico (CEP) para ventas en mostrador, WhatsApp y conciliación contable CFDI 4.0 (forma de pago 03)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border border-[#0F5132]/20 bg-[#ECF5F0] px-2.5 py-1 text-[11px] font-medium text-[#0F5132] tabular-nums">
              Liquidado: ${settledTotalMxn.toFixed(2)} MXN · CFDI 4.0 (03)
            </span>

            <div className="inline-flex rounded-lg border border-stone-900/10 bg-[#EFECE5] p-0.5">
              <button
                type="button"
                onClick={() => setLedgerView('chain')}
                className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ease-sellomx ${
                  ledgerView === 'chain' ? 'bg-white text-[#171614] border border-stone-900/10' : 'text-[#57534E]'
                }`}
              >
                Tarjetas
              </button>
              <button
                type="button"
                onClick={() => setLedgerView('table')}
                className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ease-sellomx ${
                  ledgerView === 'table' ? 'bg-white text-[#171614] border border-stone-900/10' : 'text-[#57534E]'
                }`}
              >
                Tabla
              </button>
            </div>

            <button
              type="button"
              onClick={onDownloadShiftCutCsv}
              disabled={loading}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-900/15 bg-white px-3 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-[#0F5132]" strokeWidth={1.5} />
              <span>Descargar corte CEP (CSV)</span>
            </button>

            <button
              type="button"
              onClick={onRefreshLedger}
              className="h-8 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx"
            >
              Revisar comprobantes
            </button>
          </div>
        </div>

        {blocks.length === 0 ? (
          <p className="py-4 text-xs text-[#78716C]">
            Aún no hay cobros registrados. En cuanto el banco confirme un pago, aparecerá aquí con su clave Banxico.
          </p>
        ) : ledgerView === 'chain' ? (
          <div className="space-y-3">
            {blocks.map((b) => {
              const isSettled = b.event_status === 'SETTLED' || b.event_status === 'CLABE_RECOVERY_VERIFIED';
              const isDup = b.event_status === 'DUPLICATE_FLAGGED';
              const isCopied = copiedTracking === b.tracking_key_spei;
              return (
                <div
                  key={b.block_index}
                  className="rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-medium text-[#171614] tabular-nums">
                        Registro #{b.block_index}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                          isSettled
                            ? 'border-[#0F5132]/25 bg-[#ECF5F0] text-[#0F5132]'
                            : isDup
                            ? 'border-[#B45309]/25 bg-[#FFFBEB] text-[#B45309]'
                            : 'border-[#B91C1C]/25 bg-[#FEF2F2] text-[#B91C1C]'
                        }`}
                      >
                        {formatLedgerStatus(b.event_status)}
                      </span>
                      <span className="font-mono text-xs text-[#171614] tabular-nums">
                        ${b.amount_mxn.toFixed(2)} MXN
                      </span>
                    </div>

                    <details className="text-[11px] text-[#78716C]">
                      <summary className="cursor-pointer hover:text-[#171614]">Ver sellos digitales</summary>
                      <p className="mt-1 font-mono text-[#57534E]">
                        Folio CoDi: {b.codi_qr_id} · Anterior: {b.prev_hash.slice(0, 10)}... · Sello: {b.block_hash.slice(0, 12)}...
                      </p>
                    </details>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="rounded-lg border border-stone-900/10 bg-white px-2.5 py-1.5 font-mono text-xs text-[#171614]">
                      {b.tracking_key_spei}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyTracking(b.tracking_key_spei)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-900/10 bg-white px-2.5 text-xs font-medium text-[#57534E] hover:text-[#171614] transition-colors ease-sellomx"
                      title="Copiar clave de rastreo Banxico"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#0F5132]" strokeWidth={1.5} />
                          <span className="text-[#0F5132]">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>Copiar CEP</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-900/10 text-[#57534E]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Registro</th>
                  <th className="py-2.5 pr-4 font-medium">Resultado</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Monto</th>
                  <th className="py-2.5 pr-4 font-medium">Clave Banxico (CEP)</th>
                  <th className="py-2.5 font-medium">Sello digital</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-900/10 tabular-nums">
                {blocks.map((b) => (
                  <tr key={b.block_index} className="hover:bg-[#FAFAF7] transition-colors ease-sellomx">
                    <td className="py-2.5 pr-4 font-mono text-[#171614]">#{b.block_index}</td>
                    <td className="py-2.5 pr-4 font-medium">
                      <span
                        className={
                          b.event_status === 'SETTLED' || b.event_status === 'CLABE_RECOVERY_VERIFIED'
                            ? 'text-[#0F5132]'
                            : b.event_status === 'DUPLICATE_FLAGGED'
                            ? 'text-[#B45309]'
                            : 'text-[#B91C1C]'
                        }
                      >
                        {formatLedgerStatus(b.event_status)}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-[#171614]">${b.amount_mxn.toFixed(2)}</td>
                    <td className="py-2.5 pr-4 font-mono text-[#171614]">{b.tracking_key_spei}</td>
                    <td className="py-2.5 font-mono text-[#57534E]">{b.block_hash.slice(0, 20)}...</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
