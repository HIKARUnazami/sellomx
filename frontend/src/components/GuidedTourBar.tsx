import React from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Circle } from 'lucide-react';
import { PairedTerminalData, SessionState } from '../lib/types';

interface GuidedTourBarProps {
  session: SessionState | null;
  hasVault: boolean;
  pairedTerminal: PairedTerminalData | null;
  hasSettled: boolean;
  hasDuplicate: boolean;
  onGoEscudo: () => void;
  onGoComercio: () => void;
  onSwitchToTerminal: () => void;
}

export function GuidedTourBar({
  session,
  hasVault,
  pairedTerminal,
  hasSettled,
  hasDuplicate,
  onGoEscudo,
  onGoComercio,
  onSwitchToTerminal,
}: GuidedTourBarProps) {
  const [collapsed, setCollapsed] = React.useState(false);

  const steps = [
    {
      id: 1,
      title: 'Activa tu negocio y llave de respaldo',
      hint: 'Elige un giro y guarda tu llave de respaldo',
      done: Boolean(session && hasVault),
      actionLabel: 'Ir a Gerente',
      onAction: onGoEscudo,
    },
    {
      id: 2,
      title: 'Conecta un celular de reparto o caja',
      hint: pairedTerminal ? 'Listo: prueba cobrar desde el perfil de calle' : 'Genera un código de acceso sin compartir la llave maestra',
      done: Boolean(pairedTerminal),
      actionLabel: pairedTerminal ? 'Probar como celular de calle' : 'Crear acceso',
      onAction: pairedTerminal ? onSwitchToTerminal : onGoEscudo,
    },
    {
      id: 3,
      title: 'Crea y confirma un cobro CoDi ($0.01 MXN)',
      hint: 'Emite un QR o aviso al celular y espera la confirmación del banco',
      done: hasSettled,
      actionLabel: 'Ir a Caja Rápida',
      onAction: onGoComercio,
    },
    {
      id: 4,
      title: 'Comprueba pagos repetidos y CEP',
      hint: 'Un segundo pago en el mismo QR se detiene y guarda la clave Banxico',
      done: hasDuplicate,
      actionLabel: 'Probar en Caja Rápida',
      onAction: onGoComercio,
    },
    {
      id: 5,
      title: 'Prueba el bloqueo de emergencia',
      hint: 'Detén celulares y cobros al instante con tu contraseña de respaldo',
      done: Boolean(session && session.status !== 'ACTIVE'),
      actionLabel: 'Ir a Bloqueo',
      onAction: onGoEscudo,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const activeIndex = steps.findIndex((s) => !s.done);
  const progressPct = (completedCount / steps.length) * 100;

  return (
    <section
      aria-label="Recorrido guiado de prueba"
      className="rounded-[14px] border border-stone-900/10 bg-white px-5 py-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-[#171614]">Recorrido interactivo de prueba</span>
          <span className="rounded-md border border-stone-900/10 bg-[#FAFAF7] px-2 py-0.5 font-mono text-xs text-[#0F5132] tabular-nums">
            {completedCount} de {steps.length} completados
          </span>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-900/10 bg-[#FAFAF7] px-2.5 text-xs font-medium text-[#57534E] hover:text-[#171614] transition-colors ease-sellomx"
        >
          <span>{collapsed ? 'Ver recorrido' : 'Ocultar recorrido'}</span>
          {collapsed ? (
            <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.5} />
          )}
        </button>
      </div>

      <div className="h-[3px] w-full overflow-hidden rounded-full bg-stone-900/10">
        <div
          className="h-full rounded-full bg-[#0F5132] transition-[width] ease-sellomx"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {!collapsed && (
        <div className="grid gap-2.5 pt-1 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((step, idx) => {
            const isCurrent = idx === activeIndex;
            return (
              <div
                key={step.id}
                className={`flex flex-col justify-between rounded-xl border p-3 text-xs transition-colors ease-sellomx ${
                  step.done
                    ? 'border-[#0F5132]/25 bg-[#ECF5F0]/60'
                    : isCurrent
                    ? 'border-[#0F5132]/40 bg-white'
                    : 'border-stone-900/10 bg-[#FAFAF7]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[#78716C] tabular-nums">Paso {step.id}</span>
                    {step.done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0F5132]" strokeWidth={1.6} />
                    ) : (
                      <Circle
                        className={`h-4 w-4 shrink-0 ${isCurrent ? 'text-[#0F5132]' : 'text-[#78716C]'}`}
                        strokeWidth={1.5}
                      />
                    )}
                  </div>
                  <p className="font-medium leading-snug text-[#171614]">{step.title}</p>
                  <p className="text-[11px] leading-relaxed text-[#57534E]">{step.hint}</p>
                </div>

                {!step.done && (
                  <button
                    type="button"
                    onClick={step.onAction}
                    className={`mt-3 h-7 w-full rounded-md text-[11px] font-medium transition-colors ease-sellomx ${
                      isCurrent
                        ? 'bg-[#0F5132] text-white hover:bg-[#0B3D26]'
                        : 'border border-stone-900/10 bg-white text-[#57534E] hover:text-[#171614]'
                    }`}
                  >
                    {step.actionLabel}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
