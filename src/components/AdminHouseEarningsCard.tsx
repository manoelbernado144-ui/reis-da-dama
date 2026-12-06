import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Coins, DollarSign, RefreshCw, Search, TrendingUp } from 'lucide-react';
import {
  type AdminHouseEarningRow,
  fetchAdminEarningsFromSupabase,
  normalizeAdminEarningRow,
  summarizeAdminEarnings,
} from '../lib/adminEarnings';
import {
  type AdminAuthSource,
  isStaticHostApiMissing,
  safeReadJson,
} from '../lib/adminDirect';
import { useCurrency } from '../lib/currency';
import {
  F1_DEFAULT_BRL_PER_USD,
  formatF1Brl,
  formatF1Currency,
  formatF1Usd,
  sanitizeF1Rate,
} from '../lib/f1Betting';
import { supabase } from '../lib/supabase';

interface AdminHouseEarningsCardProps {
  adminToken: string;
  authSource?: AdminAuthSource;
  onSessionExpired?: (msg: string) => void;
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

export const AdminHouseEarningsCard: React.FC<AdminHouseEarningsCardProps> = ({
  adminToken,
  authSource = 'api',
  onSessionExpired,
}) => {
  const { exchangeRate } = useCurrency();
  const liveRate = sanitizeF1Rate(exchangeRate || F1_DEFAULT_BRL_PER_USD);

  const [rows, setRows] = useState<AdminHouseEarningRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | 'BRL' | 'USD'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const loadEarnings = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        if (authSource === 'api' && adminToken) {
          const res = await fetch('/api/admin/earnings', {
            headers: { Authorization: `Bearer ${adminToken}` },
            cache: 'no-store',
          });

          if (res.status === 401 || res.status === 403) {
            onSessionExpired?.('Sessão ADM expirada. Faça login novamente.');
            return;
          }

          const parsed = await safeReadJson<{
            ok?: boolean;
            items?: Record<string, unknown>[];
            error?: string;
          }>(res);

          if (!isStaticHostApiMissing(parsed) && res.ok && parsed.data?.ok) {
            const normalized = (parsed.data.items || []).map((item, idx) =>
              normalizeAdminEarningRow(item, idx),
            );
            setRows(normalized);
            setError(null);
            return;
          }
        }

        // Direct Supabase read fallback (works on static hosts or when service role isn't configured)
        const sbRes = await fetchAdminEarningsFromSupabase(liveRate, 200);
        if (sbRes.ok) {
          setRows(sbRes.summary.rows);
          setError(null);
        } else if (!silent) {
          setError(
            sbRes.error ||
              'Não foi possível ler a tabela admin_earnings no Supabase.',
          );
        }
      } catch {
        const sbRes = await fetchAdminEarningsFromSupabase(liveRate, 200);
        if (sbRes.ok) {
          setRows(sbRes.summary.rows);
          setError(null);
        } else if (!silent) {
          setError('Falha de conexão ao carregar o lucro da casa (admin_earnings).');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [adminToken, authSource, liveRate, onSessionExpired],
  );

  useEffect(() => {
    void loadEarnings(false);
    const intervalId = window.setInterval(() => {
      void loadEarnings(true);
    }, 10000);

    const channel = supabase
      .channel('admin-house-earnings-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_earnings' },
        () => {
          void loadEarnings(true);
        },
      )
      .subscribe();

    return () => {
      window.clearInterval(intervalId);
      void supabase.removeChannel(channel);
    };
  }, [loadEarnings]);

  const summary = useMemo(() => summarizeAdminEarnings(rows, liveRate), [rows, liveRate]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.rows.filter((row) => {
      if (currencyFilter !== 'ALL' && row.currency !== currencyFilter) return false;
      if (!q) return true;
      return (
        row.room_id.toLowerCase().includes(q) ||
        row.currency.toLowerCase().includes(q) ||
        row.id.toLowerCase().includes(q)
      );
    });
  }, [summary.rows, currencyFilter, searchQuery]);

  return (
    <div className="space-y-4">
      {/* CARD PRINCIPAL: LUCRO TOTAL DA CASA (10%) */}
      <div className="rounded-2xl border-2 border-emerald-500/45 bg-gradient-to-br from-[#0D0D0F] via-[#0D1411] to-[#0D0D0F] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <TrendingUp className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-extrabold tracking-wider text-emerald-400 uppercase">
                Lucro Total da Casa (10%) · Tabela admin_earnings
              </div>
              <div className="font-mono-num mt-1 flex flex-wrap items-baseline gap-2.5">
                <span className="text-3xl font-black text-white">
                  {formatF1Brl(summary.combinedHouseFeeBrl)}
                </span>
                <span className="text-sm font-bold text-zinc-500">/</span>
                <span className="text-xl font-black text-[#FACC15]">
                  {formatF1Usd(summary.combinedHouseFeeUsd)}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-zinc-400">
                Soma convertida de todas as partidas (1 USD = R${' '}
                {summary.exchangeRate.toFixed(2).replace('.', ',')}) ·{' '}
                <strong className="text-zinc-200">{summary.matchCount}</strong>{' '}
                {summary.matchCount === 1 ? 'partida liquidada' : 'partidas liquidadas'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadEarnings(false)}
            disabled={loading}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 hover:border-emerald-400 hover:text-emerald-300 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-emerald-400 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {/* Quebra separada por moeda: BRL vs USD */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
              <span>Comissões em Real (BRL)</span>
              <Coins className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="font-mono-num mt-1 text-xl font-black text-emerald-400">
              {formatF1Brl(summary.brlHouseFeeTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              Pote total BRL: <span className="font-mono text-zinc-300">{formatF1Brl(summary.brlPotTotal)}</span>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
              <span>Comissões em Dólar (USD)</span>
              <DollarSign className="h-4 w-4 text-[#FACC15]" />
            </div>
            <div className="font-mono-num mt-1 text-xl font-black text-[#FACC15]">
              {formatF1Usd(summary.usdHouseFeeTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              Pote total USD: <span className="font-mono text-zinc-300">{formatF1Usd(summary.usdPotTotal)}</span>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
              <span>Volume Movimentado</span>
              <TrendingUp className="h-4 w-4 text-sky-400" />
            </div>
            <div className="font-mono-num mt-1 text-lg font-black text-white">
              {formatF1Brl(summary.combinedPotBrl)}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              Equiv. USD: <span className="font-mono text-zinc-300">{formatF1Usd(summary.combinedPotUsd)}</span>
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {error}
          </div>
        )}
      </div>

      {/* HISTÓRICO DE COMISSÕES POR PARTIDA (admin_earnings) */}
      <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-extrabold text-white uppercase">
              Histórico de Comissões por Partida (10%)
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              Registros salvos automaticamente em <span className="font-mono text-zinc-200">admin_earnings</span> ao encerrar cada corrida do Fórmula 1 Grand Prix 8P (90% vencedor / 10% casa)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar Room ID..."
                className="min-h-[36px] rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pr-3 pl-8 text-xs text-white placeholder-zinc-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            {(['ALL', 'BRL', 'USD'] as const).map((curr) => (
              <button
                key={curr}
                type="button"
                onClick={() => setCurrencyFilter(curr)}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-extrabold uppercase transition-colors ${
                  currencyFilter === curr
                    ? 'bg-emerald-500 text-black'
                    : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
                }`}
              >
                {curr === 'ALL' ? `Todas (${summary.rows.length})` : curr}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-950 font-bold tracking-wider text-zinc-400 uppercase">
                <th className="px-4 py-3">Data</th>
                <th className="px-4 py-3">Sala (room_id)</th>
                <th className="px-4 py-3">Moeda</th>
                <th className="px-4 py-3 text-right">Pote Total</th>
                <th className="px-4 py-3 text-right">Taxa Casa (10%)</th>
                <th className="px-4 py-3 text-right">Prêmio Vencedor (90%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                    Carregando histórico de comissões...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                    Nenhuma comissão registrada em admin_earnings neste filtro ainda.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-zinc-900/50">
                    <td className="font-mono-num px-4 py-3 whitespace-nowrap text-zinc-300">
                      {formatDateTimePt(row.created_at)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-200">
                      {row.room_id}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          row.currency === 'USD'
                            ? 'border-[#FACC15]/40 bg-[#FACC15]/15 text-[#FACC15]'
                            : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {row.currency}
                      </span>
                    </td>
                    <td className="font-mono-num px-4 py-3 text-right font-bold whitespace-nowrap text-white">
                      {formatF1Currency(row.total_pot, row.currency)}
                    </td>
                    <td className="font-mono-num px-4 py-3 text-right font-black whitespace-nowrap text-emerald-400">
                      +{formatF1Currency(row.house_fee_amount, row.currency)}
                    </td>
                    <td className="font-mono-num px-4 py-3 text-right font-bold whitespace-nowrap text-[#FACC15]">
                      {formatF1Currency(row.winner_payout, row.currency)}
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
