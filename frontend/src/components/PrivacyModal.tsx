import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface PrivacyModalProps {
  open: boolean;
  onClose: () => void;
}

export function PrivacyModal({ open, onClose }: PrivacyModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#171614]/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
    >
      <div
        className="w-full max-w-lg rounded-[16px] border border-stone-900/15 bg-white p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-stone-900/10 pb-3">
          <h3 id="privacy-modal-title" className="text-base font-medium text-[#171614]">
            Aviso de Privacidad Simplificado (LFPDPPP)
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar aviso"
            className="rounded-lg p-1 text-[#57534E] hover:bg-[#EFECE5] hover:text-[#171614] transition-colors ease-sellomx"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-[#57534E]">
          SelloMX trata los datos de identificación (teléfono o alias) únicamente para generar Mensajes de Cobro CoDi a
          través de la API de Pey (Koshi, S.A. de C.V. actúa como encargado tecnológico y no custodia fondos). Tu Llave
          Fría se cifra 100% en tu navegador y nunca se transmite en claro. En esta bitácora solo se almacenan hashes
          SHA-256 con sal y claves de rastreo SPEI para auditoría. No ingreses datos personales reales de terceros en
          esta demo pública.
        </p>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg bg-[#0F5132] px-4 text-xs font-medium text-white hover:bg-[#0B3D26] transition-colors ease-sellomx"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}
