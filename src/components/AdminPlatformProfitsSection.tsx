import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  DollarSign,
  Gamepad2,
  Percent,
  RefreshCw,
  Save,
  Search,
  TrendingUp,
} from 'lucide-react';
import {
  type AdminAuthSource,
  isStaticHostApiMissing,
  safeReadJson,
} from '../lib/adminDirect';
import {
  type AdminLedgerRow,
  type AdminProfitSummaryRow,
  DEFAULT_ADMIN_FEE_PERCENTAGE,
  DEFAULT_USD_TO_BRL_RATE,
  type PlatformSettingsRecord,
  fetchAllPlatformProfitsDirect,
  formatGameSlugLabel,
  formatPercentageLabel,
  formatPlatformMoney,
  normalizeAdminLedgerRow,
  normalizeAdminProfitSummaryRow,
  normalizePlatformSettingsRow,
  parseAdminFeePercentageInput,
  parseUsdToBrlRateInput,
  round2NonNeg,
  updatePlatformFeePercentageDirect,
} from '../lib/adminPlatformProfits';
import { supabase } from '../lib/supabase';

interface AdminPlatformProfitsSectionProps {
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

export const AdminPlatformProfitsSection: React.FC<AdminPlatformProfitsSectionProps> = ({
  adminToken,
  authSource = 'api',
  onSessionExpired,
}) => {
  const [settings, setSettings] = useState<PlatformSettingsRecord>({
    id: 1,
    admin_fee_percentage: DEFAULT_ADMIN_FEE_PERCENTAGE,
    usd_to_brl_rate: DEFAULT_USD_TO_BRL_RATE,
    updated_at: null,
  });
  const [feeInput, setFeeInput] = useState<string>(String(DEFAULT_ADMIN_FEE_PERCENTAGE));
  const [fxRateInput, setFxRateInput] = useState<string>(DEFAULT_USD_TO_BRL_RATE.toFixed(2));
  const [savingFee, setSavingFee] = useState(false);
  const [feeFeedback, setFeeFeedback] = useState<string | null>(null);
  const [feeError, setFeeError] = useState<string | null>(null);

  const [summaryRows, setSummaryRows] = useState<AdminProfitSummaryRow[]>([]);
  const [ledgerRows, setLedgerRows] = useState<AdminLedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sectionErrors, setSectionErrors] = useState<{
    settings?: string;
    summary?: string;
    ledger?: string;
  }>({});

  const [summaryCurrencyFilter, setSummaryCurrencyFilter] = useState<'ALL' | 'BRL' | 'USD'>('ALL');
  const [ledgerCurrencyFilter, setLedgerCurrencyFilter] = useState<'ALL' | 'BRL' | 'USD'>('ALL');
  const [ledgerSearch, setLedgerSearch] = useState('');

  const applyLoadedBundle = useCallback(
    (
      nextSettings: PlatformSettingsRecord,
      nextSummary: AdminProfitSummaryRow[],
      nextLedger: AdminLedgerRow[],
      nextErrors: { settings?: string; summary?: string; ledger?: string },
      syncInput: boolean,
    ) => {
      setSettings(nextSettings);
      if (syncInput) {
        setFeeInput(String(nextSettings.admin_fee_percentage));
        setFxRateInput(Number(nextSettings.usd_to_brl_rate || DEFAULT_USD_TO_BRL_RATE).toFixed(2));
      }
      setSummaryRows(nextSummary);
      setLedgerRows(nextLedger);
      setSectionErrors(nextErrors);
    },
    [],
  );

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        if (authSource === 'api' && adminToken) {
          const res = await fetch('/api/admin/platform-profits?limit=50', {
            headers: { Authorization: `Bearer ${adminToken}` },
            cache: 'no-store',
          });

          if (res.status === 401 || res.status === 403) {
            onSessionExpired?.('Sessão ADM expirada. Faça login novamente.');
            return;
          }

          const parsed = await safeReadJson<{
            ok?: boolean;
            configured?: boolean;
            settings?: Record<string, unknown>;
            summary?: Record<string, unknown>[];
            ledger?: Record<string, unknown>[];
            errors?: { settings?: string; summary?: string; ledger?: string };
          }>(res);

          if (
            !isStaticHostApiMissing(parsed) &&
            res.ok &&
            parsed.data &&
            parsed.data.configured !== false
          ) {
            const normSettings = normalizePlatformSettingsRow(parsed.data.settings);
            const normSummary = (parsed.data.summary || []).map((row, idx) =>
              normalizeAdminProfitSummaryRow(row, idx),
            );
            const normLedger = (parsed.data.ledger || []).map((row, idx) =>
              normalizeAdminLedgerRow(row, idx),
            );
            applyLoadedBundle(
              normSettings,
              normSummary,
              normLedger,
              parsed.data.errors || {},
              !silent,
            );
            return;
          }
        }

        const direct = await fetchAllPlatformProfitsDirect(50);
        applyLoadedBundle(
          direct.settings,
          direct.summary,
          direct.ledger,
          direct.errors,
          !silent,
        );
      } catch {
        const direct = await fetchAllPlatformProfitsDirect(50);
        applyLoadedBundle(
          direct.settings,
          direct.summary,
          direct.ledger,
          direct.errors,
          !silent,
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [adminToken, applyLoadedBundle, authSource, onSessionExpired],
  );

  useEffect(() => {
    void loadData(false);
    const intervalId = window.setInterval(() => {
      void loadData(true);
    }, 15000);

    const channel = supabase
      .channel('admin-platform-profits-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_settings' },
        () => {
          void loadData(true);
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_ledger' },
        () => {
          void loadData(true);
        },
      )
      .subscribe();

    return () => {
      window.clearInterval(intervalId);
      void supabase.removeChannel(channel);
    };
  }, [loadData]);

  async function handleSaveFee(e: React.FormEvent) {
    e.preventDefault();
    if (savingFee) return;
    setFeeFeedback(null);
    setFeeError(null);

    const check = parseAdminFeePercentageInput(feeInput);
    if (!check.valid) {
      setFeeError(check.error || 'Porcentagem inválida.');
      return;
    }

    const rateCheck = parseUsdToBrlRateInput(fxRateInput);
    if (!rateCheck.valid) {
      setFeeError(rateCheck.error || 'Cotação base inválida.');
      return;
    }

    setSavingFee(true);
    try {
      let savedSettings: PlatformSettingsRecord | null = null;
      let apiHandled = false;

      if (authSource === 'api' && adminToken) {
        try {
          const res = await fetch('/api/admin/platform-settings', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`,
            },
            body: JSON.stringify({
              admin_fee_percentage: check.value,
              usd_to_brl_rate: rateCheck.value,
            }),
          });

          if (res.status === 401 || res.status === 403) {
            onSessionExpired?.('Sessão ADM expirada. Faça login novamente.');
            return;
          }

          const parsed = await safeReadJson<{
            ok?: boolean;
            configured?: boolean;
            settings?: Record<string, unknown>;
            error?: string;
          }>(res);

          if (!isStaticHostApiMissing(parsed) && parsed.data?.configured !== false) {
            apiHandled = true;
            if (!res.ok || !parsed.data?.ok) {
              setFeeError(parsed.data?.error || 'Não foi possível atualizar a taxa da plataforma.');
              return;
            }
            savedSettings = normalizePlatformSettingsRow(
              parsed.data.settings || {
                id: 1,
                admin_fee_percentage: check.value,
                usd_to_brl_rate: rateCheck.value,
              },
            );
          }
        } catch {
          apiHandled = false;
        }
      }

      if (!apiHandled) {
        const directRes = await updatePlatformFeePercentageDirect(check.value, rateCheck.value);
        if (!directRes.ok) {
          setFeeError(directRes.error || 'Erro ao salvar taxa em platform_settings.');
          return;
        }
        savedSettings = directRes.settings || {
          id: 1,
          admin_fee_percentage: check.value,
          usd_to_brl_rate: rateCheck.value,
          updated_at: new Date().toISOString(),
        };
      }

      if (savedSettings) {
        setSettings(savedSettings);
        setFeeInput(String(savedSettings.admin_fee_percentage));
        setFxRateInput(Number(savedSettings.usd_to_brl_rate || DEFAULT_USD_TO_BRL_RATE).toFixed(2));
        setSectionErrors((prev) => ({ ...prev, settings: undefined }));
        setFeeFeedback(
          `Configurações salvas: taxa ${formatPercentageLabel(savedSettings.admin_fee_percentage)} · cotação base 1 US$ = R$ ${Number(savedSettings.usd_to_brl_rate || DEFAULT_USD_TO_BRL_RATE).toFixed(2).replace('.', ',')}.`,
        );
      }
    } finally {
      setSavingFee(false);
    }
  }

  const totalsByCurrency = useMemo(() => {
    let brlProfit = 0;
    let brlVolume = 0;
    let usdProfit = 0;
    let usdVolume = 0;
    for (const row of summaryRows) {
      if (row.currency === 'USD') {
        usdProfit += row.total_profit;
        usdVolume += row.total_volume;
      } else {
        brlProfit += row.total_profit;
        brlVolume += row.total_volume;
      }
    }
    return {
      brlProfit: round2NonNeg(brlProfit),
      brlVolume: round2NonNeg(brlVolume),
      usdProfit: round2NonNeg(usdProfit),
      usdVolume: round2NonNeg(usdVolume),
    };
  }, [summaryRows]);

  const filteredSummaryRows = useMemo(() => {
    return summaryRows.filter((row) =>
      summaryCurrencyFilter === 'ALL' ? true : row.currency === summaryCurrencyFilter,
    );
  }, [summaryRows, summaryCurrencyFilter]);

  const filteredLedgerRows = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledgerRows.filter((row) => {
      if (ledgerCurrencyFilter !== 'ALL' && row.currency !== ledgerCurrencyFilter) return false;
      if (!q) return true;
      return (
        row.game_slug.toLowerCase().includes(q) ||
        formatGameSlugLabel(row.game_slug).toLowerCase().includes(q) ||
        row.currency.toLowerCase().includes(q)
      );
    });
  }, [ledgerRows, ledgerCurrencyFilter, ledgerSearch]);

  return (
    <section className="space-y-4">
      {/* HEADER + CONTROLE DA PORCENTAGEM (`platform_settings`, id = 1) */}
      <div className="rounded-2xl border-2 border-[#FACC15]/45 bg-gradient-to-br from-[#0D0D0F] via-[#13110B] to-[#0D0D0F] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800 pb-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FACC15]/15 text-[#FACC15]">
              <Percent className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-extrabold tracking-wider text-[#FACC15] uppercase">
                Financeiro da Plataforma · Supabase Live
              </div>
              <h2 className="font-display mt-0.5 text-2xl font-extrabold tracking-wide text-white uppercase">
                Comissão e Lucros da Plataforma
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Controle da taxa global (<span className="font-mono text-zinc-200">platform_settings</span>), resumo por jogo (<span className="font-mono text-zinc-200">admin_profit_summary</span>) e extrato detalhado (<span className="font-mono text-zinc-200">admin_ledger</span>).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadData(false)}
            disabled={loading}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 hover:border-[#FACC15] hover:text-[#FACC15] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#FACC15] ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {/* 1. CONTROLE DA PORCENTAGEM (`platform_settings`, id = 1) */}
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-4 lg:col-span-5">
            <div className="flex items-center justify-between text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
              <span>Taxa Atual da Plataforma (id = 1)</span>
              <span className="rounded border border-[#FACC15]/35 bg-[#FACC15]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                admin_fee_percentage
              </span>
            </div>
            <div className="font-mono-num mt-2 flex items-baseline gap-2.5">
              <span className="text-4xl font-black text-[#FACC15]">
                {formatPercentageLabel(settings.admin_fee_percentage)}
              </span>
              <span className="text-xs font-semibold text-zinc-400">
                · {formatPercentageLabel(100 - settings.admin_fee_percentage)} vai para o vencedor
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-zinc-400">
              Cotação global: <span className="font-mono font-bold text-white">1 US$ = R$ {Number(settings.usd_to_brl_rate || DEFAULT_USD_TO_BRL_RATE).toFixed(2).replace('.', ',')}</span> · Mín. global: <span className="font-mono text-emerald-300">R$ 2,00</span> / <span className="font-mono text-[#FACC15]">US$ 5.00</span>
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              {settings.updated_at
                ? `Última atualização: ${formatDateTimePt(settings.updated_at)}`
                : 'Padrão inicial de 10% aplicado às partidas liquidadas.'}
            </div>
          </div>

          <form
            onSubmit={handleSaveFee}
            className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-950/90 p-4 lg:col-span-7"
          >
            <div>
              <label
                htmlFor="admin-fee-percentage-input"
                className="block text-xs font-bold tracking-wider text-zinc-300 uppercase"
              >
                Taxa de Comissão (%) e Cotação Base Global (1 US$ → R$)
              </label>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                Atualize a taxa (0% a 100%) e a cotação proporcional de matchmaking cross-region em{' '}
                <span className="font-mono text-zinc-300">platform_settings</span>.
              </p>
            </div>

            <div className="mt-3 flex flex-wrap items-end gap-2.5">
              <div className="min-w-[130px] flex-1 sm:max-w-[175px]">
                <label
                  htmlFor="admin-fee-percentage-input"
                  className="mb-1 block text-[10px] font-bold tracking-wider text-zinc-400 uppercase"
                >
                  Taxa ADM (%)
                </label>
                <div className="relative">
                  <input
                    id="admin-fee-percentage-input"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    required
                    value={feeInput}
                    onChange={(e) => setFeeInput(e.target.value)}
                    placeholder="10"
                    className="font-mono-num min-h-[42px] w-full rounded-lg border border-zinc-800 bg-black pr-9 pl-3.5 text-base font-extrabold text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-sm font-extrabold text-[#FACC15]">
                    %
                  </span>
                </div>
              </div>

              <div className="min-w-[150px] flex-1 sm:max-w-[195px]">
                <label
                  htmlFor="admin-fx-rate-input"
                  className="mb-1 block text-[10px] font-bold tracking-wider text-zinc-400 uppercase"
                >
                  Cotação (1 US$ em R$)
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs font-extrabold text-emerald-400">
                    R$
                  </span>
                  <input
                    id="admin-fx-rate-input"
                    type="number"
                    min={1}
                    max={50}
                    step="0.05"
                    required
                    value={fxRateInput}
                    onChange={(e) => setFxRateInput(e.target.value)}
                    placeholder="5.50"
                    className="font-mono-num min-h-[42px] w-full rounded-lg border border-zinc-800 bg-black pr-3 pl-9 text-base font-extrabold text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingFee}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-5 text-xs font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>{savingFee ? 'Salvando...' : 'Salvar Taxa'}</span>
              </button>
            </div>

            {feeFeedback && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{feeFeedback}</span>
              </div>
            )}

            {(feeError || sectionErrors.settings) && (
              <div className="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {feeError || sectionErrors.settings}
              </div>
            )}
          </form>
        </div>
      </div>

      {/* 2. RESUMO DE LUCROS POR JOGO (`admin_profit_summary`) */}
      <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              <h3 className="font-display text-xl font-extrabold text-white uppercase">
                Resumo de Lucros por Jogo
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              Lucro total, volume movimentado e taxa média aplicada por jogo e moeda (
              <span className="font-mono text-zinc-200">admin_profit_summary</span>)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'BRL', 'USD'] as const).map((curr) => (
              <button
                key={curr}
                type="button"
                onClick={() => setSummaryCurrencyFilter(curr)}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-extrabold uppercase transition-colors ${
                  summaryCurrencyFilter === curr
                    ? 'bg-[#FACC15] text-black'
                    : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
                }`}
              >
                {curr === 'ALL' ? `Todas (${summaryRows.length})` : curr}
              </button>
            ))}
          </div>
        </div>

        {/* Totais rápidos BRL & USD */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-emerald-500/35 bg-zinc-950/90 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
              <span>Lucro Total Consolidado (BRL)</span>
              <Coins className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="font-mono-num mt-1 text-2xl font-black text-emerald-400">
              {formatPlatformMoney(totalsByCurrency.brlProfit, 'BRL')}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              Volume BRL:{' '}
              <span className="font-mono text-zinc-300">
                {formatPlatformMoney(totalsByCurrency.brlVolume, 'BRL')}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-[#FACC15]/35 bg-zinc-950/90 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
              <span>Lucro Total Consolidado (USD)</span>
              <DollarSign className="h-4 w-4 text-[#FACC15]" />
            </div>
            <div className="font-mono-num mt-1 text-2xl font-black text-[#FACC15]">
              {formatPlatformMoney(totalsByCurrency.usdProfit, 'USD')}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              Volume USD:{' '}
              <span className="font-mono text-zinc-300">
                {formatPlatformMoney(totalsByCurrency.usdVolume, 'USD')}
              </span>
            </div>
          </div>
        </div>

        {sectionErrors.summary && (
          <div className="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Não foi possível consultar <span className="font-mono">admin_profit_summary</span>:{' '}
            {sectionErrors.summary}
          </div>
        )}

        {/* Cards separados por game_slug e moeda (BRL / USD) */}
        <div className="mt-4">
          {loading && summaryRows.length === 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-36 animate-pulse rounded-xl border border-zinc-800 bg-zinc-950/70"
                />
              ))}
            </div>
          ) : filteredSummaryRows.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950 px-4 py-8 text-center text-xs text-zinc-400">
              Nenhum dado consolidado encontrado em{' '}
              <span className="font-mono text-zinc-300">admin_profit_summary</span> para este filtro.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredSummaryRows.map((card) => {
                const isUsd = card.currency === 'USD';
                return (
                  <div
                    key={card.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 transition-colors hover:border-[#FACC15]/45"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Gamepad2 className="h-4 w-4 shrink-0 text-[#FACC15]" />
                          <span className="truncate text-sm font-extrabold text-white">
                            {formatGameSlugLabel(card.game_slug)}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                          {card.game_slug}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          isUsd
                            ? 'border-[#FACC15]/40 bg-[#FACC15]/15 text-[#FACC15]'
                            : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {card.currency}
                      </span>
                    </div>

                    <div className="mt-3.5 border-t border-zinc-800/80 pt-3">
                      <div className="text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                        Lucro Total
                      </div>
                      <div
                        className={`font-mono-num mt-0.5 text-2xl font-black ${
                          isUsd ? 'text-[#FACC15]' : 'text-emerald-400'
                        }`}
                      >
                        {formatPlatformMoney(card.total_profit, card.currency)}
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-zinc-800/80 pt-2.5 text-xs">
                      <div>
                        <div className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">
                          Volume Movimentado
                        </div>
                        <div className="font-mono-num mt-0.5 font-bold text-white">
                          {formatPlatformMoney(card.total_volume, card.currency)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">
                          Taxa Média
                        </div>
                        <div className="font-mono-num mt-0.5 font-extrabold text-[#FACC15]">
                          {formatPercentageLabel(card.applied_percentage)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 3. EXTRATO DETALHADO (`admin_ledger`) */}
      <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-extrabold text-white uppercase">
              Extrato Detalhado de Partidas
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              Últimas partidas finalizadas ordenadas por data decrescente (
              <span className="font-mono text-zinc-200">admin_ledger</span>)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Filtrar por jogo..."
                className="min-h-[36px] rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pr-3 pl-8 text-xs text-white placeholder-zinc-500 focus:border-[#FACC15] focus:outline-none"
              />
            </div>

            {(['ALL', 'BRL', 'USD'] as const).map((curr) => (
              <button
                key={curr}
                type="button"
                onClick={() => setLedgerCurrencyFilter(curr)}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-extrabold uppercase transition-colors ${
                  ledgerCurrencyFilter === curr
                    ? 'bg-emerald-500 text-black'
                    : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
                }`}
              >
                {curr === 'ALL' ? `Todas (${ledgerRows.length})` : curr}
              </button>
            ))}
          </div>
        </div>

        {sectionErrors.ledger && (
          <div className="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Não foi possível consultar <span className="font-mono">admin_ledger</span>:{' '}
            {sectionErrors.ledger}
          </div>
        )}

        <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-950 font-bold tracking-wider text-zinc-400 uppercase">
                <th className="px-3.5 py-2.5">Data</th>
                <th className="px-3.5 py-2.5">Jogo</th>
                <th className="px-3.5 py-2.5 text-right">Pote Total</th>
                <th className="px-3.5 py-2.5 text-right">Taxa Cobrada</th>
                <th className="px-3.5 py-2.5 text-right">Lucro do ADM</th>
                <th className="px-3.5 py-2.5 text-right">Prêmio Pago ao Vencedor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {loading && ledgerRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-7 text-center text-zinc-400">
                    Carregando extrato de partidas...
                  </td>
                </tr>
              ) : filteredLedgerRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-7 text-center text-zinc-400">
                    Nenhuma partida finalizada encontrada em{' '}
                    <span className="font-mono text-zinc-300">admin_ledger</span> neste filtro.
                  </td>
                </tr>
              ) : (
                filteredLedgerRows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-zinc-900/50">
                    <td className="font-mono-num px-3.5 py-2.5 whitespace-nowrap text-zinc-400">
                      {formatDateTimePt(row.created_at)}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white">
                          {formatGameSlugLabel(row.game_slug)}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          ({row.game_slug})
                        </span>
                        <span
                          className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                            row.currency === 'USD'
                              ? 'border-[#FACC15]/40 bg-[#FACC15]/15 text-[#FACC15]'
                              : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {row.currency}
                        </span>
                      </div>
                    </td>
                    <td className="font-mono-num px-3.5 py-2.5 text-right font-bold whitespace-nowrap text-white">
                      {formatPlatformMoney(row.total_pot, row.currency)}
                    </td>
                    <td className="font-mono-num px-3.5 py-2.5 text-right font-bold whitespace-nowrap text-zinc-300">
                      {formatPercentageLabel(row.fee_percentage_applied)}
                    </td>
                    <td className="font-mono-num px-3.5 py-2.5 text-right font-black whitespace-nowrap text-emerald-400">
                      +{formatPlatformMoney(row.admin_profit, row.currency)}
                    </td>
                    <td className="font-mono-num px-3.5 py-2.5 text-right font-bold whitespace-nowrap text-[#FACC15]">
                      {formatPlatformMoney(row.winner_payout, row.currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
