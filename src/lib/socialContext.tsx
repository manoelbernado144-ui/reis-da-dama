import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  ChatMessage,
  LangCode,
  OnlineGameType,
  OnlinePlayer,
  RoomInviteItem,
  SocialNotification,
  User,
  UserBanInfo,
} from '../types';
import { formatGameNameByLang, useI18n } from './i18n';
import { buildDirectRoomLink, sendInviteEmailViaEdgeFunction } from './inviteEmail';
import {
  INVITE_REALTIME_CHANNEL,
  INVITE_ROOMS_TABLE,
  INVITE_TTL_MS,
  type SupabaseRoomInviteRow,
  acceptSupabaseInvitedRoom,
  createSupabaseInvitedRoom,
  fetchUserRoomInvitesFromSupabase,
  isInviteExpired,
  mapSupabaseRoomRowToInvite,
  updateSupabaseInvitedRoomStatus,
} from './roomInvitesSupabase';
import { isSupabaseConfigured, supabase } from './supabase';
import {
  detectMessageLanguage,
  getLangMeta,
  isValidLangCode,
  makePlayerAvatar,
} from './translator';

interface SocialContextValue {
  currentUserId: string | null;
  onlinePlayers: OnlinePlayer[];
  onlineCount: number;
  messages: ChatMessage[];
  typingUsers: Array<{ userId: string; userName: string }>;
  notifications: SocialNotification[];
  unreadCount: number;
  invites: RoomInviteItem[];
  pendingIncomingInvitesCount: number;
  activeIncomingInviteAlert: RoomInviteItem | null;
  dismissIncomingInviteAlert: () => void;
  enterInvitedRoomDirect: (invite: RoomInviteItem) => void;
  wsConnected: boolean;
  chatConnected: boolean;
  chatLoading: boolean;
  toastText: string | null;
  clearToast: () => void;
  refreshChatMessages: () => Promise<void>;
  sendChatMessage: (text: string) => Promise<{ ok: boolean; error?: string }>;
  sendTyping: (isTyping: boolean) => void;
  sendRoomInvite: (
    target: {
      id: string;
      name: string;
      countryFlag?: string;
      lang?: LangCode;
      avatarUrl?: string;
    },
    gameType: OnlineGameType,
    roomCode?: string,
  ) => Promise<RoomInviteItem | null>;
  acceptRoomInvite: (inviteId: string) => Promise<void>;
  declineRoomInvite: (inviteId: string) => void;
  inviteBack: (invite: RoomInviteItem, gameType: OnlineGameType) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
}

const SocialContext = createContext<SocialContextValue | null>(null);

interface SocialProviderProps {
  children: React.ReactNode;
  token: string | null;
  user: User | null;
  onRequireLogin: () => void;
  onBanned: (message?: string, ban?: UserBanInfo | null) => void;
  onEnterInvitedRoom: (gameType: OnlineGameType, invite: RoomInviteItem) => void;
  onBalanceCredited?: (
    newBalanceCents: number,
    newWithdrawBalanceCents?: number,
    meta?: { isDepositApproved?: boolean; amountCents?: number; transactionId?: string },
  ) => void;
  onPointsUpdated?: (payload: {
    points: number;
    wins?: number;
    draws?: number;
    losses?: number;
    matchesPlayed?: number;
  }) => void;
}

interface ServerPresencePlayer {
  id: string;
  name: string;
  avatarUrl?: string | null;
  badge?: 'ouro' | 'prata' | 'bronze';
  rankPosition?: number;
  countryCode?: string;
  lang?: LangCode;
  preferredLanguage?: LangCode;
  wins?: number;
}

interface ServerInvitePayload {
  id: string;
  roomId?: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  gameType: OnlineGameType;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  roomCode?: string;
  fromLang?: LangCode;
  toLang?: LangCode;
  createdAt: string;
  expiresAt?: string;
}

function makeUserAvatar(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`
      : (parts[0] || 'JG').slice(0, 2);
  return makePlayerAvatar(initials, '#ca8a04', '#713f12', '#FACC15');
}

interface SupabasePresenceEntry {
  presence_ref?: string;
  user_id?: string;
  nome?: string;
  name?: string;
  email?: string;
  avatar?: string | null;
  countryCode?: string;
  lang?: LangCode;
  badge?: 'ouro' | 'prata' | 'bronze';
  wins?: number;
  online_at?: string;
}

interface SupabaseChatMessageRow {
  id: string | number;
  user_id?: string | null;
  username?: string | null;
  content?: string | null;
  created_at?: string | null;
}

function isSupabasePermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown; status?: unknown };
  const code = typeof rec.code === 'string' ? rec.code.trim() : '';
  const msg = typeof rec.message === 'string' ? rec.message : '';
  return (
    code === '42501' ||
    code === 'PGRST301' ||
    /permission denied|row-level security|insufficient_privilege/i.test(msg)
  );
}

function mapSupabaseChatMessage(row: SupabaseChatMessageRow | null | undefined): ChatMessage | null {
  if (!row || row.id === null || row.id === undefined) return null;
  const content = typeof row.content === 'string' ? row.content : '';
  if (!content.trim()) return null;
  const userId = typeof row.user_id === 'string' ? row.user_id.trim() : '';
  const userName =
    typeof row.username === 'string' && row.username.trim() ? row.username.trim() : 'Jogador';
  const createdAt =
    typeof row.created_at === 'string' && row.created_at.trim()
      ? row.created_at
      : new Date().toISOString();
  const detected = detectMessageLanguage(content);
  const meta = getLangMeta(detected);
  return {
    id: String(row.id),
    userId,
    userName,
    role: 'player',
    text: content,
    lang: detected,
    countryFlag: meta.flag,
    avatarUrl: makeUserAvatar(userName),
    isOnline: false,
    createdAt,
  };
}

function mapPresenceEntry(
  fallbackKey: string,
  entry: SupabasePresenceEntry,
): OnlinePlayer | null {
  const userId = (entry.user_id || fallbackKey || '').trim();
  if (!userId) return null;
  const rawName = (entry.nome || entry.name || entry.email || '').trim();
  const displayName = rawName || 'Jogador';
  const rawLang = entry.lang;
  const pLang: LangCode = isValidLangCode(rawLang) ? rawLang : 'pt';
  const meta = getLangMeta(pLang);
  const customAvatar =
    typeof entry.avatar === 'string' && entry.avatar.trim() ? entry.avatar.trim() : null;
  return {
    id: userId,
    name: displayName,
    countryCode: entry.countryCode || 'BR',
    countryFlag: meta.flag,
    lang: pLang,
    avatarUrl: customAvatar || makeUserAvatar(displayName),
    hasCustomAvatar: Boolean(customAvatar),
    badge: entry.badge || 'bronze',
    online: true,
    wins: typeof entry.wins === 'number' && Number.isFinite(entry.wins) ? entry.wins : 0,
    isRealUser: true,
  };
}

function mapServerPlayer(u: ServerPresencePlayer): OnlinePlayer {
  const rawLang = u.lang || u.preferredLanguage;
  const pLang: LangCode = isValidLangCode(rawLang) ? rawLang : 'pt';
  const meta = getLangMeta(pLang);
  const customAvatar =
    typeof u.avatarUrl === 'string' && u.avatarUrl.trim() ? u.avatarUrl.trim() : null;
  return {
    id: u.id,
    name: u.name,
    countryCode: u.countryCode || 'BR',
    countryFlag: meta.flag,
    lang: pLang,
    avatarUrl: customAvatar || makeUserAvatar(u.name),
    hasCustomAvatar: Boolean(customAvatar),
    badge: u.badge || 'bronze',
    rankPosition: u.rankPosition,
    online: true,
    wins: u.wins || 0,
    isRealUser: true,
  };
}

function mapServerInvite(
  inv: ServerInvitePayload,
  currentUserId: string | null,
): RoomInviteItem {
  const fromLang: LangCode = isValidLangCode(inv.fromLang) ? inv.fromLang : 'pt';
  const toLang: LangCode = isValidLangCode(inv.toLang) ? inv.toLang : 'pt';
  const fromMeta = getLangMeta(fromLang);
  const toMeta = getLangMeta(toLang);
  const direction: 'incoming' | 'outgoing' =
    currentUserId && inv.fromUserId === currentUserId ? 'outgoing' : 'incoming';

  const createdMs = Date.parse(inv.createdAt);
  const expiresAt =
    inv.expiresAt ||
    new Date((Number.isFinite(createdMs) ? createdMs : Date.now()) + INVITE_TTL_MS).toISOString();
  const effectiveStatus: RoomInviteItem['status'] =
    inv.status === 'pending' && isInviteExpired(expiresAt) ? 'expired' : inv.status;

  return {
    id: inv.id,
    roomId: inv.roomId || inv.id,
    direction,
    fromUserId: inv.fromUserId,
    fromUserName: inv.fromUserName,
    fromCountryFlag: fromMeta.flag,
    fromLang,
    fromAvatarUrl: makeUserAvatar(inv.fromUserName),
    toUserId: inv.toUserId,
    toUserName: inv.toUserName,
    toCountryFlag: toMeta.flag,
    toLang,
    toAvatarUrl: makeUserAvatar(inv.toUserName),
    gameType: inv.gameType,
    roomCode: inv.roomCode,
    status: effectiveStatus,
    roomStatus:
      effectiveStatus === 'accepted'
        ? 'active'
        : effectiveStatus === 'declined'
          ? 'declined'
          : effectiveStatus === 'expired'
            ? 'expired'
            : 'waiting',
    createdAt: inv.createdAt,
    expiresAt,
  };
}

function sameInviteIdentity(a: RoomInviteItem, b: Pick<RoomInviteItem, 'id' | 'roomId' | 'roomCode'>): boolean {
  if (a.id === b.id) return true;
  if (a.roomId && b.roomId && a.roomId === b.roomId) return true;
  if (a.roomCode && b.roomCode && a.roomCode.toUpperCase() === b.roomCode.toUpperCase()) return true;
  return false;
}

export const SocialProvider: React.FC<SocialProviderProps> = ({
  children,
  token,
  user,
  onRequireLogin,
  onBanned,
  onEnterInvitedRoom,
  onBalanceCredited,
  onPointsUpdated,
}) => {
  const { lang, t } = useI18n();
  const [wsConnected, setWsConnected] = useState(false);
  const [chatRealtimeConnected, setChatRealtimeConnected] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);
  const [wsOnlineUsers, setWsOnlineUsers] = useState<OnlinePlayer[]>([]);
  const [presenceOnlineUsers, setPresenceOnlineUsers] = useState<OnlinePlayer[]>([]);
  const [presenceSubscribed, setPresenceSubscribed] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typingUsers, setTypingUsers] = useState<Array<{ userId: string; userName: string }>>([]);
  const [notifications, setNotifications] = useState<SocialNotification[]>([]);
  const [invites, setInvites] = useState<RoomInviteItem[]>([]);
  const [activeIncomingInviteAlert, setActiveIncomingInviteAlert] =
    useState<RoomInviteItem | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;
  const invitesRef = useRef<RoomInviteItem[]>([]);
  invitesRef.current = invites;
  const onEnterInvitedRoomRef = useRef(onEnterInvitedRoom);
  onEnterInvitedRoomRef.current = onEnterInvitedRoom;
  const redirectedRoomsRef = useRef<Set<string>>(new Set());
  const chatChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const roomInvitesChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const presenceChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const presencePayloadRef = useRef<SupabasePresenceEntry | null>(null);
  const presenceInitialSyncDoneRef = useRef(false);
  const knownPresenceIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const typingTimeoutsRef = useRef<Map<string, number>>(new Map());

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null);
    }, 4500);
  }, []);

  const clearToast = useCallback(() => {
    setToastText(null);
  }, []);

  const dismissIncomingInviteAlert = useCallback(() => {
    setActiveIncomingInviteAlert(null);
  }, []);

  const redirectToInvitedRoomOnce = useCallback((invite: RoomInviteItem) => {
    const key = (invite.roomCode || invite.roomId || invite.id || '').trim().toUpperCase();
    if (!key) {
      onEnterInvitedRoomRef.current(invite.gameType, invite);
      return;
    }
    if (redirectedRoomsRef.current.has(key)) return;
    redirectedRoomsRef.current.add(key);
    window.setTimeout(() => {
      redirectedRoomsRef.current.delete(key);
    }, 15_000);
    onEnterInvitedRoomRef.current(invite.gameType, {
      ...invite,
      roomCode: invite.roomCode || key,
      roomId: invite.roomId || invite.id,
      status: 'accepted',
      roomStatus: 'active',
    });
  }, []);

  const enterInvitedRoomDirect = useCallback((invite: RoomInviteItem) => {
    const code = (invite.roomCode || invite.roomId || invite.id || '').trim().toUpperCase();
    onEnterInvitedRoomRef.current(invite.gameType, {
      ...invite,
      roomCode: code || invite.roomCode,
      roomId: invite.roomId || invite.id,
    });
  }, []);

  const upsertInviteAndNotify = useCallback(
    (incoming: RoomInviteItem, options?: { triggerAlert?: boolean }) => {
      const uid = userIdRef.current;
      const normalized: RoomInviteItem = {
        ...incoming,
        direction: uid && incoming.fromUserId === uid ? 'outgoing' : 'incoming',
        roomId: incoming.roomId || incoming.id,
        roomCode: incoming.roomCode ? incoming.roomCode.toUpperCase() : incoming.roomCode,
        expiresAt:
          incoming.expiresAt ||
          new Date((Date.parse(incoming.createdAt) || Date.now()) + INVITE_TTL_MS).toISOString(),
      };

      setInvites((prev) => {
        const idx = prev.findIndex((x) => sameInviteIdentity(x, normalized));
        if (idx >= 0) {
          const existing = prev[idx];
          const nextItem: RoomInviteItem = {
            ...existing,
            ...normalized,
            roomCode: normalized.roomCode || existing.roomCode,
            roomId: normalized.roomId || existing.roomId,
            expiresAt: normalized.expiresAt || existing.expiresAt,
          };
          const copy = [...prev];
          copy[idx] = nextItem;
          return copy;
        }
        return [normalized, ...prev].slice(0, 40);
      });

      if (
        normalized.direction === 'incoming' &&
        normalized.status === 'pending' &&
        !isInviteExpired(normalized.expiresAt)
      ) {
        setNotifications((prev) => {
          if (prev.some((n) => n.inviteId === normalized.id)) return prev;
          return [
            {
              id: `notif-inv-${normalized.id}`,
              kind: 'invite',
              fromUserId: normalized.fromUserId,
              fromUserName: normalized.fromUserName,
              fromCountryFlag: normalized.fromCountryFlag,
              fromLang: normalized.fromLang,
              gameType: normalized.gameType,
              inviteId: normalized.id,
              createdAt: normalized.createdAt,
              read: false,
            },
            ...prev.slice(0, 29),
          ];
        });

        if (options?.triggerAlert !== false) {
          setActiveIncomingInviteAlert(normalized);
        }
      }
    },
    [],
  );

  const handleInviteAcceptedEvent = useCallback(
    (payload: {
      inviteId?: string;
      roomId?: string;
      roomCode?: string;
      gameType?: OnlineGameType;
      fromUserId?: string;
      toUserId?: string;
      toUserName?: string;
    }) => {
      const uid = userIdRef.current;
      const matchedExisting = invitesRef.current.find(
        (inv) =>
          (payload.inviteId && inv.id === payload.inviteId) ||
          (payload.roomId && (inv.roomId === payload.roomId || inv.id === payload.roomId)) ||
          (payload.roomCode &&
            inv.roomCode &&
            inv.roomCode.toUpperCase() === payload.roomCode.toUpperCase()),
      );

      setInvites((prev) =>
        prev.map((inv) => {
          const isMatch =
            (payload.inviteId && inv.id === payload.inviteId) ||
            (payload.roomId && (inv.roomId === payload.roomId || inv.id === payload.roomId)) ||
            (payload.roomCode &&
              inv.roomCode &&
              inv.roomCode.toUpperCase() === payload.roomCode.toUpperCase());
          if (!isMatch) return inv;
          return {
            ...inv,
            roomCode: payload.roomCode ? payload.roomCode.toUpperCase() : inv.roomCode,
            roomId: payload.roomId || inv.roomId,
            status: 'accepted',
            roomStatus: 'active',
          };
        }),
      );

      setActiveIncomingInviteAlert((curr) => {
        if (!curr) return null;
        if (
          (payload.inviteId && curr.id === payload.inviteId) ||
          (payload.roomId && (curr.roomId === payload.roomId || curr.id === payload.roomId)) ||
          (payload.roomCode &&
            curr.roomCode &&
            curr.roomCode.toUpperCase() === payload.roomCode.toUpperCase())
        ) {
          return null;
        }
        return curr;
      });

      const hostId = payload.fromUserId || matchedExisting?.fromUserId;
      const roomCode = (payload.roomCode || matchedExisting?.roomCode || payload.roomId || '').toUpperCase();
      const gameType = payload.gameType || matchedExisting?.gameType;

      // Auto-redirect the HOST (sender) into the EXACT SAME room as soon as the guest accepts!
      if (uid && hostId && hostId === uid && roomCode && gameType) {
        const guestName = payload.toUserName || matchedExisting?.toUserName || 'Oponente';
        showToast(`${guestName} aceitou o convite! Entrando na sala #${roomCode}...`);
        const resolvedInvite: RoomInviteItem = matchedExisting
          ? {
              ...matchedExisting,
              roomCode,
              roomId: payload.roomId || matchedExisting.roomId,
              status: 'accepted',
              roomStatus: 'active',
            }
          : {
              id: payload.inviteId || payload.roomId || roomCode,
              roomId: payload.roomId || payload.inviteId || roomCode,
              roomCode,
              direction: 'outgoing',
              fromUserId: uid,
              fromUserName: user?.name || 'Jogador',
              fromCountryFlag: getLangMeta(lang).flag,
              fromLang: lang,
              toUserId: payload.toUserId || '',
              toUserName: guestName,
              toCountryFlag: '🌎',
              toLang: 'pt',
              gameType,
              status: 'accepted',
              roomStatus: 'active',
              createdAt: new Date().toISOString(),
            };
        redirectToInvitedRoomOnce(resolvedInvite);
      }
    },
    [lang, redirectToInvitedRoomOnce, showToast, user?.name],
  );

  const setUserTyping = useCallback((userId: string, userName: string, isTyping: boolean) => {
    const existingTimer = typingTimeoutsRef.current.get(userId);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      typingTimeoutsRef.current.delete(userId);
    }

    if (!isTyping) {
      setTypingUsers((prev) => prev.filter((u) => u.userId !== userId));
      return;
    }

    setTypingUsers((prev) => {
      if (prev.some((u) => u.userId === userId)) return prev;
      return [...prev, { userId, userName }];
    });

    const timeoutId = window.setTimeout(() => {
      setTypingUsers((prev) => prev.filter((u) => u.userId !== userId));
      typingTimeoutsRef.current.delete(userId);
    }, 4500);
    typingTimeoutsRef.current.set(userId, timeoutId);
  }, []);

  // Load latest 50 persisted global chat messages from Supabase `chat_messages` ordered by created_at
  const refreshChatMessages = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setChatLoading(true);
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('id, user_id, username, content, created_at')
        .order('created_at', { ascending: false })
        .limit(50);

      if (error || !Array.isArray(data)) {
        if (error && !isSupabasePermissionError(error)) {
          console.warn('[Supabase] Aviso ao carregar chat_messages:', error.message);
        }
        // Fallback to local API history if available (e.g. while table GRANTs are being configured)
        try {
          const res = await fetch('/api/chat');
          const ct = res.headers.get('content-type') || '';
          if (res.ok && ct.includes('application/json')) {
            const payload = (await res.json()) as { messages?: ChatMessage[] };
            if (Array.isArray(payload.messages) && payload.messages.length > 0) {
              const fallbackMsgs = payload.messages.slice(-50).map((m) => {
                const detected =
                  m.lang && isValidLangCode(m.lang) ? m.lang : detectMessageLanguage(m.text);
                const meta = getLangMeta(detected);
                return {
                  ...m,
                  lang: detected,
                  countryFlag: m.countryFlag || meta.flag,
                  avatarUrl: m.avatarUrl || makeUserAvatar(m.userName),
                };
              });
              setMessages((prev) => {
                const merged = new Map<string, ChatMessage>();
                for (const m of prev) merged.set(m.id, m);
                for (const m of fallbackMsgs) merged.set(m.id, m);
                return Array.from(merged.values())
                  .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
                  .slice(-120);
              });
            }
          }
        } catch {
          // ignore fallback failure on static deployments
        }
        return;
      }

      const mapped = (data as SupabaseChatMessageRow[])
        .map((row) => mapSupabaseChatMessage(row))
        .filter((m): m is ChatMessage => m !== null)
        .reverse();

      setMessages((prev) => {
        const deduped = new Map<string, ChatMessage>();
        for (const m of prev) deduped.set(m.id, m);
        for (const m of mapped) deduped.set(m.id, m);
        return Array.from(deduped.values())
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
          .slice(-120);
      });
    } catch {
      // ignore transient network errors
    } finally {
      setChatLoading(false);
    }
  }, []);

  // Initial load + Realtime listener on `chat-global` (postgres_changes INSERT + Broadcast fallback)
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    void refreshChatMessages();

    const handleIncomingRow = (raw: SupabaseChatMessageRow | null | undefined) => {
      const incoming = mapSupabaseChatMessage(raw);
      if (!incoming) return;

      setMessages((prev) => {
        if (prev.some((m) => m.id === incoming.id)) return prev;
        return [...prev, incoming]
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
          .slice(-120);
      });

      const currentUid = userIdRef.current;
      if (incoming.userId && incoming.userId !== currentUid) {
        setUserTyping(incoming.userId, incoming.userName, false);
        const detected = incoming.lang || detectMessageLanguage(incoming.text);
        const meta = getLangMeta(detected);
        setNotifications((prev) => [
          {
            id: `notif-msg-${incoming.id}`,
            kind: 'message',
            fromUserId: incoming.userId,
            fromUserName: incoming.userName,
            fromCountryFlag: incoming.countryFlag || meta.flag,
            fromLang: detected,
            messageText: incoming.text,
            createdAt: incoming.createdAt,
            read: false,
          },
          ...prev.slice(0, 29),
        ]);
      }
    };

    const channel = supabase
      .channel('chat-global', {
        config: {
          broadcast: { self: false },
        },
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
        },
        (payload) => {
          handleIncomingRow(payload.new as SupabaseChatMessageRow);
        },
      )
      .on('broadcast', { event: 'chat-message' }, (event) => {
        handleIncomingRow(event.payload as SupabaseChatMessageRow);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setChatRealtimeConnected(true);
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setChatRealtimeConnected(false);
        }
      });

    chatChannelRef.current = channel;

    return () => {
      if (chatChannelRef.current === channel) {
        chatChannelRef.current = null;
      }
      setChatRealtimeConnected(false);
      void supabase.removeChannel(channel);
    };
  }, [refreshChatMessages, setUserTyping]);

  // Keep latest presence metadata ready for initial track & profile updates
  useEffect(() => {
    if (!user?.id) {
      presencePayloadRef.current = null;
      return;
    }
    const payload: SupabasePresenceEntry = {
      user_id: user.id,
      nome: (user.name || user.email || 'Jogador').trim(),
      email: user.email || '',
      avatar: typeof user.avatarUrl === 'string' ? user.avatarUrl.trim() : '',
      countryCode: user.countryCode || 'BR',
      lang,
      wins: user.wins || 0,
      badge: user.badge || 'bronze',
      online_at: new Date().toISOString(),
    };
    presencePayloadRef.current = payload;
    if (presenceSubscribed && presenceChannelRef.current) {
      void presenceChannelRef.current.track(payload);
    }
  }, [
    presenceSubscribed,
    user?.id,
    user?.name,
    user?.email,
    user?.avatarUrl,
    user?.countryCode,
    user?.wins,
    user?.badge,
    lang,
  ]);

  // Supabase Realtime Presence on channel 'sala-online'
  // Tracks authenticated user (user_id, nome, avatar), auto-removes on leave/disconnect/logout,
  // and deduplicates multiple browser tabs by user_id without touching the database.
  useEffect(() => {
    if (!isSupabaseConfigured || !user?.id) {
      presenceChannelRef.current = null;
      setPresenceOnlineUsers([]);
      setPresenceSubscribed(false);
      presenceInitialSyncDoneRef.current = false;
      knownPresenceIdsRef.current = new Set();
      return;
    }

    const currentId = user.id;
    presenceInitialSyncDoneRef.current = false;
    knownPresenceIdsRef.current = new Set();

    const channel = supabase.channel('sala-online', {
      config: {
        presence: {
          key: currentId,
        },
      },
    });
    presenceChannelRef.current = channel;

    const syncFromPresenceState = () => {
      const state = channel.presenceState<SupabasePresenceEntry>();
      const deduped = new Map<string, OnlinePlayer>();

      for (const [presenceKey, metas] of Object.entries(state)) {
        if (!Array.isArray(metas) || metas.length === 0) continue;
        // Deduplicate multiple browser tabs sharing the same user_id
        for (const meta of metas) {
          const mapped = mapPresenceEntry(presenceKey, meta || {});
          if (!mapped) continue;
          const prev = deduped.get(mapped.id);
          if (!prev || (!prev.hasCustomAvatar && mapped.hasCustomAvatar)) {
            deduped.set(mapped.id, mapped);
          }
        }
      }

      const list = Array.from(deduped.values()).sort((a, b) => {
        if (a.id === currentId) return -1;
        if (b.id === currentId) return 1;
        return a.name.localeCompare(b.name, 'pt-BR');
      });

      const nextIds = new Set(list.map((p) => p.id));
      if (presenceInitialSyncDoneRef.current) {
        for (const p of list) {
          if (p.id !== currentId && !knownPresenceIdsRef.current.has(p.id)) {
            setNotifications((prev) => [
              {
                id: `notif-online-${p.id}-${Date.now()}`,
                kind: 'online',
                fromUserId: p.id,
                fromUserName: p.name,
                fromCountryFlag: p.countryFlag,
                fromLang: p.lang,
                createdAt: new Date().toISOString(),
                read: false,
              },
              ...prev.slice(0, 29),
            ]);
          }
        }
      } else if (list.length > 0) {
        presenceInitialSyncDoneRef.current = true;
      }

      knownPresenceIdsRef.current = nextIds;
      setPresenceOnlineUsers(list);
    };

    channel
      .on('presence', { event: 'sync' }, () => {
        syncFromPresenceState();
      })
      .on('presence', { event: 'join' }, () => {
        syncFromPresenceState();
      })
      .on('presence', { event: 'leave' }, () => {
        syncFromPresenceState();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setPresenceSubscribed(true);
          const payload = presencePayloadRef.current || {
            user_id: currentId,
            nome: (user.name || user.email || 'Jogador').trim(),
            email: user.email || '',
            avatar: typeof user.avatarUrl === 'string' ? user.avatarUrl.trim() : '',
            countryCode: user.countryCode || 'BR',
            lang,
            wins: user.wins || 0,
            badge: user.badge || 'bronze',
            online_at: new Date().toISOString(),
          };
          void channel.track(payload);
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setPresenceSubscribed(false);
        }
      });

    const handlePageExit = () => {
      void channel.untrack();
    };
    window.addEventListener('beforeunload', handlePageExit);
    window.addEventListener('pagehide', handlePageExit);

    return () => {
      window.removeEventListener('beforeunload', handlePageExit);
      window.removeEventListener('pagehide', handlePageExit);
      if (presenceChannelRef.current === channel) {
        presenceChannelRef.current = null;
      }
      setPresenceSubscribed(false);
      void channel.untrack().catch(() => {});
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  // Real-time WebSocket connection for typing, chat, invites, and fallback presence
  useEffect(() => {
    let closedByCleanup = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closedByCleanup) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        if (token) {
          ws.send(JSON.stringify({ type: 'auth:identify', token }));
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByCleanup) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };

      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(String(evt.data)) as {
            type?: string;
            error?: string;
            ban?: UserBanInfo | null;
            message?: ChatMessage;
            userId?: string;
            userName?: string;
            isTyping?: boolean;
            players?: ServerPresencePlayer[];
            player?: ServerPresencePlayer;
            invites?: ServerInvitePayload[];
            invite?: ServerInvitePayload;
            inviteId?: string;
            roomId?: string;
            roomCode?: string;
            gameType?: OnlineGameType;
            fromUserId?: string;
            toUserId?: string;
            toUserName?: string;
            status?: 'pending' | 'accepted' | 'declined' | 'expired';
            balanceCents?: number;
            withdrawBalanceCents?: number;
            isDepositApproved?: boolean;
            amountCents?: number;
            transactionId?: string;
            points?: number;
            wins?: number;
            draws?: number;
            losses?: number;
            matchesPlayed?: number;
          };

          if (data.type === 'auth:banned') {
            onBanned(data.error, data.ban);
            return;
          }

          if (data.type === 'wallet:credited' && typeof data.balanceCents === 'number') {
            const isDepositApproved = Boolean(data.isDepositApproved);
            onBalanceCredited?.(
              data.balanceCents,
              typeof data.withdrawBalanceCents === 'number' ? data.withdrawBalanceCents : undefined,
              {
                isDepositApproved,
                amountCents: typeof data.amountCents === 'number' ? data.amountCents : undefined,
                transactionId:
                  typeof data.transactionId === 'string' ? data.transactionId : undefined,
              },
            );
            if (!isDepositApproved) {
              showToast(t('wallet.confirmedLabel'));
            }
            return;
          }

          if (data.type === 'points:updated' && typeof data.points === 'number') {
            onPointsUpdated?.({
              points: data.points,
              wins: typeof data.wins === 'number' ? data.wins : undefined,
              draws: typeof data.draws === 'number' ? data.draws : undefined,
              losses: typeof data.losses === 'number' ? data.losses : undefined,
              matchesPlayed:
                typeof data.matchesPlayed === 'number' ? data.matchesPlayed : undefined,
            });
            return;
          }

          if (data.type === 'presence:sync' && Array.isArray(data.players)) {
            setWsOnlineUsers(data.players.map(mapServerPlayer));
            return;
          }

          if (data.type === 'presence:joined' && data.player) {
            const joined = mapServerPlayer(data.player);
            if (joined.id === user?.id) return;
            setWsOnlineUsers((prev) => {
              if (prev.some((x) => x.id === joined.id)) return prev;
              return [joined, ...prev];
            });
            setNotifications((prev) => [
              {
                id: `notif-online-${joined.id}-${Date.now()}`,
                kind: 'online',
                fromUserId: joined.id,
                fromUserName: joined.name,
                fromCountryFlag: joined.countryFlag,
                fromLang: joined.lang,
                createdAt: new Date().toISOString(),
                read: false,
              },
              ...prev.slice(0, 29),
            ]);
            return;
          }

          if (data.type === 'invites:sync' && Array.isArray(data.invites)) {
            const mapped = data.invites.map((inv) => mapServerInvite(inv, user?.id ?? null));
            for (const item of mapped) {
              upsertInviteAndNotify(item, { triggerAlert: false });
            }
            return;
          }

          if (data.type === 'invite:received' && data.invite) {
            const item = mapServerInvite(data.invite, user?.id ?? null);
            upsertInviteAndNotify(item, { triggerAlert: true });
            return;
          }

          if (data.type === 'invite:sent' && data.invite) {
            const item = mapServerInvite(data.invite, user?.id ?? null);
            upsertInviteAndNotify(item, { triggerAlert: false });
            return;
          }

          if (data.type === 'invite:updated' && data.inviteId && data.status) {
            if (data.status === 'accepted') {
              handleInviteAcceptedEvent({
                inviteId: data.inviteId,
                roomId: data.roomId,
                roomCode: data.roomCode,
                gameType: data.gameType,
                fromUserId: data.fromUserId,
                toUserId: data.toUserId,
                toUserName: data.toUserName,
              });
            } else {
              const nextStatus = data.status;
              setInvites((prev) =>
                prev.map((inv) =>
                  inv.id === data.inviteId
                    ? {
                        ...inv,
                        status: nextStatus,
                        roomStatus:
                          nextStatus === 'declined'
                            ? 'declined'
                            : nextStatus === 'expired'
                              ? 'expired'
                              : inv.roomStatus,
                      }
                    : inv,
                ),
              );
              setActiveIncomingInviteAlert((curr) =>
                curr && curr.id === data.inviteId ? null : curr,
              );
            }
            return;
          }

          if (data.type === 'chat:typing' && data.userId && data.userName) {
            if (data.userId !== user?.id) {
              setUserTyping(data.userId, data.userName, Boolean(data.isTyping));
            }
            return;
          }

          if (data.type === 'chat:message' && data.message) {
            const incoming = data.message;
            const detected =
              incoming.lang && isValidLangCode(incoming.lang)
                ? incoming.lang
                : detectMessageLanguage(incoming.text);
            const meta = getLangMeta(detected);
            const enriched: ChatMessage = {
              ...incoming,
              lang: detected,
              countryFlag: incoming.countryFlag || meta.flag,
              avatarUrl: incoming.avatarUrl || makeUserAvatar(incoming.userName),
              isOnline: true,
            };
            setMessages((prev) => {
              if (prev.some((m) => m.id === enriched.id)) return prev;
              return [...prev, enriched].slice(-120);
            });
            if (incoming.userId !== user?.id) {
              setUserTyping(incoming.userId, incoming.userName, false);
              setNotifications((prev) => [
                {
                  id: `notif-msg-${enriched.id}`,
                  kind: 'message',
                  fromUserId: enriched.userId,
                  fromUserName: enriched.userName,
                  fromCountryFlag: enriched.countryFlag || meta.flag,
                  fromLang: detected,
                  messageText: enriched.text,
                  createdAt: enriched.createdAt,
                  read: false,
                },
                ...prev.slice(0, 29),
              ]);
            }
          }
        } catch {
          // ignore malformed WS frames
        }
      };
    };

    connect();

    return () => {
      closedByCleanup = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [token, user?.id, onBanned, onBalanceCredited, setUserTyping, showToast, t]);

  // Prefer Supabase Realtime Presence ('sala-online') as the primary real-time source;
  // fall back to WebSocket presence only when Supabase is not configured.
  const realOnlineUsers = useMemo<OnlinePlayer[]>(() => {
    if (isSupabaseConfigured && (presenceSubscribed || presenceOnlineUsers.length > 0)) {
      return presenceOnlineUsers;
    }
    return wsOnlineUsers;
  }, [presenceSubscribed, presenceOnlineUsers, wsOnlineUsers]);

  const onlineUsersById = useMemo(() => {
    const map = new Map<string, OnlinePlayer>();
    for (const u of realOnlineUsers) {
      map.set(u.id, u);
    }
    return map;
  }, [realOnlineUsers]);

  const enrichedMessages = useMemo(
    () =>
      messages.map((m) => {
        const onlineMatch = onlineUsersById.get(m.userId);
        const selfAvatar =
          user && m.userId === user.id && typeof user.avatarUrl === 'string' && user.avatarUrl.trim()
            ? user.avatarUrl.trim()
            : null;
        return {
          ...m,
          avatarUrl: onlineMatch?.avatarUrl || selfAvatar || m.avatarUrl,
          isOnline: Boolean(onlineMatch) || Boolean(user && m.userId === user.id),
        };
      }),
    [messages, onlineUsersById, user],
  );

  const sendTyping = useCallback(
    (isTyping: boolean) => {
      if (!token || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
      try {
        wsRef.current.send(JSON.stringify({ type: 'chat:typing', token, isTyping }));
      } catch {
        // ignore
      }
    },
    [token],
  );

  const sendChatMessage = useCallback(
    async (rawText: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = rawText.trim();
      if (!trimmed) return { ok: false };

      if (!user?.id) {
        onRequireLogin();
        return { ok: false };
      }

      const username = (user.name || user.email || 'Jogador').trim();

      try {
        const { data, error } = await supabase
          .from('chat_messages')
          .insert({
            user_id: user.id,
            username,
            content: trimmed,
          })
          .select('id, user_id, username, content, created_at')
          .maybeSingle();

        if (error) {
          if (isSupabasePermissionError(error)) {
            // Table GRANT / RLS not yet configured on Supabase: broadcast in real time via `chat-global`
            const fallbackRow: SupabaseChatMessageRow = {
              id: `rt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              user_id: user.id,
              username,
              content: trimmed,
              created_at: new Date().toISOString(),
            };
            const mapped = mapSupabaseChatMessage(fallbackRow);
            if (mapped) {
              setMessages((prev) => {
                if (prev.some((m) => m.id === mapped.id)) return prev;
                return [...prev, mapped]
                  .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
                  .slice(-120);
              });
            }
            if (chatChannelRef.current) {
              void chatChannelRef.current.send({
                type: 'broadcast',
                event: 'chat-message',
                payload: fallbackRow,
              });
            }
            sendTyping(false);
            return { ok: true };
          }
          return { ok: false, error: error.message || 'Erro ao enviar mensagem.' };
        }

        const inserted = mapSupabaseChatMessage(data as SupabaseChatMessageRow | null);
        if (inserted) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === inserted.id)) return prev;
            return [...prev, inserted]
              .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
              .slice(-120);
          });
        } else {
          void refreshChatMessages();
        }

        sendTyping(false);
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao conectar com o chat.';
        return { ok: false, error: msg };
      }
    },
    [user, onRequireLogin, refreshChatMessages, sendTyping],
  );

  // Supabase Realtime channel for room invites (`salas_convite` postgres_changes + broadcast)
  useEffect(() => {
    const uid = user?.id;
    if (!isSupabaseConfigured || !uid) return;

    let cancelled = false;

    void fetchUserRoomInvitesFromSupabase(uid).then((rows) => {
      if (cancelled || rows.length === 0) return;
      for (const item of rows) {
        upsertInviteAndNotify(item, { triggerAlert: false });
      }
      const freshIncoming = rows.find(
        (r) => r.direction === 'incoming' && r.status === 'pending' && !isInviteExpired(r.expiresAt),
      );
      if (freshIncoming) {
        setActiveIncomingInviteAlert((curr) => curr || freshIncoming);
      }
    });

    const channel = supabase
      .channel(INVITE_REALTIME_CHANNEL, {
        config: {
          broadcast: { self: false },
        },
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: INVITE_ROOMS_TABLE,
        },
        (payload) => {
          const row = payload.new as SupabaseRoomInviteRow | undefined;
          if (!row) return;
          const currentUid = userIdRef.current;
          if (!currentUid || (row.guest_id !== currentUid && row.host_id !== currentUid)) return;
          const mapped = mapSupabaseRoomRowToInvite(row, currentUid);
          if (mapped) {
            upsertInviteAndNotify(mapped, { triggerAlert: mapped.direction === 'incoming' });
          }
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: INVITE_ROOMS_TABLE,
        },
        (payload) => {
          const row = payload.new as SupabaseRoomInviteRow | undefined;
          if (!row) return;
          const currentUid = userIdRef.current;
          if (!currentUid || (row.guest_id !== currentUid && row.host_id !== currentUid)) return;

          if (row.status === 'active') {
            handleInviteAcceptedEvent({
              inviteId: row.id,
              roomId: row.id,
              roomCode: row.room_code,
              gameType: row.game_type as OnlineGameType,
              fromUserId: row.host_id,
              toUserId: row.guest_id,
              toUserName: row.guest_name,
            });
            return;
          }

          const mapped = mapSupabaseRoomRowToInvite(row, currentUid);
          if (mapped) {
            upsertInviteAndNotify(mapped, { triggerAlert: false });
            if (mapped.status === 'declined' || mapped.status === 'expired') {
              setActiveIncomingInviteAlert((curr) =>
                curr && sameInviteIdentity(curr, mapped) ? null : curr,
              );
            }
          }
        },
      )
      .on('broadcast', { event: 'room-invite:created' }, ({ payload }) => {
        const incoming = payload as RoomInviteItem | undefined;
        const currentUid = userIdRef.current;
        if (!incoming || !currentUid) return;
        if (incoming.toUserId !== currentUid && incoming.fromUserId !== currentUid) return;
        upsertInviteAndNotify(incoming, { triggerAlert: incoming.toUserId === currentUid });
      })
      .on('broadcast', { event: 'room-invite:accepted' }, ({ payload }) => {
        const data = payload as
          | {
              inviteId?: string;
              roomId?: string;
              roomCode?: string;
              gameType?: OnlineGameType;
              fromUserId?: string;
              toUserId?: string;
              toUserName?: string;
            }
          | undefined;
        const currentUid = userIdRef.current;
        if (!data || !currentUid) return;
        if (data.fromUserId !== currentUid && data.toUserId !== currentUid) return;
        handleInviteAcceptedEvent(data);
      })
      .on('broadcast', { event: 'room-invite:declined' }, ({ payload }) => {
        const data = payload as
          | { inviteId?: string; roomId?: string; roomCode?: string; fromUserId?: string; toUserName?: string }
          | undefined;
        if (!data) return;
        setInvites((prev) =>
          prev.map((inv) =>
            (data.inviteId && inv.id === data.inviteId) ||
            (data.roomCode && inv.roomCode === data.roomCode)
              ? { ...inv, status: 'declined', roomStatus: 'declined' }
              : inv,
          ),
        );
        setActiveIncomingInviteAlert((curr) =>
          curr &&
          ((data.inviteId && curr.id === data.inviteId) ||
            (data.roomCode && curr.roomCode === data.roomCode))
            ? null
            : curr,
        );
        if (data.fromUserId && data.fromUserId === userIdRef.current) {
          showToast(`${data.toUserName || 'O jogador'} recusou o convite.`);
        }
      })
      .subscribe();

    roomInvitesChannelRef.current = channel;

    return () => {
      cancelled = true;
      roomInvitesChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [user?.id, upsertInviteAndNotify, handleInviteAcceptedEvent, showToast]);

  // 60-second expiry watcher: only expires pending invites after full 60s TTL
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      const expiredIds: string[] = [];

      setInvites((prev) => {
        let changed = false;
        const next = prev.map((inv) => {
          if (inv.status === 'pending' && inv.expiresAt && isInviteExpired(inv.expiresAt, nowMs)) {
            changed = true;
            expiredIds.push(inv.roomId || inv.id);
            return { ...inv, status: 'expired' as const, roomStatus: 'expired' as const };
          }
          return inv;
        });
        return changed ? next : prev;
      });

      setActiveIncomingInviteAlert((curr) => {
        if (!curr) return null;
        if (curr.status !== 'pending' || (curr.expiresAt && isInviteExpired(curr.expiresAt, nowMs))) {
          return null;
        }
        return curr;
      });

      for (const roomId of expiredIds) {
        void updateSupabaseInvitedRoomStatus(roomId, 'expired');
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  const sendRoomInvite = useCallback(
    async (
      target: {
        id: string;
        name: string;
        countryFlag?: string;
        lang?: LangCode;
        avatarUrl?: string;
      },
      gameType: OnlineGameType,
      preferredRoomCode?: string,
    ): Promise<RoomInviteItem | null> => {
      if (!token || !user) {
        onRequireLogin();
        return null;
      }
      if (target.id === user.id) return null;

      // 1. Create active room in Supabase with status = 'waiting', unique roomId/roomCode, and 60s TTL
      const created = await createSupabaseInvitedRoom({
        hostUser: {
          id: user.id,
          name: user.name || 'Jogador',
          lang,
          avatarUrl: user.avatarUrl || undefined,
        },
        targetUser: target,
        gameType,
        preferredRoomCode,
      });

      const invite = created.invite;
      const roomCode = invite.roomCode || invite.id;

      // Save in local state immediately so it appears in "Convites" -> "Enviados" with 60s timer
      upsertInviteAndNotify(invite, { triggerAlert: false });

      // 2. Deliver invite in real time via Supabase Realtime Broadcast to target player
      if (roomInvitesChannelRef.current) {
        void roomInvitesChannelRef.current.send({
          type: 'broadcast',
          event: 'room-invite:created',
          payload: invite,
        });
      }

      // Secondary WS delivery for instant sync with server memory
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'invite:send',
            token,
            id: invite.id,
            roomId: invite.roomId,
            roomCode,
            expiresAt: invite.expiresAt,
            targetUserId: target.id,
            targetUserName: target.name,
            gameType,
          }),
        );
      }

      const gameLabel = formatGameNameByLang(gameType, lang);
      void sendInviteEmailViaEdgeFunction({
        senderName: user.name || 'Jogador',
        recipientId: target.id,
        gameType,
        gameName: gameLabel,
        roomCode,
        roomLink: buildDirectRoomLink(gameType, roomCode),
      });

      showToast(
        `Sala #${roomCode} criada! Convite de ${gameLabel} enviado para ${target.name} (válido por 60s).`,
      );
      return invite;
    },
    [token, user, lang, onRequireLogin, upsertInviteAndNotify, showToast],
  );

  const acceptRoomInvite = useCallback(
    async (inviteId: string): Promise<void> => {
      if (!user) {
        onRequireLogin();
        return;
      }

      const currentInvite =
        invitesRef.current.find((inv) => inv.id === inviteId || inv.roomId === inviteId) ||
        (activeIncomingInviteAlert &&
        (activeIncomingInviteAlert.id === inviteId || activeIncomingInviteAlert.roomId === inviteId)
          ? activeIncomingInviteAlert
          : null);

      if (!currentInvite) return;

      if (currentInvite.status === 'expired' || isInviteExpired(currentInvite.expiresAt)) {
        setInvites((prev) =>
          prev.map((inv) =>
            sameInviteIdentity(inv, currentInvite)
              ? { ...inv, status: 'expired', roomStatus: 'expired' }
              : inv,
          ),
        );
        setActiveIncomingInviteAlert((curr) =>
          curr && sameInviteIdentity(curr, currentInvite) ? null : curr,
        );
        void updateSupabaseInvitedRoomStatus(currentInvite.roomId || currentInvite.id, 'expired');
        showToast('Este convite expirou após 60 segundos. Solicite um novo convite.');
        return;
      }

      // 3. Update room in Supabase: add invited player as player2_id & change status to 'active'
      const result = await acceptSupabaseInvitedRoom({
        invite: currentInvite,
        guestUserId: user.id,
      });

      if (!result.ok) {
        if (result.expired) {
          setInvites((prev) =>
            prev.map((inv) =>
              sameInviteIdentity(inv, currentInvite)
                ? { ...inv, status: 'expired', roomStatus: 'expired' }
                : inv,
            ),
          );
          setActiveIncomingInviteAlert((curr) =>
            curr && sameInviteIdentity(curr, currentInvite) ? null : curr,
          );
        }
        showToast(result.error || 'Não foi possível aceitar este convite.');
        return;
      }

      const acceptedInvite: RoomInviteItem = {
        ...currentInvite,
        roomId: result.roomId,
        roomCode: result.roomCode,
        status: 'accepted',
        roomStatus: 'active',
      };

      setInvites((prev) =>
        prev.map((inv) => (sameInviteIdentity(inv, acceptedInvite) ? acceptedInvite : inv)),
      );
      setActiveIncomingInviteAlert((curr) =>
        curr && sameInviteIdentity(curr, acceptedInvite) ? null : curr,
      );
      setNotifications((prev) =>
        prev.map((n) => (n.inviteId === currentInvite.id ? { ...n, read: true } : n)),
      );

      // Notify HOST in real time via Supabase Realtime Broadcast so BOTH players redirect to the same room!
      if (roomInvitesChannelRef.current) {
        void roomInvitesChannelRef.current.send({
          type: 'broadcast',
          event: 'room-invite:accepted',
          payload: {
            inviteId: acceptedInvite.id,
            roomId: acceptedInvite.roomId,
            roomCode: acceptedInvite.roomCode,
            gameType: acceptedInvite.gameType,
            fromUserId: acceptedInvite.fromUserId,
            toUserId: user.id,
            toUserName: user.name || acceptedInvite.toUserName,
          },
        });
      }

      // Secondary WS notification for the host
      if (token && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'invite:respond',
            token,
            inviteId: acceptedInvite.id,
            roomId: acceptedInvite.roomId,
            roomCode: acceptedInvite.roomCode,
            gameType: acceptedInvite.gameType,
            fromUserId: acceptedInvite.fromUserId,
            action: 'accept',
          }),
        );
      }

      showToast(`Convite aceito! Entrando na sala #${acceptedInvite.roomCode}...`);
      redirectToInvitedRoomOnce(acceptedInvite);
    },
    [
      user,
      token,
      activeIncomingInviteAlert,
      onRequireLogin,
      redirectToInvitedRoomOnce,
      showToast,
    ],
  );

  const declineRoomInvite = useCallback(
    (inviteId: string) => {
      const currentInvite =
        invitesRef.current.find((inv) => inv.id === inviteId || inv.roomId === inviteId) ||
        (activeIncomingInviteAlert && activeIncomingInviteAlert.id === inviteId
          ? activeIncomingInviteAlert
          : null);

      setInvites((prev) =>
        prev.map((inv) =>
          inv.id === inviteId || inv.roomId === inviteId
            ? { ...inv, status: 'declined', roomStatus: 'declined' }
            : inv,
        ),
      );
      setActiveIncomingInviteAlert((curr) =>
        curr && (curr.id === inviteId || curr.roomId === inviteId) ? null : curr,
      );
      setNotifications((prev) =>
        prev.map((n) => (n.inviteId === inviteId ? { ...n, read: true } : n)),
      );

      if (currentInvite) {
        void updateSupabaseInvitedRoomStatus(currentInvite.roomId || currentInvite.id, 'declined');
        if (roomInvitesChannelRef.current) {
          void roomInvitesChannelRef.current.send({
            type: 'broadcast',
            event: 'room-invite:declined',
            payload: {
              inviteId: currentInvite.id,
              roomId: currentInvite.roomId,
              roomCode: currentInvite.roomCode,
              fromUserId: currentInvite.fromUserId,
              toUserName: user?.name || currentInvite.toUserName,
            },
          });
        }
      }

      if (token && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({ type: 'invite:respond', token, inviteId, action: 'decline' }),
        );
      }
      showToast(t('notif.declinedFeedback'));
    },
    [token, user?.name, activeIncomingInviteAlert, showToast, t],
  );

  const inviteBack = useCallback(
    (invite: RoomInviteItem, gameType: OnlineGameType) => {
      const targetIsSender = invite.direction === 'incoming';
      void sendRoomInvite(
        {
          id: targetIsSender ? invite.fromUserId : invite.toUserId,
          name: targetIsSender ? invite.fromUserName : invite.toUserName,
          countryFlag: targetIsSender ? invite.fromCountryFlag : invite.toCountryFlag,
          lang: targetIsSender ? invite.fromLang : invite.toLang,
          avatarUrl: targetIsSender ? invite.fromAvatarUrl : invite.toAvatarUrl,
        },
        gameType,
      );
    },
    [sendRoomInvite],
  );

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const pendingIncomingInvitesCount = useMemo(
    () =>
      invites.filter(
        (i) => i.direction === 'incoming' && i.status === 'pending' && !isInviteExpired(i.expiresAt),
      ).length,
    [invites],
  );

  const chatConnected = chatRealtimeConnected || wsConnected;

  const value = useMemo<SocialContextValue>(
    () => ({
      currentUserId: user?.id ?? null,
      onlinePlayers: realOnlineUsers,
      onlineCount: realOnlineUsers.length,
      messages: enrichedMessages,
      typingUsers,
      notifications,
      unreadCount,
      invites,
      pendingIncomingInvitesCount,
      activeIncomingInviteAlert,
      dismissIncomingInviteAlert,
      enterInvitedRoomDirect,
      wsConnected,
      chatConnected,
      chatLoading,
      toastText,
      clearToast,
      refreshChatMessages,
      sendChatMessage,
      sendTyping,
      sendRoomInvite,
      acceptRoomInvite,
      declineRoomInvite,
      inviteBack,
      markNotificationRead,
      markAllNotificationsRead,
    }),
    [
      user?.id,
      realOnlineUsers,
      enrichedMessages,
      typingUsers,
      notifications,
      unreadCount,
      invites,
      pendingIncomingInvitesCount,
      activeIncomingInviteAlert,
      dismissIncomingInviteAlert,
      enterInvitedRoomDirect,
      wsConnected,
      chatConnected,
      chatLoading,
      toastText,
      clearToast,
      refreshChatMessages,
      sendChatMessage,
      sendTyping,
      sendRoomInvite,
      acceptRoomInvite,
      declineRoomInvite,
      inviteBack,
      markNotificationRead,
      markAllNotificationsRead,
    ],
  );

  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
};

export function useSocial(): SocialContextValue {
  const ctx = useContext(SocialContext);
  if (!ctx) {
    throw new Error('useSocial must be used within a SocialProvider');
  }
  return ctx;
}
