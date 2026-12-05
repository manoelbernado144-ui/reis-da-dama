import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { formatBrl, parseMoneyInputToCents } from '../lib/format';
import { fetchCarteiraAdmFromSupabase, supabase } from '../lib/supabase';
import {
  type AdminAuthSource,
  fetchDirectAdminCarteiraAdm,
  isStaticHostApiMissing,
  safeReadJson,
} from '../lib/adminDirect';
import type { CarteiraAdmData, CarteiraAdmMovement } from '../types';

interface AdminCarteiraAdmPanelProps {
  adminToken: string;
  authSource?: AdminAuthSource;
  onSessionExpired: (message?: string) => void;
}

function formatDateTimeBr(iso: string): string {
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

function statusText(status: CarteiraAdmMovement['status']): { label: string; cls: string } {
  if (status === 'concluido') {
    return { label: 'Concluído', cls: 'text-emerald-400' };
  }
  if (status === 'erro') {
    return { label: 'Estornado / Erro', cls: 'text-red-400' };
  }
  return { label: 'Pendente', cls: 'text-[#FACC15]' };
}

export const AdminCarteiraAdmPanel: React.FC<AdminCarteiraAdmPanelProps> = ({
  adminToken,
  authSource = 'api',
  onSessionExpired,
}) => {
  const { currency, currencySymbol, formatMoney, toDisplayCents, toBrlCents } = useCurrency();
  const [data, setData] = useState<CarteiraAdmData | null>(null);
  const [sbCarteiraSaldoCents, setSbCarteiraSaldoCents] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [destinoInput, setDestinoInput] = useState('');
  const [destinoDirty, setDestinoDirty] = useState(false);
  const [savingDestino, setSavingDestino] = useState(false);

  const [withdrawInput, setWithdrawInput] = useState('');
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
  const [testingPaypal, setTestingPaypal] = useState(false);

  const [filterType, setFilterType] = useState<'all' | 'entrada' | 'saida'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const fetchCarteiraAdm = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        if (authSource !== 'api') {
          const direct = await fetchDirectAdminCarteiraAdm();
          setSbCarteiraSaldoCents(direct.saldoCents);
          setData(direct);
          if (!destinoDirty) {
            setDestinoInput(direct.destinoEmail || '');
          }
          setError(null);
          return;
        }
        const [apiRes, sbSnap] = await Promise.all([
          fetch('/api/admin/carteira-adm', {
            headers: { Authorization: `Bearer ${adminToken}` },
            cache: 'no-store',
          }),
          fetchCarteiraAdmFromSupabase(),
        ]);

        if (sbSnap.ok && sbSnap.saldoCents !== null) {
          setSbCarteiraSaldoCents(sbSnap.saldoCents);
        }

        const parsed = await safeReadJson<CarteiraAdmData & { error?: string }>(apiRes);
        if (isStaticHostApiMissing(parsed)) {
          const direct = await fetchDirectAdminCarteiraAdm();
          setData(direct);
          if (!destinoDirty) {
            setDestinoInput(direct.destinoEmail || '');
          }
          setError(null);
          return;
        }

        if (apiRes.status === 401 || apiRes.status === 403) {
          onSessionExpired('Sessão do ADM expirada. Faça login novamente.');
          return;
        }
        const json = parsed.data;
        if (!apiRes.ok || !json || !json.ok) {
          if (!silent && !(sbSnap.ok && sbSnap.saldoCents !== null)) {
            setError(json?.error || 'Erro ao carregar a Carteira ADM.');
          }
          return;
        }
        const mergedSaldoCents =
          sbSnap.ok && sbSnap.saldoCents !== null ? sbSnap.saldoCents : json.saldoCents;
        const mergedDestino = sbSnap.destinoEmail || json.destinoEmail || '';
        setData({
          ...json,
          saldoCents: mergedSaldoCents,
          destinoEmail: mergedDestino,
          supabaseSynced: Boolean(json.supabaseSynced || sbSnap.ok),
        });
        if (!destinoDirty) {
          setDestinoInput(mergedDestino);
        }
      } catch {
        try {
          const direct = await fetchDirectAdminCarteiraAdm();
          setData(direct);
          if (!destinoDirty) {
            setDestinoInput(direct.destinoEmail || '');
          }
          setError(null);
        } catch {
          if (!silent) setError('Falha de conexão ao carregar a Carteira ADM.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [adminToken, authSource, onSessionExpired, destinoDirty],
  );

  useEffect(() => {
    void fetchCarteiraAdm(false);
    const intervalId = window.setInterval(() => {
      void fetchCarteiraAdm(true);
    }, 8000);

    const channel = supabase
      ? supabase
          .channel('admin-carteira-adm-live')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'carteira_adm' }, () => {
            void fetchCarteiraAdm(true);
          })
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'carteira_adm_movimentacoes' },
            () => {
              void fetchCarteiraAdm(true);
            },
          )
          .subscribe()
      : null;

    return () => {
      window.clearInterval(intervalId);
      if (channel && supabase) {
        void supabase.removeChannel(channel);
      }
    };
  }, [fetchCarteiraAdm]);

  async function handleSaveDestino(e: React.FormEvent) {
    e.preventDefault();
    const email = destinoInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Informe um e-mail PayPal de destino válido.');
      return;
    }
    setSavingDestino(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/carteira-adm/destino', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ destinoEmail: email }),
      });
      if (res.status === 401 || res.status === 403) {
        onSessionExpired('Sessão do ADM expirada. Faça login novamente.');
        return;
      }
      const json = (await res.json()) as { ok?: boolean; destinoEmail?: string; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Não foi possível salvar a conta destino.');
        return;
      }
      setDestinoDirty(false);
      setFeedback(`Conta destino PayPal atualizada para ${json.destinoEmail}.`);
      void fetchCarteiraAdm(true);
    } catch {
      setError('Falha de conexão ao salvar conta destino.');
    } finally {
      setSavingDestino(false);
    }
  }

  async function handleWithdrawSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsedDisplayCents = parseMoneyInputToCents(withdrawInput);
    let amountCents = toBrlCents(parsedDisplayCents);
    if (data && currency === 'USD') {
      const maxDisplayCents = toDisplayCents(data.saldoCents);
      if (parsedDisplayCents === maxDisplayCents) {
        amountCents = data.saldoCents;
      }
    }
    const destinoEmail = destinoInput.trim().toLowerCase();
    if (amountCents < 100) {
      setError(`Informe um valor de saque de no mínimo ${formatMoney(100)}.`);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destinoEmail)) {
      setError('Informe ou salve um e-mail PayPal de destino válido antes de sacar.');
      return;
    }
    if (data && amountCents > data.saldoCents) {
      setError(`Valor superior ao saldo disponível (${formatMoney(data.saldoCents)}).`);
      return;
    }

    setSubmittingWithdraw(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/carteira-adm/sacar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ amountCents, destinoEmail }),
      });
      if (res.status === 401 || res.status === 403) {
        onSessionExpired('Sessão do ADM expirada. Faça login novamente.');
        return;
      }
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        payoutBatchId?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Não foi possível concluir o saque via PayPal.');
        void fetchCarteiraAdm(true);
        return;
      }
      setWithdrawInput('');
      setFeedback(
        json.payoutBatchId
          ? `${json.message} (Lote PayPal: ${json.payoutBatchId})`
          : json.message || 'Saque enviado com sucesso para a conta destino.',
      );
      void fetchCarteiraAdm(true);
    } catch {
      setError('Falha de conexão ao solicitar saque para a conta destino.');
    } finally {
      setSubmittingWithdraw(false);
    }
  }

  function applyQuickPercentage(pct: number) {
    if (!data || data.saldoCents <= 0) return;
    const brlCents = Math.floor((data.saldoCents * pct) / 100);
    if (brlCents < 100) return;
    const displayCents = toDisplayCents(brlCents);
    const formatted =
      currency === 'BRL'
        ? (displayCents / 100).toFixed(2).replace('.', ',')
        : (displayCents / 100).toFixed(2);
    setWithdrawInput(formatted);
    setError(null);
  }

  const filteredMovements = useMemo(() => {
    const list = data?.movimentacoes ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((m) => {
      if (filterType !== 'all' && m.tipo !== filterType) return false;
      if (!q) return true;
      return (
        m.descricao.toLowerCase().includes(q) ||
        (m.destino || '').toLowerCase().includes(q) ||
        (m.referencia || '').toLowerCase().includes(q)
      );
    });
  }, [data, filterType, searchQuery]);

  const saldoCents = sbCarteiraSaldoCents !== null ? sbCarteiraSaldoCents : (data?.saldoCents ?? 0);

  async function handleTestPayPalLive() {
    setTestingPaypal(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/carteira-adm/test-paypal', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onSessionExpired('Sessão do ADM expirada. Faça login novamente.');
        return;
      }
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        apiBase?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || json.message || 'Falha ao autenticar no PayPal Produção (Live).');
        return;
      }
      setFeedback(
        `${json.message || 'Autenticado com sucesso no PayPal Produção (Live).'} (${json.apiBase || 'https://api-m.paypal.com'})`,
      );
      void fetchCarteiraAdm(true);
    } catch {
      setError('Falha de conexão ao testar a autenticação PayPal Live.');
    } finally {
      setTestingPaypal(false);
    }
  }

  return (
    <div className="mt-6 space-y-6">
      {/* Cabeçalho da Carteira ADM */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-white">Carteira ADM · PayPal</h2>
          <p className="mt-1 text-xs text-zinc-400">
            Exibição em {currency === 'BRL' ? 'Reais (R$)' : 'Dólar (US$)'} · PayPal Produção (Live){' '}
            {data ? (data.paypalConfigured ? '· Credenciais detectadas' : '· Aguardando credenciais') : '—'}{' '}
            · Atualização automática
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void handleTestPayPalLive()}
            disabled={testingPaypal}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-[#0D0D0F] px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:border-[#FACC15] hover:text-[#FACC15] disabled:opacity-60"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">
              {testingPaypal ? 'Testando PayPal...' : 'Testar PayPal Live'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void fetchCarteiraAdm(false)}
            disabled={loading}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-[#0D0D0F] px-4 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:border-zinc-700 hover:text-white disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="whitespace-nowrap">Atualizar Saldo</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-300">
          {error}
        </div>
      )}

      {feedback && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-300">
          <Check className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Métricas Principais (R$ / US$ com números tabulares) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#FACC15]/35 bg-[#0D0D0F] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Saldo Disponível ({currency})</span>
            <Wallet className="h-4 w-4 text-[#FACC15]" />
          </div>
          <div className="mt-3 font-mono text-3xl font-bold tracking-tight text-[#FACC15] tabular-nums">
            {loading && !data ? '—' : formatMoney(saldoCents)}
          </div>
          {currency === 'USD' && data && (
            <div className="mt-1 font-mono text-[11px] text-zinc-400 tabular-nums">
              Base Supabase: {formatBrl(saldoCents)}
            </div>
          )}
          <p className="mt-1.5 text-xs text-zinc-500">
            {sbCarteiraSaldoCents !== null
              ? 'Saldo atualizado ao vivo da tabela carteira_adm (Supabase)'
              : 'Disponível para transferência imediata via PayPal'}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Total de Entradas ({currency})</span>
            <ArrowDownLeft className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-3 font-mono text-2xl font-bold tracking-tight text-emerald-400 tabular-nums">
            {loading && !data ? '—' : formatMoney(data?.totalEntradasCents ?? 0)}
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Pagamentos confirmados e creditados na carteira
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Total de Saídas ({currency})</span>
            <ArrowUpRight className="h-4 w-4 text-zinc-300" />
          </div>
          <div className="mt-3 font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
            {loading && !data ? '—' : formatMoney(data?.totalSaidasCents ?? 0)}
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Retiradas enviadas para a conta destino configurada
          </p>
        </div>
      </div>

      {/* Formulário de Saque + Configuração da Conta Destino */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-5">
          <h3 className="text-base font-bold text-white">Sacar para Conta Destino</h3>
          <p className="mt-1 text-xs text-zinc-400">
            Envia o valor diretamente do saldo PayPal para o e-mail de destino configurado e desconta da carteira_adm.
          </p>

          <form onSubmit={handleSaveDestino} className="mt-4 space-y-2 border-b border-zinc-800/80 pb-4">
            <label htmlFor="carteira-adm-destino" className="block text-xs font-medium text-zinc-300">
              Conta / E-mail PayPal de Destino
            </label>
            <div className="flex gap-2">
              <input
                id="carteira-adm-destino"
                type="email"
                required
                value={destinoInput}
                onChange={(e) => {
                  setDestinoInput(e.target.value);
                  setDestinoDirty(true);
                }}
                placeholder="seuemail@paypal.com"
                className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white focus:border-[#FACC15] focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingDestino}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 text-xs font-semibold text-white transition-colors hover:border-[#FACC15] hover:text-[#FACC15] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span className="whitespace-nowrap">{savingDestino ? 'Salvando...' : 'Salvar'}</span>
              </button>
            </div>
          </form>

          <form onSubmit={handleWithdrawSubmit} className="mt-4 space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="carteira-adm-valor" className="text-xs font-medium text-zinc-300">
                  Valor do Saque ({currencySymbol})
                </label>
                <div className="flex items-center gap-1.5">
                  {[25, 50, 100].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={saldoCents < 100}
                      onClick={() => applyQuickPercentage(pct)}
                      className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px] font-semibold text-zinc-300 transition-colors hover:border-[#FACC15] hover:text-[#FACC15] disabled:opacity-40"
                    >
                      {pct === 100 ? 'Tudo' : `${pct}%`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-mono text-sm font-bold text-[#FACC15]">
                  {currencySymbol}
                </span>
                <input
                  id="carteira-adm-valor"
                  type="text"
                  inputMode="decimal"
                  value={withdrawInput}
                  onChange={(e) => setWithdrawInput(e.target.value)}
                  placeholder={currency === 'BRL' ? '0,00' : '0.00'}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2.5 pr-4 pl-12 font-mono text-base font-bold text-white tabular-nums focus:border-[#FACC15] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submittingWithdraw || saldoCents < 100}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-bold text-black transition-colors hover:bg-[#EAB308] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4 shrink-0" />
              <span className="whitespace-nowrap">
                {submittingWithdraw ? 'Enviando Saque...' : 'Sacar para Conta Destino'}
              </span>
            </button>

            {data && !data.paypalConfigured && (
              <p className="text-xs leading-relaxed text-zinc-400">
                Configure <span className="font-mono text-zinc-200">PAYPAL_CLIENT_ID</span> e{' '}
                <span className="font-mono text-zinc-200">PAYPAL_CLIENT_SECRET</span> nos Secrets do servidor para ativar envios reais via PayPal Payouts. Em caso de falha, o saldo permanece preservado automaticamente.
              </p>
            )}
          </form>
        </div>

        {/* Histórico de Entradas e Saídas */}
        <div className="flex flex-col rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-7">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-bold text-white">Histórico de Entradas e Saídas</h3>
              <p className="mt-0.5 text-xs text-zinc-400">
                {filteredMovements.length} registro{filteredMovements.length === 1 ? '' : 's'} exibido
                {filteredMovements.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-zinc-950 p-1">
                {(['all', 'entrada', 'saida'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setFilterType(kind)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      filterType === kind
                        ? 'bg-[#FACC15] text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {kind === 'all' ? 'Todas' : kind === 'entrada' ? 'Entradas' : 'Saídas'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por descrição, destino ou lote PayPal..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pr-3 pl-9 text-xs text-white focus:border-[#FACC15] focus:outline-none"
            />
          </div>

          <div className="mt-4 flex-1 overflow-x-auto">
            {loading && !data ? (
              <div className="space-y-2 py-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 animate-pulse rounded-lg bg-zinc-900/70" />
                ))}
              </div>
            ) : filteredMovements.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-800 px-4 py-10 text-center">
                <p className="text-sm font-semibold text-zinc-300">
                  Nenhuma movimentação registrada ainda
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Assim que pagamentos forem confirmados ou saques forem disparados, o extrato aparecerá aqui automaticamente.
                </p>
              </div>
            ) : (
              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400">
                    <th className="py-2.5 pr-3 font-semibold">Data / Hora</th>
                    <th className="py-2.5 pr-3 font-semibold">Tipo</th>
                    <th className="py-2.5 pr-3 font-semibold">Descrição / Destino</th>
                    <th className="py-2.5 pr-3 font-semibold">Status</th>
                    <th className="py-2.5 text-right font-semibold">Valor ({currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {filteredMovements.map((m) => {
                    const st = statusText(m.status);
                    const isEntrada = m.tipo === 'entrada';
                    return (
                      <tr key={m.id} className="transition-colors hover:bg-zinc-900/40">
                        <td className="py-3 pr-3 font-mono text-[11px] whitespace-nowrap text-zinc-400 tabular-nums">
                          {formatDateTimeBr(m.createdAt)}
                        </td>
                        <td className="py-3 pr-3 font-semibold whitespace-nowrap text-zinc-200">
                          {isEntrada ? 'Entrada' : 'Saída'}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-zinc-100">{m.descricao}</div>
                          {(m.destino || m.referencia) && (
                            <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                              {[m.destino, m.referencia].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className={`py-3 pr-3 font-semibold whitespace-nowrap ${st.cls}`}>
                          {st.label}
                        </td>
                        <td
                          className={`py-3 text-right font-mono font-bold whitespace-nowrap tabular-nums ${
                            isEntrada
                              ? 'text-emerald-400'
                              : m.status === 'erro'
                                ? 'text-zinc-500 line-through'
                                : 'text-red-300'
                          }`}
                        >
                          {isEntrada ? '+' : '-'} {formatMoney(m.valorCents)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
