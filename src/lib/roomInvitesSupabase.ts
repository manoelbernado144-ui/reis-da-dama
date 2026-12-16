import type { LangCode, OnlineGameType, RoomInviteItem } from '../types';
import { isSupabaseConfigured, supabase } from './supabase';
import { getLangMeta, isValidLangCode, makePlayerAvatar } from './translator';

/**
 * Supabase table used to persist invited match rooms (`status`: 'waiting' -> 'active' | 'declined' | 'expired').
 *
 * Recommended SQL (if not yet created in Supabase):
 *   CREATE TABLE IF NOT EXISTS public.salas_convite (
 *     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 *     room_code text UNIQUE NOT NULL,
 *     game_type text NOT NULL,
 *     host_id text NOT NULL,
 *     host_name text NOT NULL,
 *     host_lang text DEFAULT 'pt',
 *     guest_id text NOT NULL,
 *     guest_name text NOT NULL,
 *     guest_lang text DEFAULT 'pt',
 *     player2_id text,
 *     status text NOT NULL DEFAULT 'waiting',
 *     expires_at timestamptz NOT NULL,
 *     created_at timestamptz NOT NULL DEFAULT now(),
 *     accepted_at timestamptz
 *   );
 *   ALTER PUBLICATION supabase_realtime ADD TABLE public.salas_convite;
 */
export const INVITE_ROOMS_TABLE = 'salas_convite';
export const INVITE_REALTIME_CHANNEL = 'room-invites-realtime';
export const INVITE_TTL_MS = 60_000;
export const INVITE_ROOM_CODE_REGEX = /^INV-[A-Z0-9]{6,16}$/;

export interface SupabaseRoomInviteRow {
  id: string;
  room_code: string;
  game_type: string;
  host_id: string;
  host_name: string;
  host_lang?: string | null;
  guest_id: string;
  guest_name: string;
  guest_lang?: string | null;
  player2_id?: string | null;
  status: string;
  expires_at: string;
  created_at: string;
  accepted_at?: string | null;
}

const VALID_GAMES = new Set<OnlineGameType>([
  'dama',
  'ludo',
  'sinuca',
  'battle_command',
  'xadrez',
  'velha',
  'corrida',
  'downhill',
  'domino',
  'truco',
]);

function makeAvatar(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`
      : (parts[0] || 'JG').slice(0, 2);
  return makePlayerAvatar(initials, '#ca8a04', '#713f12', '#FACC15');
}

export function isValidInviteRoomCode(code: string | null | undefined): boolean {
  if (!code) return false;
  return INVITE_ROOM_CODE_REGEX.test(code.trim().toUpperCase());
}

export function generateUniqueRoomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `${hex()}-${hex().slice(0, 4)}-4${hex().slice(0, 3)}-a${hex().slice(0, 3)}-${hex()}${hex().slice(0, 4)}`;
}

export function generateUniqueInviteRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      suffix += chars[bytes[i] % chars.length];
    }
  } else {
    for (let i = 0; i < 8; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return `INV-${suffix}`;
}

export function normalizeInviteGameType(raw: unknown): OnlineGameType {
  if (typeof raw === 'string' && VALID_GAMES.has(raw as OnlineGameType)) {
    return raw as OnlineGameType;
  }
  return 'dama';
}

export function isInviteExpired(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) return false;
  return nowMs >= parsed;
}

export function getInviteRemainingSeconds(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!expiresAt) return 0;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.ceil((parsed - nowMs) / 1000));
}

export function mapSupabaseRoomRowToInvite(
  row: Partial<SupabaseRoomInviteRow> | null | undefined,
  currentUserId: string | null,
): RoomInviteItem | null {
  if (!row || !row.id || !row.host_id || !row.guest_id) return null;

  const gameType = normalizeInviteGameType(row.game_type);
  const fromLang: LangCode = isValidLangCode(row.host_lang) ? row.host_lang : 'pt';
  const toLang: LangCode = isValidLangCode(row.guest_lang) ? row.guest_lang : 'pt';
  const fromMeta = getLangMeta(fromLang);
  const toMeta = getLangMeta(toLang);

  const createdAt =
    typeof row.created_at === 'string' && row.created_at.trim()
      ? row.created_at
      : new Date().toISOString();
  const expiresAt =
    typeof row.expires_at === 'string' && row.expires_at.trim()
      ? row.expires_at
      : new Date(Date.parse(createdAt) + INVITE_TTL_MS).toISOString();

  const rawStatus = (row.status || 'waiting').toLowerCase();
  let status: RoomInviteItem['status'] = 'pending';
  let roomStatus: NonNullable<RoomInviteItem['roomStatus']> = 'waiting';

  if (rawStatus === 'active' || rawStatus === 'accepted') {
    status = 'accepted';
    roomStatus = 'active';
  } else if (rawStatus === 'declined' || rawStatus === 'cancelled') {
    status = 'declined';
    roomStatus = 'declined';
  } else if (rawStatus === 'expired' || isInviteExpired(expiresAt)) {
    status = 'expired';
    roomStatus = 'expired';
  }

  const fromName = (row.host_name || 'Jogador').trim();
  const toName = (row.guest_name || 'Jogador').trim();
  const roomCode =
    typeof row.room_code === 'string' && row.room_code.trim()
      ? row.room_code.trim().toUpperCase()
      : generateUniqueInviteRoomCode();

  const direction: 'incoming' | 'outgoing' =
    currentUserId && row.host_id === currentUserId ? 'outgoing' : 'incoming';

  return {
    id: String(row.id),
    roomId: String(row.id),
    roomCode,
    direction,
    fromUserId: String(row.host_id),
    fromUserName: fromName,
    fromCountryFlag: fromMeta.flag,
    fromLang,
    fromAvatarUrl: makeAvatar(fromName),
    toUserId: String(row.guest_id),
    toUserName: toName,
    toCountryFlag: toMeta.flag,
    toLang,
    toAvatarUrl: makeAvatar(toName),
    gameType,
    status,
    roomStatus,
    createdAt,
    expiresAt,
  };
}

/**
 * Step 1: Creates an active room in Supabase with status = 'waiting',
 * unique room ID & room code, and 60-second validity (`expires_at`).
 */
export async function createSupabaseInvitedRoom(params: {
  hostUser: {
    id: string;
    name: string;
    lang?: LangCode;
    avatarUrl?: string;
  };
  targetUser: {
    id: string;
    name: string;
    countryFlag?: string;
    lang?: LangCode;
    avatarUrl?: string;
  };
  gameType: OnlineGameType;
  preferredRoomCode?: string;
}): Promise<{ ok: boolean; invite: RoomInviteItem; persistedInDb: boolean; error?: string }> {
  const roomId = generateUniqueRoomId();
  const roomCode =
    params.preferredRoomCode && isValidInviteRoomCode(params.preferredRoomCode)
      ? params.preferredRoomCode.trim().toUpperCase()
      : generateUniqueInviteRoomCode();

  let authenticatedHostId = params.hostUser.id;
  if (isSupabaseConfigured) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (authData?.user?.id) {
        authenticatedHostId = authData.user.id;
      }
    } catch {
      // keep provided authenticated user id
    }
  }

  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + INVITE_TTL_MS).toISOString();

  const hostLang: LangCode = isValidLangCode(params.hostUser.lang) ? params.hostUser.lang : 'pt';
  const targetLang: LangCode = isValidLangCode(params.targetUser.lang)
    ? params.targetUser.lang
    : 'pt';
  const hostMeta = getLangMeta(hostLang);
  const targetMeta = getLangMeta(targetLang);

  const invite: RoomInviteItem = {
    id: roomId,
    roomId,
    roomCode,
    direction: 'outgoing',
    fromUserId: authenticatedHostId,
    fromUserName: params.hostUser.name || 'Jogador',
    fromCountryFlag: hostMeta.flag,
    fromLang: hostLang,
    fromAvatarUrl: params.hostUser.avatarUrl || makeAvatar(params.hostUser.name || 'Jogador'),
    toUserId: params.targetUser.id,
    toUserName: params.targetUser.name || 'Jogador',
    toCountryFlag: params.targetUser.countryFlag || targetMeta.flag,
    toLang: targetLang,
    toAvatarUrl: params.targetUser.avatarUrl || makeAvatar(params.targetUser.name || 'Jogador'),
    gameType: params.gameType,
    status: 'pending',
    roomStatus: 'waiting',
    createdAt,
    expiresAt,
  };

  let persistedInDb = false;
  let errorMsg: string | undefined;

  if (isSupabaseConfigured) {
    try {
      const { error } = await supabase.from(INVITE_ROOMS_TABLE).insert({
        id: roomId,
        room_code: roomCode,
        game_type: params.gameType,
        host_id: authenticatedHostId,
        host_name: invite.fromUserName,
        host_lang: hostLang,
        guest_id: params.targetUser.id,
        guest_name: invite.toUserName,
        guest_lang: targetLang,
        player2_id: null,
        status: 'waiting',
        expires_at: expiresAt,
        created_at: createdAt,
      });

      if (!error) {
        persistedInDb = true;
      } else {
        errorMsg = error.message;
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Falha ao persistir sala no Supabase.';
    }
  }

  return { ok: true, invite, persistedInDb, error: errorMsg };
}

/**
 * Step 3: Accepts an active invited room in Supabase by adding the invited player
 * as player2_id and transitioning status from 'waiting' -> 'active'.
 */
export async function acceptSupabaseInvitedRoom(params: {
  invite: RoomInviteItem;
  guestUserId: string;
}): Promise<{
  ok: boolean;
  expired?: boolean;
  roomId: string;
  roomCode: string;
  persistedInDb: boolean;
  error?: string;
}> {
  const roomId = params.invite.roomId || params.invite.id;
  const roomCode = (params.invite.roomCode || roomId).trim().toUpperCase();

  if (isInviteExpired(params.invite.expiresAt)) {
    void updateSupabaseInvitedRoomStatus(roomId, 'expired');
    return {
      ok: false,
      expired: true,
      roomId,
      roomCode,
      persistedInDb: false,
      error: 'Este convite expirou após 60 segundos.',
    };
  }

  let authenticatedGuestId = params.guestUserId;
  if (isSupabaseConfigured) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (authData?.user?.id) {
        authenticatedGuestId = authData.user.id;
      }
    } catch {
      // keep fallback authenticated id
    }
  }

  if (
    params.invite.toUserId &&
    authenticatedGuestId &&
    params.invite.toUserId !== authenticatedGuestId &&
    params.invite.toUserId !== params.guestUserId
  ) {
    return {
      ok: false,
      roomId,
      roomCode,
      persistedInDb: false,
      error: 'Este convite pertence a outro jogador.',
    };
  }

  let persistedInDb = false;

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from(INVITE_ROOMS_TABLE)
        .update({
          player2_id: authenticatedGuestId,
          status: 'active',
          accepted_at: new Date().toISOString(),
        })
        .eq('id', roomId)
        .eq('status', 'waiting')
        .select('id, status, expires_at')
        .maybeSingle();

      if (!error && data) {
        persistedInDb = true;
      } else if (!error && !data) {
        // Check if it was already marked expired in DB
        const { data: existing } = await supabase
          .from(INVITE_ROOMS_TABLE)
          .select('id, status, expires_at')
          .eq('id', roomId)
          .maybeSingle();
        if (existing && (existing.status === 'expired' || isInviteExpired(existing.expires_at))) {
          return {
            ok: false,
            expired: true,
            roomId,
            roomCode,
            persistedInDb: true,
            error: 'Este convite já expirou.',
          };
        }
      }
    } catch {
      // Realtime broadcast continues smoothly even if table schema is not yet provisioned
    }
  }

  return {
    ok: true,
    roomId,
    roomCode,
    persistedInDb,
  };
}

export async function updateSupabaseInvitedRoomStatus(
  roomId: string,
  nextStatus: 'declined' | 'expired',
): Promise<void> {
  if (!isSupabaseConfigured || !roomId) return;
  try {
    await supabase
      .from(INVITE_ROOMS_TABLE)
      .update({ status: nextStatus })
      .eq('id', roomId)
      .eq('status', 'waiting');
  } catch {
    // ignore if table not provisioned yet
  }
}

/**
 * Loads recent room invites involving the authenticated user from Supabase
 * so the "Convites" tab stays synchronized across page reloads.
 */
export async function fetchUserRoomInvitesFromSupabase(
  userId: string,
): Promise<RoomInviteItem[]> {
  if (!isSupabaseConfigured || !userId) return [];
  try {
    const safeId = userId.trim();
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(safeId)) return [];

    const { data, error } = await supabase
      .from(INVITE_ROOMS_TABLE)
      .select(
        'id, room_code, game_type, host_id, host_name, host_lang, guest_id, guest_name, guest_lang, player2_id, status, expires_at, created_at, accepted_at',
      )
      .or(`host_id.eq.${safeId},guest_id.eq.${safeId}`)
      .order('created_at', { ascending: false })
      .limit(30);

    if (error || !Array.isArray(data)) return [];

    const result: RoomInviteItem[] = [];
    for (const raw of data) {
      const mapped = mapSupabaseRoomRowToInvite(raw as SupabaseRoomInviteRow, safeId);
      if (mapped) result.push(mapped);
    }
    return result;
  } catch {
    return [];
  }
}
