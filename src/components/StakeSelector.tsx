import React, { useEffect, useMemo } from 'react';
import { Globe, Lock, Wallet } from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { useI18n } from '../lib/i18n';
import {
  computeGlobalPayoutBreakdownCents,
  formatBrlFromCents,
  formatDualGlobalCents,
  formatUsdFromCents,
  getGlobalMinStakeCents,
  getGlobalStakePresets,
} from '../lib/globalBetting';
import type { User } from '../types';

interface StakeSelectorProps {
  user: User | null;
  selectedStakeCents: number;
  onSelectStake: (cents: number) => void;
  onRequireLogin: () => void;
  onOpenWallet: () => void;
  playerCount?: number;
}

export const StakeSelector: React.FC<StakeSelectorProps> = ({
  user,
  selectedStakeCents,
  onSelectStake,
  onRequireLogin,
  onOpenWallet,
  playerCount = 2,
}) => {
  const { currency, exchangeRate, usdRates, formatMoney } = useCurrency();
  const { t } = useI18n();

  const presets = useMemo(
    () => getGlobalStakePresets(currency, exchangeRate, usdRates),
    [currency, exchangeRate, usdRates],
  );
  const minInfo = useMemo(
    () => getGlobalMinStakeCents(currency, exchangeRate, usdRates),
    [currency, exchangeRate, usdRates],
  );

  // Auto-clamp stake when switching between BRL (min R$ 2,00) and international (min US$ 5.00)
  useEffect(() => {
    const matchesPreset = presets.some(
      (p) => Math.abs(p.canonicalBrlCents - selectedStakeCents) <= 2,
    );
    if (
      selectedStakeCents < minInfo.canonicalBrlMinCents - 2 ||
      (!matchesPreset && presets.length > 0 && selectedStakeCents === 200 && minInfo.currency === 'USD')
    ) {
      onSelectStake(minInfo.canonicalBrlMinCents);
    }
  }, [
    currency,
    exchangeRate,
    minInfo.canonicalBrlMinCents,
    minInfo.currency,
    onSelectStake,
    presets,
    selectedStakeCents,
  ]);

  const breakdown = useMemo(
    () => computeGlobalPayoutBreakdownCents(selectedStakeCents, playerCount),
    [selectedStakeCents, playerCount],
  );
  const selectedDual = useMemo(
    () => formatDualGlobalCents(selectedStakeCents, currency, exchangeRate, usdRates),
    [selectedStakeCents, currency, exchangeRate, usdRates],
  );
  const payoutDual = useMemo(
    () => formatDualGlobalCents(breakdown.winnerPayoutCents, currency, exchangeRate, usdRates),
    [breakdown.winnerPayoutCents, currency, exchangeRate, usdRates],
  );

  const hasBalance = Boolean(user && user.balanceCents >= selectedStakeCents);
  const minPrimaryLabel = presets[0]?.primaryLabel ?? minInfo.displayLabel;
  const minSecondaryLabel =
    presets[0]?.secondaryLabel ??
    formatDualGlobalCents(minInfo.canonicalBrlMinCents, currency, exchangeRate, usdRates).secondary;

  return (
    <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-xl font-bold tracking-wide text-[#FACC15] uppercase">
              {t('stake.title')}
            </h3>
            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300 uppercase">
              <Globe className="h-3 w-3" />
              <span>{t('stake.globalBadge')}</span>
            </span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            {t('stake.minDesc', { min: minPrimaryLabel, minConverted: minSecondaryLabel })}
          </p>
        </div>
        {user && (
          <div className="font-mono-num text-xs font-semibold text-zinc-300">
            {t('stake.yourBalance')} <span className="text-[#FACC15]">{formatMoney(user.balanceCents)}</span>
          </div>
        )}
      </div>

      <div
        className={`mt-4 grid grid-cols-3 gap-2 ${
          presets.length === 5 ? 'sm:grid-cols-5' : 'sm:grid-cols-6'
        }`}
      >
        {presets.map((opt) => {
          const active = Math.abs(selectedStakeCents - opt.canonicalBrlCents) <= 2;
          return (
            <button
              key={`${opt.currency}-${opt.nativeCents}`}
              type="button"
              onClick={() => onSelectStake(opt.canonicalBrlCents)}
              className={`font-mono-num flex min-h-[50px] flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-xs font-extrabold transition-colors ${
                active
                  ? 'border-[#FACC15] bg-[#FACC15] text-black'
                  : 'border-zinc-800 bg-zinc-950 text-white hover:border-zinc-700'
              }`}
            >
              <span>{opt.primaryLabel}</span>
              <span
                className={`text-[10px] font-semibold ${
                  active ? 'text-black/75' : 'text-zinc-500'
                }`}
              >
                {opt.secondaryLabel}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs">
        <div className="space-y-0.5 text-zinc-300">
          <div>
            {t('stake.winnerPrize')}{' '}
            <span className="font-mono-num font-bold text-[#FACC15]">
              {payoutDual.primary}
            </span>{' '}
            <span className="font-mono-num text-[11px] text-zinc-400">
              ({payoutDual.secondary})
            </span>
          </div>
          <div className="text-[11px] text-zinc-500">
            {t('stake.potBreakdown', {
              entry: selectedDual.combined,
            })}
          </div>
        </div>

        {!user ? (
          <button
            type="button"
            onClick={onRequireLogin}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#FACC15] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#EAB308]"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>{t('stake.loginToBet')}</span>
          </button>
        ) : !hasBalance ? (
          <button
            type="button"
            onClick={onOpenWallet}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-bold text-black hover:bg-emerald-400"
          >
            <Wallet className="h-3.5 w-3.5" />
            <span>{t('stake.insufficientRecharge')}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
};


