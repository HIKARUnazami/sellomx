import React from 'react';
import { Building2, Eye, EyeOff, KeyRound, QrCode, ShieldAlert, Smartphone } from 'lucide-react';
import { formatModeLabel, formatSessionStatus } from '../lib/labels';
import { PairedTerminalData, SessionState, UserRole } from '../lib/types';

interface SidebarProps {
  role: UserRole;
  onRoleChange: (role: UserRole) => void;
  tab: 'escudo' | 'comercio';
  onTabChange: (tab: 'escudo' | 'comercio') => void;
  session: SessionState | null;
  pairedTerminal: PairedTerminalData | null;
  hourlyUsedMxn: number;
  mode: string;
  sseConnected: boolean;
  presentationMode: boolean;
  onTogglePresentationMode: () => void;
  onOpenPrivacy: () => void;
}

function SelloMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-[#0F5132]"
    >
      <rect x="2.5" y="2.5" width="19" height="19" rx="5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 12.2L10.7 14.9L16.2 9.2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Sidebar({
  role,
  onRoleChange,
  tab,
  onTabChange,
  session,
  pairedTerminal,
  hourlyUsedMxn,
  mode,
  sseConnected,
  presentationMode,
  onTogglePresentationMode,
  onOpenPrivacy,
}: SidebarProps) {
  const statusInfo = formatSessionStatus(session?.status);
  const dotClass =
    statusInfo.tone === 'ok' ? 'bg-[#0F5132]' : statusInfo.tone === 'err' ? 'bg-[#B91C1C]' : 'bg-[#78716C]';
  const textClass =
    statusInfo.tone === 'ok' ? 'text-[#0F5132]' : statusInfo.tone === 'err' ? 'text-[#B91C1C]' : 'text-[#57534E]';

  const hourlyLimit = session?.hourlyLimitMxn ?? 0;
  const hourlyRatio = hourlyLimit > 0 ? Math.min(100, (hourlyUsedMxn / hourlyLimit) * 100) : 0;
  const modeLabel = formatModeLabel(mode);
  const maskedFolio = session
    ? presentationMode
      ? `••••${session.sessionId.slice(-4)}`
      : `${session.sessionId.slice(0, 10)}...`
    : '';

  return (
    <>
      {/* Cabecera compacta en móvil y tablet (< lg) */}
      <header className="border-b border-stone-900/10 bg-[#F0EDE6] px-4 py-3 lg:hidden no-print">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <SelloMark />
            <div>
              <span className="block text-[16px] font-semibold leading-none tracking-[-0.01em] text-[#171614]">
                SelloMX
              </span>
              <span className="mt-1 block text-xs text-[#57534E]">Integrado con CoDi® vía API de Pey</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={onTogglePresentationMode}
              title="Oculta códigos y folios sensibles durante grabaciones"
              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ease-sellomx ${
                presentationMode
                  ? 'border-[#0F5132]/30 bg-[#ECF5F0] text-[#0F5132]'
                  : 'border-stone-900/15 bg-white text-[#57534E]'
              }`}
            >
              {presentationMode ? <EyeOff className="h-3.5 w-3.5" strokeWidth={1.5} /> : <Eye className="h-3.5 w-3.5" strokeWidth={1.5} />}
              <span>{presentationMode ? 'Demo segura' : 'Mostrar todo'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="text-xs font-medium text-[#57534E] underline decoration-stone-400/60 underline-offset-4 hover:text-[#171614]"
            >
              Privacidad
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-stone-900/10 bg-[#E7E3DA] p-1">
          <button
            type="button"
            onClick={() => onRoleChange('ADMIN_OFFICE')}
            className={`h-8 rounded-md text-xs font-medium transition-colors ease-sellomx ${
              role === 'ADMIN_OFFICE' ? 'bg-white text-[#171614] border border-stone-900/10' : 'text-[#57534E]'
            }`}
          >
            Oficina (Dueño)
          </button>
          <button
            type="button"
            onClick={() => onRoleChange('FIELD_TERMINAL')}
            className={`h-8 rounded-md text-xs font-medium transition-colors ease-sellomx ${
              role === 'FIELD_TERMINAL' ? 'bg-white text-[#171614] border border-stone-900/10' : 'text-[#57534E]'
            }`}
          >
            Celular de reparto o caja
          </button>
        </div>

        <nav aria-label="Navegación principal móvil" className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onTabChange('escudo')}
            className={`flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors ease-sellomx ${
              tab === 'escudo'
                ? 'bg-white text-[#171614] border border-stone-900/10'
                : 'text-[#57534E] hover:bg-[#E7E3DA] hover:text-[#171614]'
            }`}
          >
            <KeyRound className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span>{role === 'ADMIN_OFFICE' ? 'Seguridad y respaldos' : 'Celular conectado'}</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('comercio')}
            className={`flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors ease-sellomx ${
              tab === 'comercio'
                ? 'bg-white text-[#171614] border border-stone-900/10'
                : 'text-[#57534E] hover:bg-[#E7E3DA] hover:text-[#171614]'
            }`}
          >
            <QrCode className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span>Cobros e historial</span>
          </button>
        </nav>
      </header>

      {/* Barra lateral fija en escritorio (lg+) */}
      <aside className="hidden lg:flex lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-stone-900/10 lg:bg-[#F0EDE6] lg:px-4 lg:py-6 no-print">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2">
            <SelloMark />
            <div>
              <span className="block text-[17px] font-semibold leading-none tracking-[-0.01em] text-[#171614]">
                SelloMX
              </span>
              <span className="mt-1 block text-xs text-[#57534E]">Integrado con CoDi® vía API de Pey</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="px-2 text-xs font-medium text-[#78716C]">¿Desde dónde entras?</p>
            <div className="grid grid-cols-1 gap-1 rounded-xl border border-stone-900/10 bg-[#E7E3DA] p-1">
              <button
                type="button"
                onClick={() => onRoleChange('ADMIN_OFFICE')}
                className={`flex h-8 items-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors ease-sellomx ${
                  role === 'ADMIN_OFFICE' ? 'bg-white text-[#171614] border border-stone-900/10' : 'text-[#57534E]'
                }`}
              >
                <Building2 className="h-4 w-4 shrink-0 text-[#0F5132]" strokeWidth={1.5} />
                <span>Oficina (Dueño)</span>
              </button>
              <button
                type="button"
                onClick={() => onRoleChange('FIELD_TERMINAL')}
                className={`flex h-8 items-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors ease-sellomx ${
                  role === 'FIELD_TERMINAL' ? 'bg-white text-[#171614] border border-stone-900/10' : 'text-[#57534E]'
                }`}
              >
                <Smartphone className="h-4 w-4 shrink-0 text-[#57534E]" strokeWidth={1.5} />
                <span>Celular de reparto o caja</span>
              </button>
            </div>
          </div>

          <div>
            <p className="mb-2 px-2 text-xs font-medium text-[#78716C]">Menú</p>
            <nav aria-label="Navegación principal" className="space-y-1">
              <button
                type="button"
                onClick={() => onTabChange('escudo')}
                className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors ease-sellomx ${
                  tab === 'escudo'
                    ? 'bg-white font-medium text-[#171614] border border-stone-900/10'
                    : 'text-[#57534E] hover:bg-[#E7E3DA] hover:text-[#171614]'
                }`}
              >
                <KeyRound
                  className={`h-4 w-4 shrink-0 ${tab === 'escudo' ? 'text-[#0F5132]' : 'text-[#78716C]'}`}
                  strokeWidth={1.5}
                />
                <span>{role === 'ADMIN_OFFICE' ? 'Seguridad y respaldos' : 'Celular conectado'}</span>
              </button>

              <button
                type="button"
                onClick={() => onTabChange('comercio')}
                className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors ease-sellomx ${
                  tab === 'comercio'
                    ? 'bg-white font-medium text-[#171614] border border-stone-900/10'
                    : 'text-[#57534E] hover:bg-[#E7E3DA] hover:text-[#171614]'
                }`}
              >
                <QrCode
                  className={`h-4 w-4 shrink-0 ${tab === 'comercio' ? 'text-[#0F5132]' : 'text-[#78716C]'}`}
                  strokeWidth={1.5}
                />
                <span>Cobros e historial</span>
              </button>
            </nav>
          </div>

          {/* Monitor de cuenta activa */}
          <div className="rounded-xl border border-stone-900/10 bg-[#EFECE5] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#57534E]">Protección</span>
              <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${textClass}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                {statusInfo.label}
              </span>
            </div>

            {session ? (
              <div className="space-y-2.5">
                <div>
                  <p className="truncate text-sm font-medium text-[#171614]">{session.aliasLabel}</p>
                  <p className="mt-0.5 font-mono text-xs text-[#78716C] tabular-nums">Folio: {maskedFolio}</p>
                </div>

                {role === 'FIELD_TERMINAL' && (
                  <p className="text-[11px] text-[#57534E]">
                    {pairedTerminal ? `Equipo: ${pairedTerminal.terminalLabel}` : 'Falta conectar con la oficina'}
                  </p>
                )}

                <div>
                  <div className="flex items-center justify-between text-xs text-[#57534E] tabular-nums">
                    <span>Cobrado última hora</span>
                    <span className="font-mono text-[#171614]">
                      ${hourlyUsedMxn.toFixed(2)} / ${session.hourlyLimitMxn.toFixed(2)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-stone-900/10">
                    <div
                      className={`h-full rounded-full transition-[width] ease-sellomx ${
                        hourlyRatio > 85 ? 'bg-[#B45309]' : 'bg-[#0F5132]'
                      }`}
                      style={{ width: `${hourlyRatio}%` }}
                    />
                  </div>
                </div>

                {role === 'ADMIN_OFFICE' && session.status === 'ACTIVE' && tab !== 'escudo' && (
                  <button
                    type="button"
                    onClick={() => onTabChange('escudo')}
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[#B91C1C]/30 bg-white text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors ease-sellomx"
                  >
                    <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span>Bloqueo de emergencia</span>
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[#78716C]">
                {role === 'ADMIN_OFFICE'
                  ? 'Activa tu negocio en Seguridad y respaldos o carga tu archivo .sellokey.'
                  : 'Pega el código que te compartió la oficina para empezar a cobrar.'}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-3 border-t border-stone-900/10 px-2 pt-4 text-xs text-[#57534E]">
          <button
            type="button"
            onClick={onTogglePresentationMode}
            className={`flex h-8 w-full items-center justify-between rounded-lg border px-2.5 text-xs font-medium transition-colors ease-sellomx ${
              presentationMode
                ? 'border-[#0F5132]/30 bg-[#ECF5F0] text-[#0F5132]'
                : 'border-stone-900/15 bg-white text-[#57534E] hover:text-[#171614]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {presentationMode ? <EyeOff className="h-3.5 w-3.5" strokeWidth={1.5} /> : <Eye className="h-3.5 w-3.5" strokeWidth={1.5} />}
              <span>Modo presentación</span>
            </span>
            <span className="font-mono text-[11px]">{presentationMode ? 'Seguro' : 'Libre'}</span>
          </button>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span>Entorno</span>
              <span className="font-mono text-[#171614]">{modeLabel}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Avisos en vivo</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[#171614]">
                <span className={`h-1.5 w-1.5 rounded-full ${sseConnected ? 'bg-[#0F5132]' : 'bg-[#B45309]'}`} />
                {sseConnected ? 'Conectado' : 'Reconectando'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenPrivacy}
            className="text-left text-xs text-[#57534E] underline decoration-stone-400/60 underline-offset-4 hover:text-[#171614] transition-colors ease-sellomx"
          >
            Aviso de privacidad (LFPDPPP)
          </button>

          <p className="text-[11px] leading-snug text-[#78716C]">
            Proyecto independiente · No es producto oficial de Banxico ni de Pey.
          </p>
        </div>
      </aside>
    </>
  );
}
