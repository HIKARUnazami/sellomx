import React, { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Maximize2,
  Plus,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Split,
  Trash2,
  Volume2,
  VolumeX,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  applyDeferredPaymentCents,
  buildCodiGroupedChainCents,
  buildCompactConcept,
  buildGroupedExhibitionConcept,
  calculateTipAndTotalCents,
  centsToMxn,
  generateCodiGroupId,
  mxnToCents,
  parseCodiGroupTag,
  splitAmountEquallyCents,
} from '../lib/splitMath';
import { formatIntentStatus, formatSessionStatus } from '../lib/labels';
import {
  BusinessProfile,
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
  businessProfile: BusinessProfile;
  soundEnabled: boolean;
  onToggleSound: () => void;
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
  onCreateDirectIntents: (
    items: Array<{ channel: 'QR' | 'PUSH'; amountMxn: number; concept: string; phoneNumber?: string }>
  ) => Promise<IntentItem[]>;
  activeIntent: IntentItem | null;
  onSelectActiveIntent: (intent: IntentItem | null) => void;
  recentIntents: IntentItem[];
  onRefreshIntents: () => void;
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

type CashMode = 'EXPRESS' | 'SPLIT' | 'TOPUP';

const EXPRESS_AMOUNTS = ['0.01', '100', '250', '500', '1000'];
const TOPUP_AMOUNTS = ['100', '250', '500', '1000'];
const EXPRESS_TIP_PRESETS = [0, 10, 15];
const TIP_OPTIONS = [0, 10, 15, 20];
const EQUAL_SPLIT_OPTIONS = [2, 3, 4, 5, 6];
const CODI_MAX_TX_CENTS = 800000;
const CODI_MAX_GROUPED_CENTS = 4000000;

function formatCountdown(secondsLeft: number): string {
  const clamped = Math.max(0, secondsLeft);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatCdmxTime(unixSec: number): string {
  try {
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(unixSec * 1000));
  } catch {
    return '--:--:--';
  }
}

function abbreviateCep(cep?: string | null): string {
  if (!cep) return 'CEP registrado';
  if (cep.length <= 16) return cep;
  return `${cep.slice(0, 8)}…${cep.slice(-8)}`;
}

export function ComercioView({
  role,
  mode,
  businessProfile,
  soundEnabled,
  onToggleSound,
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
  onCreateDirectIntents,
  activeIntent,
  onSelectActiveIntent,
  recentIntents,
  onRefreshIntents,
  onSimulateWebhook,
  blocks,
  onRefreshLedger,
  onDownloadShiftCutCsv,
  loading,
  onGoEscudo,
}: ComercioViewProps) {
  const [cashMode, setCashMode] = useState<CashMode>('EXPRESS');
  const [pairingInput, setPairingInput] = useState('');
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [modalIntent, setModalIntent] = useState<IntentItem | null>(null);

  // Express tip state (only active when businessProfile === 'RESTAURANT')
  const [expressTipPct, setExpressTipPct] = useState<number>(0);
  const [expressTipMode, setExpressTipMode] = useState<'PRESET' | 'CUSTOM'>('PRESET');
  const [expressCustomTip, setExpressCustomTip] = useState<string>('18');

  // Split-bill state
  const [splitMesa, setSplitMesa] = useState('Mesa 12');
  const [splitTotalInput, setSplitTotalInput] = useState('600.00');
  const [splitTipPct, setSplitTipPct] = useState<number>(10);
  const [splitType, setSplitType] = useState<'EQUAL' | 'DEFERRED'>('EQUAL');
  const [splitParts, setSplitParts] = useState<number>(3);
  const [deferredAllocatedCents, setDeferredAllocatedCents] = useState<number>(0);
  const [deferredPayerIndex, setDeferredPayerIndex] = useState<number>(1);
  const [deferredConsumptionInput, setDeferredConsumptionInput] = useState<string>('1400.00');
  const [deferredTipPct, setDeferredTipPct] = useState<number>(15);
  const [deferredTipMode, setDeferredTipMode] = useState<'PRESET' | 'CUSTOM'>('PRESET');
  const [deferredCustomTip, setDeferredCustomTip] = useState<string>('18');
  const [pendingExpressGroupId, setPendingExpressGroupId] = useState<string>(() => generateCodiGroupId());
  const [pendingSplitGroupId, setPendingSplitGroupId] = useState<string>(() => generateCodiGroupId());

  // Top-up / on-demand reload state
  const [topupAmount, setTopupAmount] = useState('250');
  const [topupCustomAmount, setTopupCustomAmount] = useState('');
  const [topupFolio, setTopupFolio] = useState('CTA-204');

  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Reset tip when switching away from restaurant mode
  const parsedCustomTip = Number(expressCustomTip);
  const activeExpressTip =
    expressTipMode === 'CUSTOM'
      ? Number.isFinite(parsedCustomTip)
        ? Math.min(100, Math.max(0, parsedCustomTip))
        : 0
      : expressTipPct;
  const effectiveExpressTip = businessProfile === 'RESTAURANT' ? activeExpressTip : 0;
  const effectiveSplitTip = businessProfile === 'RESTAURANT' ? splitTipPct : 0;
  const parsedDeferredCustomTip = Number(deferredCustomTip);
  const activeDeferredTip =
    deferredTipMode === 'CUSTOM'
      ? Number.isFinite(parsedDeferredCustomTip)
        ? Math.min(100, Math.max(0, parsedDeferredCustomTip))
        : 0
      : deferredTipPct;
  const effectiveDeferredTip = businessProfile === 'RESTAURANT' ? activeDeferredTip : 0;

  const expressCalc = useMemo(() => {
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      return { subtotalCents: 0, tipCents: 0, totalCents: 0, totalMxn: 0 };
    }
    try {
      return calculateTipAndTotalCents(num, effectiveExpressTip);
    } catch {
      return { subtotalCents: 0, tipCents: 0, totalCents: 0, totalMxn: 0 };
    }
  }, [amount, effectiveExpressTip]);

  const expressGroupChain = useMemo(() => {
    if (expressCalc.totalCents <= 0 || expressCalc.totalCents > CODI_MAX_GROUPED_CENTS) return null;
    try {
      return buildCodiGroupedChainCents(expressCalc.totalCents, CODI_MAX_TX_CENTS, 5);
    } catch {
      return null;
    }
  }, [expressCalc.totalCents]);

  const splitCalc = useMemo(() => {
    const num = Number(splitTotalInput);
    if (!Number.isFinite(num) || num <= 0) {
      return {
        subtotalCents: 0,
        tipCents: 0,
        totalCents: 0,
        totalMxn: 0,
        equalPartsCents: [] as number[],
        deferredRemainingCents: 0,
      };
    }
    try {
      const tableBaseCents = mxnToCents(num);
      const base =
        splitType === 'EQUAL'
          ? calculateTipAndTotalCents(num, effectiveSplitTip)
          : {
              subtotalCents: tableBaseCents,
              tipCents: 0,
              totalCents: tableBaseCents,
              totalMxn: centsToMxn(tableBaseCents),
            };
      const equalPartsCents =
        splitType === 'EQUAL' && base.totalCents > 0
          ? splitAmountEquallyCents(base.totalCents, splitParts)
          : [];
      const safeAllocated = Math.min(deferredAllocatedCents, tableBaseCents);
      return {
        ...base,
        equalPartsCents,
        deferredRemainingCents: Math.max(0, tableBaseCents - safeAllocated),
      };
    } catch {
      return {
        subtotalCents: 0,
        tipCents: 0,
        totalCents: 0,
        totalMxn: 0,
        equalPartsCents: [],
        deferredRemainingCents: 0,
      };
    }
  }, [splitTotalInput, effectiveSplitTip, splitParts, splitType, deferredAllocatedCents]);

  const deferredPreview = useMemo(() => {
    if (splitType !== 'DEFERRED' || splitCalc.subtotalCents <= 0) {
      return { result: null, error: null as string | null, groupChain: null };
    }
    const num = Number(deferredConsumptionInput);
    if (!Number.isFinite(num) || num <= 0) {
      return { result: null, error: null as string | null, groupChain: null };
    }
    try {
      const payerCents = mxnToCents(num);
      const safeAllocated = Math.min(deferredAllocatedCents, splitCalc.subtotalCents);
      const res = applyDeferredPaymentCents(
        splitCalc.subtotalCents,
        safeAllocated,
        payerCents,
        effectiveDeferredTip
      );
      const groupChain =
        res.payerTotalCents > 0 && res.payerTotalCents <= CODI_MAX_GROUPED_CENTS
          ? buildCodiGroupedChainCents(res.payerTotalCents, CODI_MAX_TX_CENTS, 5)
          : null;
      return { result: res, error: null as string | null, groupChain };
    } catch (err) {
      return {
        result: null,
        error:
          err instanceof Error && err.message === 'PAYER_EXCEEDS_REMAINING_TABLE_CENTS'
            ? 'Supera el saldo restante de la mesa.'
            : 'Monto inválido.',
        groupChain: null,
      };
    }
  }, [splitType, splitCalc.subtotalCents, deferredConsumptionInput, deferredAllocatedCents, effectiveDeferredTip]);

  const equalGroupChain = useMemo(() => {
    if (splitType !== 'EQUAL' || splitCalc.equalPartsCents.length === 0) return null;
    const expanded: number[] = [];
    for (const partCents of splitCalc.equalPartsCents) {
      if (partCents <= CODI_MAX_TX_CENTS) {
        expanded.push(partCents);
      } else {
        try {
          const ch = buildCodiGroupedChainCents(partCents, CODI_MAX_TX_CENTS, 5);
          expanded.push(...ch.chunksCents);
        } catch {
          return null;
        }
      }
    }
    return {
      chunksCents: expanded,
      requiresGrouping: splitCalc.equalPartsCents.some((c) => c > CODI_MAX_TX_CENTS),
    };
  }, [splitType, splitCalc.equalPartsCents]);

  const settledTotalMxn = useMemo(
    () =>
      blocks
        .filter((b) => b.event_status === 'SETTLED')
        .reduce((acc, b) => acc + b.amount_mxn, 0),
    [blocks]
  );

  // Map settled & duplicate blocks to intents by codiQrId so every card on Tablero Vivo shows live CEP & release status
  const blockByQrId = useMemo(() => {
    const map = new Map<string, LedgerBlock>();
    for (const blk of blocks) {
      const existing = map.get(blk.codi_qr_id);
      // Prefer DUPLICATE_FLAGGED alert if present alongside SETTLED, or keep latest SETTLED
      if (!existing || blk.event_status === 'DUPLICATE_FLAGGED') {
        map.set(blk.codi_qr_id, blk);
      }
    }
    return map;
  }, [blocks]);

  // Unified list of live operations (active intents + any historical settled blocks not in recentIntents)
  const boardEntries = useMemo(() => {
    const seenQrIds = new Set<string>();
    const items: Array<{
      id: string;
      codiQrId: string;
      concept: string;
      amountMxn: number;
      channel: string;
      status: string;
      expiresAt?: number;
      createdAt: number;
      cep?: string | null;
      intentRef?: IntentItem;
    }> = [];

    for (const intent of recentIntents) {
      seenQrIds.add(intent.codiQrId);
      const blk = blockByQrId.get(intent.codiQrId);
      items.push({
        id: intent.intentId,
        codiQrId: intent.codiQrId,
        concept: intent.concept,
        amountMxn: intent.amountMxn,
        channel: intent.channel,
        status: blk?.event_status === 'DUPLICATE_FLAGGED' ? 'DUPLICATE_FLAGGED' : intent.status,
        expiresAt: intent.expiresAt,
        createdAt: intent.createdAt ?? Math.floor(Date.now() / 1000),
        cep: blk?.tracking_key_spei ?? null,
        intentRef: intent,
      });
    }

    for (const blk of blocks) {
      if (seenQrIds.has(blk.codi_qr_id)) continue;
      items.push({
        id: `blk-${blk.block_index}-${blk.codi_qr_id}`,
        codiQrId: blk.codi_qr_id,
        concept: 'Cobro CoDi confirmado',
        amountMxn: blk.amount_mxn,
        channel: 'QR',
        status: blk.event_status,
        createdAt: blk.created_at,
        cep: blk.tracking_key_spei,
      });
    }

    return items.slice(0, 24);
  }, [recentIntents, blocks, blockByQrId]);

  // Shared group tracking for accounts split across > $8,000 MXN CoDi exhibitions (`[GRP-XXXX]`)
  const groupSummaries = useMemo(() => {
    const map = new Map<
      string,
      { groupId: string; totalCount: number; settledCount: number; totalCents: number; paidCents: number }
    >();
    for (const entry of boardEntries) {
      const tag = parseCodiGroupTag(entry.concept);
      if (!tag) continue;
      const amtCents = mxnToCents(entry.amountMxn);
      const cur = map.get(tag.groupId) || {
        groupId: tag.groupId,
        totalCount: tag.totalParts ?? 0,
        settledCount: 0,
        totalCents: 0,
        paidCents: 0,
      };
      cur.totalCents += amtCents;
      cur.totalCount = Math.max(cur.totalCount, tag.totalParts ?? 0);
      if (entry.status === 'SETTLED') {
        cur.settledCount += 1;
        cur.paidCents += amtCents;
      }
      map.set(tag.groupId, cur);
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      totalCount: Math.max(g.totalCount, 1),
      isComplete: g.settledCount >= Math.max(g.totalCount, 1),
    }));
  }, [boardEntries]);

  const canOperate =
    (role === 'ADMIN_OFFICE' && session?.status === 'ACTIVE') ||
    (role === 'FIELD_TERMINAL' && Boolean(pairedTerminal) && (!session || session.status === 'ACTIVE'));

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  async function submitExpress(e: React.FormEvent) {
    e.preventDefault();
    if (expressCalc.totalMxn <= 0) return;
    const tipSuffix = effectiveExpressTip > 0 ? ` (+${effectiveExpressTip}%)` : '';
    const baseLabel = concept || 'Cobro rápido';

    if (expressGroupChain?.requiresGrouping) {
      const gid = pendingExpressGroupId;
      const orders = expressGroupChain.chunksCents.map((cents, idx) => ({
        channel,
        amountMxn: centsToMxn(cents),
        concept: buildGroupedExhibitionConcept(gid, baseLabel, idx + 1, expressGroupChain.totalChunks),
        phoneNumber: channel === 'PUSH' ? phonePush : undefined,
      }));
      await onCreateDirectIntents(orders);
      setPendingExpressGroupId(generateCodiGroupId());
      return;
    }

    const finalConcept = buildCompactConcept(`${baseLabel}${tipSuffix}`);
    await onCreateDirectIntents([
      {
        channel,
        amountMxn: expressCalc.totalMxn,
        concept: finalConcept,
        phoneNumber: channel === 'PUSH' ? phonePush : undefined,
      },
    ]);
  }

  async function submitSplit(e: React.FormEvent) {
    e.preventDefault();

    if (splitType === 'EQUAL') {
      if (splitCalc.totalCents <= 0) return;
      const tipLabel = effectiveSplitTip > 0 ? ` +${effectiveSplitTip}%` : '';

      if (equalGroupChain?.requiresGrouping) {
        const gid = pendingSplitGroupId;
        const orders = equalGroupChain.chunksCents.map((cents, idx) => ({
          channel: 'QR' as const,
          amountMxn: centsToMxn(cents),
          concept: buildGroupedExhibitionConcept(gid, splitMesa, idx + 1, equalGroupChain.chunksCents.length),
        }));
        await onCreateDirectIntents(orders);
        setPendingSplitGroupId(generateCodiGroupId());
        return;
      }

      const orders = splitCalc.equalPartsCents.map((cents, idx) => ({
        channel: 'QR' as const,
        amountMxn: centsToMxn(cents),
        concept: buildCompactConcept(`${splitMesa} · ${idx + 1}/${splitParts}${tipLabel}`),
      }));
      await onCreateDirectIntents(orders);
      return;
    }

    if (!deferredPreview.result) return;
    const res = deferredPreview.result;
    const tipLabel = effectiveDeferredTip > 0 ? ` +${effectiveDeferredTip}%` : '';
    const baseLabel = `${splitMesa} · P${deferredPayerIndex}${tipLabel}`;

    if (deferredPreview.groupChain?.requiresGrouping) {
      const gid = pendingSplitGroupId;
      const orders = deferredPreview.groupChain.chunksCents.map((cents, idx) => ({
        channel: 'QR' as const,
        amountMxn: centsToMxn(cents),
        concept: buildGroupedExhibitionConcept(gid, baseLabel, idx + 1, deferredPreview.groupChain!.totalChunks),
      }));
      await onCreateDirectIntents(orders);
      setPendingSplitGroupId(generateCodiGroupId());
    } else {
      await onCreateDirectIntents([
        {
          channel: 'QR' as const,
          amountMxn: centsToMxn(res.payerTotalCents),
          concept: buildCompactConcept(baseLabel),
        },
      ]);
    }

    setDeferredAllocatedCents((prev) => Math.min(splitCalc.subtotalCents, prev + res.payerConsumptionCents));
    setDeferredPayerIndex((prev) => prev + 1);
    setDeferredConsumptionInput('');
  }

  async function submitTopup(e: React.FormEvent) {
    e.preventDefault();
    const chosen = topupAmount === 'OTHER' ? Number(topupCustomAmount) : Number(topupAmount);
    if (!Number.isFinite(chosen) || chosen <= 0) return;
    await onCreateDirectIntents([
      {
        channel: 'QR',
        amountMxn: Number(chosen.toFixed(2)),
        concept: buildCompactConcept(topupFolio, 'Abono CoDi'),
      },
    ]);
  }

  // Pairing gate for street / counter mobile role
  if (role === 'FIELD_TERMINAL' && !pairedTerminal) {
    return (
      <div className="rounded-[14px] border border-stone-900/10 bg-white p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-base font-medium text-[#171614]">Conecta este celular para empezar a cobrar</h1>
            <p className="mt-1 text-sm text-[#57534E]">
              Pide el código de acceso en la computadora de Oficina (Gerente y Seguridad) y pégalo aquí.
            </p>
          </div>
          <Smartphone className="h-5 w-5 text-[#0F5132]" strokeWidth={1.5} />
        </div>

        <textarea
          value={pairingInput}
          onChange={(e) => setPairingInput(e.target.value)}
          rows={3}
          placeholder="Pega aquí el código de acceso de Oficina…"
          className="w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] p-3 font-mono text-xs text-[#171614] focus:border-[#0F5132] focus:outline-none"
        />

        <button
          type="button"
          onClick={() => onBindPairingPayload(pairingInput)}
          className="inline-flex h-10 items-center justify-center rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#0B3B24] transition-colors ease-sellomx"
        >
          Conectar celular
        </button>
      </div>
    );
  }

  const modalCountdown = modalIntent?.expiresAt ? Math.max(0, modalIntent.expiresAt - nowSec) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#0F5132]">
            {businessProfile === 'RESTAURANT' ? 'Modo Restaurante · Mesa y propinas' : 'Modo Mostrador · Cobro directo'}
          </p>
          <h1 className="mt-0.5 text-[24px] font-semibold tracking-[-0.02em] text-[#171614]">
            Caja Rápida
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Emite cobros en un toque, divide cuentas entre comensales y confirma liberaciones en vivo con CEP de Banxico.
          </p>
        </div>

        {!session && role === 'ADMIN_OFFICE' && (
          <button
            type="button"
            onClick={onGoEscudo}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#0F5132] px-4 text-xs font-medium text-white hover:bg-[#0B3B24] transition-colors ease-sellomx"
          >
            <span>Activar caja en Gerente y Seguridad</span>
          </button>
        )}
      </div>

      {session && session.status !== 'ACTIVE' && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#B91C1C]/25 bg-[#FEF2F2] px-5 py-4"
        >
          <div className="flex items-start gap-2.5 text-sm text-[#B91C1C]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
            <div>
              <span className="font-medium">Caja detenida ({formatSessionStatus(session.status).label}).</span>{' '}
              Los nuevos cobros están bloqueados hasta que el gerente reactive la cuenta.
            </div>
          </div>
          {role === 'ADMIN_OFFICE' && (
            <button
              type="button"
              onClick={onGoEscudo}
              className="rounded-lg bg-[#B91C1C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#991B1B]"
            >
              Ir a Gerente y Seguridad
            </button>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Columna izquierda: 3 submodos de Caja Rápida */}
        <section className="lg:col-span-5 rounded-[14px] border border-stone-900/10 bg-white p-5 sm:p-6 space-y-5">
          {/* Selector de 3 submodos */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-900/10 bg-[#F0EDE6] p-1">
            <button
              type="button"
              onClick={() => setCashMode('EXPRESS')}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors ease-sellomx ${
                cashMode === 'EXPRESS'
                  ? 'bg-white text-[#171614] border border-stone-900/10 shadow-xs'
                  : 'text-[#57534E] hover:text-[#171614]'
              }`}
            >
              <Zap className="h-3.5 w-3.5 shrink-0 text-[#0F5132]" strokeWidth={1.75} />
              <span>Cobro Express</span>
            </button>
            <button
              type="button"
              onClick={() => setCashMode('SPLIT')}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors ease-sellomx ${
                cashMode === 'SPLIT'
                  ? 'bg-white text-[#171614] border border-stone-900/10 shadow-xs'
                  : 'text-[#57534E] hover:text-[#171614]'
              }`}
            >
              <Split className="h-3.5 w-3.5 shrink-0 text-[#0F5132]" strokeWidth={1.75} />
              <span>Dividir Cuenta</span>
            </button>
            <button
              type="button"
              onClick={() => setCashMode('TOPUP')}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors ease-sellomx ${
                cashMode === 'TOPUP'
                  ? 'bg-white text-[#171614] border border-stone-900/10 shadow-xs'
                  : 'text-[#57534E] hover:text-[#171614]'
              }`}
            >
              <Wallet className="h-3.5 w-3.5 shrink-0 text-[#0F5132]" strokeWidth={1.75} />
              <span>Abono / Recarga</span>
            </button>
          </div>

          {/* Submodo 1: Cobro Express */}
          {cashMode === 'EXPRESS' && (
            <form onSubmit={submitExpress} className="space-y-4">
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-1">
                <button
                  type="button"
                  onClick={() => onChannelChange('QR')}
                  className={`h-8 rounded-lg text-xs font-medium transition-colors ease-sellomx ${
                    channel === 'QR'
                      ? 'bg-[#0F5132] text-white'
                      : 'text-[#57534E] hover:text-[#171614]'
                  }`}
                >
                  QR en pantalla
                </button>
                <button
                  type="button"
                  onClick={() => onChannelChange('PUSH')}
                  className={`h-8 rounded-lg text-xs font-medium transition-colors ease-sellomx ${
                    channel === 'PUSH'
                      ? 'bg-[#0F5132] text-white'
                      : 'text-[#57534E] hover:text-[#171614]'
                  }`}
                >
                  Aviso al celular (Push)
                </button>
              </div>

              <div>
                <label htmlFor="express-amount" className="block text-xs font-medium text-[#57534E] mb-1.5">
                  Importe base (MXN)
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-lg text-[#78716C]">
                    $
                  </span>
                  <input
                    id="express-amount"
                    type="number"
                    step="0.01"
                    min={0.01}
                    max={40000}
                    value={amount}
                    onChange={(e) => onAmountChange(e.target.value)}
                    className="h-12 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] pl-8 pr-14 font-mono text-2xl font-semibold text-[#171614] tabular-nums focus:border-[#0F5132] focus:outline-none"
                    required
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#78716C]">
                    MXN
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {EXPRESS_AMOUNTS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onAmountChange(val)}
                      className={`rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ease-sellomx ${
                        amount === val
                          ? 'border-[#0F5132] bg-[#ECF5F0] text-[#0F5132] font-medium'
                          : 'border-stone-900/10 bg-[#FAFAF7] text-[#57534E] hover:bg-[#EFECE5]'
                      }`}
                    >
                      ${val === '1000' ? '1,000' : val}
                    </button>
                  ))}
                </div>
              </div>

              {businessProfile === 'RESTAURANT' && (
                <div className="space-y-2">
                  <span className="block text-xs font-medium text-[#57534E]">
                    Propina sugerida (calculada en centavos exactos)
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {EXPRESS_TIP_PRESETS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          setExpressTipMode('PRESET');
                          setExpressTipPct(pct);
                        }}
                        className={`h-8 rounded-lg border font-mono text-xs tabular-nums transition-colors ease-sellomx ${
                          expressTipMode === 'PRESET' && expressTipPct === pct
                            ? 'border-[#0F5132] bg-[#ECF5F0] font-semibold text-[#0F5132]'
                            : 'border-stone-900/10 bg-[#FAFAF7] text-[#57534E] hover:bg-[#EFECE5]'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setExpressTipMode('CUSTOM')}
                      className={`h-8 rounded-lg border text-xs font-medium transition-colors ease-sellomx ${
                        expressTipMode === 'CUSTOM'
                          ? 'border-[#0F5132] bg-[#ECF5F0] font-semibold text-[#0F5132]'
                          : 'border-stone-900/10 bg-[#FAFAF7] text-[#57534E] hover:bg-[#EFECE5]'
                      }`}
                    >
                      Otra
                    </button>
                  </div>
                  {expressTipMode === 'CUSTOM' && (
                    <div className="flex items-center gap-2">
                      <label htmlFor="express-custom-tip" className="text-xs text-[#57534E]">
                        Propina (%):
                      </label>
                      <input
                        id="express-custom-tip"
                        type="number"
                        min={0}
                        max={100}
                        step="1"
                        value={expressCustomTip}
                        onChange={(e) => setExpressCustomTip(e.target.value)}
                        className="h-8 w-24 rounded-md border border-stone-900/15 bg-[#FAFAF7] px-2.5 font-mono text-xs text-[#171614] tabular-nums focus:border-[#0F5132] focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              )}

              {expressCalc.subtotalCents > 0 && (
                <div className="rounded-lg border border-[#0F5132]/20 bg-[#ECF5F0]/70 px-3 py-2 font-mono text-xs text-[#0F5132] tabular-nums">
                  {businessProfile === 'RESTAURANT'
                    ? `Consumo: $${centsToMxn(expressCalc.subtotalCents).toFixed(2)} + Propina: $${centsToMxn(
                        expressCalc.tipCents
                      ).toFixed(2)} = Total: $${expressCalc.totalMxn.toFixed(2)} MXN · 0% comisión`
                    : `Total a cobrar: $${expressCalc.totalMxn.toFixed(2)} MXN · 0% comisión`}
                </div>
              )}

              {expressGroupChain?.requiresGrouping && (
                <div className="rounded-xl border border-[#0F5132]/25 bg-[#ECF5F0] p-3 space-y-2 text-xs text-[#0F5132]">
                  <p className="leading-relaxed">
                    Este cobro supera el límite por operación CoDi (<strong className="font-mono">$8,000 MXN</strong>).
                    SelloMX lo agrupa automáticamente en{' '}
                    <strong>{expressGroupChain.totalChunks} exhibiciones enlazadas</strong> bajo un mismo folio
                    contable (<strong className="font-mono">{pendingExpressGroupId}</strong>) para cuadrar tu Corte CEP / CFDI 4.0.
                  </p>
                  <div className="rounded-lg border border-[#0F5132]/15 bg-white/85 px-2.5 py-2 space-y-1 font-mono tabular-nums">
                    {expressGroupChain.chunksCents.map((cents, idx) => (
                      <div key={idx} className="flex items-center justify-between text-[11px] text-[#171614]">
                        <span>
                          Exhibición {idx + 1}/{expressGroupChain.totalChunks}
                        </span>
                        <span className="font-semibold text-[#0F5132]">${centsToMxn(cents).toFixed(2)} MXN</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="express-concept" className="block text-xs font-medium text-[#57534E] mb-1">
                  Mesa / Pedido / Caja (máx. 40 caracteres)
                </label>
                <input
                  id="express-concept"
                  type="text"
                  maxLength={40}
                  value={concept}
                  onChange={(e) => onConceptChange(e.target.value)}
                  placeholder="Mesa 4 · Cuenta rápida"
                  className="h-9 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-sm text-[#171614] focus:border-[#0F5132] focus:outline-none"
                  required
                />
              </div>

              {channel === 'PUSH' && (
                <div>
                  <label htmlFor="express-phone" className="block text-xs font-medium text-[#57534E] mb-1">
                    Celular del cliente (10 dígitos)
                  </label>
                  <input
                    id="express-phone"
                    type="tel"
                    value={phonePush}
                    onChange={(e) => onPhonePushChange(e.target.value)}
                    placeholder="5512345678"
                    className="h-9 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-sm text-[#171614] focus:border-[#0F5132] focus:outline-none"
                    required
                  />
                </div>
              )}

              <details className="rounded-lg border border-stone-900/10 bg-[#FAFAF7] px-3 py-2 text-xs">
                <summary className="cursor-pointer font-medium text-[#57534E]">
                  Código silencioso de emergencia (opcional)
                </summary>
                <div className="mt-2">
                  <input
                    type="password"
                    maxLength={8}
                    value={duressCheckPin}
                    onChange={(e) => onDuressCheckPinChange(e.target.value)}
                    placeholder="Solo si estás bajo presión (4-8 dígitos)"
                    className="h-8 w-full rounded-md border border-stone-900/15 bg-white px-2.5 text-xs text-[#171614]"
                  />
                </div>
              </details>

              <button
                type="submit"
                disabled={
                  loading ||
                  !canOperate ||
                  expressCalc.totalMxn <= 0 ||
                  expressCalc.totalCents > CODI_MAX_GROUPED_CENTS
                }
                className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#0B3B24] transition-colors ease-sellomx disabled:opacity-40"
              >
                <QrCode className="h-4 w-4" strokeWidth={1.75} />
                <span>
                  {loading
                    ? 'Generando cobro…'
                    : expressGroupChain?.requiresGrouping
                    ? `Emitir cadena agrupada (${expressGroupChain.totalChunks} exhibiciones)`
                    : `Generar cobro CoDi ($${expressCalc.totalMxn.toFixed(2)} MXN)`}
                </span>
              </button>
            </form>
          )}

          {/* Submodo 2: Dividir Cuenta */}
          {cashMode === 'SPLIT' && (
            <form onSubmit={submitSplit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="split-mesa" className="block text-xs font-medium text-[#57534E] mb-1">
                    Mesa / Folio
                  </label>
                  <input
                    id="split-mesa"
                    type="text"
                    maxLength={20}
                    value={splitMesa}
                    onChange={(e) => setSplitMesa(e.target.value)}
                    placeholder="Mesa 12"
                    className="h-9 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-sm text-[#171614] focus:border-[#0F5132] focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="split-total" className="block text-xs font-medium text-[#57534E] mb-1">
                    Consumo total (MXN)
                  </label>
                  <input
                    id="split-total"
                    type="number"
                    step="0.01"
                    min={0.05}
                    max={40000}
                    value={splitTotalInput}
                    onChange={(e) => setSplitTotalInput(e.target.value)}
                    className="h-9 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-sm font-semibold text-[#171614] tabular-nums focus:border-[#0F5132] focus:outline-none"
                    required
                  />
                </div>
              </div>

              {businessProfile === 'RESTAURANT' && splitType === 'EQUAL' && (
                <div>
                  <span className="block text-xs font-medium text-[#57534E] mb-1">Propina de la mesa</span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {TIP_OPTIONS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setSplitTipPct(pct)}
                        className={`h-8 rounded-lg border font-mono text-xs tabular-nums ${
                          splitTipPct === pct
                            ? 'border-[#0F5132] bg-[#ECF5F0] font-semibold text-[#0F5132]'
                            : 'border-stone-900/10 bg-[#FAFAF7] text-[#57534E]'
                        }`}
                      >
                        {pct === 0 ? '0%' : `${pct}%`}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-[#0F5132]/20 bg-[#ECF5F0]/70 px-3 py-2 flex items-center justify-between text-xs">
                <span className="text-[#0F5132] font-medium">
                  {splitType === 'EQUAL' ? 'Total exacto a dividir:' : 'Consumo total de la mesa:'}
                </span>
                <span className="font-mono font-semibold text-[#0F5132] tabular-nums">
                  ${splitCalc.totalMxn.toFixed(2)} MXN
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-1">
                <button
                  type="button"
                  onClick={() => setSplitType('EQUAL')}
                  className={`h-8 rounded-lg text-xs font-medium ${
                    splitType === 'EQUAL' ? 'bg-[#0F5132] text-white' : 'text-[#57534E]'
                  }`}
                >
                  Partes iguales
                </button>
                <button
                  type="button"
                  onClick={() => setSplitType('DEFERRED')}
                  className={`h-8 rounded-lg text-xs font-medium ${
                    splitType === 'DEFERRED' ? 'bg-[#0F5132] text-white' : 'text-[#57534E]'
                  }`}
                >
                  Por consumo (Diferido)
                </button>
              </div>

              {splitType === 'EQUAL' ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-5 gap-1.5">
                    {EQUAL_SPLIT_OPTIONS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setSplitParts(n)}
                        className={`h-9 rounded-lg border font-mono text-xs font-semibold ${
                          splitParts === n
                            ? 'border-[#0F5132] bg-[#ECF5F0] text-[#0F5132]'
                            : 'border-stone-900/10 bg-[#FAFAF7] text-[#57534E]'
                        }`}
                      >
                        ÷{n}
                      </button>
                    ))}
                  </div>
                  <div className="rounded-lg border border-stone-900/10 bg-[#FAFAF7] p-2.5 space-y-1">
                    {splitCalc.equalPartsCents.map((cents, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs">
                        <span className="text-[#57534E]">Comensal {idx + 1} (QR independiente)</span>
                        <span className="font-mono font-medium text-[#171614] tabular-nums">
                          ${centsToMxn(cents).toFixed(2)} MXN
                        </span>
                      </div>
                    ))}
                  </div>
                  {equalGroupChain?.requiresGrouping && (
                    <div className="rounded-lg border border-[#0F5132]/25 bg-[#ECF5F0] px-3 py-2 text-xs text-[#0F5132]">
                      Una parte supera <strong className="font-mono">$8,000 MXN</strong>: se agrupará en{' '}
                      <strong>{equalGroupChain.chunksCents.length} exhibiciones</strong> bajo folio{' '}
                      <strong className="font-mono">{pendingSplitGroupId}</strong>.
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Barra viva de saldo de mesa */}
                  <div className="rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                      <span className="text-[#57534E]">
                        Total mesa: <strong className="text-[#171614]">${splitCalc.subtotalCents > 0 ? centsToMxn(splitCalc.subtotalCents).toFixed(2) : '0.00'}</strong>
                      </span>
                      <span className="text-[#0F5132]">
                        Cubierto: <strong>${centsToMxn(Math.min(deferredAllocatedCents, splitCalc.subtotalCents)).toFixed(2)}</strong>
                      </span>
                      <span className={splitCalc.deferredRemainingCents === 0 ? 'text-[#0F5132] font-semibold' : 'text-[#B45309] font-semibold'}>
                        Restante: ${centsToMxn(splitCalc.deferredRemainingCents).toFixed(2)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE5]">
                      <div
                        className="h-full bg-[#0F5132] transition-all ease-sellomx"
                        style={{
                          width: `${
                            splitCalc.subtotalCents > 0
                              ? Math.min(100, Math.round((Math.min(deferredAllocatedCents, splitCalc.subtotalCents) / splitCalc.subtotalCents) * 100))
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                    {deferredAllocatedCents > 0 && (
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#78716C]">Pagador #{deferredPayerIndex} en curso</span>
                        <button
                          type="button"
                          onClick={() => {
                            setDeferredAllocatedCents(0);
                            setDeferredPayerIndex(1);
                          }}
                          className="font-medium text-[#0F5132] hover:underline"
                        >
                          Reiniciar mesa
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <label htmlFor="deferred-consumption" className="text-xs font-medium text-[#57534E]">
                        ¿Cuánto consume este pagador? (MXN)
                      </label>
                      {splitCalc.deferredRemainingCents > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeferredConsumptionInput(centsToMxn(splitCalc.deferredRemainingCents).toFixed(2))
                          }
                          className="rounded-md border border-[#0F5132]/30 bg-[#ECF5F0] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0F5132] hover:bg-[#DCECE3]"
                        >
                          Cobrar resto (${centsToMxn(splitCalc.deferredRemainingCents).toFixed(2)})
                        </button>
                      )}
                    </div>
                    <input
                      id="deferred-consumption"
                      type="number"
                      step="0.01"
                      min={0.01}
                      max={40000}
                      value={deferredConsumptionInput}
                      onChange={(e) => setDeferredConsumptionInput(e.target.value)}
                      placeholder="Ej. 1400.00"
                      className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-sm font-semibold text-[#171614] tabular-nums focus:border-[#0F5132] focus:outline-none"
                    />
                  </div>

                  {businessProfile === 'RESTAURANT' && (
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-[#57534E]">
                        Propina independiente sobre este consumo
                      </span>
                      <div className="grid grid-cols-4 gap-1.5">
                        {EXPRESS_TIP_PRESETS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              setDeferredTipMode('PRESET');
                              setDeferredTipPct(pct);
                            }}
                            className={`h-8 rounded-lg border font-mono text-xs tabular-nums ${
                              deferredTipMode === 'PRESET' && deferredTipPct === pct
                                ? 'border-[#0F5132] bg-[#ECF5F0] font-semibold text-[#0F5132]'
                                : 'border-stone-900/10 bg-[#FAFAF7] text-[#57534E]'
                            }`}
                          >
                            {pct}%
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setDeferredTipMode('CUSTOM')}
                          className={`h-8 rounded-lg border text-xs font-medium ${
                            deferredTipMode === 'CUSTOM'
                              ? 'border-[#0F5132] bg-[#ECF5F0] font-semibold text-[#0F5132]'
                              : 'border-stone-900/10 bg-[#FAFAF7] text-[#57534E]'
                          }`}
                        >
                          Otra
                        </button>
                      </div>
                      {deferredTipMode === 'CUSTOM' && (
                        <div className="flex items-center gap-2">
                          <label htmlFor="deferred-custom-tip" className="text-xs text-[#57534E]">
                            Propina (%):
                          </label>
                          <input
                            id="deferred-custom-tip"
                            type="number"
                            min={0}
                            max={100}
                            step="1"
                            value={deferredCustomTip}
                            onChange={(e) => setDeferredCustomTip(e.target.value)}
                            className="h-8 w-24 rounded-md border border-stone-900/15 bg-[#FAFAF7] px-2.5 font-mono text-xs text-[#171614] tabular-nums"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {deferredPreview.error && (
                    <div className="rounded-lg border border-[#B91C1C]/25 bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
                      {deferredPreview.error}
                    </div>
                  )}

                  {deferredPreview.result && (
                    <div className="rounded-lg border border-[#0F5132]/20 bg-[#ECF5F0]/70 px-3 py-2 font-mono text-xs text-[#0F5132] tabular-nums space-y-1">
                      <div>
                        {businessProfile === 'RESTAURANT'
                          ? `Base: $${centsToMxn(deferredPreview.result.payerConsumptionCents).toFixed(2)} + Propina: $${centsToMxn(
                              deferredPreview.result.tipCents
                            ).toFixed(2)} = Cobro QR: $${centsToMxn(deferredPreview.result.payerTotalCents).toFixed(2)} MXN`
                          : `Cobro QR: $${centsToMxn(deferredPreview.result.payerTotalCents).toFixed(2)} MXN`}
                      </div>
                      {deferredPreview.groupChain?.requiresGrouping && (
                        <div>
                          Supera $8,000 MXN → {deferredPreview.groupChain.totalChunks} exhibiciones enlazadas (
                          {pendingSplitGroupId}).
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={
                  loading ||
                  !canOperate ||
                  splitCalc.subtotalCents <= 0 ||
                  (splitType === 'EQUAL' && !equalGroupChain) ||
                  (splitType === 'DEFERRED' && !deferredPreview.result)
                }
                className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#0B3B24] transition-colors ease-sellomx disabled:opacity-40"
              >
                <Split className="h-4 w-4" strokeWidth={1.75} />
                <span>
                  {loading
                    ? 'Generando órdenes…'
                    : splitType === 'EQUAL'
                    ? equalGroupChain?.requiresGrouping
                      ? `Emitir cadena agrupada (${equalGroupChain.chunksCents.length} exhibiciones)`
                      : `Generar ${splitParts} cobros en paralelo`
                    : deferredPreview.groupChain?.requiresGrouping
                    ? `Emitir cadena agrupada (${deferredPreview.groupChain.totalChunks} exhibiciones)`
                    : deferredPreview.result
                    ? `Emitir QR Pagador #${deferredPayerIndex} ($${centsToMxn(
                        deferredPreview.result.payerTotalCents
                      ).toFixed(2)} MXN)`
                    : 'Ingresa el consumo de este pagador'}
                </span>
              </button>
            </form>
          )}

          {/* Submodo 3: Abono / Recarga */}
          {cashMode === 'TOPUP' && (
            <form onSubmit={submitTopup} className="space-y-4">
              <div>
                <span className="block text-xs font-medium text-[#57534E] mb-1.5">
                  Monto rápido de abono o recarga (MXN)
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {TOPUP_AMOUNTS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTopupAmount(val)}
                      className={`h-11 rounded-lg border font-mono text-sm font-semibold tabular-nums transition-colors ease-sellomx ${
                        topupAmount === val
                          ? 'border-[#0F5132] bg-[#ECF5F0] text-[#0F5132]'
                          : 'border-stone-900/15 bg-[#FAFAF7] text-[#171614] hover:bg-[#EFECE5]'
                      }`}
                    >
                      ${val === '1000' ? '1,000' : val}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setTopupAmount('OTHER')}
                    className={`h-11 rounded-lg border text-xs font-medium transition-colors ease-sellomx sm:col-span-2 ${
                      topupAmount === 'OTHER'
                        ? 'border-[#0F5132] bg-[#ECF5F0] text-[#0F5132]'
                        : 'border-stone-900/15 bg-[#FAFAF7] text-[#57534E] hover:bg-[#EFECE5]'
                    }`}
                  >
                    Otro monto
                  </button>
                </div>
              </div>

              {topupAmount === 'OTHER' && (
                <div>
                  <label htmlFor="topup-custom" className="block text-xs font-medium text-[#57534E] mb-1">
                    Monto personalizado (MXN)
                  </label>
                  <input
                    id="topup-custom"
                    type="number"
                    step="0.01"
                    min={0.01}
                    max={8000}
                    value={topupCustomAmount}
                    onChange={(e) => setTopupCustomAmount(e.target.value)}
                    placeholder="Ej. 350.00"
                    className="h-10 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 font-mono text-sm text-[#171614] tabular-nums"
                    required
                  />
                </div>
              )}

              <div>
                <label htmlFor="topup-folio" className="block text-xs font-medium text-[#57534E] mb-1">
                  Folio de cuenta o residente (máx. 40 caracteres)
                </label>
                <input
                  id="topup-folio"
                  type="text"
                  maxLength={40}
                  value={topupFolio}
                  onChange={(e) => setTopupFolio(e.target.value)}
                  placeholder="Ej. CTA-204 o RES-104"
                  className="h-9 w-full rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-3 text-sm text-[#171614]"
                  required
                />
              </div>

              <div className="rounded-xl border border-[#0F5132]/20 bg-[#ECF5F0]/70 p-3 text-xs text-[#0F5132] leading-relaxed">
                Abono directo a la CLABE del comercio vía CoDi® (API oficial de Pey). Cero custodia de fondos y 0% comisión de terminal.
              </div>

              <button
                type="submit"
                disabled={loading || !canOperate}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#0B3B24] transition-colors ease-sellomx disabled:opacity-40"
              >
                <Wallet className="h-4 w-4" strokeWidth={1.75} />
                <span>{loading ? 'Emitiendo QR…' : 'Emitir QR de abono'}</span>
              </button>
            </form>
          )}
        </section>

        {/* Columna derecha: Tablero Vivo de Liberación */}
        <section className="lg:col-span-7 rounded-[14px] border border-stone-900/10 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-stone-900/10 pb-3.5">
            <div>
              <h2 className="text-base font-medium text-[#171614]">Tablero Vivo de Liberación</h2>
              <p className="mt-0.5 text-xs text-[#57534E]">
                Confirma el pago en verde antes de entregar pedido o aplicar abono.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 items-center rounded-lg border border-[#0F5132]/20 bg-[#ECF5F0] px-2.5 font-mono text-xs font-medium text-[#0F5132] tabular-nums">
                Liquidado: ${settledTotalMxn.toFixed(2)} MXN · CFDI 4.0 (03)
              </span>

              <button
                type="button"
                onClick={onToggleSound}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ease-sellomx ${
                  soundEnabled
                    ? 'border-[#0F5132]/25 bg-[#ECF5F0] text-[#0F5132]'
                    : 'border-stone-900/15 bg-[#FAFAF7] text-[#57534E]'
                }`}
                aria-label="Alternar sonido de confirmación"
              >
                {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>{soundEnabled ? 'Sonido ON' : 'Sonido OFF'}</span>
              </button>

              <button
                type="button"
                onClick={onDownloadShiftCutCsv}
                disabled={loading}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-900/15 bg-[#FAFAF7] px-2.5 text-xs font-medium text-[#171614] hover:bg-[#EFECE5] transition-colors ease-sellomx"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Exportar corte CEP (CSV)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onRefreshIntents();
                  onRefreshLedger();
                }}
                aria-label="Actualizar tablero"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-900/15 bg-[#FAFAF7] text-[#57534E] hover:bg-[#EFECE5] hover:text-[#171614]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* QR activo destacado cuando hay orden recién generada */}
          {activeIntent && (
            <div className="rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-4 flex flex-col sm:flex-row sm:items-center gap-4">
              {activeIntent.qrPayload ? (
                <div className="shrink-0 rounded-lg border border-stone-900/10 bg-white p-2.5 self-start sm:self-center">
                  <QRCodeSVG value={activeIntent.qrPayload} size={136} level="M" includeMargin={false} />
                </div>
              ) : null}

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-lg font-semibold text-[#171614] tabular-nums">
                    ${activeIntent.amountMxn.toFixed(2)} MXN
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                      activeIntent.status === 'SETTLED'
                        ? 'bg-[#ECF5F0] text-[#0F5132]'
                        : activeIntent.status === 'PENDING'
                        ? 'bg-[#FFFBEB] text-[#B45309]'
                        : 'bg-[#FEF2F2] text-[#B91C1C]'
                    }`}
                  >
                    {formatIntentStatus(activeIntent.status)}
                  </span>
                </div>

                <p className="text-xs font-medium text-[#171614] truncate">{activeIntent.concept}</p>

                {activeIntent.status === 'PENDING' && (
                  <p className="font-mono text-xs text-[#57534E] tabular-nums">
                    Vigencia QR: {formatCountdown(Math.max(0, activeIntent.expiresAt - nowSec))}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {activeIntent.qrPayload && (
                    <button
                      type="button"
                      onClick={() => handleCopy(activeIntent.intentId, activeIntent.qrPayload!)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-900/15 bg-white px-2.5 text-xs font-medium text-[#171614] hover:bg-[#EFECE5]"
                    >
                      {copiedId === activeIntent.intentId ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#0F5132]" />
                          <span className="text-[#0F5132]">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copiar código</span>
                        </>
                      )}
                    </button>
                  )}

                  {activeIntent.qrPayload && (
                    <button
                      type="button"
                      onClick={() => setModalIntent(activeIntent)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-900/15 bg-white px-2.5 text-xs font-medium text-[#171614] hover:bg-[#EFECE5]"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span>Ampliar QR</span>
                    </button>
                  )}

                  {mode === 'LOCAL_SIMULATION' && activeIntent.status === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onSimulateWebhook('SETTLED')}
                        className="h-8 rounded-lg bg-[#0F5132] px-2.5 text-xs font-medium text-white hover:bg-[#0B3B24]"
                      >
                        Simular pago local
                      </button>
                      <button
                        type="button"
                        onClick={() => onSimulateWebhook('DUPLICATE')}
                        className="h-8 rounded-lg border border-[#B45309]/30 bg-[#FFFBEB] px-2.5 text-xs font-medium text-[#B45309]"
                      >
                        Simular doble pago
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectActiveIntent(null)}
                    className="ml-auto text-xs text-[#78716C] hover:text-[#171614]"
                  >
                    Ocultar vista
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Cadenas agrupadas >$8,000 MXN */}
          {groupSummaries.length > 0 && (
            <div className="space-y-1.5">
              {groupSummaries.map((g) => (
                <div
                  key={g.groupId}
                  className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums ${
                    g.isComplete
                      ? 'border-[#0F5132]/30 bg-[#ECF5F0] text-[#0F5132]'
                      : 'border-[#B45309]/25 bg-[#FFFBEB] text-[#B45309]'
                  }`}
                >
                  <span className="font-semibold">
                    {g.isComplete
                      ? `Grupo ${g.groupId}: ${g.settledCount}/${g.totalCount} · Cuenta saldada`
                      : `Grupo ${g.groupId}: ${g.settledCount}/${g.totalCount} pagada ($${centsToMxn(
                          g.paidCents
                        ).toFixed(2)} / $${centsToMxn(g.totalCents).toFixed(2)})`}
                  </span>
                  <span>${centsToMxn(g.totalCents).toFixed(2)} MXN</span>
                </div>
              ))}
            </div>
          )}

          {/* Tarjetas compactas en tiempo real */}
          <div className="space-y-2.5">
            {boardEntries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-900/15 bg-[#FAFAF7] p-6 text-center text-sm text-[#78716C]">
                Aún no hay cobros en este turno. Genera un QR Express, divide una cuenta o emite un abono para ver la liberación aquí.
              </div>
            ) : (
              boardEntries.map((entry) => {
                const isSettled = entry.status === 'SETTLED';
                const isPending = entry.status === 'PENDING';
                const isDup = entry.status === 'DUPLICATE_FLAGGED';
                const ttl = entry.expiresAt ? Math.max(0, entry.expiresAt - nowSec) : 0;

                return (
                  <div
                    key={entry.id}
                    className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                      isSettled
                        ? 'border-[#0F5132]/25 bg-[#ECF5F0]/55'
                        : isDup
                        ? 'border-[#B91C1C]/30 bg-[#FEF2F2]'
                        : isPending
                        ? 'border-[#B45309]/25 bg-[#FFFBEB]/60'
                        : 'border-stone-900/10 bg-[#FAFAF7]'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-semibold text-[#171614] tabular-nums">
                          ${entry.amountMxn.toFixed(2)} MXN
                        </span>
                        {isSettled && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#0F5132] px-2 py-0.5 text-[11px] font-semibold text-white">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>PAGADO · LIBERAR PEDIDO / ABONO</span>
                          </span>
                        )}
                        {isPending && (
                          <span className="rounded-md bg-[#FEF3C7] px-2 py-0.5 font-mono text-[11px] font-medium text-[#B45309] tabular-nums">
                            ESPERANDO BANCO · {formatCountdown(ttl)}
                          </span>
                        )}
                        {isDup && (
                          <span className="rounded-md bg-[#B91C1C] px-2 py-0.5 text-[11px] font-semibold text-white">
                            DOBLE COBRO BLOQUEADO
                          </span>
                        )}
                        {!isSettled && !isPending && !isDup && (
                          <span className="rounded-md bg-stone-200 px-2 py-0.5 text-[11px] font-medium text-[#57534E]">
                            {formatIntentStatus(entry.status)}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
                        <span className="font-medium text-[#171614]">{entry.concept}</span>
                        <span>·</span>
                        <span className="font-mono">{formatCdmxTime(entry.createdAt)} CDMX</span>
                        {entry.cep && (
                          <>
                            <span>·</span>
                            <span title={entry.cep} className="font-mono text-[#0F5132]">
                              CEP: {abbreviateCep(entry.cep)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {isPending && entry.intentRef && (
                      <div className="flex items-center gap-1.5">
                        {entry.intentRef.qrPayload && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                onSelectActiveIntent(entry.intentRef!);
                                setModalIntent(entry.intentRef!);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0F5132] px-2.5 text-xs font-medium text-white hover:bg-[#0B3B24]"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                              <span>Ver QR</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(entry.id, entry.intentRef!.qrPayload!)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-stone-900/15 bg-white px-2.5 text-xs font-medium text-[#171614] hover:bg-[#EFECE5]"
                            >
                              {copiedId === entry.id ? (
                                <Check className="h-3.5 w-3.5 text-[#0F5132]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>{copiedId === entry.id ? 'Copiado' : 'Copiar código'}</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {role === 'ADMIN_OFFICE' && (
            <div className="pt-2 border-t border-stone-900/10 flex flex-wrap items-center justify-between gap-2 text-xs text-[#78716C]">
              <span>Auditoría de integridad, incidentes duplicados y bloqueo de emergencia en Gerente y Seguridad.</span>
              <button
                type="button"
                onClick={onGoEscudo}
                className="font-medium text-[#0F5132] hover:underline"
              >
                Ir a Gerente y Seguridad →
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Modal QR ampliado */}
      {modalIntent && modalIntent.qrPayload && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Código QR CoDi ampliado"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-stone-900/15 bg-white p-6 space-y-4 text-center shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[#171614]">{modalIntent.concept}</span>
              <button
                type="button"
                onClick={() => setModalIntent(null)}
                aria-label="Cerrar modal QR"
                className="rounded-lg p-1 text-[#78716C] hover:bg-[#EFECE5] hover:text-[#171614]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mx-auto inline-block rounded-xl border border-stone-900/10 bg-[#FAFAF7] p-4">
              <QRCodeSVG value={modalIntent.qrPayload} size={236} level="M" includeMargin={false} />
            </div>

            <div>
              <p className="font-mono text-2xl font-semibold text-[#171614] tabular-nums">
                ${modalIntent.amountMxn.toFixed(2)} MXN
              </p>
              <p className="mt-1 font-mono text-xs text-[#B45309] tabular-nums">
                Vigencia restante: {formatCountdown(modalCountdown)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleCopy(`modal-${modalIntent.intentId}`, modalIntent.qrPayload!)}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-stone-900/15 bg-[#FAFAF7] text-xs font-medium text-[#171614] hover:bg-[#EFECE5]"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>
                {copiedId === `modal-${modalIntent.intentId}` ? 'Código copiado' : 'Copiar código CoDi'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
