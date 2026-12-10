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
  ) => void;
  acceptRoomInvite: (inviteId: string) => void;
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
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  gameType: OnlineGameType;
  status: 'pending' | 'accepted' | 'declined';
  roomCode?: string;
  fromLang?: LangCode;
  toLang?: LangCode;
  createdAt: string;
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

  return {
    id: inv.id,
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
    status: inv.status,
    createdAt: inv.createdAt,
  };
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
  const [toastText, setToastText] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;
  const chatChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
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
    }, 4000);
  }, []);

  const clearToast = useCallback(() => {
    setToastText(null);
  }, []);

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
            status?: 'pending' | 'accepted' | 'declined';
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
            setInvites(mapped);
            return;
          }

          if (data.type === 'invite:received' && data.invite) {
            const item = mapServerInvite(data.invite, user?.id ?? null);
            setInvites((prev) => {
              if (prev.some((x) => x.id === item.id)) return prev;
              return [item, ...prev];
            });
            setNotifications((prev) => [
              {
                id: `notif-inv-${item.id}`,
                kind: 'invite',
                fromUserId: item.fromUserId,
                fromUserName: item.fromUserName,
                fromCountryFlag: item.fromCountryFlag,
                fromLang: item.fromLang,
                gameType: item.gameType,
                inviteId: item.id,
                createdAt: item.createdAt,
                read: false,
              },
              ...prev.slice(0, 29),
            ]);
            return;
          }

          if (data.type === 'invite:sent' && data.invite) {
            const item = mapServerInvite(data.invite, user?.id ?? null);
            setInvites((prev) => {
              if (prev.some((x) => x.id === item.id)) return prev;
              return [item, ...prev];
            });
            return;
          }

          if (data.type === 'invite:updated' && data.inviteId && data.status) {
            setInvites((prev) =>
              prev.map((inv) =>
                inv.id === data.inviteId ? { ...inv, status: data.status! } : inv,
              ),
            );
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

  const sendRoomInvite = useCallback(
    (
      target: {
        id: string;
        name: string;
        countryFlag?: string;
        lang?: LangCode;
        avatarUrl?: string;
      },
      gameType: OnlineGameType,
      roomCode?: string,
    ) => {
      if (!token || !user) {
        onRequireLogin();
        return;
      }
      if (target.id === user.id) return;

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'invite:send',
            token,
            targetUserId: target.id,
            gameType,
            ...(roomCode ? { roomCode } : {}),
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
        t('notif.inviteSentFeedback', {
          game: gameLabel,
          name: target.name,
        }),
      );
    },
    [token, user, lang, onRequireLogin, showToast, t],
  );

  const acceptRoomInvite = useCallback(
    (inviteId: string) => {
      let matched: RoomInviteItem | null = null;
      setInvites((prev) =>
        prev.map((inv) => {
          if (inv.id === inviteId) {
            matched = { ...inv, status: 'accepted' };
            return matched;
          }
          return inv;
        }),
      );
      setNotifications((prev) =>
        prev.map((n) => (n.inviteId === inviteId ? { ...n, read: true } : n)),
      );
      if (token && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({ type: 'invite:respond', token, inviteId, action: 'accept' }),
        );
      }
      if (matched) {
        showToast(t('notif.acceptedFeedback'));
        onEnterInvitedRoom((matched as RoomInviteItem).gameType, matched as RoomInviteItem);
      }
    },
    [token, onEnterInvitedRoom, showToast, t],
  );

  const declineRoomInvite = useCallback(
    (inviteId: string) => {
      setInvites((prev) =>
        prev.map((inv) => (inv.id === inviteId ? { ...inv, status: 'declined' } : inv)),
      );
      setNotifications((prev) =>
        prev.map((n) => (n.inviteId === inviteId ? { ...n, read: true } : n)),
      );
      if (token && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({ type: 'invite:respond', token, inviteId, action: 'decline' }),
        );
      }
      showToast(t('notif.declinedFeedback'));
    },
    [token, showToast, t],
  );

  const inviteBack = useCallback(
    (invite: RoomInviteItem, gameType: OnlineGameType) => {
      const targetIsSender = invite.direction === 'incoming';
      sendRoomInvite(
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
    () => invites.filter((i) => i.direction === 'incoming' && i.status === 'pending').length,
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
