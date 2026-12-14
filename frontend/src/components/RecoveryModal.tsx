import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { KeyRound, Printer, ShieldCheck, X } from 'lucide-react';
import { formatFriendlyError } from '../lib/labels';
import { RecoveryChallenge, SessionState } from '../lib/types';

interface RecoveryModalProps {
  open: boolean;
  onClose: () => void;
  session: SessionState | null;
  mode: string;
  onImportGuardianFile: (file: File) => void;
  onStartClabeChallenge: (sessionId: string, ownerAlias: string) => Promise<RecoveryChallenge>;
  onSimulateRecoveryWebhook: (challenge: RecoveryChallenge) => Promise<void>;
  onPrintOfflineKit: () => void;
  loading: boolean;
}

export function RecoveryModal({
  open,
  onClose,
  session,
  mode,
  onImportGuardianFile,
  onStartClabeChallenge,
  onSimulateRecoveryWebhook,
  onPrintOfflineKit,
  loading,
}: RecoveryModalProps) {
  const [sessionIdInput, setSessionIdInput] = useState(session?.sessionId || '');
  const [ownerAlias, setOwnerAlias] = useState('5500000001');
  const [challenge, setChallenge] = useState<RecoveryChallenge | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (session?.sessionId) setSessionIdInput(session.sessionId);
  }, [session?.sessionId]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleChallengeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    try {
      const res = await onStartClabeChallenge(sessionIdInput.trim(), ownerAlias.trim());
      setChallenge(res);
    } catch (err) {
      setLocalError(formatFriendlyError((err as Error).message));
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#171614]/45 p-4 no-print"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-modal-title"
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[16px] border border-stone-900/15 bg-white p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-stone-900/10 pb-3">
          <div>
            <h3 id="recovery-modal-title" className="text-base font-medium text-[#171614]">
              ¿Perdiste tu llave de respaldo?
            </h3>
            <p className="mt-1 text-xs text-[#57534E]">
              Tu dinero sigue seguro en tu banco y tu historial de cobros no se pierde. Elige cómo recuperar el control:
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar recuperación"
            className="rounded-lg p-1 text-[#57534E] hover:bg-[#EFECE5] hover:text-[#171614] transition-colors ease-sellomx"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Opción 1: Persona de confianza */}
        <div className="rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-medium text-[#171614]">
              <ShieldCheck className="h-4 w-4 text-[#0F5132]" strokeWidth={1.5} />
              <span>Opción 1 · Llave de tu persona de confianza</span>
            </p>
            <span className="text-xs font-medium text-[#0F5132]">Bloqueo inmediato</span>
          </div>
          <p className="text-xs leading-relaxed text-[#57534E]">
            Si guardaste una segunda llave con un socio o encargado, carga aquí su archivo <span className="font-mono">.sellokey</span> para bloquear los equipos de inmediato.
          </p>
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-stone-900/15 bg-white px-3 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx">
            <KeyRound className="h-4 w-4 text-[#57534E]" strokeWidth={1.5} />
            <span>Cargar archivo .sellokey de respaldo</span>
            <input
              type="file"
              accept=".sellokey,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  onImportGuardianFile(f);
                  onClose();
                }
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {/* Opción 2: Confirmación con $0.01 MXN desde tu banco */}
        <div className="rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-[#171614]">
              Opción 2 · Confirmación con $0.01 MXN desde tu banco
            </p>
            <span className="text-xs text-[#57534E]">Verificación por Banxico</span>
          </div>
          <p className="text-xs leading-relaxed text-[#57534E]">
            Genera un código de cobro por un centavo ($0.01 MXN) y págalo desde la cuenta bancaria registrada. En cuanto el banco lo confirme, bloquearemos todos los celulares vinculados.
          </p>

          <form onSubmit={handleChallengeSubmit} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#57534E]">Folio de tu negocio</label>
              <input
                value={sessionIdInput}
                onChange={(e) => setSessionIdInput(e.target.value)}
                placeholder="Folio del negocio"
                className="h-9 w-full rounded-lg border border-stone-900/15 bg-white px-3 font-mono text-xs text-[#171614]"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#57534E]">Teléfono o clave con la que te registraste</label>
              <input
                value={ownerAlias}
                onChange={(e) => setOwnerAlias(e.target.value)}
                className="h-9 w-full rounded-lg border border-stone-900/15 bg-white px-3 font-mono text-xs text-[#171614]"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={loading}
                className="h-9 rounded-lg bg-[#0F5132] px-4 text-xs font-medium text-white hover:bg-[#0B3D26] transition-colors ease-sellomx disabled:opacity-40"
              >
                Generar código de $0.01 MXN
              </button>
            </div>
          </form>

          {localError && <p className="text-xs text-[#B91C1C]">{localError}</p>}

          {challenge && (
            <div className="mt-2 rounded-lg border border-stone-900/10 bg-white p-3.5 flex flex-col sm:flex-row gap-4 items-center">
              <div className="rounded-lg border border-stone-900/10 bg-white p-2">
                <QRCodeSVG value={challenge.qrPayload} size={168} level="L" includeMargin />
              </div>
              <div className="space-y-1.5 text-xs flex-1">
                <p className="font-medium text-[#171614]">
                  Concepto de confirmación: <span className="font-mono text-[#0F5132]">{challenge.nonceConcept}</span>
                </p>
                <p className="font-mono text-[#57534E]">Folio CoDi: {challenge.codiQrId} · Monto: $0.01 MXN</p>
                {mode === 'LOCAL_SIMULATION' && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => onSimulateRecoveryWebhook(challenge)}
                    className="mt-1 h-8 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-xs font-medium text-[#171614] hover:bg-[#EFECE5]"
                  >
                    Probar pago de $0.01 MXN y bloquear
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Opción 3: Hoja impresa de emergencia */}
        <div className="rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[#171614]">Opción 3 · Hoja impresa de emergencia</p>
            <p className="mt-0.5 text-xs text-[#57534E]">
              Imprime tu código de respaldo en papel para guardarlo en un lugar seguro en tu negocio o casa.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onPrintOfflineKit();
            }}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-stone-900/15 bg-white px-3 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx"
          >
            <Printer className="h-4 w-4 text-[#57534E]" strokeWidth={1.5} />
            <span>Imprimir hoja de respaldo</span>
          </button>
        </div>
      </div>
    </div>
  );
}
