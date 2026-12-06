import { supabase } from './supabase';
import { F1_MAX_PLAYERS, getF1TeamById, pickFirstAvailableF1TeamId } from './f1Teams';

export type F1RoomStatus = 'waiting' | 'racing' | 'finished';

export interface F1Room {
  id: string;
  name: string;
  status: F1RoomStatus;
  max_players: number;
  host_id: string | null;
  winner_id: string | null;
  created_at: string;
  player_count?: number;
}

export interface F1RoomPlayer {
  id: string;
  room_id: string;
  user_id: string;
  username: string;
  color: string;
  is_ready: boolean;
  created_at: string;
}

// Column-name adapters discovered lazily if the Supabase schema uses alternative column aliases
let colorColumnName: 'color' | 'team_color' | 'car_color' = 'color';
let readyColumnName: 'is_ready' | 'ready' = 'is_ready';
let usernameColumnName: 'username' | 'player_name' | 'name' | null = 'username';

function readStr(row: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return null;
}

function readNum(row: Record<string, unknown>, keys: string[], fallback: number): number {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const n = Number(val);
      if (Number.isFinite(n)) return n;
    }
  }
  return fallback;
}

export function normalizeF1Room(raw: Record<string, unknown>, playerCount?: number): F1Room {
  const id = String(raw.id ?? '');
  const rawStatus = String(raw.status ?? 'waiting').toLowerCase();
  const status: F1RoomStatus =
    rawStatus === 'racing' || rawStatus === 'finished' ? rawStatus : 'waiting';
  const name =
    readStr(raw, ['name', 'room_name', 'title', 'code']) ||
    `GP #${id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;

  return {
    id,
    name,
    status,
    max_players: Math.max(2, Math.min(F1_MAX_PLAYERS, readNum(raw, ['max_players'], F1_MAX_PLAYERS))),
    host_id: readStr(raw, ['host_id', 'created_by', 'owner_id']),
    winner_id: readStr(raw, ['winner_id']),
    created_at: readStr(raw, ['created_at']) || new Date().toISOString(),
    player_count: playerCount,
  };
}

export function normalizeF1Player(raw: Record<string, unknown>): F1RoomPlayer {
  const rawColor =
    readStr(raw, ['color', 'team_color', 'car_color', 'team']) || 'red';
  const rawReady = raw.is_ready ?? raw.ready ?? false;
  const userId = String(raw.user_id ?? '');
  const username =
    readStr(raw, ['username', 'player_name', 'name', 'driver_name']) ||
    `Piloto ${userId.slice(0, 4).toUpperCase()}`;

  return {
    id: String(raw.id ?? `${raw.room_id}-${userId}`),
    room_id: String(raw.room_id ?? ''),
    user_id: userId,
    username,
    color: getF1TeamById(rawColor).id,
    is_ready: Boolean(rawReady),
    created_at: readStr(raw, ['created_at', 'joined_at']) || new Date().toISOString(),
  };
}

function extractMissingColumn(err: { code?: string; message?: string } | null): string | null {
  if (!err?.message) return null;
  const match =
    err.message.match(/Could not find the '([^']+)' column/i) ||
    err.message.match(/column "?([a-zA-Z0-9_]+)"? of relation/i) ||
    err.message.match(/column "([^"]+)" does not exist/i);
  return match ? match[1] : null;
}

export function formatF1SupabaseError(err: unknown): string {
  if (!err) return 'Erro ao comunicar com o Supabase.';
  if (typeof err === 'string') return err;
  if (typeof err === 'object') {
    const rec = err as { code?: string; message?: string; hint?: string };
    if (rec.code === '42501') {
      return 'Permissão negada nas tabelas f1_rooms / f1_room_players no Supabase (verifique RLS / GRANT).';
    }
    if (rec.code === '42P01' || rec.code === 'PGRST205') {
      return 'Tabela f1_rooms ou f1_room_players não encontrada no Supabase.';
    }
    if (rec.message) return rec.message;
  }
  return 'Erro inesperado no servidor F1.';
}

/**
 * Fetches all open (waiting) F1 rooms along with live player counts from f1_room_players.
 */
export async function listOpenF1Rooms(): Promise<{ rooms: F1Room[]; error?: string }> {
  const { data: roomRows, error: roomsErr } = await supabase
    .from('f1_rooms')
    .select('*')
    .eq('status', 'waiting')
    .order('created_at', { ascending: false })
    .limit(30);

  if (roomsErr) {
    return { rooms: [], error: formatF1SupabaseError(roomsErr) };
  }

  const rawRooms = (roomRows || []) as Array<Record<string, unknown>>;
  if (rawRooms.length === 0) {
    return { rooms: [] };
  }

  const roomIds = rawRooms.map((r) => String(r.id));
  const counts = new Map<string, number>();

  const { data: playerRows } = await supabase
    .from('f1_room_players')
    .select('room_id')
    .in('room_id', roomIds);

  if (Array.isArray(playerRows)) {
    for (const p of playerRows as Array<{ room_id?: unknown }>) {
      const rid = String(p.room_id ?? '');
      counts.set(rid, (counts.get(rid) || 0) + 1);
    }
  }

  const rooms = rawRooms.map((row) => {
    const id = String(row.id ?? '');
    return normalizeF1Room(row, counts.get(id) || 0);
  });

  return { rooms };
}

/**
 * Fetches a single F1 room + ordered list of players in that room.
 */
export async function fetchF1RoomDetails(
  roomId: string,
): Promise<{ room: F1Room | null; players: F1RoomPlayer[]; error?: string }> {
  const [{ data: roomRow, error: roomErr }, { data: playerRows, error: playersErr }] =
    await Promise.all([
      supabase.from('f1_rooms').select('*').eq('id', roomId).maybeSingle(),
      supabase
        .from('f1_room_players')
        .select('*')
        .eq('room_id', roomId)
        .order('created_at', { ascending: true }),
    ]);

  if (roomErr) {
    return { room: null, players: [], error: formatF1SupabaseError(roomErr) };
  }

  let rawPlayers = (playerRows || []) as Array<Record<string, unknown>>;
  if (playersErr) {
    // Fallback if created_at column does not exist on f1_room_players
    const retry = await supabase.from('f1_room_players').select('*').eq('room_id', roomId);
    if (retry.error) {
      return {
        room: roomRow ? normalizeF1Room(roomRow as Record<string, unknown>, 0) : null,
        players: [],
        error: formatF1SupabaseError(retry.error),
      };
    }
    rawPlayers = (retry.data || []) as Array<Record<string, unknown>>;
  }

  const players = rawPlayers.map(normalizeF1Player);
  const room = roomRow
    ? normalizeF1Room(roomRow as Record<string, unknown>, players.length)
    : null;

  return { room, players };
}

/**
 * Creates a new F1 room (up to 8 players) and joins the creator immediately.
 */
export async function createF1Room(params: {
  roomName: string;
  userId: string;
  username: string;
}): Promise<{ room: F1Room | null; players: F1RoomPlayer[]; error?: string }> {
  const cleanName = params.roomName.trim() || `GP de ${params.username.split(' ')[0] || 'F1'}`;
  const payload: Record<string, unknown> = {
    name: cleanName,
    status: 'waiting',
    max_players: F1_MAX_PLAYERS,
    host_id: params.userId,
  };

  let createdRow: Record<string, unknown> | null = null;
  let lastErr: unknown = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await supabase
      .from('f1_rooms')
      .insert(payload)
      .select('*')
      .single();

    if (!error && data) {
      createdRow = data as Record<string, unknown>;
      lastErr = null;
      break;
    }

    lastErr = error;
    const missingCol = extractMissingColumn(error);
    if (missingCol && missingCol in payload) {
      delete payload[missingCol];
      continue;
    }
    break;
  }

  if (!createdRow) {
    return { room: null, players: [], error: formatF1SupabaseError(lastErr) };
  }

  const room = normalizeF1Room(createdRow, 0);
  const joined = await joinF1Room({
    roomId: room.id,
    userId: params.userId,
    username: params.username,
  });

  if (joined.error) {
    return { room: null, players: [], error: joined.error };
  }

  return {
    room: joined.room ?? room,
    players: joined.players,
  };
}

/**
 * Joins an open F1 room, enforcing max 8 players and auto-assigning a free team color.
 */
export async function joinF1Room(params: {
  roomId: string;
  userId: string;
  username: string;
}): Promise<{ room: F1Room | null; players: F1RoomPlayer[]; error?: string }> {
  const current = await fetchF1RoomDetails(params.roomId);
  if (current.error || !current.room) {
    return { room: null, players: [], error: current.error || 'Sala não encontrada.' };
  }

  const existingMe = current.players.find((p) => p.user_id === params.userId);
  if (existingMe) {
    return { room: current.room, players: current.players };
  }

  if (current.room.status !== 'waiting') {
    return { room: null, players: [], error: 'Esta corrida já iniciou ou foi finalizada.' };
  }

  const maxPlayers = current.room.max_players || F1_MAX_PLAYERS;
  if (current.players.length >= maxPlayers) {
    return { room: null, players: [], error: `Sala lotada (${maxPlayers}/${maxPlayers} pilotos).` };
  }

  const assignedColor = pickFirstAvailableF1TeamId(current.players.map((p) => p.color));

  const buildPlayerPayload = () => {
    const p: Record<string, unknown> = {
      room_id: params.roomId,
      user_id: params.userId,
      [colorColumnName]: assignedColor,
      [readyColumnName]: false,
    };
    if (usernameColumnName) {
      p[usernameColumnName] = params.username;
    }
    return p;
  };

  let inserted = false;
  let lastErr: unknown = null;

  for (let attempt = 0; attempt < 6; attempt++) {
    const payload = buildPlayerPayload();
    const { error } = await supabase.from('f1_room_players').insert(payload);
    if (!error) {
      inserted = true;
      break;
    }

    // Duplicate key (already in room) — treat as success
    if (error.code === '23505') {
      inserted = true;
      break;
    }

    lastErr = error;
    const missingCol = extractMissingColumn(error);
    if (missingCol === 'color') {
      colorColumnName = 'team_color';
      continue;
    }
    if (missingCol === 'team_color') {
      colorColumnName = 'car_color';
      continue;
    }
    if (missingCol === 'is_ready') {
      readyColumnName = 'ready';
      continue;
    }
    if (missingCol === 'username') {
      usernameColumnName = 'player_name';
      continue;
    }
    if (missingCol === 'player_name') {
      usernameColumnName = 'name';
      continue;
    }
    if (missingCol === 'name') {
      usernameColumnName = null;
      continue;
    }
    break;
  }

  if (!inserted) {
    return { room: null, players: [], error: formatF1SupabaseError(lastErr) };
  }

  return fetchF1RoomDetails(params.roomId);
}

/**
 * Updates the current player's chosen team color (after verifying it isn't taken).
 */
export async function updateF1PlayerColor(params: {
  roomId: string;
  userId: string;
  colorId: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { players } = await fetchF1RoomDetails(params.roomId);
  const takenByOther = players.some(
    (p) => p.user_id !== params.userId && getF1TeamById(p.color).id === params.colorId,
  );
  if (takenByOther) {
    return { ok: false, error: 'Essa equipe/cor já foi escolhida por outro piloto na sala.' };
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const { error } = await supabase
      .from('f1_room_players')
      .update({ [colorColumnName]: params.colorId })
      .eq('room_id', params.roomId)
      .eq('user_id', params.userId);

    if (!error) return { ok: true };

    const missingCol = extractMissingColumn(error);
    if (missingCol === 'color') {
      colorColumnName = 'team_color';
      continue;
    }
    if (missingCol === 'team_color') {
      colorColumnName = 'car_color';
      continue;
    }
    return { ok: false, error: formatF1SupabaseError(error) };
  }

  return { ok: false, error: 'Não foi possível atualizar a cor do carro.' };
}

/**
 * Toggles the current player's ready state in f1_room_players.
 */
export async function updateF1PlayerReady(params: {
  roomId: string;
  userId: string;
  isReady: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error } = await supabase
      .from('f1_room_players')
      .update({ [readyColumnName]: params.isReady })
      .eq('room_id', params.roomId)
      .eq('user_id', params.userId);

    if (!error) return { ok: true };

    const missingCol = extractMissingColumn(error);
    if (missingCol === 'is_ready') {
      readyColumnName = 'ready';
      continue;
    }
    return { ok: false, error: formatF1SupabaseError(error) };
  }

  return { ok: false, error: 'Não foi possível atualizar o status Pronto.' };
}

/**
 * Removes the current player from f1_room_players when leaving a waiting room.
 */
export async function leaveF1Room(params: {
  roomId: string;
  userId: string;
}): Promise<void> {
  try {
    await supabase
      .from('f1_room_players')
      .delete()
      .eq('room_id', params.roomId)
      .eq('user_id', params.userId);
  } catch {
    // ignore cleanup errors on unload
  }
}

/**
 * Atomically transitions an F1 room from 'waiting' -> 'racing'.
 * Returns true if this client won the transition (or room is already racing).
 */
export async function transitionF1RoomToRacing(
  roomId: string,
): Promise<{ ok: boolean; transitioned: boolean; error?: string }> {
  const { data, error } = await supabase
    .from('f1_rooms')
    .update({ status: 'racing' })
    .eq('id', roomId)
    .eq('status', 'waiting')
    .select('id, status');

  if (error) {
    return { ok: false, transitioned: false, error: formatF1SupabaseError(error) };
  }

  return {
    ok: true,
    transitioned: Array.isArray(data) && data.length > 0,
  };
}

/**
 * Atomically marks the first finisher as winner_id and sets f1_rooms.status = 'finished'.
 */
export async function finishF1RoomWithWinner(params: {
  roomId: string;
  winnerId: string;
}): Promise<{ ok: boolean; claimedWin: boolean; error?: string }> {
  const { data, error } = await supabase
    .from('f1_rooms')
    .update({
      winner_id: params.winnerId,
      status: 'finished',
    })
    .eq('id', params.roomId)
    .eq('status', 'racing')
    .select('id, status, winner_id');

  if (error) {
    return { ok: false, claimedWin: false, error: formatF1SupabaseError(error) };
  }

  return {
    ok: true,
    claimedWin: Array.isArray(data) && data.length > 0,
  };
}
