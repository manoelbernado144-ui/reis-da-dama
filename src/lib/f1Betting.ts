import {
  ensureSupabaseClient,
  extractRpcPayloadError,
  parseRpcBalanceCents,
  registrarComissaoAdm,
} from './supabase';
import { recordAdminEarning } from './adminEarnings';

export type F1BetCurrency = 'BRL' | 'USD';

/** Default internal FX rate when live /api/region rate is unavailable */
export const F1_DEFAULT_BRL_PER_USD = 5.5;

/** Minimum room entry stakes per base currency */
export const F1_MIN_BET_BRL = 2.0;
export const F1_MIN_BET_USD = 5.0;

/** Maximum room entry stakes per base currency */
export const F1_MAX_BET_BRL = 5000.0;
export const F1_MAX_BET_USD = 1000.0;

/** Quick preset buttons per base currency */
export const F1_QUICK_BETS_BRL = [2, 5, 10, 25, 50, 100] as const;
export const F1_QUICK_BETS_USD = [5, 10, 20, 50, 100] as const;

/** Platform house fee ratio (10%, aligned with Dama/Xadrez/Corrida) */
export const F1_HOUSE_FEE_RATE = 0.1;

export function sanitizeF1Rate(rate?: number | null): number {
  if (typeof rate === 'number' && Number.isFinite(rate) && rate >= 1 && rate <= 50) {
    return Number(rate.toFixed(4));
  }
  return F1_DEFAULT_BRL_PER_USD;
}

export function getF1MinBet(currency: F1BetCurrency): number {
  return currency === 'USD' ? F1_MIN_BET_USD : F1_MIN_BET_BRL;
}

export function getF1MaxBet(currency: F1BetCurrency): number {
  return currency === 'USD' ? F1_MAX_BET_USD : F1_MAX_BET_BRL;
}

export function roundMoney2(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 100) / 100;
}

export function convertF1Amount(
  amount: number,
  from: F1BetCurrency,
  to: F1BetCurrency,
  brlPerUsd: number,
): number {
  const safeAmount = roundMoney2(amount);
  if (from === to) return safeAmount;
  const rate = sanitizeF1Rate(brlPerUsd);
  if (from === 'USD' && to === 'BRL') {
    return roundMoney2(safeAmount * rate);
  }
  return roundMoney2(safeAmount / rate);
}

export function formatF1Brl(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return `R$ ${safe.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatF1Usd(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return `$ ${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatF1Currency(amount: number, currency: F1BetCurrency): string {
  return currency === 'USD' ? formatF1Usd(amount) : formatF1Brl(amount);
}

/**
 * Formats an amount side-by-side in both BRL and USD with the room's base currency first.
 * Examples:
 * - BRL 3.00 @ 5.50 -> "R$ 3,00 / $ 0.55"
 * - USD 5.00 @ 5.50 -> "$ 5.00 / R$ 27,50"
 */
export function formatF1DualCurrency(
  amount: number,
  baseCurrency: F1BetCurrency,
  brlPerUsd: number,
): { primary: string; secondary: string; combined: string; brlAmount: number; usdAmount: number } {
  const rate = sanitizeF1Rate(brlPerUsd);
  const brlAmount = convertF1Amount(amount, baseCurrency, 'BRL', rate);
  const usdAmount = convertF1Amount(amount, baseCurrency, 'USD', rate);
  const primary = baseCurrency === 'USD' ? formatF1Usd(usdAmount) : formatF1Brl(brlAmount);
  const secondary = baseCurrency === 'USD' ? formatF1Brl(brlAmount) : formatF1Usd(usdAmount);
  return {
    primary,
    secondary,
    combined: `${primary} / ${secondary}`,
    brlAmount,
    usdAmount,
  };
}

export interface F1PrizeBreakdown {
  playerCount: number;
  roomCurrency: F1BetCurrency;
  exchangeRate: number;
  grossPotRoom: number;
  houseFeeRoom: number;
  winnerPrizeRoom: number;
  winnerPrizeBrl: number;
  winnerPrizeUsd: number;
  houseFeeBrl: number;
  houseFeeUsd: number;
}

export interface F1PlayerStakeLike {
  paid_amount?: number | null;
  paid_currency?: string | null;
  paid_brl?: number | null;
}

export function computeF1PrizeBreakdown(
  betAmount: number,
  roomCurrency: F1BetCurrency,
  playerCount: number,
  brlPerUsd: number,
  players?: F1PlayerStakeLike[] | null,
): F1PrizeBreakdown {
  const rate = sanitizeF1Rate(brlPerUsd);
  const safeCount = Math.max(1, Math.min(8, Math.floor(playerCount)));
  const safeBet = roundMoney2(betAmount);

  // Sum the exact collected pot from all players in the room (converted to roomCurrency),
  // falling back to room betAmount for any player row without persisted paid_* fields.
  let grossPotRoom = 0;
  if (Array.isArray(players) && players.length > 0) {
    for (const p of players.slice(0, 8)) {
      const pCurr: F1BetCurrency =
        String(p.paid_currency || '').toUpperCase() === 'USD' ? 'USD' : 'BRL';
      if (typeof p.paid_amount === 'number' && Number.isFinite(p.paid_amount) && p.paid_amount > 0) {
        grossPotRoom += convertF1Amount(p.paid_amount, pCurr, roomCurrency, rate);
      } else if (typeof p.paid_brl === 'number' && Number.isFinite(p.paid_brl) && p.paid_brl > 0) {
        grossPotRoom += convertF1Amount(p.paid_brl, 'BRL', roomCurrency, rate);
      } else {
        grossPotRoom += safeBet;
      }
    }
    grossPotRoom = roundMoney2(grossPotRoom);
  } else {
    grossPotRoom = roundMoney2(safeBet * safeCount);
  }

  // Exact 10% platform house fee & 90% winner payout
  const houseFeeRoom = grossPotRoom > 0 ? roundMoney2(grossPotRoom * F1_HOUSE_FEE_RATE) : 0;
  const winnerPrizeRoom = roundMoney2(Math.max(0, grossPotRoom - houseFeeRoom));

  const winnerPrizeBrl = convertF1Amount(winnerPrizeRoom, roomCurrency, 'BRL', rate);
  const winnerPrizeUsd = convertF1Amount(winnerPrizeRoom, roomCurrency, 'USD', rate);
  const houseFeeBrl = convertF1Amount(houseFeeRoom, roomCurrency, 'BRL', rate);
  const houseFeeUsd = convertF1Amount(houseFeeRoom, roomCurrency, 'USD', rate);

  return {
    playerCount: Array.isArray(players) && players.length > 0 ? Math.min(8, players.length) : safeCount,
    roomCurrency,
    exchangeRate: rate,
    grossPotRoom,
    houseFeeRoom,
    winnerPrizeRoom,
    winnerPrizeBrl,
    winnerPrizeUsd,
    houseFeeBrl,
    houseFeeUsd,
  };
}

export function validateF1BetAmount(
  amount: number,
  currency: F1BetCurrency,
): { valid: boolean; error?: string } {
  const min = getF1MinBet(currency);
  const max = getF1MaxBet(currency);
  if (!Number.isFinite(amount) || amount < min) {
    return {
      valid: false,
      error:
        currency === 'USD'
          ? `Valor mínimo para sala em Dólar é ${formatF1Usd(min)}.`
          : `Valor mínimo para sala em Real é ${formatF1Brl(min)}.`,
    };
  }
  if (amount > max) {
    return {
      valid: false,
      error:
        currency === 'USD'
          ? `Valor máximo para sala em Dólar é ${formatF1Usd(max)}.`
          : `Valor máximo para sala em Real é ${formatF1Brl(max)}.`,
    };
  }
  return { valid: true };
}

/**
 * Debits a player's entry stake in Supabase using the canonical BRL balance (`apostar_partida`),
 * automatically converting from USD rooms when needed.
 */
export async function debitF1EntryStakeRpc(params: {
  email: string;
  betAmount: number;
  roomCurrency: F1BetCurrency;
  accountCurrency: F1BetCurrency;
  exchangeRate: number;
}): Promise<{
  ok: boolean;
  chargedBrl: number;
  chargedAccountAmount: number;
  newBalanceCents: number | null;
  insufficient?: boolean;
  error?: string;
}> {
  const rate = sanitizeF1Rate(params.exchangeRate);
  const chargedBrl = convertF1Amount(params.betAmount, params.roomCurrency, 'BRL', rate);
  const chargedAccountAmount = convertF1Amount(
    params.betAmount,
    params.roomCurrency,
    params.accountCurrency,
    rate,
  );

  if (chargedBrl <= 0) {
    return {
      ok: true,
      chargedBrl: 0,
      chargedAccountAmount: 0,
      newBalanceCents: null,
    };
  }

  const client = await ensureSupabaseClient();
  const { data, error: rpcError } = await client.rpc('apostar_partida', {
    p_email: params.email.trim().toLowerCase(),
    p_valor: chargedBrl,
  });

  if (rpcError) {
    const msg = (rpcError.message || '').trim();
    const isInsufficient = /saldo\s*insuficiente|insufficient/i.test(msg);
    const dual = formatF1DualCurrency(params.betAmount, params.roomCurrency, rate);
    return {
      ok: false,
      chargedBrl,
      chargedAccountAmount,
      newBalanceCents: null,
      insufficient: isInsufficient,
      error: isInsufficient
        ? `Saldo insuficiente para entrar (${dual.combined}). Recarregue sua carteira.`
        : msg || 'Erro ao descontar entrada da corrida no Supabase.',
    };
  }

  const payloadErr = extractRpcPayloadError(data);
  if (payloadErr) {
    const isInsufficient = /saldo\s*insuficiente|insufficient/i.test(payloadErr);
    const dual = formatF1DualCurrency(params.betAmount, params.roomCurrency, rate);
    return {
      ok: false,
      chargedBrl,
      chargedAccountAmount,
      newBalanceCents: null,
      insufficient: isInsufficient,
      error: isInsufficient
        ? `Saldo insuficiente para entrar (${dual.combined}). Recarregue sua carteira.`
        : payloadErr,
    };
  }

  return {
    ok: true,
    chargedBrl,
    chargedAccountAmount,
    newBalanceCents: parseRpcBalanceCents(data),
  };
}

/**
 * Refunds an entry stake when a player leaves a waiting room before the race starts
 * or if joining the room fails after debiting.
 */
export async function refundF1EntryStakeRpc(params: {
  email: string;
  amountBrl: number;
}): Promise<{ ok: boolean; newBalanceCents: number | null; error?: string }> {
  const safeBrl = roundMoney2(params.amountBrl);
  if (safeBrl <= 0) return { ok: true, newBalanceCents: null };

  try {
    const client = await ensureSupabaseClient();
    const { data, error: rpcError } = await client.rpc('premiar_vencedor', {
      p_email: params.email.trim().toLowerCase(),
      p_premio: safeBrl,
    });
    if (rpcError) {
      return { ok: false, newBalanceCents: null, error: rpcError.message };
    }
    const payloadErr = extractRpcPayloadError(data);
    if (payloadErr) {
      return { ok: false, newBalanceCents: null, error: payloadErr };
    }
    return { ok: true, newBalanceCents: parseRpcBalanceCents(data) };
  } catch (err) {
    return {
      ok: false,
      newBalanceCents: null,
      error: err instanceof Error ? err.message : 'Erro ao estornar entrada da sala.',
    };
  }
}

/**
 * Credits the 90% accumulated race prize to the 1st-place winner's account
 * (converted via the room's exchange rate), records the 10% platform fee in
 * Supabase `admin_earnings`, and logs the commission in `carteira_adm`.
 */
export async function payoutF1WinnerRpc(params: {
  roomId: string;
  winnerEmail: string;
  betAmount: number;
  roomCurrency: F1BetCurrency;
  playerCount: number;
  exchangeRate: number;
  players?: F1PlayerStakeLike[] | null;
}): Promise<{
  ok: boolean;
  breakdown: F1PrizeBreakdown;
  newBalanceCents: number | null;
  adminEarningSaved?: boolean;
  error?: string;
}> {
  const breakdown = computeF1PrizeBreakdown(
    params.betAmount,
    params.roomCurrency,
    params.playerCount,
    params.exchangeRate,
    params.players,
  );

  if (breakdown.winnerPrizeBrl <= 0) {
    return { ok: true, breakdown, newBalanceCents: null, adminEarningSaved: false };
  }

  try {
    const client = await ensureSupabaseClient();
    const { data, error: rpcError } = await client.rpc('premiar_vencedor', {
      p_email: params.winnerEmail.trim().toLowerCase(),
      p_premio: breakdown.winnerPrizeBrl,
    });

    if (rpcError) {
      return {
        ok: false,
        breakdown,
        newBalanceCents: null,
        error: rpcError.message || 'Erro ao creditar prêmio do vencedor.',
      };
    }

    const payloadErr = extractRpcPayloadError(data);
    if (payloadErr) {
      return {
        ok: false,
        breakdown,
        newBalanceCents: null,
        error: payloadErr,
      };
    }

    // Persist 10% house fee record into `admin_earnings` table (idempotent per room_id)
    let adminEarningSaved = false;
    if (breakdown.houseFeeRoom > 0 && params.roomId) {
      const earningRes = await recordAdminEarning({
        room_id: params.roomId,
        total_pot: breakdown.grossPotRoom,
        house_fee_amount: breakdown.houseFeeRoom,
        winner_payout: breakdown.winnerPrizeRoom,
        currency: breakdown.roomCurrency,
      });
      adminEarningSaved = earningRes.ok;

      // Also persist into `admin_ledger` so `admin_profit_summary` reflects F1 matches live
      void client
        .from('admin_ledger')
        .insert({
          game_slug: 'f1',
          currency: breakdown.roomCurrency,
          total_pot: breakdown.grossPotRoom,
          fee_percentage_applied: Math.round(F1_HOUSE_FEE_RATE * 10000) / 100,
          admin_profit: breakdown.houseFeeRoom,
          winner_payout: breakdown.winnerPrizeRoom,
        })
        .then(() => undefined, () => undefined);
    }

    // Also update legacy `carteira_adm` balance via RPC
    if (breakdown.houseFeeBrl > 0) {
      void registrarComissaoAdm(breakdown.houseFeeBrl);
    }

    return {
      ok: true,
      breakdown,
      newBalanceCents: parseRpcBalanceCents(data),
      adminEarningSaved,
    };
  } catch (err) {
    return {
      ok: false,
      breakdown,
      newBalanceCents: null,
      error: err instanceof Error ? err.message : 'Erro inesperado ao creditar prêmio.',
    };
  }
}
