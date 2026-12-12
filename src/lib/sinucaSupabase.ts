import type { CurrencyCode } from '../types';
import { recordAdminEarning } from './adminEarnings';
import { sanitizeGlobalRate } from './globalBetting';
import {
  type PoolBall,
  type SinucaGameState,
  type SinucaSide,
  createInitialSinucaState,
} from './sinucaEngine';
import {
  ensureSupabaseClient,
  extractRpcPayloadError,
  parseRpcBalanceCents,
  registrarComissaoAdm,
  supabase,
} from './supabase';

export const SINUCA_HOUSE_FEE_RATE = 0.1;

function round2(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}

export interface SinucaMatchMeta {
  game: 'sinuca_1v1';
  roomCode: string;
  stakeBrlCents: number;
  displayCurrency: CurrencyCode;
  player1Name: string;
  player1Country: string;
  player1AvatarUrl?: string | null;
  player2Name?: string | null;
  player2Country?: string | null;
  player2AvatarUrl?: string | null;
  exchangeRate: number;
  turnStartedAt: number;
}

export interface SinucaMatchBoardPayload {
  state: SinucaGameState;
  meta: SinucaMatchMeta;
}

export interface SinucaMatchRow {
  id: string;
  player1_id: string;
  player2_id: string | null;
  bet_amount: number;
  currency: 'BRL' | 'USD';
  board_state: SinucaMatchBoardPayload;
  current_turn: 'white' | 'black';
  status: 'waiting' | 'playing' | 'finished' | 'cancelled';
  winner_id: string | null;
  created_at: string;
  updated_at?: string;
}

export interface SinucaShotBroadcastPayload {
  shotId: string;
  shooterSide: SinucaSide;
  angle: number;
  power: number;
  cueX: number;
  cueY: number;
  startBalls: PoolBall[];
  finalMatch: SinucaMatchRow;
}

export interface SinucaAimBroadcastPayload {
  side: SinucaSide;
  angle: number;
  power: number;
  cueX?: number;
  cueY?: number;
}

function sinucaSideToDbTurn(side: SinucaSide): 'white' | 'black' {
  return side === 'p1' ? 'white' : 'black';
}

function generateSinucaRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'SN';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function normalizeSinucaMatchRow(raw: Record<string, unknown>): SinucaMatchRow | null {
  const id = String(raw.id || '').trim();
  const player1_id = String(raw.player1_id || '').trim();
  if (!id || !player1_id) return null;

  const rawPayload = raw.board_state as Partial<SinucaMatchBoardPayload> | null | undefined;
  if (!rawPayload?.meta || rawPayload.meta.game !== 'sinuca_1v1') {
    return null;
  }

  const state: SinucaGameState =
    rawPayload.state && Array.isArray(rawPayload.state.balls) && rawPayload.state.balls.length >= 16
      ? rawPayload.state
      : createInitialSinucaState();

  const rawCurrency = String(raw.currency || 'BRL').toUpperCase() === 'USD' ? 'USD' : 'BRL';
  const betAmount = round2(Number(raw.bet_amount ?? 2));
  const exchangeRate = sanitizeGlobalRate(rawPayload.meta.exchangeRate);
  const derivedBrlCents =
    typeof rawPayload.meta.stakeBrlCents === 'number' && rawPayload.meta.stakeBrlCents >= 200
      ? Math.round(rawPayload.meta.stakeBrlCents)
      : rawCurrency === 'USD'
        ? Math.max(200, Math.round(betAmount * exchangeRate * 100))
        : Math.max(200, Math.round(betAmount * 100));

  const meta: SinucaMatchMeta = {
    game: 'sinuca_1v1',
    roomCode: String(rawPayload.meta.roomCode || id.slice(0, 6).toUpperCase()),
    stakeBrlCents: derivedBrlCents,
    displayCurrency: (rawPayload.meta.displayCurrency as CurrencyCode) || rawCurrency,
    player1Name: String(rawPayload.meta.player1Name || 'Player 1'),
    player1Country: String(rawPayload.meta.player1Country || 'BR'),
    player1AvatarUrl: rawPayload.meta.player1AvatarUrl || null,
    player2Name: rawPayload.meta.player2Name ? String(rawPayload.meta.player2Name) : null,
    player2Country: rawPayload.meta.player2Country ? String(rawPayload.meta.player2Country) : null,
    player2AvatarUrl: rawPayload.meta.player2AvatarUrl || null,
    exchangeRate,
    turnStartedAt:
      typeof rawPayload.meta.turnStartedAt === 'number'
        ? rawPayload.meta.turnStartedAt
        : Date.now(),
  };

  const rawStatus = String(raw.status || 'waiting').toLowerCase();
  const status: SinucaMatchRow['status'] =
    rawStatus === 'playing' || rawStatus === 'finished' || rawStatus === 'cancelled'
      ? rawStatus
      : 'waiting';

  const current_turn: 'white' | 'black' =
    String(raw.current_turn || sinucaSideToDbTurn(state.currentTurn)).toLowerCase() === 'black'
      ? 'black'
      : 'white';

  return {
    id,
    player1_id,
    player2_id: raw.player2_id ? String(raw.player2_id) : null,
    bet_amount: betAmount,
    currency: rawCurrency,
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

export async function refundSinucaStakeRpc(params: {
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

export async function fetchOpenSinucaMatches(): Promise<{
  matches: SinucaMatchRow[];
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
      .limit(40);

    if (error) {
      return { matches: [], error: error.message };
    }

    const list: SinucaMatchRow[] = [];
    for (const raw of Array.isArray(data) ? data : []) {
      const normalized = normalizeSinucaMatchRow(raw as Record<string, unknown>);
      if (normalized) list.push(normalized);
    }
    return { matches: list };
  } catch (err) {
    return {
      matches: [],
      error: err instanceof Error ? err.message : 'Failed to fetch 8-Ball Pool matches.',
    };
  }
}

export async function fetchSinucaMatchByIdOrCode(idOrCode: string): Promise<SinucaMatchRow | null> {
  const clean = idOrCode.trim();
  if (!clean) return null;
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);
    if (isUuid) {
      const { data } = await supabase
        .from('matches')
        .select(
          'id, player1_id, player2_id, bet_amount, currency, board_state, current_turn, status, winner_id, created_at',
        )
        .eq('id', clean)
        .maybeSingle();
      if (data) return normalizeSinucaMatchRow(data as Record<string, unknown>);
    }

    const { matches } = await fetchOpenSinucaMatches();
    const upper = clean.toUpperCase();
    return (
      matches.find(
        (m) =>
          m.id.toUpperCase() === upper ||
          m.board_state.meta.roomCode.toUpperCase() === upper ||
          m.id.slice(0, 6).toUpperCase() === upper,
      ) || null
    );
  } catch {
    return null;
  }
}

export async function createSinucaMatch(params: {
  userId: string;
  username: string;
  countryCode: string;
  avatarUrl?: string | null;
  stakeBrlCents: number;
  displayCurrency: CurrencyCode;
  exchangeRate: number;
}): Promise<{ match: SinucaMatchRow | null; error?: string }> {
  const safeRate = sanitizeGlobalRate(params.exchangeRate);
  const safeBrlCents = Math.max(200, Math.round(params.stakeBrlCents));
  // Store DB row in BRL (min 2.00) so `matches` CHECK constraint supports all 13 global currencies seamlessly
  const betAmountBrl = round2(safeBrlCents / 100);
  const roomCode = generateSinucaRoomCode();

  const payload: SinucaMatchBoardPayload = {
    state: createInitialSinucaState('p1'),
    meta: {
      game: 'sinuca_1v1',
      roomCode,
      stakeBrlCents: safeBrlCents,
      displayCurrency: params.displayCurrency,
      player1Name: params.username.trim().slice(0, 32) || 'Player 1',
      player1Country: params.countryCode.trim().toUpperCase().slice(0, 4) || 'BR',
      player1AvatarUrl: params.avatarUrl || null,
      player2Name: null,
      player2Country: null,
      player2AvatarUrl: null,
      exchangeRate: safeRate,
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
        bet_amount: betAmountBrl,
        currency: 'BRL',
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
      return {
        match: null,
        error: error?.message || 'Could not create 8-Ball Pool room in Supabase.',
      };
    }

    return { match: normalizeSinucaMatchRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      match: null,
      error: err instanceof Error ? err.message : 'Exception creating 8-Ball Pool room.',
    };
  }
}

export async function joinSinucaMatch(params: {
  match: SinucaMatchRow;
  userId: string;
  username: string;
  countryCode: string;
  avatarUrl?: string | null;
}): Promise<{ match: SinucaMatchRow | null; error?: string }> {
  if (params.match.player1_id === params.userId) {
    return { match: params.match };
  }

  const updatedPayload: SinucaMatchBoardPayload = {
    state: params.match.board_state.state,
    meta: {
      ...params.match.board_state.meta,
      player2Name: params.username.trim().slice(0, 32) || 'Player 2',
      player2Country: params.countryCode.trim().toUpperCase().slice(0, 4) || 'US',
      player2AvatarUrl: params.avatarUrl || null,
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
      return { match: null, error: 'Room already filled or cancelled.' };
    }

    return { match: normalizeSinucaMatchRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      match: null,
      error: err instanceof Error ? err.message : 'Failed to join 8-Ball Pool room.',
    };
  }
}

export async function commitSinucaMatchState(params: {
  matchId: string;
  expectedTurn: SinucaSide;
  nextState: SinucaGameState;
  meta: SinucaMatchMeta;
  winnerId: string | null;
}): Promise<{ ok: boolean; match?: SinucaMatchRow | null; error?: string }> {
  const payload: SinucaMatchBoardPayload = {
    state: params.nextState,
    meta: {
      ...params.meta,
      turnStartedAt: Date.now(),
    },
  };

  const nextStatus: SinucaMatchRow['status'] = params.nextState.winner ? 'finished' : 'playing';

  try {
    const client = await ensureSupabaseClient();
    const { data, error } = await client
      .from('matches')
      .update({
        board_state: payload,
        current_turn: sinucaSideToDbTurn(params.nextState.currentTurn),
        status: nextStatus,
        winner_id: params.winnerId,
      })
      .eq('id', params.matchId)
      .eq('status', 'playing')
      .eq('current_turn', sinucaSideToDbTurn(params.expectedTurn))
      .select(
        'id, player1_id, player2_id, bet_amount, currency, board_state, current_turn, status, winner_id, created_at',
      )
      .maybeSingle();

    if (error) {
      return { ok: false, error: error.message };
    }
    if (!data) {
      return { ok: false, error: 'State already advanced or out of turn.' };
    }
    return { ok: true, match: normalizeSinucaMatchRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to sync 8-Ball Pool state.',
    };
  }
}

export async function finishSinucaMatchStatus(params: {
  matchId: string;
  winnerId: string;
  nextState: SinucaGameState;
  meta: SinucaMatchMeta;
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

export async function cancelWaitingSinucaMatch(matchId: string, hostId: string): Promise<boolean> {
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
 * Credits 90% of the total room pot to the winner in Supabase via `premiar_vencedor`
 * and logs the 10% platform commission to `admin_earnings`, `admin_ledger`, and `carteira_adm`.
 */
export async function payoutSinucaMatchWinner(params: {
  matchId: string;
  winnerEmail: string;
  stakeBrlCents: number;
}): Promise<{
  ok: boolean;
  winnerPayoutBrlCents: number;
  houseFeeBrlCents: number;
  newBalanceCents: number | null;
  error?: string;
}> {
  const totalPotCents = Math.max(0, Math.round(params.stakeBrlCents * 2));
  const houseFeeCents = Math.round(totalPotCents * SINUCA_HOUSE_FEE_RATE);
  const winnerPayoutCents = Math.max(0, totalPotCents - houseFeeCents);

  const totalPotBrl = round2(totalPotCents / 100);
  const houseFeeBrl = round2(houseFeeCents / 100);
  const winnerPayoutBrl = round2(winnerPayoutCents / 100);

  if (winnerPayoutBrl <= 0) {
    return { ok: true, winnerPayoutBrlCents: 0, houseFeeBrlCents: 0, newBalanceCents: null };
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
        winnerPayoutBrlCents: winnerPayoutCents,
        houseFeeBrlCents: houseFeeCents,
        newBalanceCents: null,
        error: error.message,
      };
    }

    const payloadErr = extractRpcPayloadError(data);
    if (payloadErr) {
      return {
        ok: false,
        winnerPayoutBrlCents: winnerPayoutCents,
        houseFeeBrlCents: houseFeeCents,
        newBalanceCents: null,
        error: payloadErr,
      };
    }

    void recordAdminEarning({
      room_id: params.matchId,
      total_pot: totalPotBrl,
      house_fee_amount: houseFeeBrl,
      winner_payout: winnerPayoutBrl,
      currency: 'BRL',
    });

    if (houseFeeBrl > 0) {
      void client
        .from('admin_ledger')
        .insert({
          game_slug: 'sinuca',
          currency: 'BRL',
          total_pot: totalPotBrl,
          fee_percentage_applied: Math.round(SINUCA_HOUSE_FEE_RATE * 10000) / 100,
          admin_profit: houseFeeBrl,
          winner_payout: winnerPayoutBrl,
        })
        .then(() => undefined, () => undefined);

      void registrarComissaoAdm(houseFeeBrl);
    }

    return {
      ok: true,
      winnerPayoutBrlCents: winnerPayoutCents,
      houseFeeBrlCents: houseFeeCents,
      newBalanceCents: parseRpcBalanceCents(data),
    };
  } catch (err) {
    return {
      ok: false,
      winnerPayoutBrlCents: winnerPayoutCents,
      houseFeeBrlCents: houseFeeCents,
      newBalanceCents: null,
      error: err instanceof Error ? err.message : 'Failed to transfer prize.',
    };
  }
}

export interface SinucaRealtimeHandle {
  broadcastShot: (payload: SinucaShotBroadcastPayload) => void;
  broadcastAim: (payload: SinucaAimBroadcastPayload) => void;
  broadcastState: (match: SinucaMatchRow) => void;
  unsubscribe: () => void;
}

/**
 * Dual-channel Supabase Realtime subscription (postgres_changes + Broadcast):
 * - `sinuca_shot`: carries shot angle, power, startBalls, and exact finalMatch for smooth synchronized animation
 * - `sinuca_aim`: throttled live aiming line & cue-ball placement preview
 * - `sinuca_sync` & postgres_changes: authoritative room & state updates
 */
export function subscribeToSinucaMatch(
  matchId: string,
  callbacks: {
    onMatchUpdate: (match: SinucaMatchRow) => void;
    onShotBroadcast: (payload: SinucaShotBroadcastPayload) => void;
    onAimBroadcast: (payload: SinucaAimBroadcastPayload) => void;
  },
): SinucaRealtimeHandle {
  const channel = supabase
    .channel(`sinuca-match-${matchId}`, {
      config: { broadcast: { self: false } },
    })
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'matches',
        filter: `id=eq.${matchId}`,
      },
      (payload) => {
        const normalized = normalizeSinucaMatchRow(payload.new as Record<string, unknown>);
        if (normalized) callbacks.onMatchUpdate(normalized);
      },
    )
    .on('broadcast', { event: 'sinuca_shot' }, ({ payload }) => {
      if (payload && typeof payload === 'object' && 'shotId' in payload && 'finalMatch' in payload) {
        const typed = payload as SinucaShotBroadcastPayload;
        const normalizedFinal = normalizeSinucaMatchRow(
          typed.finalMatch as unknown as Record<string, unknown>,
        );
        if (normalizedFinal) {
          callbacks.onShotBroadcast({
            ...typed,
            finalMatch: normalizedFinal,
          });
        }
      }
    })
    .on('broadcast', { event: 'sinuca_aim' }, ({ payload }) => {
      if (payload && typeof payload === 'object' && 'angle' in payload) {
        callbacks.onAimBroadcast(payload as SinucaAimBroadcastPayload);
      }
    })
    .on('broadcast', { event: 'sinuca_sync' }, ({ payload }) => {
      if (payload && typeof payload === 'object' && 'match' in payload) {
        const maybe = normalizeSinucaMatchRow(
          (payload as { match: Record<string, unknown> }).match,
        );
        if (maybe) callbacks.onMatchUpdate(maybe);
      }
    })
    .subscribe();

  return {
    broadcastShot: (payload: SinucaShotBroadcastPayload) => {
      void channel.send({
        type: 'broadcast',
        event: 'sinuca_shot',
        payload,
      });
    },
    broadcastAim: (payload: SinucaAimBroadcastPayload) => {
      void channel.send({
        type: 'broadcast',
        event: 'sinuca_aim',
        payload,
      });
    },
    broadcastState: (match: SinucaMatchRow) => {
      void channel.send({
        type: 'broadcast',
        event: 'sinuca_sync',
        payload: { match },
      });
    },
    unsubscribe: () => {
      void supabase.removeChannel(channel);
    },
  };
}

export function subscribeToOpenSinucaMatches(onChange: () => void): () => void {
  const channel = supabase
    .channel('sinuca-matches-lobby')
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
