import type { CurrencyCode } from '../types';

export type MatchBetCurrency = 'BRL' | 'USD';

/**
 * Unified Global Minimum Entry Stakes across ALL games on the platform:
 * - BRL wallets/accounts: R$ 2,00 (200 cents)
 * - USD wallets/accounts: US$ 5,00 (500 cents)
 */
export const GLOBAL_MIN_STAKE_BRL = 2.0;
export const GLOBAL_MIN_STAKE_BRL_CENTS = 200;

export const GLOBAL_MIN_STAKE_USD = 5.0;
export const GLOBAL_MIN_STAKE_USD_CENTS = 500;

export const GLOBAL_MAX_STAKE_BRL = 5000.0;
export const GLOBAL_MAX_STAKE_BRL_CENTS = 500_000;

export const GLOBAL_MAX_STAKE_USD = 1000.0;
export const GLOBAL_MAX_STAKE_USD_CENTS = 100_000;

/** Default platform house fee / rake (10%), configurable via Supabase `platform_settings` */
export const GLOBAL_DEFAULT_HOUSE_FEE_PERCENT = 10;
export const GLOBAL_DEFAULT_HOUSE_FEE_RATE = 0.1;

/** Default USD -> BRL conversion rate when Supabase `platform_settings.usd_to_brl_rate` isn't loaded yet */
export const GLOBAL_DEFAULT_BRL_PER_USD = 5.5;

/** Quick preset buttons in native cents per currency */
export const GLOBAL_QUICK_STAKES_BRL_CENTS = [200, 500, 1000, 2000, 5000, 10000] as const;
export const GLOBAL_QUICK_STAKES_USD_CENTS = [500, 1000, 2000, 5000, 10000] as const;

export function sanitizeGlobalRate(rate?: number | null): number {
  if (typeof rate === 'number' && Number.isFinite(rate) && rate >= 1 && rate <= 50) {
    return Number(rate.toFixed(4));
  }
  return GLOBAL_DEFAULT_BRL_PER_USD;
}

export function sanitizeGlobalFeeRate(feePercent?: number | null): number {
  if (typeof feePercent === 'number' && Number.isFinite(feePercent) && feePercent >= 0 && feePercent <= 100) {
    return Math.round(feePercent * 100) / 10000;
  }
  return GLOBAL_DEFAULT_HOUSE_FEE_RATE;
}

export function toMatchBetCurrency(currency?: CurrencyCode | string | null): MatchBetCurrency {
  return String(currency || '').trim().toUpperCase() === 'BRL' ? 'BRL' : 'USD';
}

export function usdCentsToCanonicalBrlCents(usdCents: number, brlPerUsd: number): number {
  const rate = sanitizeGlobalRate(brlPerUsd);
  return Math.max(0, Math.round(usdCents * rate));
}

export function canonicalBrlCentsToUsdCents(brlCents: number, brlPerUsd: number): number {
  const rate = sanitizeGlobalRate(brlPerUsd);
  return Math.max(0, Math.round(brlCents / rate));
}

/**
 * Returns the minimum entry stake for a given account currency, both in native cents
 * and converted to canonical BRL cents (used by the unified WebSocket rooms & Supabase ledger).
 */
export function getGlobalMinStakeCents(
  currency: CurrencyCode | string | null | undefined,
  brlPerUsd: number,
): {
  currency: MatchBetCurrency;
  nativeMinCents: number;
  canonicalBrlMinCents: number;
} {
  const curr = toMatchBetCurrency(currency);
  if (curr === 'USD') {
    return {
      currency: 'USD',
      nativeMinCents: GLOBAL_MIN_STAKE_USD_CENTS,
      canonicalBrlMinCents: usdCentsToCanonicalBrlCents(GLOBAL_MIN_STAKE_USD_CENTS, brlPerUsd),
    };
  }
  return {
    currency: 'BRL',
    nativeMinCents: GLOBAL_MIN_STAKE_BRL_CENTS,
    canonicalBrlMinCents: GLOBAL_MIN_STAKE_BRL_CENTS,
  };
}

export interface GlobalStakePresetOption {
  canonicalBrlCents: number;
  nativeCents: number;
  currency: MatchBetCurrency;
  primaryLabel: string;
  secondaryLabel: string;
}

export function formatBrlFromCents(cents: number): string {
  const safe = Math.max(0, Math.round(cents)) / 100;
  return `R$ ${safe.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatUsdFromCents(cents: number): string {
  const safe = Math.max(0, Math.round(cents)) / 100;
  return `US$ ${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Formats a canonical BRL cents value side-by-side in both BRL and USD,
 * placing the user's selected currency first.
 */
export function formatDualGlobalCents(
  canonicalBrlCents: number,
  primaryCurrency: CurrencyCode | string | null | undefined,
  brlPerUsd: number,
): { primary: string; secondary: string; combined: string; brlCents: number; usdCents: number } {
  const safeBrl = Math.max(0, Math.round(canonicalBrlCents));
  const usdCents = canonicalBrlCentsToUsdCents(safeBrl, brlPerUsd);
  const brlLabel = formatBrlFromCents(safeBrl);
  const usdLabel = formatUsdFromCents(usdCents);
  const isUsd = toMatchBetCurrency(primaryCurrency) === 'USD';
  const primary = isUsd ? usdLabel : brlLabel;
  const secondary = isUsd ? brlLabel : usdLabel;
  return {
    primary,
    secondary,
    combined: `${primary} / ${secondary}`,
    brlCents: safeBrl,
    usdCents,
  };
}

/**
 * Returns the quick stake preset buttons tailored to the player's active currency:
 * - BRL: R$ 2, R$ 5, R$ 10, R$ 20, R$ 50, R$ 100
 * - USD: US$ 5, US$ 10, US$ 20, US$ 50, US$ 100 (mapped to exact canonical BRL cents)
 */
export function getGlobalStakePresets(
  currency: CurrencyCode | string | null | undefined,
  brlPerUsd: number,
): GlobalStakePresetOption[] {
  const curr = toMatchBetCurrency(currency);
  const rate = sanitizeGlobalRate(brlPerUsd);
  if (curr === 'USD') {
    return GLOBAL_QUICK_STAKES_USD_CENTS.map((usdCents) => {
      const canonicalBrlCents = usdCentsToCanonicalBrlCents(usdCents, rate);
      return {
        canonicalBrlCents,
        nativeCents: usdCents,
        currency: 'USD',
        primaryLabel: formatUsdFromCents(usdCents),
        secondaryLabel: formatBrlFromCents(canonicalBrlCents),
      };
    });
  }
  return GLOBAL_QUICK_STAKES_BRL_CENTS.map((brlCents) => {
    const usdCents = canonicalBrlCentsToUsdCents(brlCents, rate);
    return {
      canonicalBrlCents: brlCents,
      nativeCents: brlCents,
      currency: 'BRL',
      primaryLabel: formatBrlFromCents(brlCents),
      secondaryLabel: formatUsdFromCents(usdCents),
    };
  });
}

/**
 * Validates a room creation stake against the unified global minimums:
 * - BRL creator: >= R$ 2,00 (200 cents)
 * - USD creator: >= US$ 5,00 (500 USD cents in canonical BRL)
 */
export function validateGlobalCreateStakeBrlCents(
  canonicalBrlCents: number,
  creatorCurrency: CurrencyCode | string | null | undefined,
  brlPerUsd: number,
): { valid: boolean; minBrlCents: number; error?: string } {
  const rate = sanitizeGlobalRate(brlPerUsd);
  const curr = toMatchBetCurrency(creatorCurrency);
  const minBrlCents =
    curr === 'USD'
      ? usdCentsToCanonicalBrlCents(GLOBAL_MIN_STAKE_USD_CENTS, rate)
      : GLOBAL_MIN_STAKE_BRL_CENTS;

  if (!Number.isInteger(canonicalBrlCents) || canonicalBrlCents <= 0) {
    return {
      valid: false,
      minBrlCents,
      error:
        curr === 'USD'
          ? 'Aposta mínima para contas em Dólar é US$ 5.00.'
          : 'Aposta mínima para contas em Real é R$ 2,00.',
    };
  }

  // Allow 1-cent rounding tolerance when USD min converts across FX rate
  const tolerance = curr === 'USD' ? 2 : 0;
  if (canonicalBrlCents + tolerance < minBrlCents) {
    return {
      valid: false,
      minBrlCents,
      error:
        curr === 'USD'
          ? `Valor mínimo de entrada em Dólar é US$ 5.00 (${formatBrlFromCents(minBrlCents)}).`
          : 'Valor mínimo de entrada em Real é R$ 2,00.',
    };
  }

  const maxBrlCents =
    curr === 'USD'
      ? usdCentsToCanonicalBrlCents(GLOBAL_MAX_STAKE_USD_CENTS, rate)
      : GLOBAL_MAX_STAKE_BRL_CENTS;

  if (canonicalBrlCents > maxBrlCents) {
    return {
      valid: false,
      minBrlCents,
      error:
        curr === 'USD'
          ? 'Valor máximo de entrada em Dólar é US$ 1,000.00.'
          : 'Valor máximo de entrada em Real é R$ 5.000,00.',
    };
  }

  return { valid: true, minBrlCents };
}

/**
 * Exact 10% platform house fee (rake) and 90% winner payout calculation.
 */
export function computeGlobalPayoutBreakdownCents(
  stakeBrlCents: number,
  playerCount = 2,
  feeRate: number = GLOBAL_DEFAULT_HOUSE_FEE_RATE,
): {
  totalPotCents: number;
  houseFeeCents: number;
  winnerPayoutCents: number;
  feePercent: number;
} {
  const safeStake = Math.max(0, Math.round(stakeBrlCents));
  const safePlayers = Math.max(2, Math.min(8, Math.floor(playerCount)));
  const safeRate =
    Number.isFinite(feeRate) && feeRate >= 0 && feeRate <= 1
      ? feeRate
      : GLOBAL_DEFAULT_HOUSE_FEE_RATE;
  const totalPotCents = safeStake * safePlayers;
  const houseFeeCents = Math.round(totalPotCents * safeRate);
  const winnerPayoutCents = Math.max(0, totalPotCents - houseFeeCents);
  return {
    totalPotCents,
    houseFeeCents,
    winnerPayoutCents,
    feePercent: Math.round(safeRate * 10000) / 100,
  };
}
