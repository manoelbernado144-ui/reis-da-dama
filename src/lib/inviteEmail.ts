import type { PlayMode } from '../types';
import { supabase } from './supabase';

export type InviteGameKey = Exclude<PlayMode, 'hub'>;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notifiedRooms = new Set<string>();

const DEFAULT_GAME_LABELS: Record<InviteGameKey, string> = {
  dama: 'Dama',
  damas_turcas: 'Damas Turcas',
  ludo: 'Ludo 1x1',
  sinuca: 'Sinuca 8-Ball',
  battle_command: 'Battle Command: War Cards',
  velha: 'Jogo da Velha',
  xadrez: 'Xadrez',
  f1: 'Fórmula 1',
  corrida: 'Corrida 3D',
  downhill: 'Downhill MTB',
  domino: 'Dominó',
  truco: 'Truco',
  ww2_fps: 'Front de Guerra 3D',
};

export interface RegisteredInviteCandidate {
  id: string;
  name: string;
  language: string;
  countryCode: string;
  avatarUrl: string | null;
}

export function buildDirectRoomLink(gameType: InviteGameKey, roomCode?: string | null): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin.replace(/\/+$/, '')
      : 'https://reisdadama.com';
  const params = new URLSearchParams();
  params.set('play', gameType);
  if (roomCode && roomCode.trim()) {
    params.set('room', roomCode.trim());
  }
  return `${origin}/?${params.toString()}`;
}

export interface SendInviteEmailParams {
  senderName: string;
  recipientId?: string;
  recipientIds?: string[];
  gameType: InviteGameKey;
  gameName?: string;
  roomCode?: string | null;
  roomLink?: string;
  stakeBrlCents?: number;
}

export interface SendInviteEmailResult {
  ok: boolean;
  sentCount: number;
  error?: string;
}

/**
 * Invokes the Supabase Edge Function `send-invite-email` to notify one or more players
 * in their own saved language (`profiles.language`).
 */
export async function sendInviteEmailViaEdgeFunction(
  params: SendInviteEmailParams,
): Promise<SendInviteEmailResult> {
  try {
    const validIds = Array.from(
      new Set(
        [
          ...(params.recipientId ? [params.recipientId] : []),
          ...(Array.isArray(params.recipientIds) ? params.recipientIds : []),
        ]
          .map((id) => id.trim())
          .filter((id) => UUID_REGEX.test(id)),
      ),
    );

    if (validIds.length === 0) {
      return { ok: false, sentCount: 0, error: 'Nenhum destinatário válido para e-mail.' };
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) {
      return { ok: false, sentCount: 0, error: 'Sessão Supabase não encontrada.' };
    }

    const roomLink = params.roomLink || buildDirectRoomLink(params.gameType, params.roomCode);
    const gameName = params.gameName?.trim() || DEFAULT_GAME_LABELS[params.gameType] || params.gameType;
    const stakeBrl =
      typeof params.stakeBrlCents === 'number' && Number.isFinite(params.stakeBrlCents) && params.stakeBrlCents >= 200
        ? Number((params.stakeBrlCents / 100).toFixed(2))
        : 2;

    const payload: Record<string, unknown> = {
      sender_name: params.senderName.trim() || 'Jogador',
      game_type: params.gameType,
      game_name: gameName,
      room_link: roomLink,
      stake_brl: stakeBrl,
      stake_usd: 5,
    };

    if (validIds.length === 1) {
      payload.recipient_id = validIds[0];
    } else {
      payload.recipient_id = validIds[0];
      payload.recipient_ids = validIds;
    }

    const { data, error } = await supabase.functions.invoke('send-invite-email', {
      body: payload,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });

    if (error) {
      return { ok: false, sentCount: 0, error: error.message || 'Falha ao disparar convite por e-mail.' };
    }

    const rec = (data || {}) as { ok?: boolean; sentCount?: number; error?: string };
    return {
      ok: Boolean(rec.ok),
      sentCount: typeof rec.sentCount === 'number' ? rec.sentCount : 0,
      error: typeof rec.error === 'string' ? rec.error : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      sentCount: 0,
      error: err instanceof Error ? err.message : 'Erro ao enviar e-mail de convite.',
    };
  }
}

/**
 * Loads registered players from `public.profiles` (excluding the current user)
 * so the Invites tab and room creation flow can dispatch translated match invites.
 */
export async function fetchRegisteredPlayersForInvite(
  excludeUserId?: string | null,
  limit = 15,
): Promise<RegisteredInviteCandidate[]> {
  try {
    const safeLimit = Math.max(1, Math.min(30, limit));
    let query = supabase
      .from('profiles')
      .select('id, nome, name, language, preferred_language, country_code, avatar_url')
      .limit(safeLimit + 1);

    if (excludeUserId && UUID_REGEX.test(excludeUserId)) {
      query = query.neq('id', excludeUserId);
    }

    let { data, error } = await query;

    if (error) {
      // Fallback if some optional columns (like preferred_language) are not present yet
      let fallbackQuery = supabase
        .from('profiles')
        .select('id, nome, language, country_code, avatar_url')
        .limit(safeLimit + 1);
      if (excludeUserId && UUID_REGEX.test(excludeUserId)) {
        fallbackQuery = fallbackQuery.neq('id', excludeUserId);
      }
      const fallbackRes = await fallbackQuery;
      if (fallbackRes.error) {
        const minimalRes = await supabase.from('profiles').select('id, nome').limit(safeLimit + 1);
        data = (minimalRes.data || []) as typeof data;
      } else {
        data = (fallbackRes.data || []) as typeof data;
      }
    }

    if (!Array.isArray(data)) return [];

    const out: RegisteredInviteCandidate[] = [];
    for (const raw of data as Array<Record<string, unknown>>) {
      const id = typeof raw.id === 'string' ? raw.id.trim() : '';
      if (!UUID_REGEX.test(id) || (excludeUserId && id === excludeUserId)) continue;
      const name =
        (typeof raw.nome === 'string' && raw.nome.trim()) ||
        (typeof raw.name === 'string' && raw.name.trim()) ||
        'Jogador';
      const language =
        (typeof raw.language === 'string' && raw.language.trim().toLowerCase().slice(0, 2)) ||
        (typeof raw.preferred_language === 'string' && raw.preferred_language.trim().toLowerCase().slice(0, 2)) ||
        'pt';
      const countryCode =
        (typeof raw.country_code === 'string' && raw.country_code.trim().toUpperCase()) ||
        (language === 'pt' ? 'BR' : 'US');
      const avatarUrl = typeof raw.avatar_url === 'string' && raw.avatar_url.trim() ? raw.avatar_url.trim() : null;
      out.push({ id, name, language, countryCode, avatarUrl });
      if (out.length >= safeLimit) break;
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Automatically notifies registered/online players by email (deduplicated per roomCode)
 * when a player creates a new match room in Velha, Xadrez, Dama, F1, or Damas Turcas.
 */
export async function notifyRegisteredPlayersRoomCreated(params: {
  senderUserId?: string | null;
  senderName: string;
  gameType: InviteGameKey;
  gameName?: string;
  roomCode: string;
  stakeBrlCents?: number;
  priorityRecipientIds?: string[];
}): Promise<SendInviteEmailResult> {
  const dedupeKey = `${params.gameType}:${params.roomCode}`;
  if (!params.roomCode || notifiedRooms.has(dedupeKey)) {
    return { ok: true, sentCount: 0 };
  }
  notifiedRooms.add(dedupeKey);

  try {
    const priorityIds = (params.priorityRecipientIds || []).filter(
      (id) => UUID_REGEX.test(id) && id !== params.senderUserId,
    );
    const registered = await fetchRegisteredPlayersForInvite(params.senderUserId, 10);
    const mergedIds = Array.from(
      new Set([...priorityIds, ...registered.map((p) => p.id)]),
    ).slice(0, 10);

    if (mergedIds.length === 0) {
      return { ok: true, sentCount: 0 };
    }

    return await sendInviteEmailViaEdgeFunction({
      senderName: params.senderName,
      recipientIds: mergedIds,
      gameType: params.gameType,
      gameName: params.gameName,
      roomCode: params.roomCode,
      stakeBrlCents: params.stakeBrlCents,
    });
  } catch {
    return { ok: false, sentCount: 0 };
  }
}
