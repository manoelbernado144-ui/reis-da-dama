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
  toastText: string | null;
  clearToast: () => void;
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
  const [realOnlineUsers, setRealOnlineUsers] = useState<OnlinePlayer[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typingUsers, setTypingUsers] = useState<Array<{ userId: string; userName: string }>>([]);
  const [notifications, setNotifications] = useState<SocialNotification[]>([]);
  const [invites, setInvites] = useState<RoomInviteItem[]>([]);
  const [toastText, setToastText] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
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

  // Load ONLY real persisted chat messages from server
  useEffect(() => {
    fetch('/api/chat')
      .then((r) => r.json())
      .then((d: { messages?: ChatMessage[] }) => {
        if (!Array.isArray(d.messages)) {
          setMessages([]);
          return;
        }
        const enriched: ChatMessage[] = d.messages.map((m) => {
          const detected = m.lang && isValidLangCode(m.lang) ? m.lang : detectMessageLanguage(m.text);
          const meta = getLangMeta(detected);
          return {
            ...m,
            lang: detected,
            countryFlag: m.countryFlag || meta.flag,
            avatarUrl: m.avatarUrl || makeUserAvatar(m.userName),
            isOnline: false,
          };
        });
        setMessages(enriched.slice(-120));
      })
      .catch(() => {
        setMessages([]);
      });
  }, []);

  // Real-time WebSocket connection for real player presence, typing, chat, and invites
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
            setRealOnlineUsers(data.players.map(mapServerPlayer));
            return;
          }

          if (data.type === 'presence:joined' && data.player) {
            const joined = mapServerPlayer(data.player);
            if (joined.id === user?.id) return;
            setRealOnlineUsers((prev) => {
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

  const onlineUserIds = useMemo(
    () => new Set(realOnlineUsers.map((u) => u.id)),
    [realOnlineUsers],
  );

  const enrichedMessages = useMemo(
    () =>
      messages.map((m) => ({
        ...m,
        isOnline: onlineUserIds.has(m.userId),
      })),
    [messages, onlineUserIds],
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

      if (!token || !user) {
        onRequireLogin();
        return { ok: false };
      }

      const detectedLang = detectMessageLanguage(trimmed, lang);
      const meta = getLangMeta(detectedLang);

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ text: trimmed, lang: detectedLang }),
        });
        const data = (await res.json()) as {
          message?: ChatMessage;
          error?: string;
          banned?: boolean;
          ban?: UserBanInfo | null;
        };
        if (res.status === 403 && data.banned) {
          onBanned(data.error, data.ban);
          return { ok: false, error: data.error };
        }
        if (!res.ok || !data.message) {
          return { ok: false, error: data.error || 'Erro ao enviar mensagem.' };
        }

        const enriched: ChatMessage = {
          ...data.message,
          lang: data.message.lang || detectedLang,
          countryFlag: data.message.countryFlag || meta.flag,
          avatarUrl: makeUserAvatar(data.message.userName),
          isOnline: true,
        };
        setMessages((prev) => {
          if (prev.some((m) => m.id === enriched.id)) return prev;
          return [...prev, enriched].slice(-120);
        });
        sendTyping(false);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Falha ao conectar com o chat.' };
      }
    },
    [token, user, lang, onRequireLogin, onBanned, sendTyping],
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
          }),
        );
      }

      showToast(
        t('notif.inviteSentFeedback', {
          game: formatGameNameByLang(gameType, lang),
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
      toastText,
      clearToast,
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
      toastText,
      clearToast,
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
