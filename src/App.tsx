import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Gift,
  Home,
  MessageSquare,
  Play,
  ScrollText,
  Trophy,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { AdminPanelView } from './components/AdminPanelView';
import { AuthModal } from './components/AuthModal';
import { BattleCommandGame } from './components/BattleCommandGame';
import { ChatView } from './components/ChatView';
import { CorridaGame } from './components/CorridaGame';
import { DamaGame } from './components/DamaGame';
import { DamasTurcasGame } from './components/DamasTurcasGame';
import { DominoGame } from './components/DominoGame';
import { DownhillGame } from './components/DownhillGame';
import { F1MultiplayerGame } from './components/F1MultiplayerGame';
import {
  HeaderBellGlobeControls,
  type HeaderAlertItem,
} from './components/HeaderBellGlobeControls';
import { IncomingInviteAlert } from './components/IncomingInviteAlert';
import { InviteModal } from './components/InviteModal';
import { LanguageSettingsModal } from './components/LanguageSettingsModal';
import { LudoGame } from './components/LudoGame';
import { MaintenanceScreen } from './components/MaintenanceScreen';
import { MyInvitesView } from './components/MyInvitesView';
import { OnlinePlayersBar } from './components/OnlinePlayersBar';
import { OpenRoomsHub } from './components/OpenRoomsHub';
import { PlayerAvatar } from './components/PlayerBadge';
import { PlayerProfileView } from './components/PlayerProfileView';
import { RankingView } from './components/RankingView';
import { RulesModal } from './components/RulesModal';
import { SinucaGame } from './components/SinucaGame';
import { TrucoGame } from './components/TrucoGame';
import { VelhaGame } from './components/VelhaGame';
import { WalletPixModal } from './components/WalletPixModal';
import {
  FloatingWhatsAppButton,
  WHATSAPP_SUPPORT_URL,
  WhatsAppIcon,
} from './components/WhatsAppSupport';
import { WW2FpsGame } from './components/WW2FpsGame';
import { XadrezGame } from './components/XadrezGame';
import { playPaymentApprovedSound } from './lib/audio';
import { CurrencyProvider, useCurrency } from './lib/currency';
import { signOutFirebase, subscribeUserFirestoreBalance } from './lib/firebase';
import { I18nProvider, formatGameNameByLang, getDateLocaleForLang, useI18n } from './lib/i18n';
import { SITE_MAINTENANCE_MODE } from './lib/maintenanceMode';
import { SocialProvider, useSocial } from './lib/socialContext';
import {
  formatBrlFromCents,
  formatUsdFromCents,
  getGlobalMinStakeCents,
  getGlobalStakePresets,
} from './lib/globalBetting';
import {
  fetchOrSyncSupabaseUserProfile,
  isSupabaseConfigured,
  useSupabaseClient,
} from './lib/supabase';
import {
  type OnlineGameType,
  type PlayMode,
  type RoomInviteItem,
  type RoomSummary,
  type SupabaseAuthSession,
  type TabId,
  type User,
  type UserBanInfo,
} from './types';

const SUPABASE_SESSION_STORAGE_KEY = 'reis_da_dama_sb_session_v1';

interface StoredPlayerSession {
  token: string;
  session?: SupabaseAuthSession;
  user?: User;
}

function loadStoredPlayerSession(): StoredPlayerSession | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(SUPABASE_SESSION_STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (!raw) {
    try {
      raw = window.sessionStorage.getItem(SUPABASE_SESSION_STORAGE_KEY);
    } catch {
      raw = null;
    }
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredPlayerSession>;
    const token =
      typeof parsed.session?.access_token === 'string' && parsed.session.access_token
        ? parsed.session.access_token
        : typeof parsed.token === 'string' && parsed.token
          ? parsed.token
          : '';
    if (!token) return null;
    return {
      token,
      session: parsed.session,
      user: parsed.user,
    };
  } catch {
    return null;
  }
}

function saveStoredPlayerSession(data: StoredPlayerSession): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(data);
  try {
    window.localStorage.setItem(SUPABASE_SESSION_STORAGE_KEY, serialized);
  } catch {
    // ignore storage quota/privacy errors
  }
  try {
    window.sessionStorage.setItem(SUPABASE_SESSION_STORAGE_KEY, serialized);
  } catch {
    // ignore storage quota/privacy errors
  }
}

function clearStoredPlayerSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SUPABASE_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    window.sessionStorage.removeItem(SUPABASE_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

const HERO_IMG = '/assets/aistudio/image_b19f9cea_a70cef6a.jpg';
const MODE_DAMA_IMG = '/src/assets/images/mode_dama_board_1795996056314.jpg';
const MODE_DAMAS_TURCAS_IMG = '/src/assets/images/card_damas_turcas_1796615654781.jpg';
const MODE_VELHA_IMG = '/src/assets/images/mode_velha_board_1796054739530.jpg';
const MODE_XADREZ_IMG = '/src/assets/images/mode_xadrez_board_1796054740009.jpg';
const MODE_CORRIDA_IMG =
  '/assets/aistudio/ferrari_sf90-stradale_2024_10_29062023_75046_1280_960_3030fe3c.jpg';
const MODE_F1_GP_IMG = '/src/assets/images/mode_f1_gp_1796468219175.jpg';
const MODE_DOWNHILL_IMG = '/src/assets/images/mode_downhill_3d_1796263755901.jpg';
const MODE_DOMINO_IMG = '/src/assets/images/mode_domino_table_1796302359935.jpg';
const MODE_TRUCO_IMG = '/src/assets/images/mode_truco_table_1796307604458.jpg';
const MODE_WW2_FPS_IMG = '/src/assets/images/ww2_fps_battlefield_cover_1796702735121.jpg';
const MODE_LUDO_IMG = '/src/assets/images/card_ludo_gold_1797033203875.jpg';
const MODE_SINUCA_IMG = '/assets/card_sinuca_gold.svg';
const MODE_BATTLE_COMMAND_IMG = '/src/assets/images/battle_command_cover_1797386131255.jpg';
const CREST_IMG = '/src/assets/images/crest_reis_dama_1795994181132.jpg';

function isPathAdmin(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  return p === '/adm' || p.startsWith('/adm/') || p === '/admin' || p.startsWith('/admin/');
}

function getInitialTabFromPath(): TabId {
  if (typeof window !== 'undefined') {
    const p = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (p === '/jogar') return 'jogar';
    if (p === '/perfil') return 'perfil';
  }
  return 'inicio';
}

function getInitialInviteCode(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('convite');
  const code = raw ? raw.trim().toUpperCase() : '';
  return code.length >= 4 ? code : null;
}

interface AppShellProps {
  token: string | null;
  user: User | null;
  activeTab: TabId;
  playMode: PlayMode;
  isAdminRoute: boolean;
  banNotice: { message: string; ban?: UserBanInfo | null } | null;
  pendingRoomAction: {
    gameType: OnlineGameType;
    joinCode?: string;
    createStakeCents?: number;
  } | null;
  setPlayMode: React.Dispatch<React.SetStateAction<PlayMode>>;
  setPendingRoomAction: React.Dispatch<
    React.SetStateAction<{
      gameType: OnlineGameType;
      joinCode?: string;
      createStakeCents?: number;
    } | null>
  >;
  setBanNotice: React.Dispatch<
    React.SetStateAction<{ message: string; ban?: UserBanInfo | null } | null>
  >;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
  navigateTab: (tab: TabId) => void;
  openGameMode: (mode: Exclude<PlayMode, 'hub'>) => void;
  openWallet: (initial: 'deposit' | 'withdraw' | 'history') => void;
  requireLogin: () => void;
  openRules: (mustAccept: boolean) => void;
  openInviteModal: () => void;
  handleLogout: () => void;
  handleAccountBanned: (message?: string, ban?: UserBanInfo | null) => void;
  refreshUser: () => Promise<void>;
  balancePulse: boolean;
}

const AppShell: React.FC<AppShellProps> = ({
  token,
  user,
  activeTab,
  playMode,
  isAdminRoute,
  banNotice,
  pendingRoomAction,
  setPlayMode,
  setPendingRoomAction,
  setBanNotice,
  setUser,
  navigateTab,
  openGameMode,
  openWallet,
  requireLogin,
  openRules,
  openInviteModal,
  handleLogout,
  handleAccountBanned,
  refreshUser,
  balancePulse,
}) => {
  const { currency, currencyLabel, currencyShortName, currencySymbol, exchangeRate, usdRates, formatMoney } =
    useCurrency();
  const { lang, t } = useI18n();
  const {
    notifications,
    unreadCount,
    pendingIncomingInvitesCount,
    markNotificationRead,
    markAllNotificationsRead,
    toastText,
    clearToast,
  } = useSocial();

  const [langSettingsOpen, setLangSettingsOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [isRacingFullscreen, setIsRacingFullscreen] = useState(false);

  useEffect(() => {
    if (
      activeTab !== 'jogar' ||
      (playMode !== 'corrida' && playMode !== 'f1' && playMode !== 'ww2_fps')
    ) {
      setIsRacingFullscreen(false);
    }
  }, [activeTab, playMode]);

  const markImageFailed = (key: string) => {
    setFailedImages((prev) => ({ ...prev, [key]: true }));
  };

  const unifiedBalanceCents = user ? Math.max(0, user.balanceCents || 0) : 0;
  const displayBalance = formatMoney(unifiedBalanceCents);
  const globalMinStakeInfo = getGlobalMinStakeCents(currency, exchangeRate, usdRates);
  const minStakeLabel = globalMinStakeInfo.displayLabel;
  const currencyNameShort = currencyShortName;

  const headerAlerts: HeaderAlertItem[] = notifications.slice(0, 12).map((n) => {
    const timeLabel = (() => {
      const d = new Date(n.createdAt);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    })();

    if (n.kind === 'invite') {
      return {
        id: n.id,
        title: `${n.fromCountryFlag} ${t('notif.invitedYou', {
          name: n.fromUserName,
          game: n.gameType ? formatGameNameByLang(n.gameType, lang) : '',
        })}`,
        subtitle: t('notif.calledYou', { name: n.fromUserName }),
        timeLabel,
        unread: !n.read,
        tone: 'gold',
        onClick: () => {
          markNotificationRead(n.id);
          navigateTab('convites');
        },
      };
    }

    if (n.kind === 'message') {
      return {
        id: n.id,
        title: `${n.fromCountryFlag} ${t('notif.sentMessage', { name: n.fromUserName })}`,
        subtitle: n.messageText || t('notif.openChat'),
        timeLabel,
        unread: !n.read,
        tone: 'emerald',
        onClick: () => {
          markNotificationRead(n.id);
          navigateTab('chat');
        },
      };
    }

    return {
      id: n.id,
      title: `${n.fromCountryFlag} ${t('notif.enteredOnline', { name: n.fromUserName })}`,
      timeLabel,
      unread: !n.read,
      tone: 'neutral',
      onClick: () => {
        markNotificationRead(n.id);
        navigateTab('jogar');
      },
    };
  });

  const bellAlertCount = Math.max(unreadCount, pendingIncomingInvitesCount);

  const gameCards: Array<{
    key: Exclude<PlayMode, 'hub'>;
    imgKey: string;
    imgSrc: string;
    badge: string;
    title: string;
    desc: string;
    cta: string;
  }> = [
    {
      key: 'battle_command',
      imgKey: 'm16',
      imgSrc: MODE_BATTLE_COMMAND_IMG,
      badge: t('games.battle_command.badge', { minStake: minStakeLabel }),
      title: t('games.battle_command.title'),
      desc: t('games.battle_command.desc'),
      cta: t('games.battle_command.cta'),
    },
    {
      key: 'ww2_fps',
      imgKey: 'm13',
      imgSrc: MODE_WW2_FPS_IMG,
      badge: t('games.ww2_fps.badge'),
      title: t('games.ww2_fps.title'),
      desc: t('games.ww2_fps.desc'),
      cta: t('games.ww2_fps.cta'),
    },
    {
      key: 'sinuca',
      imgKey: 'm15',
      imgSrc: MODE_SINUCA_IMG,
      badge: t('games.sinuca.badge', { minStake: minStakeLabel }),
      title: t('games.sinuca.title'),
      desc: t('games.sinuca.desc'),
      cta: t('games.sinuca.cta'),
    },
    {
      key: 'ludo',
      imgKey: 'm14',
      imgSrc: MODE_LUDO_IMG,
      badge: t('games.ludo.badge', { minStake: minStakeLabel }),
      title: t('games.ludo.title'),
      desc: t('games.ludo.desc'),
      cta: t('games.ludo.cta'),
    },
    {
      key: 'dama',
      imgKey: 'm3',
      imgSrc: MODE_DAMA_IMG,
      badge: t('games.dama.badge', { minStake: minStakeLabel }),
      title: t('games.dama.title'),
      desc: t('games.dama.desc'),
      cta: t('games.dama.cta'),
    },
    {
      key: 'damas_turcas',
      imgKey: 'm12',
      imgSrc: MODE_DAMAS_TURCAS_IMG,
      badge: t('games.damas_turcas.badge', { minStake: minStakeLabel }),
      title: t('games.damas_turcas.title'),
      desc: t('games.damas_turcas.desc'),
      cta: t('games.damas_turcas.cta'),
    },
    {
      key: 'xadrez',
      imgKey: 'm6',
      imgSrc: MODE_XADREZ_IMG,
      badge: t('games.xadrez.badge', { minStake: minStakeLabel }),
      title: t('games.xadrez.title'),
      desc: t('games.xadrez.desc'),
      cta: t('games.xadrez.cta'),
    },
    {
      key: 'velha',
      imgKey: 'm5',
      imgSrc: MODE_VELHA_IMG,
      badge: t('games.velha.badge', { minStake: minStakeLabel }),
      title: t('games.velha.title'),
      desc: t('games.velha.desc'),
      cta: t('games.velha.cta'),
    },
    {
      key: 'corrida',
      imgKey: 'm7',
      imgSrc: MODE_CORRIDA_IMG,
      badge: t('games.corrida.badge', { minStake: minStakeLabel }),
      title: t('games.corrida.title'),
      desc: t('games.corrida.desc'),
      cta: t('games.corrida.cta'),
    },
    {
      key: 'f1',
      imgKey: 'm11',
      imgSrc: MODE_F1_GP_IMG,
      badge: t('games.f1.badge', { minStake: minStakeLabel }),
      title: t('games.f1.title'),
      desc: t('games.f1.desc'),
      cta: t('games.f1.cta'),
    },
    {
      key: 'downhill',
      imgKey: 'm8',
      imgSrc: MODE_DOWNHILL_IMG,
      badge: t('games.downhill.badge', { minStake: minStakeLabel }),
      title: t('games.downhill.title'),
      desc: t('games.downhill.desc'),
      cta: t('games.downhill.cta'),
    },
    {
      key: 'domino',
      imgKey: 'm9',
      imgSrc: MODE_DOMINO_IMG,
      badge: t('games.domino.badge', { minStake: minStakeLabel }),
      title: t('games.domino.title'),
      desc: t('games.domino.desc'),
      cta: t('games.domino.cta'),
    },
    {
      key: 'truco',
      imgKey: 'm10',
      imgSrc: MODE_TRUCO_IMG,
      badge: t('games.truco.badge', { minStake: minStakeLabel }),
      title: t('games.truco.title'),
      desc: t('games.truco.desc'),
      cta: t('games.truco.cta'),
    },
  ];

  return (
    <div className="min-h-screen bg-[#050505] pb-28 text-white">
      {/* Top Bar */}
      <header className="sticky top-0 z-50 h-14 border-b border-zinc-800/90 bg-[#050505]/95">
        <div className="mx-auto flex h-full w-full max-w-7xl items-center justify-between gap-2 px-3 sm:px-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigateTab('inicio')}
            className="font-display min-w-0 truncate text-base font-extrabold tracking-wider whitespace-nowrap text-[#FACC15] uppercase sm:text-2xl"
          >
            REIS DA DAMA
          </button>

          {/* Zone 2: Public Nav Links */}
          <nav className="hidden items-center gap-5 text-sm font-medium text-zinc-300 lg:flex">
            <button
              type="button"
              onClick={() => navigateTab('inicio')}
              className={`shrink-0 whitespace-nowrap transition-colors hover:text-white ${
                !isAdminRoute && activeTab === 'inicio'
                  ? 'text-[#FACC15] underline underline-offset-8'
                  : ''
              }`}
            >
              {t('nav.home')}
            </button>
            <button
              type="button"
              onClick={() => navigateTab('jogar')}
              className={`shrink-0 whitespace-nowrap transition-colors hover:text-white ${
                !isAdminRoute && activeTab === 'jogar'
                  ? 'text-[#FACC15] underline underline-offset-8'
                  : ''
              }`}
            >
              {t('nav.play')}
            </button>
            <button
              type="button"
              onClick={() => navigateTab('convites')}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors hover:text-white ${
                !isAdminRoute && activeTab === 'convites'
                  ? 'text-[#FACC15] underline underline-offset-8'
                  : ''
              }`}
            >
              <span>{t('nav.invites')}</span>
              {pendingIncomingInvitesCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold text-white">
                  {pendingIncomingInvitesCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => navigateTab('ranking')}
              className={`shrink-0 whitespace-nowrap transition-colors hover:text-white ${
                !isAdminRoute && activeTab === 'ranking'
                  ? 'text-[#FACC15] underline underline-offset-8'
                  : ''
              }`}
            >
              {t('nav.ranking')}
            </button>
            <button
              type="button"
              onClick={() => navigateTab('chat')}
              className={`shrink-0 whitespace-nowrap transition-colors hover:text-white ${
                !isAdminRoute && activeTab === 'chat'
                  ? 'text-[#FACC15] underline underline-offset-8'
                  : ''
              }`}
            >
              {t('nav.chat')}
            </button>
            <button
              type="button"
              onClick={() => navigateTab('perfil')}
              className={`shrink-0 whitespace-nowrap transition-colors hover:text-white ${
                !isAdminRoute && activeTab === 'perfil'
                  ? 'text-[#FACC15] underline underline-offset-8'
                  : ''
              }`}
            >
              {t('nav.profile')}
            </button>
            <button
              type="button"
              onClick={() => openRules(false)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-zinc-300 transition-colors hover:text-[#FACC15]"
            >
              <ScrollText className="h-3.5 w-3.5 text-[#FACC15]" />
              <span>{t('nav.rules')}</span>
            </button>
            <a
              href={WHATSAPP_SUPPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[#25D366] transition-colors hover:text-[#3be378]"
            >
              <WhatsAppIcon className="h-4 w-4" />
              <span>{t('nav.support')}</span>
            </a>
          </nav>

          {/* Zone 3: Notification Bell + Language Globe always visible side-by-side, plus Entrar or SALDO + Profile */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <HeaderBellGlobeControls
              alertCount={bellAlertCount}
              alerts={headerAlerts}
              alertsTitle={t('notif.title')}
              emptyAlertsText={t('notif.empty')}
              onMarkAllRead={markAllNotificationsRead}
              footerActionLabel={pendingIncomingInvitesCount > 0 ? t('nav.invites') : undefined}
              onFooterAction={
                pendingIncomingInvitesCount > 0 ? () => navigateTab('convites') : undefined
              }
              token={token}
            />

            {user ? (
              <>
                {/* Unified SALDO button (visible ONLY when logged in) */}
                <button
                  type="button"
                  onClick={() => openWallet('deposit')}
                  className={`flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-extrabold whitespace-nowrap transition-all duration-300 sm:min-h-[40px] sm:px-3 ${
                    balancePulse
                      ? 'scale-105 border-emerald-400 bg-emerald-500/25 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.55)]'
                      : 'border-[#FACC15]/50 bg-[#FACC15]/10 text-[#FACC15] hover:bg-[#FACC15]/20'
                  }`}
                  title={t('header.walletAria', { currency: currencyLabel })}
                >
                  <Wallet className="h-3.5 w-3.5 shrink-0" />
                  <span
                    className={`hidden text-[10px] font-bold tracking-wider uppercase sm:inline ${
                      balancePulse ? 'text-emerald-200' : 'text-[#FACC15]/85'
                    }`}
                  >
                    {t('header.balanceLabel')}
                  </span>
                  <span className="font-mono-num text-white">{displayBalance}</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTab('perfil')}
                  aria-label={t('nav.profile')}
                  title={`${t('nav.profile')} — ${user.name}`}
                  className={`flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border px-1.5 py-1 transition-colors sm:min-h-[40px] ${
                    !isAdminRoute && activeTab === 'perfil'
                      ? 'border-[#FACC15] bg-[#FACC15]/15'
                      : 'border-zinc-800 bg-zinc-950 hover:border-[#FACC15]/60'
                  }`}
                >
                  <PlayerAvatar
                    name={user.name}
                    avatarUrl={user.avatarUrl}
                    badge={user.badge}
                    size="sm"
                    seed={user.id}
                  />
                  <span className="hidden max-w-[76px] truncate text-xs font-bold text-white lg:inline">
                    {user.name}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={requireLogin}
                className="flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg bg-[#FACC15] px-2.5 py-2 text-xs font-bold whitespace-nowrap text-black transition-colors hover:bg-[#EAB308] sm:min-h-[40px] sm:px-3"
              >
                <UserIcon className="h-3.5 w-3.5" />
                <span>{t('nav.login')}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Real-time Incoming Room Invite Alert (60s countdown + Accept/Decline) */}
      <IncomingInviteAlert />

      {/* Live Social Toast Banner */}
      {toastText && (
        <div className="fixed top-16 right-4 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-[#FACC15]/60 bg-[#0D0D0F] px-4 py-3 text-xs font-bold text-white shadow-2xl">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400" />
          <span className="flex-1">{toastText}</span>
          <button
            type="button"
            onClick={clearToast}
            className="rounded p-0.5 text-zinc-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {banNotice && (
        <div className="mx-auto mt-3 max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border-2 border-red-500/60 bg-red-950/70 px-4 py-3.5 text-sm text-red-100 shadow-lg">
            <div className="flex items-start gap-3">
              <Ban className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
              <div>
                <div className="font-extrabold text-red-200 uppercase">{banNotice.message}</div>
                {banNotice.ban?.reason && (
                  <div className="mt-0.5 text-xs text-red-200/90">
                    {t('header.banReason')} {banNotice.ban.reason}
                  </div>
                )}
                {banNotice.ban && (
                  <div className="mt-0.5 text-xs text-red-300/80">
                    {banNotice.ban.duration === 'permanent'
                      ? t('header.banPermanent')
                      : banNotice.ban.bannedUntil
                        ? t('header.banUntil', {
                            date: new Date(banNotice.ban.bannedUntil).toLocaleString(
                              getDateLocaleForLang(lang),
                            ),
                          })
                        : ''}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBanNotice(null)}
              aria-label={t('header.closeNotice')}
              className="rounded-lg p-1 text-red-300 hover:bg-red-900/60 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main>
        {activeTab === 'inicio' && (
          <div>
            {/* Hero Section */}
            <section className="relative overflow-hidden border-b border-zinc-800/80 bg-[#0a0a0a]">
              {!failedImages.hero && (
                <img
                  src={HERO_IMG}
                  alt={t('hero.tagline')}
                  referrerPolicy="no-referrer"
                  onError={() => markImageFailed('hero')}
                  className="pointer-events-none absolute top-0 right-0 h-full w-full object-cover object-right opacity-95 sm:w-[78%] lg:w-[58%]"
                />
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0a0a0a] via-[#0a0a0a]/75 via-45% to-transparent" />

              <div className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:py-20">
                <div className="lg:col-span-8">
                  <div className="text-xs font-semibold tracking-widest text-[#FACC15] uppercase">
                    {t('hero.tagline')}
                  </div>
                  <h1 className="font-display mt-3 max-w-3xl text-5xl leading-[0.95] font-extrabold tracking-tight text-balance text-white uppercase sm:text-7xl">
                    {t('hero.titleLead')}{' '}
                    <span className="text-[#FACC15]">{t('hero.titleHighlight')}</span>
                  </h1>
                  <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-200 sm:text-lg">
                    {t('hero.subtitle', { minStake: minStakeLabel })}
                  </p>

                  <div className="mt-8 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => navigateTab('jogar')}
                      className="flex min-h-[48px] items-center gap-2.5 rounded-lg bg-[#FACC15] px-7 py-3 text-base font-extrabold tracking-wide text-black uppercase transition-colors hover:bg-[#EAB308]"
                    >
                      <Play className="h-4 w-4 fill-black" />
                      <span>{t('hero.playNow')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openWallet('deposit')}
                      className="flex min-h-[48px] items-center gap-2 rounded-lg border border-zinc-700 bg-black/70 px-5 py-3 text-sm font-semibold text-white transition-colors hover:border-[#FACC15] hover:text-[#FACC15]"
                    >
                      <Wallet className="h-4 w-4 text-[#FACC15]" />
                      <span>
                        {t('hero.walletAction', {
                          currency: currency === 'BRL' ? 'Pix R$' : `${currencySymbol} ${currency}`,
                        })}
                      </span>
                    </button>
                  </div>

                  {/* Single Large Unified SALDO Card on Main Screen — visible ONLY when logged in */}
                  {user && (
                    <div className="mt-6 max-w-md">
                      <button
                        type="button"
                        onClick={() => openWallet('deposit')}
                        className="flex w-full items-center justify-between gap-4 rounded-2xl border-2 border-[#FACC15]/55 bg-black/80 px-5 py-4 text-left shadow-lg transition-colors hover:border-[#FACC15] hover:bg-black/90"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold tracking-widest text-[#FACC15] uppercase">
                            {t('header.balanceLabel')} ({currency})
                          </div>
                          <div className="font-mono-num mt-1 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                            {displayBalance}
                          </div>
                          <div className="mt-1 text-[11px] font-semibold text-zinc-400">
                            {t('header.walletAria', { currency: currencySymbol })}
                          </div>
                        </div>
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#FACC15]/40 bg-[#FACC15]/15 text-[#FACC15]">
                          <Wallet className="h-6 w-6" />
                        </div>
                      </button>
                    </div>
                  )}
                </div>

                <div className="hidden lg:col-span-4 lg:block" aria-hidden="true" />
              </div>
            </section>

            {/* Online Players List on Início screen */}
            <OnlinePlayersBar />

            {/* Games Showcase */}
            <section className="mx-auto max-w-7xl px-4 pt-8 pb-12 sm:px-6">
              <div>
                <h2 className="font-display text-3xl font-extrabold tracking-wide text-white uppercase sm:text-4xl">
                  {t('games.sectionTitleLead')}{' '}
                  <span className="text-[#FACC15]">{t('games.sectionTitleHighlight')}</span>
                </h2>
                <p className="mt-1 text-sm text-zinc-400">
                  {t('games.sectionSubtitle', {
                    stakes: getGlobalStakePresets(currency, exchangeRate, usdRates)
                      .map((p) => p.primaryLabel)
                      .join(', '),
                  })}
                </p>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {gameCards.map((g) => (
                  <div
                    key={g.key}
                    className="group flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-[#0D0D0F] transition-colors hover:border-[#FACC15]/60"
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950">
                      {!failedImages[g.imgKey] ? (
                        <img
                          src={g.imgSrc}
                          alt={g.title}
                          referrerPolicy="no-referrer"
                          onError={() => markImageFailed(g.imgKey)}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-zinc-900 text-[#FACC15]">
                          <span className="font-display text-3xl font-bold uppercase">
                            {g.title}
                          </span>
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0F] via-transparent to-transparent" />
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-6">
                      <div>
                        <div className="text-xs font-medium text-[#FACC15]">{g.badge}</div>
                        <h3 className="font-display mt-1 text-2xl font-extrabold text-white uppercase">
                          {g.title}
                        </h3>
                        <p className="mt-2 text-sm leading-relaxed text-zinc-300">{g.desc}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openGameMode(g.key)}
                        className="mt-6 min-h-[44px] w-full rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308]"
                      >
                        {g.cta}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Wallet strip */}
            <section className="mx-auto max-w-7xl px-4 pb-12 sm:px-6">
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-zinc-800 bg-[#0D0D0F] p-6 md:grid-cols-3">
                <div>
                  <h3 className="font-display text-xl font-bold text-[#FACC15] uppercase">
                    {t(
                      currency === 'BRL' ? 'wallet.stripDepositTitle' : 'wallet.stripDepositTitleIntl',
                      {
                        min: minStakeLabel,
                        max: formatMoney(500000),
                      },
                    )}
                  </h3>
                  <p className="mt-1 text-sm text-zinc-400">
                    {t(
                      currency === 'BRL' ? 'wallet.stripDepositDesc' : 'wallet.stripDepositDescIntl',
                      { zero: formatMoney(0) },
                    )}
                  </p>
                </div>
                <div>
                  <h3 className="font-display text-xl font-bold text-white uppercase">
                    {t(
                      currency === 'BRL' ? 'wallet.stripWithdrawTitle' : 'wallet.stripWithdrawTitleIntl',
                      {
                        min: currency === 'USD' ? formatUsdFromCents(1000) : formatMoney(1000),
                        max: formatMoney(500000),
                      },
                    )}
                  </h3>
                  <p className="mt-1 text-sm text-zinc-400">
                    {t(
                      currency === 'BRL' ? 'wallet.stripWithdrawDesc' : 'wallet.stripWithdrawDescIntl',
                      { currency: currencyNameShort },
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 md:justify-end">
                  <button
                    type="button"
                    onClick={() => openWallet('deposit')}
                    className="min-h-[44px] rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-bold text-black hover:bg-[#EAB308]"
                  >
                    {t('wallet.rechargeNow')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openWallet('withdraw')}
                    className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-zinc-900"
                  >
                    {t('wallet.requestWithdraw')}
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'jogar' && (
          <>
            {playMode === 'hub' && (
              <OpenRoomsHub
                user={user}
                token={token}
                onCreateRoom={(gameType, stakeCents) => {
                  setPendingRoomAction({ gameType, createStakeCents: stakeCents });
                  setPlayMode(gameType);
                }}
                onJoinRoom={(room: RoomSummary) => {
                  setPendingRoomAction({ gameType: room.gameType, joinCode: room.code });
                  setPlayMode(room.gameType);
                }}
                onOpenGameMode={openGameMode}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onOpenWallet={() => openWallet('deposit')}
              />
            )}

            {playMode === 'dama' && (
              <DamaGame
                token={token}
                user={user}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'dama'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'dama'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onAutoActionConsumed={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onBanned={handleAccountBanned}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'velha' && (
              <VelhaGame
                token={token}
                user={user}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'velha'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'velha'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onAutoActionConsumed={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onBanned={handleAccountBanned}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'xadrez' && (
              <XadrezGame
                token={token}
                user={user}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'xadrez'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'xadrez'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onAutoActionConsumed={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onBanned={handleAccountBanned}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'corrida' && (
              <CorridaGame
                key="corrida-drift"
                mode="drift"
                onArenaActiveChange={setIsRacingFullscreen}
                token={token}
                user={user}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'corrida'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'corrida'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onAutoActionConsumed={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onBanned={handleAccountBanned}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'f1' && (
              <F1MultiplayerGame
                key="f1-multiplayer"
                user={user}
                token={token}
                onArenaActiveChange={setIsRacingFullscreen}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'ww2_fps' && (
              <WW2FpsGame
                key="ww2-fps-3d"
                user={user}
                token={token}
                onArenaActiveChange={setIsRacingFullscreen}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'damas_turcas' && (
              <DamasTurcasGame
                key="damas-turcas-multiplayer"
                user={user}
                token={token}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'ludo' && (
              <LudoGame
                key="ludo-1v1-multiplayer"
                user={user}
                token={token}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'ludo'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'ludo'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onAutoActionConsumed={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'sinuca' && (
              <SinucaGame
                key="sinuca-1v1-multiplayer"
                user={user}
                token={token}
                currency={currency}
                exchangeRate={exchangeRate}
                usdRates={usdRates}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'sinuca'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'sinuca'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onConsumedRoomAction={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'battle_command' && (
              <BattleCommandGame
                key="battle-command-1v1-multiplayer"
                user={user}
                token={token}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'battle_command'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'battle_command'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onAutoActionConsumed={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'downhill' && (
              <DownhillGame
                token={token}
                user={user}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'downhill'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'downhill'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onAutoActionConsumed={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onBanned={handleAccountBanned}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'domino' && (
              <DominoGame
                token={token}
                user={user}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'domino'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'domino'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onAutoActionConsumed={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onBanned={handleAccountBanned}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}

            {playMode === 'truco' && (
              <TrucoGame
                token={token}
                user={user}
                autoJoinCode={
                  pendingRoomAction?.gameType === 'truco'
                    ? (pendingRoomAction.joinCode ?? null)
                    : null
                }
                autoCreateStakeCents={
                  pendingRoomAction?.gameType === 'truco'
                    ? (pendingRoomAction.createStakeCents ?? null)
                    : null
                }
                onAutoActionConsumed={() => setPendingRoomAction(null)}
                onBack={() => {
                  setPendingRoomAction(null);
                  setPlayMode('hub');
                }}
                onRequireLogin={requireLogin}
                onRequireRules={() => openRules(true)}
                onBanned={handleAccountBanned}
                onOpenWallet={() => openWallet('deposit')}
                onBalanceChanged={(newBalanceCents) =>
                  setUser((prev) =>
                    prev
                      ? {
                          ...prev,
                          balanceCents: newBalanceCents,
                          saldoFichas: Math.round(newBalanceCents / 100),
                        }
                      : prev,
                  )
                }
                onRefreshUser={refreshUser}
              />
            )}
          </>
        )}

        {activeTab === 'convites' && (
          <MyInvitesView
            token={token}
            user={user}
            onRequireLogin={requireLogin}
            onOpenInviteModal={openInviteModal}
          />
        )}

        {activeTab === 'ranking' && <RankingView currentUserId={user?.id} />}

        {activeTab === 'chat' && (
          <ChatView
            token={token}
            user={user}
            onRequireLogin={requireLogin}
            onBanned={handleAccountBanned}
            onOpenLanguageSettings={() => setLangSettingsOpen(true)}
          />
        )}

        {activeTab === 'perfil' && (
          <PlayerProfileView
            token={token}
            user={user}
            onUserUpdated={(updated) => setUser(updated)}
            onRequireLogin={requireLogin}
            onOpenWallet={(initial) => openWallet(initial)}
            onRefreshUser={refreshUser}
            onLogout={handleLogout}
            onOpenLanguageSettings={() => setLangSettingsOpen(true)}
          />
        )}
      </main>

      {/* Bottom Navigation Menu (hidden during active 3D races) */}
      {!isRacingFullscreen && (
        <nav
          aria-label={t('nav.bottomMenuAria')}
          className="fixed right-0 bottom-0 left-0 z-40 h-14 border-t border-zinc-800 bg-[#08080A]/95"
        >
          <div className="mx-auto grid h-full max-w-2xl grid-cols-6">
            <button
              type="button"
              onClick={() => navigateTab('inicio')}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                activeTab === 'inicio' ? 'text-[#FACC15]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Home className="h-5 w-5" />
              <span>{t('nav.home')}</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTab('jogar')}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                activeTab === 'jogar' ? 'text-[#FACC15]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Play className="h-5 w-5" />
              <span>{t('nav.play')}</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTab('convites')}
              className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                !isAdminRoute && activeTab === 'convites'
                  ? 'text-[#FACC15]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <div className="relative">
                <Gift className="h-5 w-5" />
                {pendingIncomingInvitesCount > 0 && (
                  <span className="absolute -top-1 -right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-extrabold text-white">
                    {pendingIncomingInvitesCount}
                  </span>
                )}
              </div>
              <span>{t('nav.invitesShort')}</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTab('ranking')}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                !isAdminRoute && activeTab === 'ranking'
                  ? 'text-[#FACC15]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Trophy className="h-5 w-5" />
              <span>{t('nav.ranking')}</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTab('chat')}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                !isAdminRoute && activeTab === 'chat'
                  ? 'text-[#FACC15]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <MessageSquare className="h-5 w-5" />
              <span>{t('nav.chat')}</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTab('perfil')}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                !isAdminRoute && activeTab === 'perfil'
                  ? 'text-[#FACC15]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <UserIcon className="h-5 w-5" />
              <span>{t('nav.profile')}</span>
            </button>
          </div>
        </nav>
      )}

      {/* Global Floating WhatsApp Support Button (hidden during active 3D races) */}
      {!isRacingFullscreen && <FloatingWhatsAppButton />}

      {/* 16-Language & Auto-Translate Settings Modal */}
      <LanguageSettingsModal
        open={langSettingsOpen}
        token={token}
        onClose={() => setLangSettingsOpen(false)}
      />
    </div>
  );
};

function AppContent() {
  const { syncFromUser, formatMoney } = useCurrency();
  const { syncLanguageFromUser, t } = useI18n();

  const [activeTab, setActiveTab] = useState<TabId>(getInitialTabFromPath);
  const [playMode, setPlayMode] = useState<PlayMode>('hub');
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(isPathAdmin);

  const [initialStored] = useState<StoredPlayerSession | null>(() => loadStoredPlayerSession());
  const [token, setToken] = useState<string | null>(() => initialStored?.token ?? null);
  const [sbSession, setSbSession] = useState<SupabaseAuthSession | null>(
    () => initialStored?.session ?? null,
  );
  const [user, setUser] = useState<User | null>(() => initialStored?.user ?? null);
  const [authChecking, setAuthChecking] = useState<boolean>(
    () => Boolean(initialStored?.token) || isSupabaseConfigured,
  );
  const [authValidated, setAuthValidated] = useState<boolean>(false);

  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(getInitialInviteCode);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(() => Boolean(getInitialInviteCode()));
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>(() =>
    getInitialInviteCode() ? 'register' : 'login',
  );
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const walletOpenRef = useRef(false);
  useEffect(() => {
    walletOpenRef.current = walletOpen;
  }, [walletOpen]);
  const userBalanceCentsRef = useRef(0);
  useEffect(() => {
    userBalanceCentsRef.current = user?.balanceCents ?? 0;
  }, [user?.balanceCents]);
  const liveSupabase = useSupabaseClient();
  const [walletTab, setWalletTab] = useState<'deposit' | 'withdraw' | 'history'>('deposit');
  const [pixSuccessToast, setPixSuccessToast] = useState<{
    message: string;
    amountCents?: number;
  } | null>(null);
  const [balancePulse, setBalancePulse] = useState(false);
  const approvedToastKeysRef = useRef<Set<string>>(new Set());
  const lastApprovalToastAtRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [rulesMustAccept, setRulesMustAccept] = useState(false);
  const [pendingModeAfterRules, setPendingModeAfterRules] = useState<Exclude<
    PlayMode,
    'hub'
  > | null>(null);
  const [banNotice, setBanNotice] = useState<{
    message: string;
    ban?: UserBanInfo | null;
  } | null>(null);
  const [pendingRoomAction, setPendingRoomAction] = useState<{
    gameType: OnlineGameType;
    joinCode?: string;
    createStakeCents?: number;
  } | null>(null);

  const handleAccountBanned = useCallback(
    (message?: string, ban?: UserBanInfo | null) => {
      clearStoredPlayerSession();
      setToken(null);
      setSbSession(null);
      setUser(null);
      setAuthValidated(false);
      setAuthChecking(false);
      setWalletOpen(false);
      setInviteModalOpen(false);
      setRulesModalOpen(false);
      setPendingModeAfterRules(null);
      setPendingRoomAction(null);
      setIsAdminRoute(false);
      setActiveTab('inicio');
      setPlayMode('hub');
      setBanNotice({
        message: message || 'Conta suspensa por violação das regras',
        ban: ban ?? null,
      });
    },
    [],
  );

  const isAuthenticated = Boolean(token && user && authValidated);

  useEffect(() => {
    const onPopState = () => {
      const adminNow = isPathAdmin();
      setIsAdminRoute(adminNow);
      if (SITE_MAINTENANCE_MODE && !adminNow) {
        return;
      }
      if (!adminNow && !isAuthenticated && !authChecking) {
        const keepSearch =
          window.location.search.includes('convite=') || window.location.search.includes('play=');
        const search = keepSearch ? window.location.search : '';
        if (window.location.pathname !== '/login') {
          window.history.replaceState({}, '', `/login${search}`);
        }
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isAuthenticated, authChecking]);

  // Redirect any unauthenticated direct route access (/jogar, /perfil, /lobby, etc.) to /login
  useEffect(() => {
    if (typeof window === 'undefined' || isAdminRoute || authChecking) return;
    if (SITE_MAINTENANCE_MODE) return;
    if (!isAuthenticated) {
      const keepSearch =
        window.location.search.includes('convite=') || window.location.search.includes('play=');
      const search = keepSearch ? window.location.search : '';
      if (window.location.pathname !== '/login') {
        window.history.replaceState({}, '', `/login${search}`);
      }
    } else {
      const params = new URLSearchParams(window.location.search);
      const rawPlay = (params.get('play') || '').trim().toLowerCase();
      const rawRoom = (params.get('room') || '').trim();
      const VALID_PLAY_MODES: ReadonlySet<string> = new Set([
        'dama',
        'damas_turcas',
        'ludo',
        'sinuca',
        'battle_command',
        'velha',
        'xadrez',
        'corrida',
        'f1',
        'downhill',
        'domino',
        'truco',
        'ww2_fps',
      ]);
      const VALID_ONLINE_WS_GAMES: ReadonlySet<string> = new Set([
        'dama',
        'ludo',
        'sinuca',
        'battle_command',
        'velha',
        'xadrez',
        'corrida',
        'downhill',
        'domino',
        'truco',
      ]);

      if (rawPlay && VALID_PLAY_MODES.has(rawPlay)) {
        const targetMode = rawPlay as Exclude<PlayMode, 'hub'>;
        setActiveTab('jogar');
        setPlayMode(targetMode);
        if (
          VALID_ONLINE_WS_GAMES.has(rawPlay) &&
          rawRoom &&
          /^[A-Za-z0-9_-]{2,64}$/.test(rawRoom)
        ) {
          setPendingRoomAction({
            gameType: rawPlay as OnlineGameType,
            joinCode: rawRoom,
          });
        }
        window.history.replaceState({}, '', '/');
      } else if (window.location.pathname.replace(/\/+$/, '').toLowerCase() === '/login') {
        window.history.replaceState({}, '', '/');
      }
    }
  }, [isAdminRoute, authChecking, isAuthenticated]);

  // Keep Supabase Auth client session hydrated on page reload / token refresh so Edge Functions receive Authorization Bearer JWT
  useEffect(() => {
    if (!liveSupabase || !authValidated || !sbSession?.access_token || !sbSession?.refresh_token) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await liveSupabase.auth.getSession();
        if (cancelled) return;
        if (data.session?.access_token === sbSession.access_token) return;
        await liveSupabase.auth.setSession({
          access_token: sbSession.access_token,
          refresh_token: sbSession.refresh_token,
        });
      } catch {
        // ignore transient sync error; invoke still passes explicit Authorization header
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [liveSupabase, authValidated, sbSession?.access_token, sbSession?.refresh_token]);

  // Listen to Supabase Auth sign-out & token-refresh events so local state stays strictly synced
  useEffect(() => {
    if (!liveSupabase) return;
    const {
      data: { subscription },
    } = liveSupabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        clearStoredPlayerSession();
        setToken(null);
        setSbSession(null);
        setUser(null);
        setAuthValidated(false);
        setAuthChecking(false);
      } else if (event === 'TOKEN_REFRESHED' && session?.access_token && session?.refresh_token) {
        setToken(session.access_token);
        setSbSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_at: session.expires_at,
        });
      }
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [liveSupabase]);

  // Keep cached user snapshot in localStorage synchronized with live updates (balance, rules, etc.)
  useEffect(() => {
    if (token && user) {
      saveStoredPlayerSession({
        token,
        session: sbSession ?? undefined,
        user,
      });
    }
  }, [token, sbSession, user]);

  const refreshUser = useCallback(async () => {
    if (!isSupabaseConfigured || !liveSupabase) {
      setAuthValidated(false);
      setAuthChecking(false);
      return;
    }
    try {
      let {
        data: { session },
      } = await liveSupabase.auth.getSession();

      // If no hydrated client session yet but a refresh token exists, renew directly via Supabase Auth
      if (!session) {
        const stored = loadStoredPlayerSession();
        const refreshTok = sbSession?.refresh_token || stored?.session?.refresh_token;
        if (refreshTok) {
          const { data: refData } = await liveSupabase.auth.refreshSession({
            refresh_token: refreshTok,
          });
          session = refData.session ?? null;
        }
      }

      if (!session?.access_token) {
        clearStoredPlayerSession();
        setToken(null);
        setSbSession(null);
        setUser(null);
        setAuthValidated(false);
        setAuthChecking(false);
        return;
      }

      // Verify user token directly against Supabase Auth (never calls /api/auth/me or localhost)
      let { data: userData, error: userErr } = await liveSupabase.auth.getUser(
        session.access_token,
      );

      if ((userErr || !userData.user) && session.refresh_token) {
        const { data: refData } = await liveSupabase.auth.refreshSession({
          refresh_token: session.refresh_token,
        });
        if (refData.session?.access_token) {
          session = refData.session;
          const retry = await liveSupabase.auth.getUser(session.access_token);
          userData = retry.data;
          userErr = retry.error;
        }
      }

      if (userErr || !userData.user) {
        clearStoredPlayerSession();
        setToken(null);
        setSbSession(null);
        setUser(null);
        setAuthValidated(false);
        setAuthChecking(false);
        return;
      }

      const mappedUser = await fetchOrSyncSupabaseUserProfile(userData.user, {
        isRegister: false,
      });

      const nextSbSession: SupabaseAuthSession = {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_at: session.expires_at,
      };

      setToken(session.access_token);
      setSbSession(nextSbSession);
      setUser(mappedUser);
      setAuthValidated(true);
      setAuthChecking(false);
      saveStoredPlayerSession({
        token: session.access_token,
        session: nextSbSession,
        user: mappedUser,
      });
      syncFromUser(mappedUser);
      syncLanguageFromUser(mappedUser);
    } catch {
      setAuthChecking((checking) => {
        if (checking) {
          setAuthValidated(false);
        }
        return false;
      });
    }
  }, [liveSupabase, sbSession?.refresh_token, syncFromUser, syncLanguageFromUser]);

  // Validate / restore active Supabase Auth session on boot and whenever token changes
  useEffect(() => {
    if (SITE_MAINTENANCE_MODE && !isAdminRoute) {
      setAuthChecking(false);
      return;
    }
    void refreshUser();
  }, [token, refreshUser, isAdminRoute]);

  function handleAuthSuccess(newToken: string, loggedUser: User, newSession?: SupabaseAuthSession) {
    setBanNotice(null);
    setToken(newToken);
    setSbSession(newSession ?? null);
    setUser(loggedUser);
    setAuthValidated(true);
    setAuthChecking(false);
    setAuthModalOpen(false);
    saveStoredPlayerSession({
      token: newToken,
      session: newSession,
      user: loggedUser,
    });
    if (liveSupabase && newSession?.access_token && newSession?.refresh_token) {
      void liveSupabase.auth
        .setSession({
          access_token: newSession.access_token,
          refresh_token: newSession.refresh_token,
        })
        .catch(() => {});
    }
    syncFromUser(loggedUser);
    syncLanguageFromUser(loggedUser);
    setPendingInviteCode(null);
    if (typeof window !== 'undefined') {
      if (
        window.location.pathname.replace(/\/+$/, '').toLowerCase() === '/login' ||
        window.location.search.includes('convite=')
      ) {
        window.history.replaceState({}, '', '/');
      }
    }
    if (!loggedUser.rulesAcceptedAt) {
      setRulesMustAccept(true);
      setRulesModalOpen(true);
    }
  }

  function exitAdminRouteToHome() {
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
    setIsAdminRoute(false);
    setActiveTab('inicio');
    setPlayMode('hub');
  }

  // Keep user's displayed balance synced with live Firestore updates without overwriting Supabase ADM edits
  useEffect(() => {
    if (SITE_MAINTENANCE_MODE && !isAdminRoute) return;
    if (!token || !user?.id) return;
    let lastSeenFirestoreCents: number | null = null;
    const unsub = subscribeUserFirestoreBalance((firestoreBalanceCents) => {
      const isInitialSnapshot = lastSeenFirestoreCents === null;
      const changedInFirestore =
        lastSeenFirestoreCents !== null && lastSeenFirestoreCents !== firestoreBalanceCents;
      lastSeenFirestoreCents = firestoreBalanceCents;

      setUser((prev) => {
        if (!prev) return prev;
        // On initial snapshot, only restore if Supabase/server balance is 0 and Firestore has saved balance.
        // Never overwrite a newer Supabase ADM-edited Saldo with an older Firestore initial snapshot.
        if (isInitialSnapshot && prev.balanceCents > 0) return prev;
        if (!isInitialSnapshot && !changedInFirestore) return prev;
        if (firestoreBalanceCents <= 0 && prev.balanceCents > 0) return prev;
        if (prev.balanceCents === firestoreBalanceCents) return prev;
        return {
          ...prev,
          balanceCents: firestoreBalanceCents,
          withdrawBalanceCents: firestoreBalanceCents,
          saldoFichas: Math.round(firestoreBalanceCents / 100),
          saldoDolar: Number((firestoreBalanceCents / 100).toFixed(2)),
        };
      });
    });
    return () => unsub();
  }, [token, user?.id]);

  const triggerBalancePulse = useCallback(() => {
    setBalancePulse(true);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => {
      setBalancePulse(false);
    }, 2600);
  }, []);

  const triggerPaymentApprovedFeedback = useCallback(
    (opts?: { dedupeKey?: string; amountCents?: number; message?: string }) => {
      const key = opts?.dedupeKey?.trim();
      const now = Date.now();
      if (key && approvedToastKeysRef.current.has(key)) {
        return;
      }
      if (!key && now - lastApprovalToastAtRef.current < 2500) {
        return;
      }
      if (key) {
        approvedToastKeysRef.current.add(key);
      }
      lastApprovalToastAtRef.current = now;

      playPaymentApprovedSound();
      triggerBalancePulse();
      setWalletOpen(false);
      setPixSuccessToast({
        message: opts?.message || 'Pagamento Aprovado! Saldo carregado.',
        amountCents:
          typeof opts?.amountCents === 'number' && opts.amountCents > 0
            ? opts.amountCents
            : undefined,
      });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => {
        setPixSuccessToast(null);
      }, 6000);
    },
    [triggerBalancePulse],
  );

  // Global Supabase Realtime listener:
  // 1) Escuta UPDATE em `profiles` filtrado pelo `email` do jogador logado -> atualiza saldo_fichas na hora
  //    e fecha o modal de Pix com aviso de pagamento aprovado quando saldo subir via webhook.
  // 2) Escuta `pagamentos` como redundância instantânea.
  useEffect(() => {
    if (SITE_MAINTENANCE_MODE && !isAdminRoute) return;
    if (!token || !user?.id || !liveSupabase) return;
    const myUserId = user.id;
    const myEmailLower = (user.email || '').trim().toLowerCase();

    const channel = liveSupabase.channel(`realtime-wallet-${myUserId}`);

    if (myUserId) {
      const parseProfileCents = (row: Record<string, unknown>): number | null => {
        for (const candidate of [row.saldo_fichas, row.balance, row.saldo, row.saldo_brl]) {
          if (candidate === null || candidate === undefined || candidate === '') continue;
          const num =
            typeof candidate === 'number'
              ? candidate
              : typeof candidate === 'string'
                ? Number(candidate.replace(',', '.'))
                : NaN;
          if (Number.isFinite(num) && num >= 0) {
            return Math.round(num * 100);
          }
        }
        return null;
      };

      const applySyncedBalance = (nextCents: number) => {
        const prevCents = userBalanceCentsRef.current;
        const deltaCents = nextCents - prevCents;
        userBalanceCentsRef.current = nextCents;
        setUser((prev) => {
          if (!prev || prev.balanceCents === nextCents) return prev;
          return {
            ...prev,
            balanceCents: nextCents,
            withdrawBalanceCents: nextCents,
            saldoFichas: Math.round(nextCents / 100),
            saldoDolar: Number((nextCents / 100).toFixed(2)),
          };
        });

        if (deltaCents > 0) {
          triggerBalancePulse();
          if (walletOpenRef.current) {
            triggerPaymentApprovedFeedback({
              dedupeKey: `profile_saldo_${nextCents}_${Math.floor(Date.now() / 4000)}`,
              amountCents: deltaCents,
              message: 'Pagamento Aprovado! Saldo carregado.',
            });
          }
        }
      };

      channel.on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${myUserId}` },
        (payload) => {
          const row = (payload.new || {}) as Record<string, unknown>;
          const nextCents = parseProfileCents(row);
          if (nextCents !== null) {
            applySyncedBalance(nextCents);
          }
        },
      );

      // If the player returns from PayPal checkout (return_url = window.location.origin),
      // immediately reload their authoritative profile balance directly from Supabase by user.id.
      const params = new URLSearchParams(window.location.search);
      if (params.has('token') || params.has('PayerID')) {
        void liveSupabase
          .from('profiles')
          .select('*')
          .eq('id', myUserId)
          .maybeSingle()
          .then(({ data: profileRow }) => {
            if (!profileRow) return;
            const nextCents = parseProfileCents(profileRow as Record<string, unknown>);
            if (nextCents !== null) {
              applySyncedBalance(nextCents);
            }
          });
      }
    }

    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'pagamentos' },
      (payload) => {
        const row = (payload.new || {}) as Record<string, unknown>;
        const rowStatus = String(row.status ?? '').trim().toLowerCase();
        if (
          rowStatus !== 'approved' &&
          rowStatus !== 'paid' &&
          rowStatus !== 'completed' &&
          rowStatus !== 'pago'
        ) {
          return;
        }
        const rowUserId = String(row.user_id ?? '').trim();
        const rowEmail = String(row.email ?? '').trim().toLowerCase();
        const belongsToMe =
          (rowUserId && rowUserId === myUserId) || (rowEmail && myEmailLower && rowEmail === myEmailLower);
        if (!belongsToMe) return;

        const rowKey = String(row.payment_id ?? row.external_reference ?? row.id ?? '').trim();
        const rawVal = Number(row.valor ?? 0);
        const amountCents = Number.isFinite(rawVal) && rawVal > 0 ? Math.round(rawVal * 100) : undefined;

        void refreshUser();
        triggerPaymentApprovedFeedback({
          dedupeKey: rowKey ? `pay_${rowKey}` : undefined,
          amountCents,
          message: 'Pagamento Aprovado! Saldo carregado.',
        });
      },
    );

    channel.subscribe();

    return () => {
      void liveSupabase.removeChannel(channel);
    };
  }, [token, user?.id, user?.email, liveSupabase, refreshUser, triggerPaymentApprovedFeedback, triggerBalancePulse]);

  function handleLogout() {
    // Encerra apenas a sessão atual — nunca apaga saldo nem histórico salvo no Firestore/banco
    clearStoredPlayerSession();
    void signOutFirebase();
    if (liveSupabase) {
      void liveSupabase.auth.signOut().catch(() => {});
    }
    setToken(null);
    setSbSession(null);
    setUser(null);
    setAuthValidated(false);
    setAuthChecking(false);
    setWalletOpen(false);
    setInviteModalOpen(false);
    setRulesModalOpen(false);
    setPendingModeAfterRules(null);
    setPendingRoomAction(null);
    if (isAdminRoute) {
      exitAdminRouteToHome();
    } else {
      setActiveTab('inicio');
      setPlayMode('hub');
    }
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.history.replaceState({}, '', '/login');
    }
    // Volta imediatamente para a tela exclusiva de Login
    setAuthInitialMode('login');
    setAuthModalOpen(true);
  }

  const openGameMode = useCallback(
    (mode: Exclude<PlayMode, 'hub'>) => {
      if (!isAuthenticated || !user) {
        setAuthInitialMode(pendingInviteCode ? 'register' : 'login');
        setAuthModalOpen(true);
        return;
      }
      if (!user.rulesAcceptedAt) {
        setPendingModeAfterRules(mode);
        setRulesMustAccept(true);
        setRulesModalOpen(true);
        return;
      }
      if (isAdminRoute && typeof window !== 'undefined') {
        window.history.pushState({}, '', '/');
        setIsAdminRoute(false);
      }
      setActiveTab('jogar');
      setPlayMode(mode);
    },
    [isAuthenticated, user, isAdminRoute, pendingInviteCode],
  );

  const handleEnterInvitedRoom = useCallback(
    (gameType: OnlineGameType, invite: RoomInviteItem) => {
      if (!isAuthenticated) {
        setAuthInitialMode('login');
        setAuthModalOpen(true);
        return;
      }
      const sharedJoinCode = (invite.roomCode || invite.roomId || invite.id || '')
        .trim()
        .toUpperCase();
      if (sharedJoinCode) {
        setPendingRoomAction({ gameType, joinCode: sharedJoinCode });
      }
      openGameMode(gameType);
    },
    [isAuthenticated, openGameMode],
  );

  function openWallet(initial: 'deposit' | 'withdraw' | 'history') {
    if (!isAuthenticated) {
      setAuthInitialMode(pendingInviteCode ? 'register' : 'login');
      setAuthModalOpen(true);
      return;
    }
    setWalletTab(initial);
    setWalletOpen(true);
  }

  const requireLogin = useCallback(() => {
    setAuthInitialMode(pendingInviteCode ? 'register' : 'login');
    setAuthModalOpen(true);
  }, [pendingInviteCode]);

  function navigateTab(tab: TabId) {
    if (!isAuthenticated) {
      setAuthInitialMode(pendingInviteCode ? 'register' : 'login');
      setAuthModalOpen(true);
      return;
    }
    if (isAdminRoute && typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
      setIsAdminRoute(false);
    }
    setActiveTab(tab);
    if (tab !== 'jogar') {
      setPlayMode('hub');
    }
  }

  // Hidden /adm & /admin route — isolated from player site (has its own ADM Login Gate)
  if (isAdminRoute) {
    return <AdminPanelView playerUser={user} onBackHome={exitAdminRouteToHome} />;
  }

  // Global maintenance/lockdown gate: blocks home, login, registration, deposits, and all game routes
  if (SITE_MAINTENANCE_MODE) {
    return <MaintenanceScreen />;
  }

  // Enquanto valida a sessão armazenada, nunca exibe Lobby, Jogos, Carteira nem Menus internos
  if (authChecking) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[#050507] px-4 text-white">
        <img
          src={CREST_IMG}
          alt="REIS DA DAMA"
          className="h-14 w-14 rounded-2xl border border-[#FACC15]/40 object-cover shadow-lg"
        />
        <div className="mt-4 font-display text-xl font-bold tracking-wider text-[#FACC15] uppercase">
          REIS DA DAMA
        </div>
        <p className="mt-1.5 text-xs text-zinc-400">{t('header.validatingSession')}</p>
      </div>
    );
  }

  // Visitante deslogado (!session ou !user validado): exibe EXCLUSIVAMENTE a tela de Login / Cadastro
  if (!isAuthenticated) {
    return (
      <AuthModal
        open={true}
        fullScreen={true}
        initialMode={pendingInviteCode ? 'register' : authInitialMode}
        inviteCode={pendingInviteCode}
        banNotice={banNotice}
        onDismissBanNotice={() => setBanNotice(null)}
        onClose={() => {}}
        onSuccess={handleAuthSuccess}
      />
    );
  }

  return (
    <SocialProvider
      token={token}
      user={user}
      onRequireLogin={requireLogin}
      onBanned={handleAccountBanned}
      onEnterInvitedRoom={handleEnterInvitedRoom}
      onBalanceCredited={(newBalanceCents, newWithdrawBalanceCents, meta) => {
        setUser((prev) => {
          if (!prev) return prev;
          if (newBalanceCents > prev.balanceCents) {
            triggerBalancePulse();
          }
          return {
            ...prev,
            balanceCents: newBalanceCents,
            saldoFichas: Math.round(newBalanceCents / 100),
            ...(typeof newWithdrawBalanceCents === 'number'
              ? {
                  withdrawBalanceCents: newWithdrawBalanceCents,
                  saldoDolar: Number((newWithdrawBalanceCents / 100).toFixed(2)),
                }
              : {}),
          };
        });
        if (meta?.isDepositApproved) {
          triggerPaymentApprovedFeedback({
            dedupeKey: meta.transactionId ? `pay_${meta.transactionId}` : undefined,
            amountCents: meta.amountCents,
            message: t('header.paymentApproved'),
          });
        }
      }}
      onPointsUpdated={({ points, wins, draws, losses, matchesPlayed }) =>
        setUser((prev) =>
          prev
            ? {
                ...prev,
                points,
                ...(typeof wins === 'number' ? { wins } : {}),
                ...(typeof draws === 'number' ? { draws } : {}),
                ...(typeof losses === 'number' ? { losses } : {}),
                ...(typeof matchesPlayed === 'number' ? { matchesPlayed } : {}),
              }
            : prev,
        )
      }
    >
      <AppShell
        token={token}
        user={user}
        activeTab={activeTab}
        playMode={playMode}
        isAdminRoute={isAdminRoute}
        banNotice={banNotice}
        pendingRoomAction={pendingRoomAction}
        setPlayMode={setPlayMode}
        setPendingRoomAction={setPendingRoomAction}
        setBanNotice={setBanNotice}
        setUser={setUser}
        navigateTab={navigateTab}
        openGameMode={openGameMode}
        openWallet={openWallet}
        requireLogin={requireLogin}
        openRules={(mustAccept) => {
          setRulesMustAccept(mustAccept);
          setRulesModalOpen(true);
        }}
        openInviteModal={() => setInviteModalOpen(true)}
        handleLogout={handleLogout}
        handleAccountBanned={handleAccountBanned}
        refreshUser={refreshUser}
        balancePulse={balancePulse}
      />

      {/* Modals */}
      <AuthModal
        open={authModalOpen}
        initialMode={authInitialMode}
        inviteCode={pendingInviteCode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      <InviteModal
        open={inviteModalOpen}
        token={token}
        user={user}
        onClose={() => setInviteModalOpen(false)}
        onRequireLogin={requireLogin}
      />

      <WalletPixModal
        open={walletOpen}
        initialTab={walletTab}
        token={token}
        refreshToken={sbSession?.refresh_token ?? null}
        user={user}
        onClose={() => setWalletOpen(false)}
        onRequireLogin={requireLogin}
        onUserUpdated={(updated) => {
          setUser(updated);
          syncFromUser(updated);
        }}
        onPixCredited={(message, updated) => {
          const prevCents = user?.balanceCents ?? 0;
          const deltaCents =
            updated.balanceCents > prevCents ? updated.balanceCents - prevCents : undefined;
          setUser(updated);
          syncFromUser(updated);
          void refreshUser();
          triggerPaymentApprovedFeedback({
            amountCents: deltaCents,
            message: message || t('header.paymentApproved'),
          });
        }}
      />

      {pixSuccessToast && (
        <div
          role="status"
          className="fixed top-16 right-4 left-4 z-[60] mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-emerald-400/70 bg-emerald-950/95 px-4 py-3 text-sm font-extrabold text-emerald-100 shadow-[0_12px_36px_rgba(16,185,129,0.4)] sm:left-auto"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-black shadow">
              <Check className="h-4 w-4" />
            </span>
            <div>
              <div>{pixSuccessToast.message}</div>
              {typeof pixSuccessToast.amountCents === 'number' && pixSuccessToast.amountCents > 0 && (
                <div className="font-mono-num mt-0.5 text-xs font-bold text-emerald-300">
                  {t('header.creditedToWallet', { amount: formatMoney(pixSuccessToast.amountCents) })}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPixSuccessToast(null)}
            aria-label={t('header.closeNotice')}
            className="rounded p-1 text-emerald-300/80 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <RulesModal
        open={rulesModalOpen}
        token={token}
        user={user}
        mustAccept={rulesMustAccept}
        onClose={() => {
          setRulesModalOpen(false);
          setPendingModeAfterRules(null);
        }}
        onAccepted={(updated) => {
          setUser(updated);
          setRulesModalOpen(false);
          setRulesMustAccept(false);
          if (pendingModeAfterRules) {
            const target = pendingModeAfterRules;
            setPendingModeAfterRules(null);
            setActiveTab('jogar');
            setPlayMode(target);
          }
        }}
      />
    </SocialProvider>
  );
}

export default function App() {
  return (
    <CurrencyProvider>
      <I18nProvider>
        <AppContent />
      </I18nProvider>
    </CurrencyProvider>
  );
}
