import type { CurrencyCode, User } from '../types';
import {
  formatNativeCurrency,
  normalizeCurrencyCode,
  usdCentsToCurrencyCents,
} from './format';
import {
  GLOBAL_MIN_STAKE_BRL_CENTS,
  GLOBAL_MIN_STAKE_USD_CENTS,
  canonicalBrlCentsToUsdCents,
  formatBrlFromCents,
  getGlobalMinStakeCents,
  sanitizeGlobalRate,
} from './globalBetting';
import {
  ensureSupabaseClient,
  extractRpcPayloadError,
  parseRpcBalanceCents,
} from './supabase';
import { SITE_MAINTENANCE_MESSAGE, SITE_MAINTENANCE_MODE } from './maintenanceMode';

export type MatchEntryGameId =
  | 'dama'
  | 'damas_turcas'
  | 'ludo'
  | 'sinuca'
  | 'battle_command'
  | 'velha'
  | 'xadrez'
  | 'corrida'
  | 'f1'
  | 'downhill'
  | 'domino'
  | 'truco'
  | 'ww2_fps';

export interface EntryFeeCalculation {
  currency: CurrencyCode;
  canonicalBrlCents: number;
  canonicalBrlAmount: number;
  displayCents: number;
  displayLabel: string;
  minBrlCents: number;
  minDisplayLabel: string;
}

export interface EntrarNaPartidaParams {
  gameId: MatchEntryGameId;
  gameLabel: string;
  action?: 'create' | 'join' | 'start';
  user: User | null;
  token?: string | null;
  currency: CurrencyCode | string | null | undefined;
  exchangeRate: number;
  usdRates?: Partial<Record<CurrencyCode, number>> | null;
  /**
   * Desired stake in canonical BRL cents.
   * - On 'create'/'start': defaults to the currency's minimum entry (R$ 2,00 BRL or US$ 5,00 converted)
   *   and validates that it is not below that minimum.
   * - On 'join': uses the room's stake (or falls back to the currency minimum if unspecified).
   */
  stakeBrlCents?: number;
  /**
   * When true, calls Supabase RPC `apostar_partida` to debit the exact amount and logs the
   * entry transaction to the wallet history (`/api/wallet/match-entry`).
   * When false, runs all validation, currency minimum checks, real balance checks, and auto-opens
   * the Wallet deposit modal when insufficient, leaving the atomic debit to the WebSocket server
   * to avoid double-debiting.
   */
  debitViaSupabase: boolean;
  /** Whether platform rules acceptance must be verified before entering */
  requireRules?: boolean;
  /** Optional room code / match reference for wallet history description */
  roomCode?: string;
  onRequireLogin: () => void;
  onRequireRules?: () => void;
  onOpenWallet: () => void;
  onBalanceChanged?: (newBalanceCents: number) => void;
  onRefreshUser?: () => void;
}

export interface EntrarNaPartidaResult {
  ok: boolean;
  reason?: 'auth' | 'banned' | 'admin' | 'rules' | 'min_stake' | 'insufficient_balance' | 'rpc_error';
  insufficient?: boolean;
  error?: string;
  chargedBrlCents: number;
  chargedBrlAmount: number;
  displayCents: number;
  displayLabel: string;
  newBalanceCents: number | null;
}

/**
 * Formats any canonical BRL cents value into the player's currently active currency
 * using the live USD exchange rates.
 */
export function formatCanonicalEntryInCurrency(
  canonicalBrlCents: number,
  currency: CurrencyCode | string | null | undefined,
  exchangeRate: number,
  usdRates?: Partial<Record<CurrencyCode, number>> | null,
): { displayCents: number; displayLabel: string; displayCurrency: CurrencyCode } {
  const displayCurrency = normalizeCurrencyCode(currency, 'BRL');
  const safeBrlCents = Math.max(0, Math.round(canonicalBrlCents));
  if (displayCurrency === 'BRL') {
    return {
      displayCurrency: 'BRL',
      displayCents: safeBrlCents,
      displayLabel: formatBrlFromCents(safeBrlCents),
    };
  }
  const usdCents = canonicalBrlCentsToUsdCents(safeBrlCents, exchangeRate);
  const displayCents = usdCentsToCurrencyCents(usdCents, displayCurrency, usdRates);
  return {
    displayCurrency,
    displayCents,
    displayLabel: formatNativeCurrency(displayCents, displayCurrency),
  };
}

/**
 * Computes the required entry fee for a player based on their active currency:
 * - Brazil (BRL): minimum R$ 2,00 (200 BRL cents)
 * - International (USD/EUR/GBP/MXN/ARS/etc.): minimum US$ 5.00 converted in real time
 */
export function calculateMatchEntryFee(params: {
  currency: CurrencyCode | string | null | undefined;
  exchangeRate: number;
  usdRates?: Partial<Record<CurrencyCode, number>> | null;
  requestedBrlCents?: number;
  action?: 'create' | 'join' | 'start';
}): EntryFeeCalculation {
  const rate = sanitizeGlobalRate(params.exchangeRate);
  const minInfo = getGlobalMinStakeCents(params.currency, rate, params.usdRates);
  const action = params.action ?? 'create';

  let canonicalBrlCents: number;
  if (
    typeof params.requestedBrlCents === 'number' &&
    Number.isFinite(params.requestedBrlCents) &&
    params.requestedBrlCents > 0
  ) {
    canonicalBrlCents = Math.round(params.requestedBrlCents);
  } else {
    canonicalBrlCents = minInfo.canonicalBrlMinCents;
  }

  // On 'start' without explicit higher table stake, always enforce at least the currency minimum
  if (action === 'start' && canonicalBrlCents < minInfo.canonicalBrlMinCents) {
    canonicalBrlCents = minInfo.canonicalBrlMinCents;
  }

  const formatted = formatCanonicalEntryInCurrency(
    canonicalBrlCents,
    minInfo.displayCurrency,
    rate,
    params.usdRates,
  );

  return {
    currency: minInfo.displayCurrency,
    canonicalBrlCents,
    canonicalBrlAmount: Number((canonicalBrlCents / 100).toFixed(2)),
    displayCents: formatted.displayCents,
    displayLabel: formatted.displayLabel,
    minBrlCents: minInfo.canonicalBrlMinCents,
    minDisplayLabel: minInfo.displayLabel,
  };
}

/**
 * Records a Supabase-debited match entry transaction into the backend wallet history
 * (non-blocking best-effort so the player sees their bet in Wallet > Histórico).
 */
async function logMatchEntryHistory(params: {
  token?: string | null;
  gameId: MatchEntryGameId;
  gameLabel: string;
  amountCents: number;
  displayCurrency: CurrencyCode;
  displayAmountCents: number;
  roomCode?: string;
  newBalanceCents?: number | null;
}): Promise<void> {
  if (!params.token || params.amountCents <= 0) return;
  try {
    await fetch('/api/wallet/match-entry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify({
        gameId: params.gameId,
        gameLabel: params.gameLabel,
        amountCents: params.amountCents,
        displayCurrency: params.displayCurrency,
        displayAmountCents: params.displayAmountCents,
        roomCode: params.roomCode,
        newBalanceCents: params.newBalanceCents ?? undefined,
      }),
    });
  } catch {
    // Non-blocking history sync
  }
}

/**
 * Global centralized competitive match entry handler (`entrarNaPartida`) used across
 * ALL games on the platform (Dama, Damas Turcas, Velha, Xadrez, Corrida 3D, F1,
 * Downhill, Dominó, Truco, Frontline 1944 FPS, and the Open Rooms Hub).
 *
 * Rules enforced:
 * 1. BRL accounts: minimum entry fee = R$ 2,00.
 * 2. International accounts (USD/EUR/GBP/MXN/etc.): minimum entry fee = US$ 5.00
 *    converted in real time to the player's active currency.
 * 3. Insufficient balance: returns a clear warning with the exact required amount in
 *    the player's currency AND automatically opens the Wallet modal on the Recarga tab.
 * 4. Sufficient balance: debits via Supabase (`apostar_partida`) when `debitViaSupabase`
 *    is true, updates UI balance, and logs the transaction in the wallet history.
 */
export async function entrarNaPartida(
  params: EntrarNaPartidaParams,
): Promise<EntrarNaPartidaResult> {
  if (SITE_MAINTENANCE_MODE) {
    return {
      ok: false,
      reason: 'rpc_error',
      error: SITE_MAINTENANCE_MESSAGE,
      chargedBrlCents: 0,
      chargedBrlAmount: 0,
      displayCents: 0,
      displayLabel: '',
      newBalanceCents: params.user?.balanceCents ?? null,
    };
  }
  const action = params.action ?? 'create';
  const fee = calculateMatchEntryFee({
    currency: params.currency,
    exchangeRate: params.exchangeRate,
    usdRates: params.usdRates,
    requestedBrlCents: params.stakeBrlCents,
    action,
  });

  // 1) Require authenticated user
  if (!params.user || !params.user.email) {
    params.onRequireLogin();
    return {
      ok: false,
      reason: 'auth',
      error: `Faça login para entrar na partida de ${params.gameLabel} (entrada ${fee.displayLabel}).`,
      chargedBrlCents: 0,
      chargedBrlAmount: 0,
      displayCents: fee.displayCents,
      displayLabel: fee.displayLabel,
      newBalanceCents: null,
    };
  }

  // 2) Block suspended accounts
  if (params.user.ban?.active) {
    return {
      ok: false,
      reason: 'banned',
      error: 'Conta suspensa por violação das regras. Partidas bloqueadas.',
      chargedBrlCents: 0,
      chargedBrlAmount: 0,
      displayCents: fee.displayCents,
      displayLabel: fee.displayLabel,
      newBalanceCents: params.user.balanceCents ?? 0,
    };
  }

  // 3) Block ADM accounts from playing
  if (params.user.role === 'admin') {
    return {
      ok: false,
      reason: 'admin',
      error: 'Conta ADM não participa como jogador.',
      chargedBrlCents: 0,
      chargedBrlAmount: 0,
      displayCents: fee.displayCents,
      displayLabel: fee.displayLabel,
      newBalanceCents: params.user.balanceCents ?? 0,
    };
  }

  // 4) Enforce platform rules acceptance when required
  if (params.requireRules && !params.user.rulesAcceptedAt) {
    params.onRequireRules?.();
    return {
      ok: false,
      reason: 'rules',
      error: 'Aceite as Regras da Plataforma antes de jogar.',
      chargedBrlCents: 0,
      chargedBrlAmount: 0,
      displayCents: fee.displayCents,
      displayLabel: fee.displayLabel,
      newBalanceCents: params.user.balanceCents ?? 0,
    };
  }

  // 5) Validate minimum entry stake for create/start (2-cent rounding tolerance on FX)
  const tolerance = fee.currency === 'BRL' ? 0 : 2;
  if (action !== 'join' && fee.canonicalBrlCents + tolerance < fee.minBrlCents) {
    const minMsg =
      fee.currency === 'BRL'
        ? `A entrada mínima para ${params.gameLabel} é R$ 2,00.`
        : `A entrada mínima internacional para ${params.gameLabel} é ${fee.minDisplayLabel} (equivalente a US$ ${(GLOBAL_MIN_STAKE_USD_CENTS / 100).toFixed(2)}).`;
    return {
      ok: false,
      reason: 'min_stake',
      error: minMsg,
      chargedBrlCents: 0,
      chargedBrlAmount: 0,
      displayCents: fee.displayCents,
      displayLabel: fee.displayLabel,
      newBalanceCents: params.user.balanceCents ?? 0,
    };
  }

  // Ensure join rooms also never allow 0-cent stakes on real-money matches
  const effectiveBrlCents = Math.max(GLOBAL_MIN_STAKE_BRL_CENTS, fee.canonicalBrlCents);
  const effectiveBrlAmount = Number((effectiveBrlCents / 100).toFixed(2));
  const currentBalanceCents = Math.max(0, Math.round(params.user.balanceCents || 0));

  // 6) Verify sufficient real balance; if insufficient, warn clearly and open Wallet on Recarga tab
  if (currentBalanceCents < effectiveBrlCents) {
    params.onOpenWallet();
    return {
      ok: false,
      reason: 'insufficient_balance',
      insufficient: true,
      error: `Saldo insuficiente! Você precisa de ${fee.displayLabel} para entrar em ${params.gameLabel}. Recarregue sua carteira para continuar.`,
      chargedBrlCents: 0,
      chargedBrlAmount: 0,
      displayCents: fee.displayCents,
      displayLabel: fee.displayLabel,
      newBalanceCents: currentBalanceCents,
    };
  }

  // 7) If WS server performs atomic debit on match start/join, return success without double-debiting
  if (!params.debitViaSupabase) {
    return {
      ok: true,
      chargedBrlCents: effectiveBrlCents,
      chargedBrlAmount: effectiveBrlAmount,
      displayCents: fee.displayCents,
      displayLabel: fee.displayLabel,
      newBalanceCents: currentBalanceCents,
    };
  }

  // 8) Debit exact entry amount directly in Supabase via `apostar_partida` RPC
  try {
    const client = await ensureSupabaseClient();
    const { data, error: rpcError } = await client.rpc('apostar_partida', {
      p_email: params.user.email.trim().toLowerCase(),
      p_valor: effectiveBrlAmount,
    });

    if (rpcError) {
      const msg = (rpcError.message || '').trim();
      const isInsufficient = /saldo\s*insuficiente|insufficient/i.test(msg);
      if (isInsufficient) {
        params.onOpenWallet();
      }
      return {
        ok: false,
        reason: isInsufficient ? 'insufficient_balance' : 'rpc_error',
        insufficient: isInsufficient,
        error: isInsufficient
          ? `Saldo insuficiente! Você precisa de ${fee.displayLabel} para entrar em ${params.gameLabel}. Recarregue sua carteira para continuar.`
          : msg || `Erro ao debitar entrada (${fee.displayLabel}) no Supabase.`,
        chargedBrlCents: 0,
        chargedBrlAmount: 0,
        displayCents: fee.displayCents,
        displayLabel: fee.displayLabel,
        newBalanceCents: null,
      };
    }

    const payloadErr = extractRpcPayloadError(data);
    if (payloadErr) {
      const isInsufficient = /saldo\s*insuficiente|insufficient/i.test(payloadErr);
      if (isInsufficient) {
        params.onOpenWallet();
      }
      return {
        ok: false,
        reason: isInsufficient ? 'insufficient_balance' : 'rpc_error',
        insufficient: isInsufficient,
        error: isInsufficient
          ? `Saldo insuficiente! Você precisa de ${fee.displayLabel} para entrar em ${params.gameLabel}. Recarregue sua carteira para continuar.`
          : payloadErr,
        chargedBrlCents: 0,
        chargedBrlAmount: 0,
        displayCents: fee.displayCents,
        displayLabel: fee.displayLabel,
        newBalanceCents: null,
      };
    }

    const parsedNewBalance = parseRpcBalanceCents(data);
    const resolvedNewBalance =
      parsedNewBalance !== null
        ? parsedNewBalance
        : Math.max(0, currentBalanceCents - effectiveBrlCents);

    params.onBalanceChanged?.(resolvedNewBalance);

    // Log match entry into wallet transaction history without blocking match entry
    void logMatchEntryHistory({
      token: params.token,
      gameId: params.gameId,
      gameLabel: params.gameLabel,
      amountCents: effectiveBrlCents,
      displayCurrency: fee.currency,
      displayAmountCents: fee.displayCents,
      roomCode: params.roomCode,
      newBalanceCents: resolvedNewBalance,
    });

    params.onRefreshUser?.();

    return {
      ok: true,
      chargedBrlCents: effectiveBrlCents,
      chargedBrlAmount: effectiveBrlAmount,
      displayCents: fee.displayCents,
      displayLabel: fee.displayLabel,
      newBalanceCents: resolvedNewBalance,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro de conexão ao descontar entrada.';
    return {
      ok: false,
      reason: 'rpc_error',
      error: msg,
      chargedBrlCents: 0,
      chargedBrlAmount: 0,
      displayCents: fee.displayCents,
      displayLabel: fee.displayLabel,
      newBalanceCents: null,
    };
  }
}
