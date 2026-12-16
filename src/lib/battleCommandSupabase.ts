import type { CurrencyCode } from '../types';
import { recordAdminEarning } from './adminEarnings';
import { sanitizeGlobalRate } from './globalBetting';
import {
  type BattleCommandState,
  type BattleSide,
  createInitialBattleState,
} from './battleCommandEngine';
import {
  ensureSupabaseClient,
  extractRpcPayloadError,
  parseRpcBalanceCents,
  registrarComissaoAdm,
  supabase,
} from './supabase';

export const BC_HOUSE_FEE_RATE = 0.1;

function round2(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}

export interface BattleCommandMatchMeta {
  game: 'battle_command_1v1';
  roomCode: string;
  isPrivate?: boolean;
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

export interface BattleCommandBoardPayload {
  state: BattleCommandState;
  meta: BattleCommandMatchMeta;
}

export interface BattleCommandMatchRow {
  id: string;
  player1_id: string;
  player2_id: string | null;
  bet_amount: number;
  currency: 'BRL' | 'USD';
  board_state: BattleCommandBoardPayload;
  current_turn: 'white' | 'black';
  status: 'waiting' | 'playing' | 'finished' | 'cancelled';
  winner_id: string | null;
  created_at: string;
  updated_at?: string;
}

function sideToDbTurn(side: BattleSide): 'white' | 'black' {
  return side === 'blue' ? 'white' : 'black';
}

function generateBattleRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'BC';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function normalizeBattleCommandMatchRow(
  raw: Record<string, unknown>,
): BattleCommandMatchRow | null {
  const id = String(raw.id || '').trim();
  const player1_id = String(raw.player1_id || '').trim();
  if (!id || !player1_id) return null;

  const rawPayload = raw.board_state as Partial<BattleCommandBoardPayload> | null | undefined;
  if (!rawPayload?.meta || rawPayload.meta.game !== 'battle_command_1v1') {
    return null;
  }

  const state: BattleCommandState =
    rawPayload.state && Array.isArray(rawPayload.state.units) && rawPayload.state.hqHp
      ? rawPayload.state
      : createInitialBattleState();

  const rawCurrency = String(raw.currency || 'BRL').toUpperCase() === 'USD' ? 'USD' : 'BRL';
  const betAmount = round2(Number(raw.bet_amount ?? 2));
  const exchangeRate = sanitizeGlobalRate(rawPayload.meta.exchangeRate);
  const derivedBrlCents =
    typeof rawPayload.meta.stakeBrlCents === 'number' && rawPayload.meta.stakeBrlCents >= 200
      ? Math.round(rawPayload.meta.stakeBrlCents)
      : rawCurrency === 'USD'
        ? Math.max(200, Math.round(betAmount * exchangeRate * 100))
        : Math.max(200, Math.round(betAmount * 100));

  const meta: BattleCommandMatchMeta = {
    game: 'battle_command_1v1',
    roomCode: String(rawPayload.meta.roomCode || id.slice(0, 6).toUpperCase()),
    isPrivate: Boolean(rawPayload.meta.isPrivate),
    stakeBrlCents: derivedBrlCents,
    displayCurrency: (rawPayload.meta.displayCurrency as CurrencyCode) || rawCurrency,
    player1Name: String(rawPayload.meta.player1Name || 'Commander 1'),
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
  const status: BattleCommandMatchRow['status'] =
    rawStatus === 'playing' || rawStatus === 'finished' || rawStatus === 'cancelled'
      ? rawStatus
      : 'waiting';

  const current_turn: 'white' | 'black' =
    String(raw.current_turn || sideToDbTurn(state.currentTurn)).toLowerCase() === 'black'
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

export async function refundBattleCommandStakeRpc(params: {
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

export async function fetchOpenBattleCommandMatches(includePrivate = false): Promise<{
  matches: BattleCommandMatchRow[];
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
      .limit(50);

    if (error) {
      return { matches: [], error: error.message };
    }

    const list: BattleCommandMatchRow[] = [];
    for (const raw of Array.isArray(data) ? data : []) {
      const normalized = normalizeBattleCommandMatchRow(raw as Record<string, unknown>);
      if (!normalized) continue;
      if (!includePrivate && normalized.board_state.meta.isPrivate) continue;
      list.push(normalized);
    }
    return { matches: list };
  } catch (err) {
    return {
      matches: [],
      error: err instanceof Error ? err.message : 'Failed to fetch Battle Command rooms.',
    };
  }
}

export async function fetchBattleCommandMatchByIdOrCode(
  idOrCode: string,
): Promise<BattleCommandMatchRow | null> {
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
      if (data) return normalizeBattleCommandMatchRow(data as Record<string, unknown>);
    }

    const { matches } = await fetchOpenBattleCommandMatches(true);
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

export async function createBattleCommandMatch(params: {
  userId: string;
  username: string;
  countryCode: string;
  avatarUrl?: string | null;
  stakeBrlCents: number;
  displayCurrency: CurrencyCode;
  exchangeRate: number;
  isPrivate?: boolean;
}): Promise<{ match: BattleCommandMatchRow | null; error?: string }> {
  const safeRate = sanitizeGlobalRate(params.exchangeRate);
  const safeBrlCents = Math.max(200, Math.round(params.stakeBrlCents));
  const betAmountBrl = round2(safeBrlCents / 100);
  const roomCode = generateBattleRoomCode();

  const payload: BattleCommandBoardPayload = {
    state: createInitialBattleState(),
    meta: {
      game: 'battle_command_1v1',
      roomCode,
      isPrivate: Boolean(params.isPrivate),
      stakeBrlCents: safeBrlCents,
      displayCurrency: params.displayCurrency,
      player1Name: params.username.trim().slice(0, 32) || 'Commander 1',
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
        error: error?.message || 'Could not create Battle Command room in Supabase.',
      };
    }

    return { match: normalizeBattleCommandMatchRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      match: null,
      error: err instanceof Error ? err.message : 'Exception creating Battle Command room.',
    };
  }
}

export async function joinBattleCommandMatch(params: {
  match: BattleCommandMatchRow;
  userId: string;
  username: string;
  countryCode: string;
  avatarUrl?: string | null;
}): Promise<{ match: BattleCommandMatchRow | null; error?: string }> {
  if (params.match.player1_id === params.userId) {
    return { match: params.match };
  }

  const updatedPayload: BattleCommandBoardPayload = {
    state: params.match.board_state.state,
    meta: {
      ...params.match.board_state.meta,
      player2Name: params.username.trim().slice(0, 32) || 'Commander 2',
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

    return { match: normalizeBattleCommandMatchRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      match: null,
      error: err instanceof Error ? err.message : 'Failed to join Battle Command room.',
    };
  }
}

export async function commitBattleCommandMatchState(params: {
  matchId: string;
  expectedTurn: BattleSide;
  nextState: BattleCommandState;
  meta: BattleCommandMatchMeta;
  winnerId: string | null;
  resetTurnClock?: boolean;
}): Promise<{ ok: boolean; match?: BattleCommandMatchRow | null; error?: string }> {
  const payload: BattleCommandBoardPayload = {
    state: params.nextState,
    meta: {
      ...params.meta,
      turnStartedAt:
        params.resetTurnClock || params.nextState.currentTurn !== params.expectedTurn
          ? Date.now()
          : params.meta.turnStartedAt,
    },
  };

  const nextStatus: BattleCommandMatchRow['status'] = params.nextState.winner
    ? 'finished'
    : 'playing';

  try {
    const client = await ensureSupabaseClient();
    const { data, error } = await client
      .from('matches')
      .update({
        board_state: payload,
        current_turn: sideToDbTurn(params.nextState.currentTurn),
        status: nextStatus,
        winner_id: params.winnerId,
      })
      .eq('id', params.matchId)
      .eq('status', 'playing')
      .eq('current_turn', sideToDbTurn(params.expectedTurn))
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
    return { ok: true, match: normalizeBattleCommandMatchRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to sync Battle Command state.',
    };
  }
}

export async function finishBattleCommandMatchStatus(params: {
  matchId: string;
  winnerId: string;
  nextState: BattleCommandState;
  meta: BattleCommandMatchMeta;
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

export async function cancelWaitingBattleCommandMatch(
  matchId: string,
  hostId: string,
): Promise<boolean> {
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

export async function payoutBattleCommandMatchWinner(params: {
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
  const houseFeeCents = Math.round(totalPotCents * BC_HOUSE_FEE_RATE);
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
          game_slug: 'battle_command',
          currency: 'BRL',
          total_pot: totalPotBrl,
          fee_percentage_applied: Math.round(BC_HOUSE_FEE_RATE * 10000) / 100,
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

export interface BattleCommandRealtimeHandle {
  broadcastState: (match: BattleCommandMatchRow) => void;
  unsubscribe: () => void;
}

export function subscribeToBattleCommandMatch(
  matchId: string,
  onMatchUpdate: (match: BattleCommandMatchRow) => void,
): BattleCommandRealtimeHandle {
  const channel = supabase
    .channel(`bc-match-${matchId}`, {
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
        const normalized = normalizeBattleCommandMatchRow(payload.new as Record<string, unknown>);
        if (normalized) onMatchUpdate(normalized);
      },
    )
    .on('broadcast', { event: 'bc_sync' }, ({ payload }) => {
      if (payload && typeof payload === 'object' && 'match' in payload) {
        const maybe = normalizeBattleCommandMatchRow(
          (payload as { match: Record<string, unknown> }).match,
        );
        if (maybe) onMatchUpdate(maybe);
      }
    })
    .subscribe();

  return {
    broadcastState: (match: BattleCommandMatchRow) => {
      void channel.send({
        type: 'broadcast',
        event: 'bc_sync',
        payload: { match },
      });
    },
    unsubscribe: () => {
      void supabase.removeChannel(channel);
    },
  };
}

export function subscribeToOpenBattleCommandMatches(onChange: () => void): () => void {
  const channel = supabase
    .channel('bc-matches-lobby')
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
