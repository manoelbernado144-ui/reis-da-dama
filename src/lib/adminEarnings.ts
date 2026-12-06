import type { F1BetCurrency } from './f1Betting';
import { ensureSupabaseClient, supabase } from './supabase';

const DEFAULT_BRL_PER_USD = 5.5;

function roundMoney2(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 100) / 100;
}

function sanitizeRate(rate?: number | null): number {
  if (typeof rate === 'number' && Number.isFinite(rate) && rate >= 1 && rate <= 50) {
    return Number(rate.toFixed(4));
  }
  return DEFAULT_BRL_PER_USD;
}

function convertCurrency(
  amount: number,
  from: F1BetCurrency,
  to: F1BetCurrency,
  brlPerUsd: number,
): number {
  const safeAmount = roundMoney2(amount);
  if (from === to) return safeAmount;
  const rate = sanitizeRate(brlPerUsd);
  return from === 'USD' ? roundMoney2(safeAmount * rate) : roundMoney2(safeAmount / rate);
}

export interface AdminHouseEarningRow {
  id: string;
  room_id: string;
  total_pot: number;
  house_fee_amount: number;
  winner_payout: number;
  currency: F1BetCurrency;
  created_at: string;
}

export interface AdminHouseEarningsSummary {
  rows: AdminHouseEarningRow[];
  matchCount: number;
  brlHouseFeeTotal: number;
  usdHouseFeeTotal: number;
  brlPotTotal: number;
  usdPotTotal: number;
  combinedHouseFeeBrl: number;
  combinedHouseFeeUsd: number;
  combinedPotBrl: number;
  combinedPotUsd: number;
  exchangeRate: number;
}

function normalizeCurrency(raw: unknown): F1BetCurrency {
  return String(raw || '').trim().toUpperCase() === 'USD' ? 'USD' : 'BRL';
}

function normalizeMoney(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return roundMoney2(n);
}

export function normalizeAdminEarningRow(
  raw: Record<string, unknown>,
  fallbackIndex = 0,
): AdminHouseEarningRow {
  const totalPot = normalizeMoney(raw.total_pot);
  const houseFee = normalizeMoney(raw.house_fee_amount);
  const winnerPayout = normalizeMoney(raw.winner_payout);
  return {
    id: String(raw.id || `earning-${fallbackIndex}`),
    room_id: String(raw.room_id || '—'),
    total_pot: totalPot,
    house_fee_amount: houseFee,
    winner_payout: winnerPayout,
    currency: normalizeCurrency(raw.currency),
    created_at:
      typeof raw.created_at === 'string' && raw.created_at.trim()
        ? raw.created_at
        : new Date().toISOString(),
  };
}

export function summarizeAdminEarnings(
  rows: AdminHouseEarningRow[],
  brlPerUsd: number = DEFAULT_BRL_PER_USD,
): AdminHouseEarningsSummary {
  const rate = sanitizeRate(brlPerUsd);
  let brlHouseFeeTotal = 0;
  let usdHouseFeeTotal = 0;
  let brlPotTotal = 0;
  let usdPotTotal = 0;

  for (const row of rows) {
    if (row.currency === 'USD') {
      usdHouseFeeTotal += row.house_fee_amount;
      usdPotTotal += row.total_pot;
    } else {
      brlHouseFeeTotal += row.house_fee_amount;
      brlPotTotal += row.total_pot;
    }
  }

  brlHouseFeeTotal = roundMoney2(brlHouseFeeTotal);
  usdHouseFeeTotal = roundMoney2(usdHouseFeeTotal);
  brlPotTotal = roundMoney2(brlPotTotal);
  usdPotTotal = roundMoney2(usdPotTotal);

  const combinedHouseFeeBrl = roundMoney2(
    brlHouseFeeTotal + convertCurrency(usdHouseFeeTotal, 'USD', 'BRL', rate),
  );
  const combinedHouseFeeUsd = roundMoney2(
    usdHouseFeeTotal + convertCurrency(brlHouseFeeTotal, 'BRL', 'USD', rate),
  );
  const combinedPotBrl = roundMoney2(
    brlPotTotal + convertCurrency(usdPotTotal, 'USD', 'BRL', rate),
  );
  const combinedPotUsd = roundMoney2(
    usdPotTotal + convertCurrency(brlPotTotal, 'BRL', 'USD', rate),
  );

  return {
    rows,
    matchCount: rows.length,
    brlHouseFeeTotal,
    usdHouseFeeTotal,
    brlPotTotal,
    usdPotTotal,
    combinedHouseFeeBrl,
    combinedHouseFeeUsd,
    combinedPotBrl,
    combinedPotUsd,
    exchangeRate: rate,
  };
}

/**
 * Inserts a 10% platform fee record into Supabase `admin_earnings`.
 * Idempotent per room_id (duplicate key conflict 23505 is treated as already recorded).
 */
export async function recordAdminEarning(params: {
  room_id: string;
  total_pot: number;
  house_fee_amount: number;
  winner_payout: number;
  currency: F1BetCurrency;
}): Promise<{ ok: boolean; alreadyRecorded?: boolean; error?: string }> {
  const cleanRoomId = params.room_id.trim();
  if (!cleanRoomId) {
    return { ok: false, error: 'room_id inválido ao registrar comissão.' };
  }

  const totalPot = roundMoney2(params.total_pot);
  const houseFeeAmount = roundMoney2(params.house_fee_amount);
  const winnerPayout = roundMoney2(params.winner_payout);
  const currency: F1BetCurrency = params.currency === 'USD' ? 'USD' : 'BRL';

  if (totalPot <= 0) {
    return { ok: true };
  }

  try {
    const client = await ensureSupabaseClient();
    const { error } = await client.from('admin_earnings').insert({
      room_id: cleanRoomId,
      total_pot: totalPot,
      house_fee_amount: houseFeeAmount,
      winner_payout: winnerPayout,
      currency,
    });

    if (error) {
      if (error.code === '23505' || /duplicate key/i.test(error.message || '')) {
        return { ok: true, alreadyRecorded: true };
      }
      console.error('[Supabase] Erro ao inserir em admin_earnings:', error);
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (err) {
    console.error('[Supabase] Exceção ao inserir em admin_earnings:', err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao registrar lucro da casa.',
    };
  }
}

export async function fetchAdminEarningsFromSupabase(
  brlPerUsd: number = DEFAULT_BRL_PER_USD,
  limit = 200,
): Promise<{ ok: boolean; summary: AdminHouseEarningsSummary; error?: string }> {
  const rate = sanitizeRate(brlPerUsd);
  const safeLimit = Math.min(500, Math.max(1, Math.floor(limit)));
  try {
    const { data, error } = await supabase
      .from('admin_earnings')
      .select('id, room_id, total_pot, house_fee_amount, winner_payout, currency, created_at')
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      return {
        ok: false,
        summary: summarizeAdminEarnings([], rate),
        error: error.message,
      };
    }

    const rows = (Array.isArray(data) ? data : []).map((r, idx) =>
      normalizeAdminEarningRow(r as Record<string, unknown>, idx),
    );
    return {
      ok: true,
      summary: summarizeAdminEarnings(rows, rate),
    };
  } catch (err) {
    return {
      ok: false,
      summary: summarizeAdminEarnings([], rate),
      error: err instanceof Error ? err.message : 'Erro ao consultar admin_earnings.',
    };
  }
}
