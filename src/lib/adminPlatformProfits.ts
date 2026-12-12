import { ensureSupabaseClient, supabase } from './supabase';

export type PlatformCurrency = 'BRL' | 'USD';

export interface PlatformSettingsRecord {
  id: number;
  admin_fee_percentage: number;
  usd_to_brl_rate: number;
  updated_at?: string | null;
}

export interface AdminProfitSummaryRow {
  id: string;
  game_slug: string;
  currency: PlatformCurrency;
  total_profit: number;
  total_volume: number;
  applied_percentage: number;
  matches_count?: number | null;
}

export interface AdminLedgerRow {
  id: string;
  game_slug: string;
  currency: PlatformCurrency;
  total_pot: number;
  fee_percentage_applied: number;
  admin_profit: number;
  winner_payout: number;
  created_at: string;
}

export interface PlatformProfitsBundle {
  settings: PlatformSettingsRecord;
  summary: AdminProfitSummaryRow[];
  ledger: AdminLedgerRow[];
  errors: {
    settings?: string;
    summary?: string;
    ledger?: string;
  };
}

export const DEFAULT_ADMIN_FEE_PERCENTAGE = 10;
export const MIN_ADMIN_FEE_PERCENTAGE = 0;
export const MAX_ADMIN_FEE_PERCENTAGE = 100;
export const DEFAULT_USD_TO_BRL_RATE = 5.5;
export const MIN_USD_TO_BRL_RATE = 1;
export const MAX_USD_TO_BRL_RATE = 50;

const GAME_SLUG_LABELS: Record<string, string> = {
  dama: 'Dama Clássica',
  damas: 'Dama Clássica',
  damas_turcas: 'Damas Turcas',
  turkish_draughts: 'Damas Turcas',
  turk_damasi: 'Damas Turcas',
  xadrez: 'Xadrez',
  chess: 'Xadrez',
  sinuca: 'Sinuca 8-Ball',
  sinuca_1v1: 'Sinuca 8-Ball',
  velha: 'Jogo da Velha',
  tic_tac_toe: 'Jogo da Velha',
  f1: 'Fórmula 1 Grand Prix',
  f1_grand_prix: 'Fórmula 1 Grand Prix',
  formula_1: 'Fórmula 1 Grand Prix',
  formula1: 'Fórmula 1 Grand Prix',
  corrida: 'Underground Drift',
  drift: 'Underground Drift',
  downhill: 'Downhill 3D',
  domino: 'Dominó',
  truco: 'Truco',
  ludo: 'Ludo 1x1',
  ludo_1v1: 'Ludo 1x1',
};

export function formatGameSlugLabel(slug: string): string {
  const clean = slug.trim().toLowerCase();
  if (!clean) return 'Outro Jogo';
  if (GAME_SLUG_LABELS[clean]) return GAME_SLUG_LABELS[clean];
  return clean
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function normalizePlatformCurrency(raw: unknown): PlatformCurrency {
  return String(raw || '').trim().toUpperCase() === 'USD' ? 'USD' : 'BRL';
}

export function round2NonNeg(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

export function normalizePercentage(raw: unknown, fallback = DEFAULT_ADMIN_FEE_PERCENTAGE): number {
  const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n < MIN_ADMIN_FEE_PERCENTAGE || n > MAX_ADMIN_FEE_PERCENTAGE) {
    return fallback;
  }
  return Math.round(n * 100) / 100;
}

export function parseAdminFeePercentageInput(raw: string | number): {
  valid: boolean;
  value: number;
  error?: string;
} {
  const str = typeof raw === 'number' ? String(raw) : raw.trim().replace('%', '').replace(',', '.');
  if (!str) {
    return {
      valid: false,
      value: DEFAULT_ADMIN_FEE_PERCENTAGE,
      error: 'Informe uma porcentagem válida entre 0% e 100%.',
    };
  }
  const parsed = Number(str);
  if (!Number.isFinite(parsed)) {
    return {
      valid: false,
      value: DEFAULT_ADMIN_FEE_PERCENTAGE,
      error: 'Valor numérico inválido para a taxa da plataforma.',
    };
  }
  if (parsed < MIN_ADMIN_FEE_PERCENTAGE || parsed > MAX_ADMIN_FEE_PERCENTAGE) {
    return {
      valid: false,
      value: DEFAULT_ADMIN_FEE_PERCENTAGE,
      error: `A taxa deve estar entre ${MIN_ADMIN_FEE_PERCENTAGE}% e ${MAX_ADMIN_FEE_PERCENTAGE}%.`,
    };
  }
  return { valid: true, value: Math.round(parsed * 100) / 100 };
}

export function parseUsdToBrlRateInput(raw: string | number): {
  valid: boolean;
  value: number;
  error?: string;
} {
  const str = typeof raw === 'number' ? String(raw) : raw.trim().replace(',', '.');
  if (!str) {
    return {
      valid: false,
      value: DEFAULT_USD_TO_BRL_RATE,
      error: 'Informe uma cotação válida entre 1,00 e 50,00.',
    };
  }
  const parsed = Number(str);
  if (!Number.isFinite(parsed) || parsed < MIN_USD_TO_BRL_RATE || parsed > MAX_USD_TO_BRL_RATE) {
    return {
      valid: false,
      value: DEFAULT_USD_TO_BRL_RATE,
      error: `A cotação base (1 US$ em R$) deve estar entre ${MIN_USD_TO_BRL_RATE} e ${MAX_USD_TO_BRL_RATE}.`,
    };
  }
  return { valid: true, value: Math.round(parsed * 10000) / 10000 };
}

export function normalizeUsdToBrlRate(raw: unknown, fallback = DEFAULT_USD_TO_BRL_RATE): number {
  const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n < MIN_USD_TO_BRL_RATE || n > MAX_USD_TO_BRL_RATE) {
    return fallback;
  }
  return Math.round(n * 10000) / 10000;
}

export function formatPlatformMoney(amount: number, currency: PlatformCurrency): string {
  const safe = round2NonNeg(amount);
  if (currency === 'USD') {
    return `$ ${safe.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `R$ ${safe.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatPercentageLabel(pct: number): string {
  const safe = normalizePercentage(pct, 0);
  const formatted = Number.isInteger(safe)
    ? String(safe)
    : safe.toFixed(2).replace(/0$/, '').replace('.', ',');
  return `${formatted}%`;
}

export function normalizePlatformSettingsRow(
  raw: Record<string, unknown> | null | undefined,
): PlatformSettingsRecord {
  if (!raw) {
    return {
      id: 1,
      admin_fee_percentage: DEFAULT_ADMIN_FEE_PERCENTAGE,
      usd_to_brl_rate: DEFAULT_USD_TO_BRL_RATE,
      updated_at: null,
    };
  }
  return {
    id: Number.isFinite(Number(raw.id)) ? Number(raw.id) : 1,
    admin_fee_percentage: normalizePercentage(
      raw.admin_fee_percentage,
      DEFAULT_ADMIN_FEE_PERCENTAGE,
    ),
    usd_to_brl_rate: normalizeUsdToBrlRate(raw.usd_to_brl_rate, DEFAULT_USD_TO_BRL_RATE),
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  };
}

export function normalizeAdminProfitSummaryRow(
  raw: Record<string, unknown>,
  fallbackIndex = 0,
): AdminProfitSummaryRow {
  const gameSlug = String(raw.game_slug || 'geral').trim().slice(0, 64) || 'geral';
  const currency = normalizePlatformCurrency(raw.currency);
  const totalProfit = round2NonNeg(raw.total_profit);
  const totalVolume = round2NonNeg(raw.total_volume);
  const appliedPercentage = normalizePercentage(
    raw.applied_percentage ?? raw.avg_fee_percentage ?? raw.fee_percentage_applied,
    totalVolume > 0 ? Math.min(100, Math.round((totalProfit / totalVolume) * 10000) / 100) : DEFAULT_ADMIN_FEE_PERCENTAGE,
  );
  const matchesCountRaw = raw.matches_count ?? raw.total_matches ?? raw.match_count;
  const matchesCount =
    matchesCountRaw !== undefined && matchesCountRaw !== null && Number.isFinite(Number(matchesCountRaw))
      ? Math.max(0, Math.floor(Number(matchesCountRaw)))
      : null;

  return {
    id: `${gameSlug}::${currency}::${fallbackIndex}`,
    game_slug: gameSlug,
    currency,
    total_profit: totalProfit,
    total_volume: totalVolume,
    applied_percentage: appliedPercentage,
    matches_count: matchesCount,
  };
}

export function normalizeAdminLedgerRow(
  raw: Record<string, unknown>,
  fallbackIndex = 0,
): AdminLedgerRow {
  const totalPot = round2NonNeg(raw.total_pot);
  const adminProfit = round2NonNeg(raw.admin_profit);
  const winnerPayout = round2NonNeg(raw.winner_payout);
  const feePct = normalizePercentage(
    raw.fee_percentage_applied,
    totalPot > 0 ? Math.min(100, Math.round((adminProfit / totalPot) * 10000) / 100) : DEFAULT_ADMIN_FEE_PERCENTAGE,
  );
  return {
    id: String(raw.id || `ledger-${fallbackIndex}`),
    game_slug: String(raw.game_slug || 'geral').trim().slice(0, 64) || 'geral',
    currency: normalizePlatformCurrency(raw.currency),
    total_pot: totalPot,
    fee_percentage_applied: feePct,
    admin_profit: adminProfit,
    winner_payout: winnerPayout,
    created_at:
      typeof raw.created_at === 'string' && raw.created_at.trim()
        ? raw.created_at
        : new Date().toISOString(),
  };
}

export async function fetchAllPlatformProfitsDirect(limit = 50): Promise<PlatformProfitsBundle> {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  const errors: PlatformProfitsBundle['errors'] = {};

  const [settingsRes, summaryRes, ledgerRes] = await Promise.all([
    supabase.from('platform_settings').select('*').eq('id', 1).maybeSingle(),
    supabase.from('admin_profit_summary').select('*'),
    supabase
      .from('admin_ledger')
      .select(
        'id, game_slug, currency, total_pot, fee_percentage_applied, admin_profit, winner_payout, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(safeLimit),
  ]);

  let settings: PlatformSettingsRecord = {
    id: 1,
    admin_fee_percentage: DEFAULT_ADMIN_FEE_PERCENTAGE,
    usd_to_brl_rate: DEFAULT_USD_TO_BRL_RATE,
    updated_at: null,
  };
  if (settingsRes.error) {
    errors.settings = settingsRes.error.message;
  } else if (settingsRes.data) {
    settings = normalizePlatformSettingsRow(settingsRes.data as Record<string, unknown>);
  }

  let summary: AdminProfitSummaryRow[] = [];
  if (summaryRes.error) {
    errors.summary = summaryRes.error.message;
  } else {
    summary = (Array.isArray(summaryRes.data) ? summaryRes.data : []).map((row, idx) =>
      normalizeAdminProfitSummaryRow(row as Record<string, unknown>, idx),
    );
  }

  let ledger: AdminLedgerRow[] = [];
  if (ledgerRes.error) {
    errors.ledger = ledgerRes.error.message;
  } else {
    ledger = (Array.isArray(ledgerRes.data) ? ledgerRes.data : []).map((row, idx) =>
      normalizeAdminLedgerRow(row as Record<string, unknown>, idx),
    );
  }

  return { settings, summary, ledger, errors };
}

export async function updatePlatformFeePercentageDirect(
  percentage: number,
  usdToBrlRate?: number,
): Promise<{ ok: boolean; settings?: PlatformSettingsRecord; error?: string }> {
  const check = parseAdminFeePercentageInput(percentage);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  let safeRate: number | undefined;
  if (usdToBrlRate !== undefined) {
    const rateCheck = parseUsdToBrlRateInput(usdToBrlRate);
    if (!rateCheck.valid) {
      return { ok: false, error: rateCheck.error };
    }
    safeRate = rateCheck.value;
  }

  const patchFull: Record<string, unknown> = { admin_fee_percentage: check.value };
  if (safeRate !== undefined) {
    patchFull.usd_to_brl_rate = safeRate;
  }

  try {
    const client = await ensureSupabaseClient();
    let { data, error } = await client
      .from('platform_settings')
      .update(patchFull)
      .eq('id', 1)
      .select('*')
      .maybeSingle();

    if (error && safeRate !== undefined && /usd_to_brl_rate|column/i.test(error.message || '')) {
      const retry = await client
        .from('platform_settings')
        .update({ admin_fee_percentage: check.value })
        .eq('id', 1)
        .select('*')
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      return { ok: false, error: error.message || 'Erro ao atualizar platform_settings.' };
    }

    if (data) {
      return {
        ok: true,
        settings: normalizePlatformSettingsRow(data as Record<string, unknown>),
      };
    }

    // Row id=1 didn't exist yet — insert it cleanly via upsert
    let upsertRes = await client
      .from('platform_settings')
      .upsert({ id: 1, ...patchFull }, { onConflict: 'id' })
      .select('*')
      .single();

    if (
      upsertRes.error &&
      safeRate !== undefined &&
      /usd_to_brl_rate|column/i.test(upsertRes.error.message || '')
    ) {
      upsertRes = await client
        .from('platform_settings')
        .upsert({ id: 1, admin_fee_percentage: check.value }, { onConflict: 'id' })
        .select('*')
        .single();
    }

    if (upsertRes.error) {
      return {
        ok: false,
        error: upsertRes.error.message || 'Não foi possível salvar a taxa em platform_settings.',
      };
    }

    return {
      ok: true,
      settings: normalizePlatformSettingsRow(upsertRes.data as Record<string, unknown>),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Exceção ao atualizar taxa da plataforma.',
    };
  }
}
