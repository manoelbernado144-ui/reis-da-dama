import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { formatBrl, parseMoneyInputToCents } from '../lib/format';
import { fetchCarteiraAdmFromSupabase, supabase } from '../lib/supabase';
import {
  type AdminAuthSource,
  fetchDirectAdminControlDashboard,
  isStaticHostApiMissing,
  safeReadJson,
  saveFirestoreAdminCaixaPixKey,
} from '../lib/adminDirect';
import { PlayerAvatar } from './PlayerBadge';
import { AdminHouseEarningsCard } from './AdminHouseEarningsCard';
import { AdminPlatformProfitsSection } from './AdminPlatformProfitsSection';
import type { BadgeTier } from '../types';

export interface AdminUserWithdrawalRow {
  id: string;
  amountCents: number;
  status: 'pending' | 'approved' | 'rejected';
  paymentMethod: 'pix' | 'paypal';
  pixKey: string;
  pixKeyType?: string;
  pixHolderName: string;
  bankInfo?: string;
  paypalEmail: string;
  description: string;
  createdAt: string;
  processedAt: string | null;
}

export interface AdminControlUserRow {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  badge: BadgeTier;
  points?: number;
  balanceCents: number;
  lockedWithdrawCents: number;
  matchesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  totalWonCents: number;
  totalFeesGeneratedCents: number;
  pendingWithdrawalsCount: number;
  withdrawals: AdminUserWithdrawalRow[];
  createdAt: string;
}

export interface AdminTaxaRow {
  id: string;
  userId: string;
  nome: string;
  email: string;
  loserName?: string;
  loserEmail?: string;
  winnerPointsDelta?: number;
  loserPointsDelta?: number;
  valorPartidaCents: number;
  valorTaxaCents: number;
  valorJogadorCents: number;
  gameName: string;
  createdAt: string;
}

export interface AdminControlDashboardData {
  ok: boolean;
  serverTime: string;
  kpis: {
    saldoTaxasCents: number;
    totalTaxasGeradasCents: number;
    totalUsers: number;
    pendingWithdrawalsCount: number;
    pendingWithdrawalsAmountCents: number;
  };
  caixa: {
    saldoTaxasCents: number;
    pixKey: string;
    hasMercadoPagoToken: boolean;
  };
  users: AdminControlUserRow[];
  taxas: AdminTaxaRow[];
}

interface AdminControlDashboardProps {
  adminToken: string;
  authSource?: AdminAuthSource;
  onSessionExpired: (message?: string) => void;
  onDataChanged?: () => void;
}

function formatDateTimePt(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadge(status: AdminUserWithdrawalRow['status']): { label: string; cls: string } {
  if (status === 'approved') {
    return {
      label: 'APROVADO',
      cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300',
    };
  }
  if (status === 'rejected') {
    return {
      label: 'REPROVADO',
      cls: 'border-red-500/45 bg-red-500/15 text-red-300',
    };
  }
  return {
    label: 'PENDENTE',
    cls: 'border-[#FACC15]/55 bg-[#FACC15]/15 text-[#FACC15]',
  };
}

export const AdminControlDashboard: React.FC<AdminControlDashboardProps> = ({
  adminToken,
  authSource = 'api',
  onSessionExpired,
  onDataChanged,
}) => {
  const { currency, currencySymbol, formatMoney, toDisplayCents, toBrlCents } = useCurrency();
  const [data, setData] = useState<AdminControlDashboardData | null>(null);
  const [sbCarteiraSaldoCents, setSbCarteiraSaldoCents] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'pending_withdraw'>('all');
  const [expandedUserIds, setExpandedUserIds] = useState<Record<string, boolean>>({});
  const [processingWithdrawId, setProcessingWithdrawId] = useState<string | null>(null);

  // Caixa ADM (`admin/caixa`) — Pix key & Automatic withdrawal (`sacarTaxasADM`)
  const [pixKeyInput, setPixKeyInput] = useState('');
  const [pixKeyDirty, setPixKeyDirty] = useState(false);
  const [copiedWithdrawKeyId, setCopiedWithdrawKeyId] = useState<string | null>(null);

  async function handleCopyWithdrawPixKey(withdrawId: string, keyValue: string) {
    const clean = keyValue.trim();
    if (!clean) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(clean);
      } else {
        throw new Error('Clipboard unavailable');
      }
      setCopiedWithdrawKeyId(withdrawId);
      window.setTimeout(
        () => setCopiedWithdrawKeyId((prev) => (prev === withdrawId ? null : prev)),
        2200,
      );
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = clean;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedWithdrawKeyId(withdrawId);
        window.setTimeout(
          () => setCopiedWithdrawKeyId((prev) => (prev === withdrawId ? null : prev)),
          2200,
        );
      } catch {
        // ignore
      }
    }
  }
  const [savingPixKey, setSavingPixKey] = useState(false);
  const [withdrawAmountInput, setWithdrawAmountInput] = useState('');
  const [withdrawingAuto, setWithdrawingAuto] = useState(false);

  const fetchControlData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        if (authSource !== 'api') {
          const direct = await fetchDirectAdminControlDashboard();
          setSbCarteiraSaldoCents(direct.caixa.saldoTaxasCents);
          setData(direct);
          if (!pixKeyDirty) {
            setPixKeyInput(direct.caixa.pixKey || '');
          }
          setError(null);
          return;
        }
        const [res, sbSnap] = await Promise.all([
          fetch('/api/admin/dashboard-control', {
            headers: { Authorization: `Bearer ${adminToken}` },
            cache: 'no-store',
          }),
          fetchCarteiraAdmFromSupabase(),
        ]);

        if (sbSnap.ok && sbSnap.saldoCents !== null) {
          setSbCarteiraSaldoCents(sbSnap.saldoCents);
        }

        const parsed = await safeReadJson<AdminControlDashboardData & { error?: string }>(res);
        if (isStaticHostApiMissing(parsed)) {
          const direct = await fetchDirectAdminControlDashboard();
          setData(direct);
          if (!pixKeyDirty) {
            setPixKeyInput(direct.caixa.pixKey || '');
          }
          setError(null);
          return;
        }

        if (res.status === 401 || res.status === 403) {
          onSessionExpired('Sessão do ADM expirada. Faça login novamente.');
          return;
        }
        const json = parsed.data;
        if (!res.ok || !json || !json.ok) {
          if (!silent) setError(json?.error || 'Erro ao carregar dados do Painel ADM.');
          return;
        }
        setData(json);
        if (!pixKeyDirty) {
          setPixKeyInput(json.caixa.pixKey || '');
        }
        setExpandedUserIds((prev) => {
          const next = { ...prev };
          for (const u of json.users) {
            if (u.pendingWithdrawalsCount > 0 && next[u.id] === undefined) {
              next[u.id] = true;
            }
          }
          return next;
        });
      } catch {
        try {
          const direct = await fetchDirectAdminControlDashboard();
          setData(direct);
          if (!pixKeyDirty) {
            setPixKeyInput(direct.caixa.pixKey || '');
          }
          setError(null);
        } catch {
          if (!silent) setError('Falha de conexão ao carregar o Painel ADM.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [adminToken, authSource, onSessionExpired, pixKeyDirty],
  );

  // Real-time auto-refresh every 5 seconds + Supabase Realtime on carteira_adm
  useEffect(() => {
    void fetchControlData(false);
    const id = window.setInterval(() => {
      void fetchControlData(true);
    }, 5000);

    const channel = supabase
      .channel('admin-control-carteira-adm-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'carteira_adm' }, () => {
        void fetchControlData(true);
      })
      .subscribe();

    return () => {
      window.clearInterval(id);
      void supabase.removeChannel(channel);
    };
  }, [fetchControlData]);

  async function handleSavePixKey(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = pixKeyInput.trim();
    if (cleaned.length < 4) {
      setError('Informe uma chave Pix válida (mínimo 4 caracteres).');
      return;
    }
    setSavingPixKey(true);
    setError(null);
    setFeedback(null);
    try {
      if (authSource !== 'api') {
        const fsSave = await saveFirestoreAdminCaixaPixKey(
          cleaned,
          data?.caixa.saldoTaxasCents ?? sbCarteiraSaldoCents ?? 0,
        );
        if (!fsSave.ok) {
          setError(fsSave.error || 'Não foi possível salvar a chave Pix.');
          return;
        }
        setPixKeyDirty(false);
        setFeedback('Chave Pix do caixa ADM salva com sucesso no Firestore.');
        void fetchControlData(true);
        return;
      }
      const res = await fetch('/api/admin/caixa/pix-key', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ pixKey: cleaned }),
      });
      const parsed = await safeReadJson<{ ok?: boolean; pixKey?: string; error?: string }>(res);
      if (isStaticHostApiMissing(parsed)) {
        const fsSave = await saveFirestoreAdminCaixaPixKey(
          cleaned,
          data?.caixa.saldoTaxasCents ?? sbCarteiraSaldoCents ?? 0,
        );
        if (!fsSave.ok) {
          setError(fsSave.error || 'Não foi possível salvar a chave Pix.');
          return;
        }
        setPixKeyDirty(false);
        setFeedback('Chave Pix do caixa ADM salva com sucesso no Firestore.');
        void fetchControlData(true);
        return;
      }
      const json = parsed.data;
      if (!res.ok || !json?.ok) {
        setError(json?.error || 'Não foi possível salvar a chave Pix.');
        return;
      }
      setPixKeyDirty(false);
      setFeedback('Chave Pix do caixa ADM salva com sucesso.');
      void fetchControlData(true);
    } catch {
      setError('Falha de conexão ao salvar chave Pix.');
    } finally {
      setSavingPixKey(false);
    }
  }

  async function handleSacarAutomatico(e: React.FormEvent) {
    e.preventDefault();
    const parsedDisplayCents = parseMoneyInputToCents(withdrawAmountInput);
    let amountCents = toBrlCents(parsedDisplayCents);
    const availableCents = data?.caixa.saldoTaxasCents ?? 0;
    if (currency === 'USD' && availableCents > 0 && parsedDisplayCents === toDisplayCents(availableCents)) {
      amountCents = availableCents;
    }
    const pixKey = pixKeyInput.trim();
    if (amountCents < 100) {
      setError(`Informe um valor de saque de no mínimo ${formatMoney(100)}.`);
      return;
    }
    if (pixKey.length < 4) {
      setError('Cadastre ou informe sua chave Pix antes de clicar em Sacar automático.');
      return;
    }
    setWithdrawingAuto(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/taxas/sacar-automatico', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ amountCents, pixKey }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        refunded?: boolean;
        saldoTaxasCents?: number;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setError(
          json.error ||
            'Erro ao executar saque automático. O valor foi devolvido para saldo_taxas.',
        );
        void fetchControlData(true);
        return;
      }
      setWithdrawAmountInput('');
      setFeedback(
        `Saque automático de ${formatBrl(amountCents)} enviado via Mercado Pago! Novo saldo_taxas: ${formatBrl(json.saldoTaxasCents ?? 0)}.`,
      );
      void fetchControlData(true);
      onDataChanged?.();
    } catch {
      setError('Falha de conexão ao executar saque automático.');
    } finally {
      setWithdrawingAuto(false);
    }
  }

  async function handleApproveWithdrawal(txId: string, userName: string, amountCents: number) {
    setProcessingWithdrawId(txId);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/withdrawals/${encodeURIComponent(txId)}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({}),
      });
      if (res.status === 401 || res.status === 403) {
        onSessionExpired('Sessão do ADM expirada.');
        return;
      }
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'Erro ao aprovar saque.');
        return;
      }
      setFeedback(
        `Saque de ${formatBrl(amountCents)} (${userName}) marcado como APROVADO! Faça o Pix manual pelo Mercado Pago.`,
      );
      void fetchControlData(true);
      onDataChanged?.();
    } catch {
      setError('Falha de conexão ao aprovar saque.');
    } finally {
      setProcessingWithdrawId(null);
    }
  }

  async function handleRejectWithdrawal(txId: string, userName: string, amountCents: number) {
    setProcessingWithdrawId(txId);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/withdrawals/${encodeURIComponent(txId)}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
      });
      if (res.status === 401 || res.status === 403) {
        onSessionExpired('Sessão do ADM expirada.');
        return;
      }
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'Erro ao reprovar saque.');
        return;
      }
      setFeedback(
        `Saque de ${formatBrl(amountCents)} (${userName}) REPROVADO. Valor devolvido automaticamente ao saldo do jogador.`,
      );
      void fetchControlData(true);
      onDataChanged?.();
    } catch {
      setError('Falha de conexão ao reprovar saque.');
    } finally {
      setProcessingWithdrawId(null);
    }
  }

  function toggleUserExpand(userId: string) {
    setExpandedUserIds((prev) => ({ ...prev, [userId]: !prev[userId] }));
  }

  const allUsers = data?.users ?? [];
  const q = search.trim().toLowerCase();
  const filteredUsers = allUsers.filter((u) => {
    if (userFilter === 'pending_withdraw' && u.pendingWithdrawalsCount === 0) return false;
    if (!q) return true;
    return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
  });

  const saldoTaxasCents =
    sbCarteiraSaldoCents !== null ? sbCarteiraSaldoCents : (data?.kpis.saldoTaxasCents ?? 0);

  return (
    <div className="mt-6 space-y-6">
      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
          {feedback}
        </div>
      )}

      {/* 1. TOPO DA TELA PRINCIPAL DO ADM: 3 KPIs Principais */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border-2 border-[#FACC15]/50 bg-[#0D0D0F] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold tracking-wider text-[#FACC15] uppercase">
              Saldo Carteira ADM · Taxas (10%)
            </span>
            <Coins className="h-5 w-5 text-[#FACC15]" />
          </div>
          <div className="font-mono-num mt-2 text-3xl font-extrabold text-white">
            {formatMoney(saldoTaxasCents)}
          </div>
          <div className="mt-1.5 text-[11px] text-zinc-400">
            {sbCarteiraSaldoCents !== null ? (
              <>
                Saldo ao vivo da tabela <span className="font-mono text-emerald-300">carteira_adm</span>{' '}
                (Supabase)
              </>
            ) : (
              <>
                Total acumulado em partidas: {formatMoney(data?.kpis.totalTaxasGeradasCents ?? 0)} ·{' '}
                <span className="font-mono text-zinc-300">carteira_adm</span>
              </>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold tracking-wider text-zinc-400 uppercase">
              Total de Usuários
            </span>
            <Users className="h-5 w-5 text-sky-400" />
          </div>
          <div className="font-mono-num mt-2 text-3xl font-extrabold text-white">
            {data?.kpis.totalUsers ?? 0}
          </div>
          <div className="mt-1.5 text-[11px] text-emerald-400">
            Atualização automática em tempo real (5s)
          </div>
        </div>

        <div className="rounded-2xl border border-[#FACC15]/35 bg-[#0D0D0F] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold tracking-wider text-zinc-400 uppercase">
              Total de Saques Pendentes
            </span>
            <Clock className="h-5 w-5 text-[#FACC15]" />
          </div>
          <div className="font-mono-num mt-2 text-3xl font-extrabold text-[#FACC15]">
            {data?.kpis.pendingWithdrawalsCount ?? 0}
          </div>
          <div className="mt-1.5 text-[11px] text-zinc-400">
            Valor travado aguardando ADM:{' '}
            <span className="font-mono-num font-bold text-white">
              {formatMoney(data?.kpis.pendingWithdrawalsAmountCents ?? 0)}
            </span>
          </div>
        </div>
      </div>

      {/* 1A. COMISSÃO E LUCROS DA PLATAFORMA (`platform_settings`, `admin_profit_summary`, `admin_ledger`) */}
      <AdminPlatformProfitsSection
        adminToken={adminToken}
        authSource={authSource}
        onSessionExpired={onSessionExpired}
      />

      {/* 1B. LUCRO TOTAL DA CASA (10%) + HISTÓRICO POR PARTIDA (`admin_earnings`) */}
      <AdminHouseEarningsCard
        adminToken={adminToken}
        authSource={authSource}
        onSessionExpired={onSessionExpired}
      />

      {/* 2. CAIXA ADM (`admin/caixa`) — Chave Pix + Botão Sacar Automático (`sacarTaxasADM`) */}
      <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div>
            <h2 className="font-display text-xl font-extrabold text-white uppercase">
              Caixa de Taxas ADM &amp; Saque Automático
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              10% de cada partida vai automaticamente para <span className="font-mono text-zinc-200">saldo_taxas</span>. O saque automático usa{' '}
              <span className="font-mono text-zinc-200">sacarTaxasADM</span> com o token do Mercado Pago nas variáveis de ambiente e devolve o valor automaticamente em caso de erro.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchControlData(false)}
            disabled={loading}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 hover:bg-zinc-900"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#FACC15] ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar Agora</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Chave Pix Cadastrada */}
          <form
            onSubmit={handleSavePixKey}
            className="rounded-xl border border-zinc-800 bg-zinc-950 p-4"
          >
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#FACC15] uppercase">
              <KeyRound className="h-4 w-4" />
              <span>Minha Chave Pix Cadastrada</span>
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={pixKeyInput}
                onChange={(e) => {
                  setPixKeyInput(e.target.value);
                  setPixKeyDirty(true);
                }}
                placeholder="CPF, E-mail, Telefone ou Chave Aleatória"
                className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-black px-3 py-2.5 text-xs text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingPixKey}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#FACC15]/50 bg-[#FACC15]/15 px-4 text-xs font-extrabold text-[#FACC15] uppercase hover:bg-[#FACC15] hover:text-black disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingPixKey ? 'Salvando...' : 'Salvar Chave'}</span>
              </button>
            </div>
          </form>

          {/* Saque Automático (`sacarTaxasADM`) */}
          <form
            onSubmit={handleSacarAutomatico}
            className="rounded-xl border border-zinc-800 bg-zinc-950 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-400 uppercase">
                <Wallet className="h-4 w-4" />
                <span>Sacar Automático (Mercado Pago)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const displayCents = toDisplayCents(saldoTaxasCents);
                  setWithdrawAmountInput(
                    currency === 'BRL'
                      ? (displayCents / 100).toFixed(2).replace('.', ',')
                      : (displayCents / 100).toFixed(2),
                  );
                }}
                className="text-[11px] font-bold text-[#FACC15] hover:underline"
              >
                Usar total ({formatMoney(saldoTaxasCents)})
              </button>
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs font-bold text-[#FACC15]">
                  {currencySymbol}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={withdrawAmountInput}
                  onChange={(e) => setWithdrawAmountInput(e.target.value)}
                  placeholder={currency === 'BRL' ? '0,00' : '0.00'}
                  className="font-mono-num w-full rounded-lg border border-zinc-800 bg-black py-2.5 pr-3 pl-11 text-xs font-bold text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={withdrawingAuto || saldoTaxasCents < 100}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308] disabled:opacity-50"
              >
                <ArrowUpRight className="h-4 w-4" />
                <span>{withdrawingAuto ? 'Processando...' : 'Sacar automático'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* 3. LISTA DE TODOS OS USUÁRIOS EM TEMPO REAL + SAQUES DENTRO DE CADA USUÁRIO */}
      <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div>
            <h2 className="font-display text-xl font-extrabold text-white uppercase">
              Todos os Usuários &amp; Saques Individuais ({filteredUsers.length})
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Saldo fictício, partidas, vitórias, derrotas, total ganho, taxas 10% geradas e aprovação de saques (somente o ADM aprova/reprova).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar nome ou e-mail..."
                className="min-h-[38px] rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pr-3 pl-8 text-xs text-white placeholder-zinc-500 focus:border-[#FACC15] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setUserFilter('all')}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-bold ${
                userFilter === 'all'
                  ? 'bg-[#FACC15] text-black'
                  : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
              }`}
            >
              Todos ({allUsers.length})
            </button>
            <button
              type="button"
              onClick={() => setUserFilter('pending_withdraw')}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-bold ${
                userFilter === 'pending_withdraw'
                  ? 'bg-[#FACC15] text-black'
                  : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
              }`}
            >
              Com Saque Pendente ({allUsers.filter((u) => u.pendingWithdrawalsCount > 0).length})
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-800">
          <table className="w-full min-w-[1060px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-950 text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                <th className="px-3 py-3">Nome</th>
                <th className="px-3 py-3">Email</th>
                <th className="px-3 py-3 text-right">Saldo Fictício (Auto)</th>
                <th className="px-3 py-3 text-right">Saldo em R$</th>
                <th className="px-3 py-3 text-center">Jogou</th>
                <th className="px-3 py-3 text-center">Ganhou</th>
                <th className="px-3 py-3 text-center">Perdeu</th>
                <th className="px-3 py-3 text-right">Total Ganho (90%)</th>
                <th className="px-3 py-3 text-right">Taxas 10% ADM</th>
                <th className="px-3 py-3 text-right">Saques</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-zinc-400">
                    Nenhum usuário encontrado para o filtro selecionado.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isExpanded = Boolean(expandedUserIds[u.id]);
                  const fictitiousPoints =
                    typeof u.points === 'number' ? u.points : u.wins * 3 + u.draws;
                  return (
                    <React.Fragment key={u.id}>
                      <tr className="bg-[#0D0D0F] transition-colors hover:bg-zinc-900/50">
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <PlayerAvatar
                              name={u.name}
                              avatarUrl={u.avatarUrl}
                              badge={u.badge}
                              size="sm"
                              seed={u.id}
                            />
                            <div className="font-bold text-white">{u.name}</div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-zinc-300">{u.email}</td>
                        <td className="font-mono-num px-3 py-3 text-right">
                          <div className="font-extrabold text-[#FACC15]">
                            {fictitiousPoints} pts
                          </div>
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right">
                          <div className="font-extrabold text-white">
                            {formatMoney(u.balanceCents)}
                          </div>
                          {u.lockedWithdrawCents > 0 && (
                            <div className="text-[10px] font-bold text-[#FACC15]">
                              Travado: {formatMoney(u.lockedWithdrawCents)}
                            </div>
                          )}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-center font-bold text-zinc-200">
                          {u.matchesPlayed}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-center font-bold text-emerald-400">
                          {u.wins}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-center font-bold text-red-400">
                          {u.losses}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right font-bold text-emerald-300">
                          {formatMoney(u.totalWonCents)}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right font-extrabold text-[#FACC15]">
                          {formatMoney(u.totalFeesGeneratedCents)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleUserExpand(u.id)}
                            className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 text-[11px] font-extrabold transition-colors ${
                              u.pendingWithdrawalsCount > 0
                                ? 'border-[#FACC15]/60 bg-[#FACC15]/15 text-[#FACC15]'
                                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:text-white'
                            }`}
                          >
                            <span>
                              {u.pendingWithdrawalsCount > 0
                                ? `${u.pendingWithdrawalsCount} Pendente${u.pendingWithdrawalsCount > 1 ? 's' : ''}`
                                : `Saques (${u.withdrawals.length})`}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
                      </tr>

                      {/* Lista de Saques DENTRO do Usuário */}
                      {isExpanded && (
                        <tr className="bg-zinc-950/90">
                          <td colSpan={10} className="px-4 py-3.5">
                            <div className="rounded-xl border border-zinc-800 bg-black/70 p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                                <div className="text-[11px] font-extrabold tracking-wider text-zinc-300 uppercase">
                                  Saques de {u.name} ({u.withdrawals.length})
                                </div>
                                <div className="text-[11px] text-zinc-500">
                                  Aprovar mantém o saldo descontado (faça o Pix manual no Mercado Pago) · Reprovar devolve o valor travado ao saldo
                                </div>
                              </div>

                              {u.withdrawals.length === 0 ? (
                                <div className="py-3 text-xs text-zinc-500">
                                  Este usuário ainda não solicitou nenhum saque.
                                </div>
                              ) : (
                                <div className="mt-2.5 space-y-2">
                                  {u.withdrawals.map((w) => {
                                    const badge = statusBadge(w.status);
                                    const isBusy = processingWithdrawId === w.id;
                                    return (
                                      <div
                                        key={w.id}
                                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800/90 bg-zinc-950 px-3.5 py-2.5"
                                      >
                                        <div className="min-w-0 flex-1 space-y-0.5">
                                          <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-mono-num text-sm font-extrabold text-white">
                                              {formatMoney(w.amountCents)}
                                            </span>
                                            <span
                                              className={`rounded border px-2 py-0.5 text-[10px] font-extrabold uppercase ${badge.cls}`}
                                            >
                                              {badge.label}
                                            </span>
                                            <span className="font-mono-num text-[11px] text-zinc-500">
                                              {formatDateTimePt(w.createdAt)}
                                            </span>
                                          </div>
                                          <div className="space-y-1 text-[11px] break-words text-zinc-400">
                                            {w.paymentMethod === 'paypal' ? (
                                              <div>
                                                PayPal:{' '}
                                                <span className="font-mono font-bold break-all select-all text-white">
                                                  {w.paypalEmail}
                                                </span>
                                              </div>
                                            ) : (
                                              <>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15] uppercase">
                                                    {w.pixKeyType || 'Pix'}
                                                  </span>
                                                  <span className="font-mono text-xs font-bold break-all select-all text-white">
                                                    {w.pixKey}
                                                  </span>
                                                </div>
                                                {w.pixHolderName && (
                                                  <div className="text-zinc-400">
                                                    Titular: <span className="text-zinc-200">{w.pixHolderName}</span>
                                                  </div>
                                                )}
                                                {w.bankInfo && (
                                                  <div className="text-zinc-400">
                                                    Dados bancários: <span className="text-zinc-200">{w.bankInfo}</span>
                                                  </div>
                                                )}
                                              </>
                                            )}
                                          </div>
                                        </div>

                                        {w.status === 'pending' && (
                                          <div className="flex flex-wrap items-center gap-2">
                                            {(w.paymentMethod === 'paypal' ? w.paypalEmail : w.pixKey) && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  void handleCopyWithdrawPixKey(
                                                    w.id,
                                                    w.paymentMethod === 'paypal' ? w.paypalEmail : w.pixKey,
                                                  )
                                                }
                                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#FACC15]/50 bg-[#FACC15]/15 px-3 text-[11px] font-extrabold text-[#FACC15] uppercase transition-colors hover:bg-[#FACC15] hover:text-black"
                                              >
                                                {copiedWithdrawKeyId === w.id ? (
                                                  <>
                                                    <Check className="h-3.5 w-3.5" />
                                                    <span>Copiado!</span>
                                                  </>
                                                ) : (
                                                  <>
                                                    <Copy className="h-3.5 w-3.5" />
                                                    <span>Copiar Chave</span>
                                                  </>
                                                )}
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() =>
                                                void handleApproveWithdrawal(
                                                  w.id,
                                                  u.name,
                                                  w.amountCents,
                                                )
                                              }
                                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-500 px-3 text-[11px] font-extrabold text-black uppercase transition-colors hover:bg-emerald-400 disabled:opacity-50"
                                            >
                                              <Check className="h-3.5 w-3.5" />
                                              <span>{isBusy ? '...' : 'APROVAR'}</span>
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() =>
                                                void handleRejectWithdrawal(
                                                  w.id,
                                                  u.name,
                                                  w.amountCents,
                                                )
                                              }
                                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-500/50 bg-red-500/15 px-3 text-[11px] font-extrabold text-red-300 uppercase transition-colors hover:bg-red-500 hover:text-white disabled:opacity-50"
                                            >
                                              <X className="h-3.5 w-3.5" />
                                              <span>{isBusy ? '...' : 'REPROVAR'}</span>
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. HISTÓRICO DE TAXAS POR PARTIDA (`admin/taxas` — 10% ADM / 90% JOGADOR) */}
      <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
        <div className="border-b border-zinc-800 pb-4">
          <h2 className="font-display text-xl font-extrabold text-white uppercase">
            Histórico de Taxas por Partida (<span className="font-mono text-[#FACC15]">admin/taxas</span>)
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Regra automática: vencedor leva 90% no saldo fictício e 10% vai automaticamente para o caixa do ADM.
          </p>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-800">
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-950 text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                <th className="px-3 py-3">Data e Hora</th>
                <th className="px-3 py-3">Vencedor (90%)</th>
                <th className="px-3 py-3">Perdedor (Desconto)</th>
                <th className="px-3 py-3 text-right">Valor da Partida</th>
                <th className="px-3 py-3 text-right">Taxa ADM (10%)</th>
                <th className="px-3 py-3 text-right">Jogador (90%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {(data?.taxas ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                    Nenhuma taxa de partida registrada ainda. Assim que uma partida terminar, os 10% do ADM e os 90% do jogador aparecerão aqui automaticamente.
                  </td>
                </tr>
              ) : (
                (data?.taxas ?? []).map((tx) => (
                  <tr key={tx.id} className="hover:bg-zinc-900/50">
                    <td className="font-mono-num px-3 py-3 whitespace-nowrap text-zinc-300">
                      {formatDateTimePt(tx.createdAt)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-bold text-white">{tx.nome}</div>
                      <div className="text-[11px] text-zinc-400">{tx.email || '—'}</div>
                      {typeof tx.winnerPointsDelta === 'number' && tx.winnerPointsDelta > 0 && (
                        <div className="font-mono-num text-[11px] font-bold text-emerald-400">
                          +{tx.winnerPointsDelta} pts (saldo fictício)
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {tx.loserName ? (
                        <>
                          <div className="font-semibold text-zinc-200">{tx.loserName}</div>
                          {tx.loserEmail && (
                            <div className="text-[11px] text-zinc-500">{tx.loserEmail}</div>
                          )}
                          {typeof tx.loserPointsDelta === 'number' && tx.loserPointsDelta < 0 && (
                            <div className="font-mono-num text-[11px] font-bold text-red-400">
                              {tx.loserPointsDelta} pts (descontado)
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="text-zinc-500">—</span>
                      )}
                    </td>
                    <td className="font-mono-num px-3 py-3 text-right text-zinc-200">
                      {formatMoney(tx.valorPartidaCents)}
                    </td>
                    <td className="font-mono-num px-3 py-3 text-right font-extrabold text-[#FACC15]">
                      +{formatMoney(tx.valorTaxaCents)}
                    </td>
                    <td className="font-mono-num px-3 py-3 text-right font-bold text-emerald-400">
                      {formatMoney(tx.valorJogadorCents)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
