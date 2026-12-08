/*
================================================================================
SUPABASE SQL SCHEMA — DAMAS TURCAS (TÜRK DAMASI) MULTIPLAYER ONLINE
Execute no SQL Editor do seu projeto Supabase:
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY,
  username TEXT NOT NULL DEFAULT 'Jogador',
  country_code TEXT NOT NULL DEFAULT 'BR',
  currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD', 'TRY')),
  balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player1_id UUID NOT NULL,
  player2_id UUID,
  bet_amount NUMERIC(10, 2) NOT NULL CHECK (
    (currency = 'BRL' AND bet_amount >= 2.00)
    OR (currency = 'USD' AND bet_amount >= 5.00)
    OR (currency = 'TRY' AND bet_amount >= 175.00)
  ),
  currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD', 'TRY')),
  board_state JSONB NOT NULL,
  current_turn TEXT NOT NULL DEFAULT 'white' CHECK (current_turn IN ('white', 'black')),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'finished', 'cancelled')),
  winner_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER PUBLICATION supabase_realtime ADD TABLE public.matches;
GRANT SELECT, INSERT, UPDATE ON public.matches TO authenticated;
GRANT SELECT ON public.matches TO anon;
================================================================================
*/

import {
  ensureSupabaseClient,
  extractRpcPayloadError,
  parseRpcBalanceCents,
  registrarComissaoAdm,
  supabase,
} from './supabase';
import { recordAdminEarning } from './adminEarnings';
import {
  type TurkishGameState,
  type TurkishSide,
  createInitialGameState,
} from './turkishDraughtsEngine';
import type { TurkishCurrency } from './turkishDraughtsI18n';

export const TURKISH_MIN_STAKE: Record<TurkishCurrency, number> = {
  BRL: 2.0,
  USD: 5.0,
  TRY: 175.0,
};

export const TURKISH_MAX_STAKE: Record<TurkishCurrency, number> = {
  BRL: 5000.0,
  USD: 1000.0,
  TRY: 35000.0,
};

export const TURKISH_HOUSE_FEE_RATE = 0.1;

/** Reference FX rates to canonical BRL (live rate overrides BRL/USD at runtime) */
const TRY_PER_USD = 35.0;

export function round2(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}

export function sanitizeRateBrlPerUsd(rate?: number | null): number {
  if (typeof rate === 'number' && Number.isFinite(rate) && rate >= 1 && rate <= 50) {
    return Number(rate.toFixed(4));
  }
  return 5.5;
}

export function convertTurkishAmount(
  amount: number,
  from: TurkishCurrency,
  to: TurkishCurrency,
  brlPerUsd = 5.5,
): number {
  const safe = round2(amount);
  if (from === to) return safe;
  const rate = sanitizeRateBrlPerUsd(brlPerUsd);

  // Convert source currency -> USD pivot
  let usd = safe;
  if (from === 'BRL') usd = safe / rate;
  else if (from === 'TRY') usd = safe / TRY_PER_USD;

  // Convert USD pivot -> target currency
  if (to === 'USD') return round2(usd);
  if (to === 'BRL') return round2(usd * rate);
  return round2(usd * TRY_PER_USD);
}

export function validateTurkishStake(
  amount: number,
  currency: TurkishCurrency,
): { valid: boolean; min: number; max: number } {
  const min = TURKISH_MIN_STAKE[currency];
  const max = TURKISH_MAX_STAKE[currency];
  const valid = Number.isFinite(amount) && amount >= min && amount <= max;
  return { valid, min, max };
}

export interface TurkishMatchMeta {
  game: 'turkish_draughts';
  player1Name: string;
  player1Country: string;
  player2Name?: string | null;
  player2Country?: string | null;
  exchangeRate: number;
  turnStartedAt: number;
}

export interface TurkishMatchBoardPayload {
  state: TurkishGameState;
  meta: TurkishMatchMeta;
}

export interface TurkishMatchRow {
  id: string;
  player1_id: string;
  player2_id: string | null;
  bet_amount: number;
  currency: TurkishCurrency;
  board_state: TurkishMatchBoardPayload;
  current_turn: TurkishSide;
  status: 'waiting' | 'playing' | 'finished' | 'cancelled';
  winner_id: string | null;
  created_at: string;
  updated_at?: string;
}

function normalizeCurrency(raw: unknown): TurkishCurrency {
  const up = String(raw || '').trim().toUpperCase();
  if (up === 'USD') return 'USD';
  if (up === 'TRY') return 'TRY';
  return 'BRL';
}

export function normalizeTurkishMatchRow(raw: Record<string, unknown>): TurkishMatchRow | null {
  const id = String(raw.id || '').trim();
  const player1_id = String(raw.player1_id || '').trim();
  if (!id || !player1_id) return null;

  const rawPayload = raw.board_state as Partial<TurkishMatchBoardPayload> | null | undefined;
  // Filter out non-Turkish matches if `matches` table is shared with other games
  if (
    rawPayload?.meta?.game &&
    rawPayload.meta.game !== 'turkish_draughts'
  ) {
    return null;
  }

  const state: TurkishGameState =
    rawPayload?.state && Array.isArray(rawPayload.state.board)
      ? rawPayload.state
      : createInitialGameState();

  const meta: TurkishMatchMeta = {
    game: 'turkish_draughts',
    player1Name: String(rawPayload?.meta?.player1Name || 'Jogador 1'),
    player1Country: String(rawPayload?.meta?.player1Country || 'BR'),
    player2Name: rawPayload?.meta?.player2Name ? String(rawPayload.meta.player2Name) : null,
    player2Country: rawPayload?.meta?.player2Country
      ? String(rawPayload.meta.player2Country)
      : null,
    exchangeRate: sanitizeRateBrlPerUsd(rawPayload?.meta?.exchangeRate),
    turnStartedAt:
      typeof rawPayload?.meta?.turnStartedAt === 'number'
        ? rawPayload.meta.turnStartedAt
        : Date.now(),
  };

  const rawStatus = String(raw.status || 'waiting').toLowerCase();
  const status: TurkishMatchRow['status'] =
    rawStatus === 'playing' || rawStatus === 'finished' || rawStatus === 'cancelled'
      ? rawStatus
      : 'waiting';

  const current_turn: TurkishSide =
    String(raw.current_turn || state.currentTurn || 'white').toLowerCase() === 'black'
      ? 'black'
      : 'white';

  return {
    id,
    player1_id,
    player2_id: raw.player2_id ? String(raw.player2_id) : null,
    bet_amount: round2(Number(raw.bet_amount ?? 2)),
    currency: normalizeCurrency(raw.currency),
    board_state: { state, meta },
    current_turn,
    status,
    winner_id: raw.winner_id ? String(raw.winner_id) : null,
    created_at:
      typeof raw.created_at === 'string' && raw.created_at
        ? raw.created_at
        : new Date().toISOString(),
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  };
}

/**
 * Debits entry stake from user's Supabase balance via `apostar_partida` RPC.
 */
export async function debitTurkishStakeRpc(params: {
  email: string;
  amount: number;
  currency: TurkishCurrency;
  brlPerUsd: number;
}): Promise<{
  ok: boolean;
  chargedBrl: number;
  newBalanceCents: number | null;
  insufficient?: boolean;
  error?: string;
}> {
  const chargedBrl = convertTurkishAmount(params.amount, params.currency, 'BRL', params.brlPerUsd);
  if (chargedBrl <= 0) {
    return { ok: true, chargedBrl: 0, newBalanceCents: null };
  }

  try {
    const client = await ensureSupabaseClient();
    const { data, error: rpcError } = await client.rpc('apostar_partida', {
      p_email: params.email.trim().toLowerCase(),
      p_valor: chargedBrl,
    });

    if (rpcError) {
      const msg = (rpcError.message || '').trim();
      return {
        ok: false,
        chargedBrl,
        newBalanceCents: null,
        insufficient: /saldo\s*insuficiente|insufficient/i.test(msg),
        error: msg || 'Erro ao descontar entrada da partida.',
      };
    }

    const payloadErr = extractRpcPayloadError(data);
    if (payloadErr) {
      return {
        ok: false,
        chargedBrl,
        newBalanceCents: null,
        insufficient: /saldo\s*insuficiente|insufficient/i.test(payloadErr),
        error: payloadErr,
      };
    }

    return {
      ok: true,
      chargedBrl,
      newBalanceCents: parseRpcBalanceCents(data),
    };
  } catch (err) {
    return {
      ok: false,
      chargedBrl,
      newBalanceCents: null,
      error: err instanceof Error ? err.message : 'Erro ao validar saldo no Supabase.',
    };
  }
}

export async function refundTurkishStakeRpc(params: {
  email: string;
  amountBrl: number;
}): Promise<{ ok: boolean; newBalanceCents: number | null }> {
  const safeBrl = round2(params.amountBrl);
  if (safeBrl <= 0) return { ok: true, newBalanceCents: null };
  try {
    const client = await ensureSupabaseClient();
    const { data, error } = await client.rpc('premiar_vencedor', {
      p_email: params.email.trim().toLowerCase(),
      p_premio: safeBrl,
    });
    if (error || extractRpcPayloadError(data)) {
      return { ok: false, newBalanceCents: null };
    }
    return { ok: true, newBalanceCents: parseRpcBalanceCents(data) };
  } catch {
    return { ok: false, newBalanceCents: null };
  }
}

/**
 * Lists open ('waiting') Türk Daması matches from Supabase `matches`.
 */
export async function fetchOpenTurkishMatches(): Promise<{
  matches: TurkishMatchRow[];
  error?: string;
}> {
  try {
    const { data, error } = await supabase
      .from('matches')
      .select(
        'id, player1_id, player2_id, bet_amount, currency, board_state, current_turn, status, winner_id, created_at',
      )
      .eq('status', 'waiting')
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      return { matches: [], error: error.message };
    }

    const list: TurkishMatchRow[] = [];
    for (const raw of Array.isArray(data) ? data : []) {
      const normalized = normalizeTurkishMatchRow(raw as Record<string, unknown>);
      if (normalized) list.push(normalized);
    }
    return { matches: list };
  } catch (err) {
    return {
      matches: [],
      error: err instanceof Error ? err.message : 'Erro ao buscar salas de Damas Turcas.',
    };
  }
}

/**
 * Creates a new multiplayer Türk Daması match in Supabase `matches`.
 */
export async function createTurkishMatch(params: {
  userId: string;
  username: string;
  countryCode: string;
  betAmount: number;
  currency: TurkishCurrency;
  exchangeRate: number;
}): Promise<{ match: TurkishMatchRow | null; error?: string }> {
  const check = validateTurkishStake(params.betAmount, params.currency);
  if (!check.valid) {
    return { match: null, error: 'Valor de aposta fora dos limites permitidos.' };
  }

  const initialState = createInitialGameState();
  const payload: TurkishMatchBoardPayload = {
    state: initialState,
    meta: {
      game: 'turkish_draughts',
      player1Name: params.username.trim().slice(0, 32) || 'Jogador 1',
      player1Country: params.countryCode.trim().toUpperCase().slice(0, 4) || 'BR',
      player2Name: null,
      player2Country: null,
      exchangeRate: sanitizeRateBrlPerUsd(params.exchangeRate),
      turnStartedAt: Date.now(),
    },
  };

  try {
    const client = await ensureSupabaseClient();
    const { data, error } = await client
      .from('matches')
      .insert({
        player1_id: params.userId,
        player2_id: null,
        bet_amount: round2(params.betAmount),
        currency: params.currency,
        board_state: payload,
        current_turn: 'white',
        status: 'waiting',
        winner_id: null,
      })
      .select(
        'id, player1_id, player2_id, bet_amount, currency, board_state, current_turn, status, winner_id, created_at',
      )
      .single();

    if (error || !data) {
      return { match: null, error: error?.message || 'Erro ao criar sala no Supabase.' };
    }

    const normalized = normalizeTurkishMatchRow(data as Record<string, unknown>);
    return { match: normalized };
  } catch (err) {
    return {
      match: null,
      error: err instanceof Error ? err.message : 'Exceção ao criar partida.',
    };
  }
}

/**
 * Atomically joins a waiting Türk Daması match as Player 2 (black pieces).
 */
export async function joinTurkishMatch(params: {
  match: TurkishMatchRow;
  userId: string;
  username: string;
  countryCode: string;
}): Promise<{ match: TurkishMatchRow | null; error?: string }> {
  if (params.match.player1_id === params.userId) {
    return { match: params.match };
  }

  const updatedPayload: TurkishMatchBoardPayload = {
    state: params.match.board_state.state,
    meta: {
      ...params.match.board_state.meta,
      player2Name: params.username.trim().slice(0, 32) || 'Jogador 2',
      player2Country: params.countryCode.trim().toUpperCase().slice(0, 4) || 'US',
      turnStartedAt: Date.now(),
    },
  };

  try {
    const client = await ensureSupabaseClient();
    const { data, error } = await client
      .from('matches')
      .update({
        player2_id: params.userId,
        status: 'playing',
        board_state: updatedPayload,
      })
      .eq('id', params.match.id)
      .eq('status', 'waiting')
      .is('player2_id', null)
      .select(
        'id, player1_id, player2_id, bet_amount, currency, board_state, current_turn, status, winner_id, created_at',
      )
      .maybeSingle();

    if (error) {
      return { match: null, error: error.message };
    }
    if (!data) {
      return { match: null, error: 'Esta sala já foi preenchida ou cancelada.' };
    }

    return { match: normalizeTurkishMatchRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      match: null,
      error: err instanceof Error ? err.message : 'Erro ao entrar na sala.',
    };
  }
}

/**
 * Commits a validated move to `matches` with turn-enforcement lock (`eq('current_turn', expectedTurn)`).
 */
export async function commitTurkishMatchMove(params: {
  matchId: string;
  expectedTurn: TurkishSide;
  nextState: TurkishGameState;
  meta: TurkishMatchMeta;
  winnerId: string | null;
}): Promise<{ ok: boolean; match?: TurkishMatchRow | null; error?: string }> {
  const payload: TurkishMatchBoardPayload = {
    state: params.nextState,
    meta: {
      ...params.meta,
      turnStartedAt:
        params.nextState.currentTurn !== params.expectedTurn
          ? Date.now()
          : params.meta.turnStartedAt,
    },
  };

  const nextStatus: TurkishMatchRow['status'] = params.nextState.winner ? 'finished' : 'playing';

  try {
    const client = await ensureSupabaseClient();
    const { data, error } = await client
      .from('matches')
      .update({
        board_state: payload,
        current_turn: params.nextState.currentTurn,
        status: nextStatus,
        winner_id: params.winnerId,
      })
      .eq('id', params.matchId)
      .eq('status', 'playing')
      .eq('current_turn', params.expectedTurn)
      .select(
        'id, player1_id, player2_id, bet_amount, currency, board_state, current_turn, status, winner_id, created_at',
      )
      .maybeSingle();

    if (error) {
      return { ok: false, error: error.message };
    }
    if (!data) {
      return { ok: false, error: 'Jogada fora de turno ou partida já atualizada.' };
    }
    return { ok: true, match: normalizeTurkishMatchRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao sincronizar jogada.',
    };
  }
}

/**
 * Atomically marks a match finished (e.g. on timeout or resignation) and returns true if this client won the lock.
 */
export async function finishTurkishMatchStatus(params: {
  matchId: string;
  winnerId: string;
  nextState: TurkishGameState;
  meta: TurkishMatchMeta;
}): Promise<{ claimed: boolean }> {
  try {
    const client = await ensureSupabaseClient();
    const { data, error } = await client
      .from('matches')
      .update({
        status: 'finished',
        winner_id: params.winnerId,
        board_state: { state: params.nextState, meta: params.meta },
      })
      .eq('id', params.matchId)
      .eq('status', 'playing')
      .select('id');

    if (error) return { claimed: false };
    return { claimed: Array.isArray(data) && data.length > 0 };
  } catch {
    return { claimed: false };
  }
}

/**
 * Credits 90% of the total match pot to the winner (converted to BRL balance via Supabase RPC)
 * and logs the 10% platform fee in `admin_earnings` + `carteira_adm`.
 */
export async function payoutTurkishMatchWinner(params: {
  matchId: string;
  winnerEmail: string;
  betAmount: number;
  currency: TurkishCurrency;
  exchangeRate: number;
}): Promise<{
  ok: boolean;
  totalPot: number;
  houseFee: number;
  winnerPayout: number;
  newBalanceCents: number | null;
  error?: string;
}> {
  const totalPot = round2(params.betAmount * 2);
  const houseFee = round2(totalPot * TURKISH_HOUSE_FEE_RATE);
  const winnerPayout = round2(Math.max(0, totalPot - houseFee));

  const winnerPayoutBrl = convertTurkishAmount(
    winnerPayout,
    params.currency,
    'BRL',
    params.exchangeRate,
  );
  const houseFeeBrl = convertTurkishAmount(
    houseFee,
    params.currency,
    'BRL',
    params.exchangeRate,
  );

  if (winnerPayoutBrl <= 0) {
    return { ok: true, totalPot, houseFee, winnerPayout, newBalanceCents: null };
  }

  try {
    const client = await ensureSupabaseClient();
    const { data, error } = await client.rpc('premiar_vencedor', {
      p_email: params.winnerEmail.trim().toLowerCase(),
      p_premio: winnerPayoutBrl,
    });

    if (error) {
      return {
        ok: false,
        totalPot,
        houseFee,
        winnerPayout,
        newBalanceCents: null,
        error: error.message,
      };
    }

    const payloadErr = extractRpcPayloadError(data);
    if (payloadErr) {
      return {
        ok: false,
        totalPot,
        houseFee,
        winnerPayout,
        newBalanceCents: null,
        error: payloadErr,
      };
    }

    // Record 10% house fee in admin_earnings (BRL/USD normalized)
    const earningCurrency = params.currency === 'USD' ? 'USD' : 'BRL';
    const earningPot =
      params.currency === 'TRY'
        ? convertTurkishAmount(totalPot, 'TRY', 'BRL', params.exchangeRate)
        : totalPot;
    const earningFee =
      params.currency === 'TRY'
        ? convertTurkishAmount(houseFee, 'TRY', 'BRL', params.exchangeRate)
        : houseFee;
    const earningWinner =
      params.currency === 'TRY'
        ? convertTurkishAmount(winnerPayout, 'TRY', 'BRL', params.exchangeRate)
        : winnerPayout;

    void recordAdminEarning({
      room_id: params.matchId,
      total_pot: earningPot,
      house_fee_amount: earningFee,
      winner_payout: earningWinner,
      currency: earningCurrency,
    });

    if (earningFee > 0) {
      void client
        .from('admin_ledger')
        .insert({
          game_slug: 'damas_turcas',
          currency: earningCurrency,
          total_pot: earningPot,
          fee_percentage_applied: Math.round(TURKISH_HOUSE_FEE_RATE * 10000) / 100,
          admin_profit: earningFee,
          winner_payout: earningWinner,
        })
        .then(() => undefined, () => undefined);
    }

    if (houseFeeBrl > 0) {
      void registrarComissaoAdm(houseFeeBrl);
    }

    return {
      ok: true,
      totalPot,
      houseFee,
      winnerPayout,
      newBalanceCents: parseRpcBalanceCents(data),
    };
  } catch (err) {
    return {
      ok: false,
      totalPot,
      houseFee,
      winnerPayout,
      newBalanceCents: null,
      error: err instanceof Error ? err.message : 'Erro ao transferir prêmio.',
    };
  }
}

export async function cancelWaitingTurkishMatch(matchId: string, hostId: string): Promise<boolean> {
  try {
    const client = await ensureSupabaseClient();
    const { data, error } = await client
      .from('matches')
      .update({ status: 'cancelled' })
      .eq('id', matchId)
      .eq('player1_id', hostId)
      .eq('status', 'waiting')
      .select('id');
    if (error) return false;
    return Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

/**
 * Real-time subscription to a single match row using `supabase.channel()`.
 */
export function subscribeToTurkishMatch(
  matchId: string,
  onMatchUpdate: (match: TurkishMatchRow) => void,
): () => void {
  const channel = supabase
    .channel(`turkish-match-${matchId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'matches',
        filter: `id=eq.${matchId}`,
      },
      (payload) => {
        const normalized = normalizeTurkishMatchRow(payload.new as Record<string, unknown>);
        if (normalized) onMatchUpdate(normalized);
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Real-time subscription to the open lobby (`matches` table changes).
 */
export function subscribeToOpenTurkishMatches(onChange: () => void): () => void {
  const channel = supabase
    .channel('turkish-matches-lobby')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'matches' },
      () => {
        onChange();
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
