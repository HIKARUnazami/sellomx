import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import {
  apiRequest,
  downloadShiftCutCsv,
  fetchDuplicateIncidents,
  fetchHealth,
  fetchIntents,
  fetchLedger,
  fetchSectorPolicies,
  fetchSessionById,
  getSseUrl,
  pairFieldTerminal,
  registerGuardian,
  resolveDuplicateIncident,
  simulateLocalRecoveryWebhook,
  simulateLocalWebhook,
  startClabeRecoveryChallenge,
} from './lib/api';
import {
  ColdKeyVaultFile,
  generateEncryptedColdKey,
  signActionWithColdKey,
  signKillSwitchWithColdKey,
} from './lib/coldKeyCrypto';
import { formatActorLabel, formatFriendlyError, formatSessionStatus } from './lib/labels';
import { playSettledChime } from './lib/sound';
import {
  BannerState,
  BusinessProfile,
  ColdKeyFilePayload,
  DuplicateIncident,
  IntentItem,
  LedgerBlock,
  LedgerIntegrity,
  PairedTerminalData,
  SectorPolicy,
  SessionState,
  UserRole,
} from './lib/types';
import { Sidebar } from './components/Sidebar';
import { EscudoView } from './components/EscudoView';
import { ComercioView } from './components/ComercioView';
import { PrivacyModal } from './components/PrivacyModal';
import { RecoveryModal } from './components/RecoveryModal';
import { GuidedTourBar } from './components/GuidedTourBar';

export default function App() {
  const [role, setRole] = useState<UserRole>('ADMIN_OFFICE');
  const [tab, setTab] = useState<'escudo' | 'comercio'>('comercio');
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile>('RESTAURANT');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const soundEnabledRef = useRef<boolean>(true);
  soundEnabledRef.current = soundEnabled;
  const [mode, setMode] = useState<string>('CONECTANDO');
  const [sseConnected, setSseConnected] = useState(false);
  const [presentationMode, setPresentationMode] = useState(true);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);

  const [sectors, setSectors] = useState<SectorPolicy[]>([]);
  const [selectedSectorId, setSelectedSectorId] = useState('SEC_REPARTO');

  const [alias, setAlias] = useState('5500000001');
  const [aliasLabel, setAliasLabel] = useState('Sucursal Demo Norte');
  const [passphrase, setPassphrase] = useState('');
  const [duressPin, setDuressPin] = useState('9999');
  const [maxTx, setMaxTx] = useState(1500);
  const [hourlyLimit, setHourlyLimit] = useState(4500);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);

  const [session, setSession] = useState<SessionState | null>(null);
  const [vault, setVault] = useState<ColdKeyVaultFile | null>(null);
  const [ksPassphrase, setKsPassphrase] = useState('');
  const [pairedTerminal, setPairedTerminal] = useState<PairedTerminalData | null>(null);

  const [channel, setChannel] = useState<'QR' | 'PUSH'>('QR');
  const [amount, setAmount] = useState('0.01');
  const [concept, setConcept] = useState('Prueba CoDi SelloMX');
  const [phonePush, setPhonePush] = useState('5500000001');
  const [duressCheckPin, setDuressCheckPin] = useState('');
  const [activeIntent, setActiveIntent] = useState<IntentItem | null>(null);
  const [recentIntents, setRecentIntents] = useState<IntentItem[]>([]);

  const [blocks, setBlocks] = useState<LedgerBlock[]>([]);
  const [integrity, setIntegrity] = useState<LedgerIntegrity>({
    valid: true,
    totalBlocks: 0,
    brokenAtBlock: null,
    reason: null,
  });
  const [incidents, setIncidents] = useState<DuplicateIncident[]>([]);

  const [banner, setBanner] = useState<BannerState | null>(null);
  const [loading, setLoading] = useState(false);

  const refreshLedger = useCallback(async () => {
    try {
      const data = await fetchLedger();
      setIntegrity(data.integrity);
      setBlocks(data.blocks);
    } catch {}
  }, []);

  const refreshIntents = useCallback(async () => {
    try {
      const items = await fetchIntents();
      setRecentIntents(items);
    } catch {}
  }, []);

  const refreshIncidents = useCallback(async () => {
    if (role !== 'ADMIN_OFFICE') return;
    try {
      const list = await fetchDuplicateIncidents();
      setIncidents(list);
    } catch {}
  }, [role]);

  useEffect(() => {
    fetchHealth()
      .then((h) => setMode(h.mode))
      .catch(() => setMode('SIN_CONEXION'));

    fetchSectorPolicies()
      .then((list) => {
        setSectors(list);
        if (list.length > 0) {
          setSelectedSectorId(list[0].sectorId);
          setMaxTx(list[0].maxTxAmountMxn);
          setHourlyLimit(list[0].hourlyLimitMxn);
          setChannel(list[0].defaultChannel);
        }
      })
      .catch(() => {});

    refreshLedger();
    refreshIntents();
    refreshIncidents();

    const es = new EventSource(getSseUrl());
    es.addEventListener('connected', () => setSseConnected(true));
    es.onerror = () => setSseConnected(false);

    es.addEventListener('payment_update', (ev) => {
      const msg = JSON.parse((ev as MessageEvent).data) as {
        intentId?: string | null;
        codiQrId: string;
        txIdPey: string;
        trackingKeySpei: string;
        amountMxn: number;
        ledgerStatus: string;
      };
      refreshLedger();
      refreshIntents();
      refreshIncidents();

      setActiveIntent((prev) => {
        if (!prev) return prev;
        if (msg.intentId && prev.intentId !== msg.intentId) return prev;
        return {
          ...prev,
          status: msg.ledgerStatus,
          duplicateAttempts:
            msg.ledgerStatus === 'DUPLICATE_FLAGGED'
              ? (prev.duplicateAttempts ?? 0) + 1
              : prev.duplicateAttempts ?? 0,
        };
      });

      if (msg.ledgerStatus === 'SETTLED') {
        if (soundEnabledRef.current) {
          playSettledChime();
        }
        setBanner({
          type: 'ok',
          text: `Cobro confirmado ($${msg.amountMxn.toFixed(2)} MXN) · Clave Banxico (CEP): ${msg.trackingKeySpei}`,
        });
      } else if (msg.ledgerStatus === 'DUPLICATE_FLAGGED') {
        setBanner({
          type: 'warn',
          text: `Pago repetido detenido en el mismo QR (${msg.codiQrId}). No entregues el pedido dos veces`,
        });
      } else if (msg.ledgerStatus === 'CLABE_RECOVERY_VERIFIED') {
        setBanner({
          type: 'ok',
          text: `Confirmación de $0.01 MXN recibida (${msg.trackingKeySpei}). Se bloquearon los equipos anteriores`,
        });
      } else {
        setBanner({
          type: 'err',
          text: 'Cobro detenido porque la cuenta está bloqueada por emergencia. No entregues mercancía',
        });
      }
    });

    es.addEventListener('session_revoked', (ev) => {
      const msg = JSON.parse((ev as MessageEvent).data) as { sessionId: string; status: string };
      setSession((prev) => (prev && prev.sessionId === msg.sessionId ? { ...prev, status: msg.status } : prev));
      setActiveIntent((prev) => (prev && prev.status === 'PENDING' ? { ...prev, status: 'BLOCKED_REVOKED' } : prev));
      refreshIntents();
      const statusText = formatSessionStatus(msg.status).label.toLowerCase();
      setBanner({
        type: 'err',
        text: `Tu cuenta pasó a estado "${statusText}". Todos los celulares conectados quedaron detenidos`,
      });
    });

    return () => es.close();
  }, [refreshIncidents, refreshIntents, refreshLedger]);

  const hasPendingOrders = useMemo(
    () => recentIntents.some((i) => i.status === 'PENDING') || activeIntent?.status === 'PENDING',
    [recentIntents, activeIntent]
  );

  useEffect(() => {
    if (!hasPendingOrders) return;
    const timer = window.setInterval(() => {
      refreshIntents();
      refreshLedger();
    }, 2800);
    return () => window.clearInterval(timer);
  }, [hasPendingOrders, refreshIntents, refreshLedger]);

  function handleRoleChange(nextRole: UserRole) {
    setRole(nextRole);
    if (nextRole === 'FIELD_TERMINAL') {
      setTab('comercio');
    }
  }

  function handleSelectSector(sectorId: string) {
    setSelectedSectorId(sectorId);
    const found = sectors.find((s) => s.sectorId === sectorId);
    if (found) {
      setMaxTx(found.maxTxAmountMxn);
      setHourlyLimit(found.hourlyLimitMxn);
      setChannel(found.defaultChannel);
    }
  }

  const hourlyUsedMxn = useMemo(() => {
    if (!session) return 0;
    const oneHourAgo = Math.floor(Date.now() / 1000) - 3600;
    return recentIntents
      .filter(
        (i) =>
          i.sessionId === session.sessionId &&
          (i.createdAt ?? 0) >= oneHourAgo &&
          (i.status === 'PENDING' || i.status === 'SETTLED')
      )
      .reduce((sum, i) => sum + i.amountMxn, 0);
  }, [recentIntents, session]);

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    if (!privacyAccepted) {
      setBanner({ type: 'warn', text: 'Acepta el Aviso de Privacidad (LFPDPPP) antes de continuar' });
      return;
    }
    if (passphrase.length < 8) {
      setBanner({ type: 'warn', text: 'Usa una contraseña de al menos 8 caracteres para tu llave de respaldo' });
      return;
    }
    setLoading(true);
    setBanner(null);
    try {
      const { vault: generatedVault, publicKeyJwk } = await generateEncryptedColdKey(passphrase);
      const created = await apiRequest<SessionState>('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({
          alias,
          aliasLabel,
          sectorId: selectedSectorId,
          coldPubKeyJwk: publicKeyJwk,
          duressPin,
          maxTxAmountMxn: maxTx,
          hourlyLimitMxn: hourlyLimit,
          privacyAccepted: true,
        }),
      });
      setVault(generatedVault);
      setSession(created);
      setPairedTerminal(null);
      setBanner({
        type: 'ok',
        text: 'Protección activada. Descarga o imprime tu llave de respaldo (.sellokey) y guárdala en un lugar seguro',
      });
    } catch (err) {
      setBanner({ type: 'err', text: formatFriendlyError((err as Error).message) });
    } finally {
      setLoading(false);
    }
  }

  function downloadFile(filename: string, data: ColdKeyFilePayload) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadVault() {
    if (!vault || !session) return;
    downloadFile(`sellomx-respaldo-${session.sessionId.slice(0, 8)}.sellokey`, {
      sessionId: session.sessionId,
      vault,
      kind: 'OWNER_COLD_KEY',
    });
  }

  async function handleImportVaultFile(file: File) {
    setLoading(true);
    setBanner(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<ColdKeyFilePayload>;
      if (!parsed.sessionId || !parsed.vault || parsed.vault.format !== 'SELLOMX-COLDKEY-V1') {
        throw new Error('El archivo seleccionado no es un respaldo .sellokey válido');
      }
      const remoteSession = await fetchSessionById(parsed.sessionId);
      setVault(parsed.vault);
      setSession(remoteSession);
      const statusText = formatSessionStatus(remoteSession.status).label;
      setBanner({
        type: 'ok',
        text: `Llave de respaldo cargada (${remoteSession.aliasLabel} · Estado: ${statusText})`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: formatFriendlyError((err as Error).message) });
    } finally {
      setLoading(false);
    }
  }

  async function handlePairTerminal(terminalLabel: string, adminPassphrase: string) {
    if (!vault || !session) return;
    setLoading(true);
    setBanner(null);
    try {
      const signed = await signActionWithColdKey({
        vault,
        passphrase: adminPassphrase,
        action: 'PAIR_TERMINAL',
        sessionId: session.sessionId,
      });
      const paired = await pairFieldTerminal({
        sessionId: session.sessionId,
        terminalLabel,
        timestamp: signed.timestamp,
        nonce: signed.nonce,
        signatureBase64: signed.signatureBase64,
      });
      setPairedTerminal(paired);
      setBanner({
        type: 'ok',
        text: `Acceso creado para "${paired.terminalLabel}". Compártelo con el celular de reparto o caja`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: formatFriendlyError((err as Error).message) || 'Contraseña incorrecta' });
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterGuardian(guardianPassphrase: string, adminPassphrase: string) {
    if (!vault || !session) return;
    setLoading(true);
    setBanner(null);
    try {
      const { vault: guardianVault, publicKeyJwk } = await generateEncryptedColdKey(guardianPassphrase);
      const signed = await signActionWithColdKey({
        vault,
        passphrase: adminPassphrase,
        action: 'REGISTER_GUARDIAN',
        sessionId: session.sessionId,
      });
      await registerGuardian({
        sessionId: session.sessionId,
        guardianPubKeyJwk: publicKeyJwk,
        timestamp: signed.timestamp,
        nonce: signed.nonce,
        signatureBase64: signed.signatureBase64,
      });
      setSession((prev) => (prev ? { ...prev, hasGuardian: true } : prev));
      downloadFile(`sellomx-confianza-${session.sessionId.slice(0, 8)}.sellokey`, {
        sessionId: session.sessionId,
        vault: guardianVault,
        kind: 'GUARDIAN_KEY',
      });
      setBanner({
        type: 'ok',
        text: 'Se creó y descargó la llave de respaldo para tu persona de confianza',
      });
    } catch (err) {
      setBanner({ type: 'err', text: formatFriendlyError((err as Error).message) || 'Contraseña incorrecta' });
    } finally {
      setLoading(false);
    }
  }

  function handleBindPairingPayload(rawPayload: string) {
    try {
      const parsed = JSON.parse(rawPayload) as PairedTerminalData;
      if (!parsed.sessionId || !parsed.terminalSecret) {
        throw new Error('Código de acceso inválido');
      }
      setPairedTerminal(parsed);
      fetchSessionById(parsed.sessionId)
        .then((s) => setSession(s))
        .catch(() => {});
      setBanner({ type: 'ok', text: `Celular conectado como "${parsed.terminalLabel}"` });
    } catch {
      setBanner({ type: 'err', text: 'El código de acceso que pegaste no es válido. Pide uno nuevo en Oficina' });
    }
  }

  async function handleCreateDirectIntents(
    items: Array<{ channel: 'QR' | 'PUSH'; amountMxn: number; concept: string; phoneNumber?: string }>
  ): Promise<IntentItem[]> {
    const targetSessionId = role === 'FIELD_TERMINAL' ? pairedTerminal?.sessionId : session?.sessionId;
    if (!targetSessionId) {
      setBanner({
        type: 'warn',
        text:
          role === 'FIELD_TERMINAL'
            ? 'Primero conecta este celular con el código de la oficina'
            : 'Primero activa tu negocio en Gerente y Seguridad',
      });
      return [];
    }
    setLoading(true);
    setBanner(null);
    try {
      const headers: Record<string, string> = {};
      if (role === 'FIELD_TERMINAL' && pairedTerminal?.terminalSecret) {
        headers.Authorization = `Bearer ${pairedTerminal.terminalSecret}`;
      }
      const created: IntentItem[] = [];
      for (const item of items) {
        const intent = await apiRequest<IntentItem>('/api/intents', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sessionId: targetSessionId,
            channel: item.channel,
            amountMxn: Number(item.amountMxn),
            concept: item.concept,
            expirationSeconds: 360,
            phoneNumber: item.channel === 'PUSH' ? item.phoneNumber : undefined,
            duressCheckPin: duressCheckPin.trim() || undefined,
          }),
        });
        created.push(intent);
      }
      if (created.length > 0) {
        setActiveIntent(created[0]);
      }
      setDuressCheckPin('');
      await refreshIntents();
      setBanner({
        type: 'ok',
        text:
          created.length > 1
            ? `${created.length} cobros CoDi generados en paralelo para tu mesa`
            : created[0]?.channel === 'PUSH'
            ? 'Aviso de cobro enviado al celular del cliente'
            : 'Código QR listo. Muéstralo a tu cliente para recibir el pago',
      });
      return created;
    } catch (err) {
      const rawMsg = (err as Error).message;
      if (rawMsg.includes('protocolo de seguridad')) {
        setSession((prev) => (prev ? { ...prev, status: 'DURESS_LOCKED' } : prev));
        setDuressCheckPin('');
        setActiveIntent((prev) => (prev && prev.status === 'PENDING' ? { ...prev, status: 'BLOCKED_REVOKED' } : prev));
      }
      setBanner({ type: 'err', text: formatFriendlyError(rawMsg) });
      return [];
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateIntent(e: React.FormEvent) {
    e.preventDefault();
    const targetSessionId = role === 'FIELD_TERMINAL' ? pairedTerminal?.sessionId : session?.sessionId;
    if (!targetSessionId) {
      setBanner({
        type: 'warn',
        text:
          role === 'FIELD_TERMINAL'
            ? 'Primero conecta este celular con el código de la oficina'
            : 'Primero activa tu negocio en Gerente y Seguridad',
      });
      return;
    }
    setLoading(true);
    setBanner(null);
    try {
      const headers: Record<string, string> = {};
      if (role === 'FIELD_TERMINAL' && pairedTerminal?.terminalSecret) {
        headers.Authorization = `Bearer ${pairedTerminal.terminalSecret}`;
      }
      const intent = await apiRequest<IntentItem>('/api/intents', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: targetSessionId,
          channel,
          amountMxn: Number(amount),
          concept,
          expirationSeconds: 360,
          phoneNumber: channel === 'PUSH' ? phonePush : undefined,
          duressCheckPin: duressCheckPin.trim() || undefined,
        }),
      });
      setActiveIntent(intent);
      setDuressCheckPin('');
      refreshIntents();
      setBanner({
        type: 'ok',
        text:
          channel === 'QR'
            ? 'Código QR listo. Muéstralo a tu cliente para recibir el pago'
            : 'Aviso de cobro enviado al celular del cliente',
      });
    } catch (err) {
      const rawMsg = (err as Error).message;
      if (rawMsg.includes('protocolo de seguridad')) {
        setSession((prev) => (prev ? { ...prev, status: 'DURESS_LOCKED' } : prev));
        setDuressCheckPin('');
        setActiveIntent((prev) => (prev && prev.status === 'PENDING' ? { ...prev, status: 'BLOCKED_REVOKED' } : prev));
      }
      setBanner({ type: 'err', text: formatFriendlyError(rawMsg) });
    } finally {
      setLoading(false);
    }
  }

  async function handleSimulateWebhook(kind: 'SETTLED' | 'DUPLICATE') {
    if (!activeIntent) return;
    setLoading(true);
    try {
      await simulateLocalWebhook({ intent: activeIntent, kind });
    } catch (err) {
      setBanner({ type: 'err', text: formatFriendlyError((err as Error).message) });
    } finally {
      setLoading(false);
    }
  }

  async function handleKillSwitch() {
    if (!vault || !session) return;
    if (!ksPassphrase) {
      setBanner({ type: 'warn', text: 'Escribe la contraseña de tu llave de respaldo para bloquear los equipos' });
      return;
    }
    setLoading(true);
    setBanner(null);
    try {
      const signed = await signKillSwitchWithColdKey({
        vault,
        passphrase: ksPassphrase,
        sessionId: session.sessionId,
      });
      const res = await apiRequest<{ status: string; actor?: string; blockedPendingIntents: number }>(
        '/api/sessions/kill-switch',
        {
          method: 'POST',
          body: JSON.stringify(signed),
        }
      );
      setSession({ ...session, status: res.status });
      setActiveIntent((prev) => (prev && prev.status === 'PENDING' ? { ...prev, status: 'BLOCKED_REVOKED' } : prev));
      setKsPassphrase('');
      refreshIntents();
      setBanner({
        type: 'err',
        text: `Bloqueo activado con ${formatActorLabel(res.actor)}. Celulares detenidos y ${res.blockedPendingIntents} cobro(s) pendiente(s) cancelado(s)`,
      });
    } catch {
      setBanner({ type: 'err', text: 'La contraseña de tu llave de respaldo no coincide' });
    } finally {
      setLoading(false);
    }
  }

  async function handleResolveIncident(incidentId: string) {
    setLoading(true);
    try {
      await resolveDuplicateIncident(incidentId, 'Devolución confirmada por titular en portal bancario');
      await refreshIncidents();
      setBanner({ type: 'ok', text: 'Devolución registrada en tu historial' });
    } catch (err) {
      setBanner({ type: 'err', text: formatFriendlyError((err as Error).message) });
    } finally {
      setLoading(false);
    }
  }

  async function handleDownloadShiftCutCsv() {
    setLoading(true);
    try {
      const { blob, filename } = await downloadShiftCutCsv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({
        type: 'ok',
        text: 'Corte de caja CEP descargado (listo para contabilidad y CFDI 4.0 · forma de pago 03)',
      });
    } catch (err) {
      setBanner({ type: 'err', text: formatFriendlyError((err as Error).message) });
    } finally {
      setLoading(false);
    }
  }

  const printableVaultJson = useMemo(() => {
    if (!session || !vault) return '';
    return JSON.stringify({ sessionId: session.sessionId, vault });
  }, [session, vault]);

  const hasSettled = useMemo(() => blocks.some((b) => b.event_status === 'SETTLED'), [blocks]);
  const hasDuplicate = useMemo(() => blocks.some((b) => b.event_status === 'DUPLICATE_FLAGGED'), [blocks]);

  return (
    <>
      <div className="min-h-screen bg-[#F6F5F1] text-[#171614] lg:flex no-print">
        <Sidebar
          role={role}
          onRoleChange={handleRoleChange}
          tab={tab}
          onTabChange={setTab}
          session={session}
          pairedTerminal={pairedTerminal}
          hourlyUsedMxn={hourlyUsedMxn}
          mode={mode}
          sseConnected={sseConnected}
          presentationMode={presentationMode}
          onTogglePresentationMode={() => setPresentationMode((v) => !v)}
          onOpenPrivacy={() => setShowPrivacy(true)}
        />

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto max-w-[1200px] space-y-6">
            <GuidedTourBar
              session={session}
              hasVault={Boolean(vault)}
              pairedTerminal={pairedTerminal}
              hasSettled={hasSettled}
              hasDuplicate={hasDuplicate}
              onGoEscudo={() => {
                setRole('ADMIN_OFFICE');
                setTab('escudo');
              }}
              onGoComercio={() => setTab('comercio')}
              onSwitchToTerminal={() => {
                setRole('FIELD_TERMINAL');
                setTab('comercio');
              }}
            />
            {banner && (
              <div
                role="status"
                className={`sticky top-3 z-30 shadow-md flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                  banner.type === 'ok'
                    ? 'border-[#0F5132]/25 bg-[#ECF5F0] text-[#0F5132]'
                    : banner.type === 'warn'
                    ? 'border-[#B45309]/25 bg-[#FFFBEB] text-[#B45309]'
                    : 'border-[#B91C1C]/25 bg-[#FEF2F2] text-[#B91C1C]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {banner.type === 'ok' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                  )}
                  <span>{banner.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  aria-label="Cerrar notificación"
                  className="rounded p-0.5 opacity-70 hover:opacity-100 transition-opacity ease-sellomx"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            )}

            {tab === 'escudo' ? (
              <EscudoView
                role={role}
                presentationMode={presentationMode}
                businessProfile={businessProfile}
                onBusinessProfileChange={setBusinessProfile}
                sectors={sectors}
                selectedSectorId={selectedSectorId}
                onSelectSector={handleSelectSector}
                alias={alias}
                onAliasChange={setAlias}
                aliasLabel={aliasLabel}
                onAliasLabelChange={setAliasLabel}
                maxTx={maxTx}
                onMaxTxChange={setMaxTx}
                hourlyLimit={hourlyLimit}
                onHourlyLimitChange={setHourlyLimit}
                passphrase={passphrase}
                onPassphraseChange={setPassphrase}
                duressPin={duressPin}
                onDuressPinChange={setDuressPin}
                privacyAccepted={privacyAccepted}
                onPrivacyAcceptedChange={setPrivacyAccepted}
                onOpenPrivacy={() => setShowPrivacy(true)}
                onCreateSession={handleCreateSession}
                session={session}
                vault={vault}
                onDownloadVault={downloadVault}
                onImportVaultFile={handleImportVaultFile}
                onPrintOfflineKit={() => window.print()}
                onOpenRecoveryModal={() => setShowRecovery(true)}
                ksPassphrase={ksPassphrase}
                onKsPassphraseChange={setKsPassphrase}
                onKillSwitch={handleKillSwitch}
                onRegisterGuardian={handleRegisterGuardian}
                onPairTerminal={handlePairTerminal}
                pairedTerminal={pairedTerminal}
                blocks={blocks}
                integrity={integrity}
                onRefreshLedger={refreshLedger}
                onDownloadShiftCutCsv={handleDownloadShiftCutCsv}
                incidents={incidents}
                onResolveIncident={handleResolveIncident}
                onGoComercio={() => setTab('comercio')}
                loading={loading}
              />
            ) : (
              <ComercioView
                role={role}
                mode={mode}
                businessProfile={businessProfile}
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled((v) => !v)}
                session={session}
                pairedTerminal={pairedTerminal}
                onBindPairingPayload={handleBindPairingPayload}
                channel={channel}
                onChannelChange={setChannel}
                amount={amount}
                onAmountChange={setAmount}
                concept={concept}
                onConceptChange={setConcept}
                phonePush={phonePush}
                onPhonePushChange={setPhonePush}
                duressCheckPin={duressCheckPin}
                onDuressCheckPinChange={setDuressCheckPin}
                onCreateIntent={handleCreateIntent}
                onCreateDirectIntents={handleCreateDirectIntents}
                activeIntent={activeIntent}
                onSelectActiveIntent={setActiveIntent}
                recentIntents={recentIntents}
                onRefreshIntents={refreshIntents}
                onSimulateWebhook={handleSimulateWebhook}
                blocks={blocks}
                integrity={integrity}
                onRefreshLedger={refreshLedger}
                onDownloadShiftCutCsv={handleDownloadShiftCutCsv}
                incidents={incidents}
                onResolveIncident={handleResolveIncident}
                loading={loading}
                onGoEscudo={() => setTab('escudo')}
              />
            )}
          </div>
        </main>

        <PrivacyModal open={showPrivacy} onClose={() => setShowPrivacy(false)} />
        <RecoveryModal
          open={showRecovery}
          onClose={() => setShowRecovery(false)}
          session={session}
          mode={mode}
          onImportGuardianFile={handleImportVaultFile}
          onStartClabeChallenge={(sessionId, ownerAlias) => startClabeRecoveryChallenge({ sessionId, ownerAlias })}
          onSimulateRecoveryWebhook={async (challenge) => {
            setLoading(true);
            try {
              await simulateLocalRecoveryWebhook(challenge);
            } finally {
              setLoading(false);
            }
          }}
          onPrintOfflineKit={() => window.print()}
          loading={loading}
        />
      </div>

      {/* Hoja imprimible de emergencia */}
      {session && vault && (
        <section className="print-kit-only p-8 space-y-6">
          <div className="border-b border-stone-900 pb-4">
            <h1 className="text-2xl font-semibold">SelloMX — Hoja de respaldo de emergencia</h1>
            <p className="mt-1 text-xs text-stone-600">
              Guarda esta hoja en un lugar seguro en tu negocio o casa. No muestra tu contraseña en claro.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-6 items-start">
            <div className="border border-stone-900 p-4 inline-block">
              <QRCodeSVG value={printableVaultJson.slice(0, 1200)} size={220} />
            </div>
            <div className="space-y-3 text-xs">
              <p><strong>Folio del negocio:</strong> <span className="font-mono">{session.sessionId}</span></p>
              <p><strong>Negocio o sucursal:</strong> {session.aliasLabel}</p>
              <p><strong>Protección:</strong> Respaldo cifrado localmente en navegador</p>
              <div className="mt-6 border border-dashed border-stone-500 p-4 h-28">
                <p className="text-[11px] text-stone-600">Pista escrita a mano para recordar tu contraseña (opcional):</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
