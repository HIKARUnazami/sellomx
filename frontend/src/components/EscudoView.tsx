import React, { useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import { ColdKeyVaultFile } from '../lib/coldKeyCrypto';
import { formatSessionStatus } from '../lib/labels';
import { PairedTerminalData, SectorPolicy, SessionState, UserRole } from '../lib/types';

interface EscudoViewProps {
  role: UserRole;
  presentationMode: boolean;
  sectors: SectorPolicy[];
  selectedSectorId: string;
  onSelectSector: (sectorId: string) => void;
  alias: string;
  onAliasChange: (val: string) => void;
  aliasLabel: string;
  onAliasLabelChange: (val: string) => void;
  maxTx: number;
  onMaxTxChange: (val: number) => void;
  hourlyLimit: number;
  onHourlyLimitChange: (val: number) => void;
  passphrase: string;
  onPassphraseChange: (val: string) => void;
  duressPin: string;
  onDuressPinChange: (val: string) => void;
  privacyAccepted: boolean;
  onPrivacyAcceptedChange: (val: boolean) => void;
  onOpenPrivacy: () => void;
  onCreateSession: (e: React.FormEvent) => void;
  session: SessionState | null;
  vault: ColdKeyVaultFile | null;
  onDownloadVault: () => void;
  onImportVaultFile: (file: File) => void;
  onPrintOfflineKit: () => void;
  onOpenRecoveryModal: () => void;
  ksPassphrase: string;
  onKsPassphraseChange: (val: string) => void;
  onKillSwitch: () => void;
  onRegisterGuardian: (guardianPassphrase: string, adminPassphrase: string) => Promise<void>;
  onPairTerminal: (terminalLabel: string, adminPassphrase: string) => Promise<void>;
  pairedTerminal: PairedTerminalData | null;
  onGoComercio: () => void;
  loading: boolean;
}

export function EscudoView({
  role,
  presentationMode,
  sectors,
  selectedSectorId,
  onSelectSector,
  alias,
  onAliasChange,
  aliasLabel,
  onAliasLabelChange,
  maxTx,
  onMaxTxChange,
  hourlyLimit,
  onHourlyLimitChange,
  passphrase,
  onPassphraseChange,
  duressPin,
  onDuressPinChange,
  privacyAccepted,
  onPrivacyAcceptedChange,
  onOpenPrivacy,
  onCreateSession,
  session,
  vault,
  onDownloadVault,
  onImportVaultFile,
  onPrintOfflineKit,
  onOpenRecoveryModal,
  ksPassphrase,
  onKsPassphraseChange,
  onKillSwitch,
  onRegisterGuardian,
  onPairTerminal,
  pairedTerminal,
  onGoComercio,
  loading,
}: EscudoViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [vaultFileName, setVaultFileName] = useState<string | null>(null);
  const [terminalLabel, setTerminalLabel] = useState('Repartidor Ruta 01');
  const [pairPassphrase, setPairPassphrase] = useState('');
  const [guardianPassphrase, setGuardianPassphrase] = useState('');
  const [adminForGuardianPassphrase, setAdminForGuardianPassphrase] = useState('');
  const [copiedPairing, setCopiedPairing] = useState(false);
  const [revealPairingCode, setRevealPairingCode] = useState(false);

  const activeSector = sectors.find((s) => s.sectorId === selectedSectorId);
  const statusInfo = formatSessionStatus(session?.status);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setVaultFileName(file.name);
    onImportVaultFile(file);
    e.target.value = '';
  }

  function handleCopyPairing(payload: string) {
    navigator.clipboard?.writeText(payload).catch(() => {});
    setCopiedPairing(true);
    window.setTimeout(() => setCopiedPairing(false), 1500);
  }

  if (role === 'FIELD_TERMINAL') {
    return (
      <div className="space-y-6">
        <div className="border-b border-stone-900/10 pb-4">
          <h1 className="text-[28px] font-medium leading-[1.15] tracking-[-0.02em] text-[#171614]">
            Celular conectado para cobrar
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Este celular solo sirve para recibir cobros. La llave maestra del dueño siempre se queda segura en la oficina
          </p>
        </div>

        <div className="rounded-[14px] border border-stone-900/10 bg-white p-6 space-y-4">
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[#0F5132]" strokeWidth={1.5} />
            <div className="space-y-1.5">
              <h2 className="text-base font-medium text-[#171614]">
                {pairedTerminal ? `Equipo conectado: ${pairedTerminal.terminalLabel}` : 'Este celular aún no está conectado'}
              </h2>
              <p className="text-xs leading-relaxed text-[#57534E]">
                Desde aquí tu repartidor o cajero emite códigos CoDi dinámicos dentro de los montos que autorizó la oficina y recibe confirmación ciega al instante (<strong className="font-medium text-[#171614]">Cobro confirmado · Puedes entregar</strong>), sin acceso a tu saldo ni a tu banca. Si reportan el robo del teléfono en la oficina, este celular queda bloqueado al instante.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onGoComercio}
            className="h-10 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#0B3D26] transition-colors ease-sellomx"
          >
            Ir a Cobros e historial
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-900/10 pb-4">
        <div>
          <h1 className="text-[28px] font-medium leading-[1.15] tracking-[-0.02em] text-[#171614]">
            Seguridad y respaldos
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Configura los límites de cobro de tu negocio, guarda tu llave de respaldo y bloquea celulares al instante si los roban
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenRecoveryModal}
          className="h-9 rounded-lg border border-stone-900/15 bg-white px-3 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx"
        >
          ¿Perdiste tu llave de respaldo?
        </button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-stone-900/10 bg-[#EFECE5] px-4 py-3 text-xs text-[#57534E]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5132]" strokeWidth={1.5} />
        <span>
          El bloqueo de emergencia detiene al instante los celulares y cobros en SelloMX. No bloquea las apps bancarias personales instaladas en el teléfono robado.
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Columna izquierda: Configuración del negocio */}
        <form
          onSubmit={onCreateSession}
          className="lg:col-span-7 flex flex-col justify-between rounded-[14px] border border-stone-900/10 bg-white p-6 space-y-5"
        >
          <div className="space-y-4">
            <div className="border-b border-stone-900/10 pb-4">
              <h2 className="flex items-center gap-2 text-base font-medium text-[#171614]">
                <Lock className="h-4 w-4 text-[#0F5132]" strokeWidth={1.5} />
                <span>Activar protección del negocio</span>
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                Tu llave de respaldo se guarda cifrada directamente en tu navegador y nunca se envía sin proteger al servidor.
              </p>
            </div>

            <div>
              <label htmlFor="sector-select" className="mb-1.5 block text-xs font-medium text-[#57534E]">
                Giro del negocio
              </label>
              <select
                id="sector-select"
                value={selectedSectorId}
                onChange={(e) => onSelectSector(e.target.value)}
                className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-sm text-[#171614] transition-colors ease-sellomx focus:border-[#0F5132] focus:bg-white focus:outline-none"
              >
                {sectors.map((s) => (
                  <option key={s.sectorId} value={s.sectorId}>
                    {s.label} — hasta ${s.maxTxAmountMxn.toLocaleString('es-MX')} por cobro
                  </option>
                ))}
              </select>
              {activeSector && <p className="mt-1.5 text-[11px] text-[#78716C]">{activeSector.description}</p>}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="alias-input" className="mb-1.5 block text-xs font-medium text-[#57534E]">
                  Teléfono o clave del negocio (solo prueba)
                </label>
                <input
                  id="alias-input"
                  value={alias}
                  onChange={(e) => onAliasChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-sm text-[#171614] focus:border-[#0F5132] focus:bg-white focus:outline-none"
                  required
                />
              </div>
              <div>
                <label htmlFor="label-input" className="mb-1.5 block text-xs font-medium text-[#57534E]">
                  Nombre del negocio o sucursal
                </label>
                <input
                  id="label-input"
                  value={aliasLabel}
                  onChange={(e) => onAliasLabelChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-sm text-[#171614] focus:border-[#0F5132] focus:bg-white focus:outline-none"
                  required
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="max-tx-input" className="mb-1.5 block text-xs font-medium text-[#57534E]">
                  Máximo por cada cobro (MXN)
                </label>
                <input
                  id="max-tx-input"
                  type="number"
                  min={1}
                  max={8000}
                  value={maxTx}
                  onChange={(e) => onMaxTxChange(Number(e.target.value))}
                  className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-sm text-[#171614] tabular-nums focus:border-[#0F5132] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="hourly-limit-input" className="mb-1.5 block text-xs font-medium text-[#57534E]">
                  Máximo por hora (MXN)
                </label>
                <input
                  id="hourly-limit-input"
                  type="number"
                  min={1}
                  max={20000}
                  value={hourlyLimit}
                  onChange={(e) => onHourlyLimitChange(Number(e.target.value))}
                  className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-sm text-[#171614] tabular-nums focus:border-[#0F5132] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="passphrase-input" className="mb-1.5 block text-xs font-medium text-[#57534E]">
                  Contraseña para tu llave de respaldo
                </label>
                <input
                  id="passphrase-input"
                  type="password"
                  placeholder="Mínimo 8 caracteres"
                  value={passphrase}
                  onChange={(e) => onPassphraseChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-sm text-[#171614] focus:border-[#0F5132] focus:bg-white focus:outline-none"
                  required
                />
              </div>
              <div>
                <label htmlFor="duress-input" className="mb-1.5 block text-xs font-medium text-[#57534E]">
                  PIN silencioso de emergencia
                </label>
                <input
                  id="duress-input"
                  type="password"
                  value={duressPin}
                  onChange={(e) => onDuressPinChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-sm text-[#171614] tabular-nums focus:border-[#0F5132] focus:bg-white focus:outline-none"
                  required
                />
                <p className="mt-1 text-[11px] text-[#78716C]">
                  Si alguien te obliga a cobrar bajo amenaza, este PIN bloquea el equipo en silencio
                </p>
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-lg border border-stone-900/10 bg-[#FAFAF7] p-3 text-xs leading-relaxed text-[#57534E] cursor-pointer">
              <input
                type="checkbox"
                checked={privacyAccepted}
                onChange={(e) => onPrivacyAcceptedChange(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-stone-400 accent-[#0F5132]"
              />
              <span>
                Acepto el{' '}
                <button
                  type="button"
                  onClick={onOpenPrivacy}
                  className="font-medium text-[#171614] underline decoration-stone-400 underline-offset-2 hover:text-[#0F5132]"
                >
                  Aviso de Privacidad (LFPDPPP)
                </button>{' '}
                y confirmo usar únicamente datos propios o de prueba en esta demostración.
              </span>
            </label>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="submit"
              disabled={loading}
              className="h-11 w-full rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#0B3D26] active:scale-[0.99] transition-[background-color,transform] ease-sellomx disabled:opacity-50"
            >
              {loading
                ? 'Creando llave de respaldo...'
                : session && vault
                ? 'Crear nueva sesión y nueva llave de respaldo'
                : 'Activar protección y crear llave de respaldo'}
            </button>
            <p className="text-center text-[11px] text-[#78716C]">
              Cifrado local en tu navegador · tu contraseña nunca sale de este dispositivo
            </p>
          </div>
        </form>

        {/* Columna derecha: Llave de respaldo y Bloqueo de emergencia */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-[14px] border border-stone-900/10 bg-white p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-medium text-[#171614]">
                  <KeyRound className="h-4 w-4 text-[#0F5132]" strokeWidth={1.5} />
                  <span>Llave de respaldo (.sellokey)</span>
                </h2>
                <p className="mt-1 text-xs text-[#57534E]">
                  Guarda este archivo en tu computadora o imprímelo por si necesitas bloquear un celular robado
                </p>
              </div>
            </div>

            {session && vault ? (
              <div className="rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#57534E]">Folio del negocio</span>
                  <span className="font-mono text-[#171614] tabular-nums">
                    {presentationMode ? `••••••${session.sessionId.slice(-6)}` : session.sessionId}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#57534E]">Estado</span>
                  <span className={`font-medium ${statusInfo.tone === 'ok' ? 'text-[#0F5132]' : 'text-[#B91C1C]'}`}>
                    {statusInfo.label}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#57534E]">Persona de confianza</span>
                  <span className="text-[#171614]">{session.hasGuardian ? 'Registrada' : 'Sin configurar'}</span>
                </div>
                {vaultFileName && (
                  <div className="flex items-center justify-between gap-2 border-t border-stone-900/10 pt-2">
                    <span className="text-[#57534E]">Archivo cargado</span>
                    <span className="truncate font-mono text-[#171614]">{vaultFileName}</span>
                  </div>
                )}
                <details className="border-t border-stone-900/10 pt-2 text-[11px] text-[#78716C]">
                  <summary className="cursor-pointer font-medium text-[#57534E] hover:text-[#171614]">
                    Ver detalles técnicos
                  </summary>
                  <div className="mt-1.5 space-y-1 font-mono">
                    <p>Algoritmo: {vault.alg} · {vault.kdf} ({vault.iterations.toLocaleString('es-MX')} iter.)</p>
                    <p>Alias hash: {session.userAliasHash.slice(0, 22)}...</p>
                  </div>
                </details>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-stone-900/15 bg-[#FAFAF7] p-4 text-xs leading-relaxed text-[#57534E]">
                Activa tu negocio a la izquierda para crear tu llave de respaldo o carga un archivo <span className="font-mono text-[#171614]">.sellokey</span> guardado anteriormente.
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept=".sellokey,.json"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Cargar archivo .sellokey"
            />

            <div className="grid gap-2 sm:grid-cols-3">
              <button
                type="button"
                disabled={!session || !vault}
                onClick={onDownloadVault}
                className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-2.5 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5 text-[#57534E]" strokeWidth={1.5} />
                <span>Descargar</span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
                className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-stone-900/15 bg-white px-2.5 text-xs font-medium text-[#171614] hover:bg-[#FAFAF7] transition-colors ease-sellomx disabled:opacity-40"
              >
                <Upload className="h-3.5 w-3.5 text-[#57534E]" strokeWidth={1.5} />
                <span>Cargar archivo</span>
              </button>

              <button
                type="button"
                disabled={!session || !vault}
                onClick={onPrintOfflineKit}
                className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-stone-900/15 bg-white px-2.5 text-xs font-medium text-[#171614] hover:bg-[#FAFAF7] transition-colors ease-sellomx disabled:opacity-40"
              >
                <Printer className="h-3.5 w-3.5 text-[#57534E]" strokeWidth={1.5} />
                <span>Imprimir hoja</span>
              </button>
            </div>
          </div>

          {/* Bloqueo de emergencia (Kill-Switch) */}
          <div className="rounded-[14px] border border-stone-900/10 border-l-2 border-l-[#B91C1C] bg-white p-6 space-y-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-medium text-[#171614]">
                <ShieldAlert className="h-4 w-4 text-[#B91C1C]" strokeWidth={1.5} />
                <span>Bloqueo de emergencia (Kill-Switch)</span>
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                ¿Robaron un celular o lo extraviaste? Escribe tu contraseña de respaldo para detener de inmediato todos los cobros y equipos conectados.
              </p>
            </div>

            <div className="space-y-3">
              <input
                type="password"
                placeholder="Escribe la contraseña de tu llave de respaldo"
                value={ksPassphrase}
                onChange={(e) => onKsPassphraseChange(e.target.value)}
                disabled={!session || !vault}
                className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-sm text-[#171614] focus:border-[#B91C1C] focus:bg-white focus:outline-none disabled:opacity-50"
              />

              <button
                type="button"
                disabled={loading || !session || !vault || session.status !== 'ACTIVE'}
                onClick={onKillSwitch}
                className="h-10 w-full rounded-lg bg-[#B91C1C] px-4 text-sm font-medium text-white hover:bg-[#991B1B] active:scale-[0.99] transition-[background-color,transform] ease-sellomx disabled:opacity-40"
              >
                {session?.status === 'ACTIVE' || !session
                  ? 'Bloquear celulares y cobros ahora'
                  : `Cuenta bloqueada (${statusInfo.label})`}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Segunda fila Oficina: Conectar celular de reparto + Persona de confianza */}
      {session && vault && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-[14px] border border-stone-900/10 bg-white p-6 space-y-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-medium text-[#171614]">
                <Smartphone className="h-4 w-4 text-[#0F5132]" strokeWidth={1.5} />
                <span>Conectar celular de repartidor o cajero</span>
              </h2>
              <p className="mt-1 text-xs text-[#57534E]">
                Crea un código de acceso temporal para que un empleado cobre sin tener acceso a tu llave maestra
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <input
                value={terminalLabel}
                onChange={(e) => setTerminalLabel(e.target.value)}
                placeholder="Nombre del equipo o ruta"
                className="h-9 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-xs text-[#171614]"
              />
              <input
                type="password"
                value={pairPassphrase}
                onChange={(e) => setPairPassphrase(e.target.value)}
                placeholder="Tu contraseña de respaldo"
                className="h-9 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-xs text-[#171614]"
              />
            </div>

            <button
              type="button"
              disabled={loading || session.status !== 'ACTIVE' || !pairPassphrase}
              onClick={async () => {
                await onPairTerminal(terminalLabel, pairPassphrase);
                setPairPassphrase('');
              }}
              className="h-9 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-4 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx disabled:opacity-40"
            >
              Crear acceso para celular de calle
            </button>

            {pairedTerminal?.pairingPayload && (
              <div className="rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className={`text-xs font-medium ${session.status !== 'ACTIVE' ? 'text-[#B91C1C]' : 'text-[#171614]'}`}>
                    {session.status !== 'ACTIVE'
                      ? `Acceso revocado: ${pairedTerminal.terminalLabel}`
                      : `Acceso listo: ${pairedTerminal.terminalLabel}`}
                  </p>
                  <button
                    type="button"
                    disabled={presentationMode}
                    onClick={() => setRevealPairingCode((v) => !v)}
                    className="inline-flex h-7 items-center gap-1.5 rounded-md border border-stone-900/15 bg-white px-2.5 text-[11px] font-medium text-[#57534E] hover:text-[#171614] disabled:cursor-not-allowed disabled:opacity-75"
                  >
                    {revealPairingCode && !presentationMode ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>Ocultar código</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>{presentationMode ? 'Protegido en modo demo' : 'Mostrar QR de acceso'}</span>
                      </>
                    )}
                  </button>
                </div>

                {presentationMode ? (
                  <p className="text-[11px] leading-relaxed text-[#57534E]">
                    El QR de acceso está oculto por el Modo presentación segura para evitar exponer credenciales en grabaciones. Puedes copiarlo al portapapeles sin mostrarlo en pantalla.
                  </p>
                ) : revealPairingCode ? (
                  <div className="flex justify-center">
                    <div className="rounded-lg border border-stone-900/10 bg-white p-2">
                      <QRCodeSVG value={pairedTerminal.pairingPayload} size={112} />
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#78716C]">
                    Mantén oculto este QR si estás compartiendo pantalla.
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyPairing(pairedTerminal.pairingPayload!)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-900/15 bg-white px-3 text-xs font-medium text-[#171614] hover:bg-[#EFECE5]"
                  >
                    {copiedPairing ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#0F5132]" strokeWidth={1.5} />
                        <span className="text-[#0F5132]">Código copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#57534E]" strokeWidth={1.5} />
                        <span>Copiar código de acceso</span>
                      </>
                    )}
                  </button>
                  <span className="text-[11px] text-[#78716C]">
                    Úsalo en "Celular de reparto o caja".
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-[14px] border border-stone-900/10 bg-white p-6 space-y-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-medium text-[#171614]">
                <ShieldCheck className="h-4 w-4 text-[#0F5132]" strokeWidth={1.5} />
                <span>Persona de confianza (segundo respaldo)</span>
              </h2>
              <p className="mt-1 text-xs text-[#57534E]">
                Crea una segunda llave para un socio o gerente por si algún día pierdes tu archivo principal
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="password"
                value={guardianPassphrase}
                onChange={(e) => setGuardianPassphrase(e.target.value)}
                placeholder="Contraseña persona confianza (8+ car.)"
                className="h-9 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-xs text-[#171614]"
              />
              <input
                type="password"
                value={adminForGuardianPassphrase}
                onChange={(e) => setAdminForGuardianPassphrase(e.target.value)}
                placeholder="Tu contraseña de respaldo actual"
                className="h-9 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-xs text-[#171614]"
              />
            </div>

            <button
              type="button"
              disabled={
                loading ||
                session.status !== 'ACTIVE' ||
                guardianPassphrase.length < 8 ||
                !adminForGuardianPassphrase
              }
              onClick={async () => {
                await onRegisterGuardian(guardianPassphrase, adminForGuardianPassphrase);
                setGuardianPassphrase('');
                setAdminForGuardianPassphrase('');
              }}
              className="h-9 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-4 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx disabled:opacity-40"
            >
              Crear llave para persona de confianza
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
