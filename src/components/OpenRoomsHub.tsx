import React, { useEffect, useMemo, useState } from 'react';
import { Globe, Lock, PlusCircle, RefreshCw, Users } from 'lucide-react';
import { useCurrency } from '../lib/currency';
import {
  computeGlobalPayoutBreakdownCents,
  formatDualGlobalCents,
  getGlobalMinStakeCents,
  getGlobalStakePresets,
} from '../lib/globalBetting';
import { formatGameNameByLang, useI18n } from '../lib/i18n';
import { fetchOpenLudoMatches, subscribeToOpenLudoMatches } from '../lib/ludoSupabase';
import { fetchOpenSinucaMatches, subscribeToOpenSinucaMatches } from '../lib/sinucaSupabase';
import {
  fetchOpenBattleCommandMatches,
  subscribeToOpenBattleCommandMatches,
} from '../lib/battleCommandSupabase';
import { entrarNaPartida } from '../lib/matchEntry';
import {
  type OnlineGameType,
  type PlayMode,
  type RoomSummary,
  type User,
} from '../types';
import { OnlinePlayersBar } from './OnlinePlayersBar';
import { PlayerAvatar, PlayerBadge } from './PlayerBadge';

const UNDERGROUND_DRIFT_COVER =
  '/assets/aistudio/ferrari_sf90-stradale_2024_10_29062023_75046_1280_960_3030fe3c.jpg';
const F1_GP_COVER = '/src/assets/images/mode_f1_gp_1796468219175.jpg';
const DAMAS_TURCAS_COVER = '/src/assets/images/card_damas_turcas_1796615654781.jpg';
const LUDO_COVER = '/src/assets/images/card_ludo_gold_1797033203875.jpg';
const SINUCA_COVER = '/assets/card_sinuca_gold.svg';
const BATTLE_COMMAND_COVER = '/src/assets/images/battle_command_cover_1797386131255.jpg';

interface OpenRoomsHubProps {
  user: User | null;
  token: string | null;
  onCreateRoom: (gameType: OnlineGameType, stakeCents: number) => void;
  onJoinRoom: (room: RoomSummary) => void;
  onOpenGameMode?: (mode: Exclude<PlayMode, 'hub'>) => void;
  onRequireLogin: () => void;
  onRequireRules: () => void;
  onOpenWallet: () => void;
}

export const OpenRoomsHub: React.FC<OpenRoomsHubProps> = ({
  user,
  token,
  onCreateRoom,
  onJoinRoom,
  onOpenGameMode,
  onRequireLogin,
  onRequireRules,
  onOpenWallet,
}) => {
  const { currency, exchangeRate, usdRates, formatMoney } = useCurrency();
  const { lang, t } = useI18n();
  const stakePresets = useMemo(
    () => getGlobalStakePresets(currency, exchangeRate, usdRates),
    [currency, exchangeRate, usdRates],
  );
  const minStakeInfo = useMemo(
    () => getGlobalMinStakeCents(currency, exchangeRate, usdRates),
    [currency, exchangeRate, usdRates],
  );
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [ludoRooms, setLudoRooms] = useState<RoomSummary[]>([]);
  const [sinucaRooms, setSinucaRooms] = useState<RoomSummary[]>([]);
  const [battleCommandRooms, setBattleCommandRooms] = useState<RoomSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [selectedGame, setSelectedGame] = useState<OnlineGameType>('dama');
  const [selectedStakeCents, setSelectedStakeCents] = useState<number>(
    minStakeInfo.canonicalBrlMinCents,
  );
  const [gameFilter, setGameFilter] = useState<'all' | OnlineGameType>('all');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  useEffect(() => {
    const matchesPreset = stakePresets.some(
      (p) => Math.abs(p.canonicalBrlCents - selectedStakeCents) <= 2,
    );
    if (selectedStakeCents < minStakeInfo.canonicalBrlMinCents - 2 || !matchesPreset) {
      setSelectedStakeCents(minStakeInfo.canonicalBrlMinCents);
    }
  }, [currency, exchangeRate, minStakeInfo.canonicalBrlMinCents, selectedStakeCents, stakePresets]);

  const loadLudoRooms = async () => {
    try {
      const { matches } = await fetchOpenLudoMatches();
      setLudoRooms(
        matches.map((m) => ({
          id: m.id,
          code: m.board_state.meta.roomCode,
          gameType: 'ludo',
          hostUserId: m.player1_id,
          hostName: m.board_state.meta.player1Name,
          hostAvatarUrl: m.board_state.meta.player1AvatarUrl || null,
          stakeCents: m.board_state.meta.stakeBrlCents,
          maxPlayers: 2,
          currentPlayers: 1,
          createdAt: m.created_at,
        })),
      );
    } catch {
      // ignore transient error
    }
  };

  const loadSinucaRooms = async () => {
    try {
      const { matches } = await fetchOpenSinucaMatches();
      setSinucaRooms(
        matches.map((m) => ({
          id: m.id,
          code: m.board_state.meta.roomCode,
          gameType: 'sinuca',
          hostUserId: m.player1_id,
          hostName: m.board_state.meta.player1Name,
          hostAvatarUrl: m.board_state.meta.player1AvatarUrl || null,
          stakeCents: m.board_state.meta.stakeBrlCents,
          maxPlayers: 2,
          currentPlayers: 1,
          createdAt: m.created_at,
        })),
      );
    } catch {
      // ignore transient error
    }
  };

  const loadBattleCommandRooms = async () => {
    try {
      const { matches } = await fetchOpenBattleCommandMatches(false);
      setBattleCommandRooms(
        matches.map((m) => ({
          id: m.id,
          code: m.board_state.meta.roomCode,
          gameType: 'battle_command',
          hostUserId: m.player1_id,
          hostName: m.board_state.meta.player1Name,
          hostAvatarUrl: m.board_state.meta.player1AvatarUrl || null,
          stakeCents: m.board_state.meta.stakeBrlCents,
          maxPlayers: 2,
          currentPlayers: 1,
          createdAt: m.created_at,
        })),
      );
    } catch {
      // ignore transient error
    }
  };

  const loadRoomsHttp = async () => {
    try {
      const [res] = await Promise.all([
        fetch('/api/rooms/open', { cache: 'no-store' }),
        loadLudoRooms(),
        loadSinucaRooms(),
        loadBattleCommandRooms(),
      ]);
      if (res.ok) {
        const data = (await res.json()) as { rooms?: RoomSummary[] };
        if (Array.isArray(data.rooms)) {
          setRooms(data.rooms);
        }
      }
    } catch {
      // ignore transient network error
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRoomsHttp();
    const unsubLudo = subscribeToOpenLudoMatches(() => {
      void loadLudoRooms();
    });
    const unsubSinuca = subscribeToOpenSinucaMatches(() => {
      void loadSinucaRooms();
    });
    const unsubBattleCommand = subscribeToOpenBattleCommandMatches(() => {
      void loadBattleCommandRooms();
    });
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    ws.onopen = () => {
      setWsConnected(true);
      ws.send(JSON.stringify({ type: 'room:list' }));
    };
    ws.onclose = () => setWsConnected(false);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as { type?: string; rooms?: RoomSummary[] };
        if (msg.type === 'room:list' && Array.isArray(msg.rooms)) {
          setRooms(msg.rooms);
          setLoading(false);
        }
      } catch {
        // ignore invalid json
      }
    };
    return () => {
      unsubLudo();
      unsubSinuca();
      unsubBattleCommand();
      ws.close();
    };
  }, []);

  const combinedRooms = useMemo(
    () => [...battleCommandRooms, ...sinucaRooms, ...ludoRooms, ...rooms],
    [battleCommandRooms, sinucaRooms, ludoRooms, rooms],
  );
  const filteredRooms = combinedRooms.filter((r) =>
    gameFilter === 'all' ? true : r.gameType === gameFilter,
  );

  async function handleClickCreate() {
    setFeedbackError(null);
    const entry = await entrarNaPartida({
      gameId: selectedGame,
      gameLabel: formatGameNameByLang(selectedGame, lang),
      action: 'create',
      user,
      token,
      currency,
      exchangeRate,
      usdRates,
      stakeBrlCents: selectedStakeCents,
      debitViaSupabase: false,
      requireRules: true,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
    });
    if (!entry.ok) {
      if (entry.error) setFeedbackError(entry.error);
      return;
    }
    onCreateRoom(selectedGame, entry.chargedBrlCents);
  }

  async function handleClickJoin(room: RoomSummary) {
    setFeedbackError(null);
    if (user && room.hostUserId && room.hostUserId === user.id) {
      setFeedbackError(t('rooms.yourRoom'));
      return;
    }
    const entry = await entrarNaPartida({
      gameId: room.gameType,
      gameLabel: formatGameNameByLang(room.gameType, lang),
      action: 'join',
      user,
      token,
      currency,
      exchangeRate,
      usdRates,
      stakeBrlCents: room.stakeCents,
      debitViaSupabase: false,
      requireRules: true,
      roomCode: room.code,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
    });
    if (!entry.ok) {
      if (entry.error) setFeedbackError(entry.error);
      return;
    }
    onJoinRoom(room);
  }

  const gameOptions: OnlineGameType[] = ['battle_command', 'sinuca', 'ludo', 'dama', 'velha', 'xadrez', 'corrida', 'downhill', 'domino', 'truco'];

  return (
    <section className="mx-auto max-w-6xl px-4 pt-8 pb-28 sm:px-6">
      {/* Online Players Bar on Jogar screen */}
      <OnlinePlayersBar compact />

      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-5">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-wide text-white uppercase sm:text-4xl">
            {t('games.chooseTitleLead')}{' '}
            <span className="text-[#FACC15]">{t('games.chooseTitleHighlight')}</span>
          </h1>
          <p className="mt-1 text-sm text-zinc-400">{t('games.chooseSubtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-300">
            <span
              className={`h-2 w-2 rounded-full ${wsConnected ? 'bg-emerald-400' : 'bg-zinc-600'}`}
            />
            <span>{wsConnected ? t('rooms.live') : t('rooms.connecting')}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadRoomsHttp()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-900"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#FACC15]" />
            <span>{t('rooms.refresh')}</span>
          </button>
        </div>
      </div>

      {feedbackError && (
        <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-200">
          {feedbackError}
        </div>
      )}

      {/* Open Rooms List */}
      <div className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Users className="h-4 w-4 text-[#FACC15]" />
            <span>{t('rooms.waitingTables', { count: filteredRooms.length })}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'battle_command', 'sinuca', 'ludo', 'dama', 'velha', 'xadrez', 'corrida', 'downhill', 'domino', 'truco'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setGameFilter(key)}
                className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors ${
                  gameFilter === key
                    ? 'bg-[#FACC15] text-black'
                    : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
                }`}
              >
                {key === 'all' ? t('rooms.allGames') : formatGameNameByLang(key, lang)}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="mt-4 space-y-2.5">
            {[1, 2].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl bg-zinc-900/70" />
            ))}
          </div>
        ) : filteredRooms.length === 0 ? (
          <div className="mt-4 rounded-xl border border-zinc-800 bg-[#0D0D0F] p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#FACC15]/10 text-[#FACC15]">
              <Users className="h-6 w-6" />
            </div>
            <p className="mt-3 text-base font-bold text-white">{t('rooms.emptyTitle')}</p>
            <p className="mt-1 text-xs text-zinc-400">{t('rooms.emptyDesc')}</p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredRooms.map((room) => {
              const isOwnRoom = Boolean(user && room.hostUserId && room.hostUserId === user.id);
              return (
                <div
                  key={room.id}
                  className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4 transition-colors hover:border-[#FACC15]/50"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="relative shrink-0">
                      <PlayerAvatar
                        name={room.hostName}
                        avatarUrl={room.hostAvatarUrl}
                        badge={room.hostBadge}
                        size="md"
                        seed={room.hostUserId || room.hostName}
                      />
                      <span
                        className="absolute right-0 bottom-0 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-[#0D0D0F]"
                        title="Online"
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-bold text-white">
                          {room.hostName}
                        </span>
                        <PlayerBadge tier={room.hostBadge} size="xs" />
                        <span className="rounded border border-[#FACC15]/40 bg-[#FACC15]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#FACC15] uppercase">
                          {formatGameNameByLang(room.gameType, lang)}
                        </span>
                        {room.gameType === 'domino' && (
                          <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-300 uppercase">
                            {room.dominoMode === '2v2'
                              ? '2x2'
                              : room.dominoMode === '4p_free'
                                ? '4P'
                                : '1x1'}{' '}
                            · {room.currentPlayers || 1}/{room.maxPlayers || 2}
                          </span>
                        )}
                        {room.gameType === 'truco' && (
                          <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-300 uppercase">
                            {room.trucoMode === '3v3'
                              ? '3x3'
                              : room.trucoMode === '2v2'
                                ? '2x2'
                                : '1x1'}{' '}
                            · {room.currentPlayers || 1}/{room.maxPlayers || 2}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                        {(() => {
                          const dual = formatDualGlobalCents(
                            room.stakeCents,
                            currency,
                            exchangeRate,
                            usdRates,
                          );
                          return (
                            <>
                              <strong className="font-mono-num text-emerald-400">
                                {dual.primary}
                              </strong>
                              <span className="font-mono-num text-[11px] text-zinc-500">
                                ({dual.secondary})
                              </span>
                            </>
                          );
                        })()}
                        <span className="text-zinc-700">·</span>
                        <span className="font-mono-num text-[11px] text-zinc-500">
                          #{room.code}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isOwnRoom}
                    onClick={() => handleClickJoin(room)}
                    className="min-h-[42px] shrink-0 rounded-lg bg-[#FACC15] px-5 py-2 text-xs font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] disabled:opacity-45"
                  >
                    {isOwnRoom ? t('rooms.yourRoom') : t('rooms.enter')}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create New Real-Money Room Panel */}
      <div className="mt-8 rounded-xl border border-zinc-800 bg-[#0D0D0F] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div>
            <h2 className="font-display text-2xl font-extrabold tracking-wide text-[#FACC15] uppercase">
              {t('rooms.createTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">{t('rooms.createDesc')}</p>
          </div>
          {user && (
            <div className="font-mono-num text-xs font-semibold text-zinc-300">
              {t('wallet.availableBalance')}:{' '}
              <span className="text-[#FACC15]">{formatMoney(user.balanceCents)}</span>
            </div>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <div className="text-xs font-bold text-zinc-300 uppercase">{t('rooms.stepGame')}</div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {gameOptions.map((g) => {
                const active = selectedGame === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGame(g)}
                    className={`min-h-[54px] rounded-lg border px-2 py-2 text-center transition-colors ${
                      active
                        ? 'border-[#FACC15] bg-[#FACC15] text-black'
                        : 'border-zinc-800 bg-zinc-950 text-white hover:border-zinc-700'
                    }`}
                  >
                    <div className="text-xs font-extrabold uppercase">
                      {formatGameNameByLang(g, lang)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-zinc-300 uppercase">{t('rooms.stepStake')}</div>
              <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300 uppercase">
                <Globe className="h-3 w-3" />
                <span>{t('rooms.globalBadge')}</span>
              </span>
            </div>
            <div
              className={`mt-2 grid grid-cols-3 gap-2 ${
                stakePresets.length === 5 ? 'sm:grid-cols-5' : 'sm:grid-cols-6'
              }`}
            >
              {stakePresets.map((opt) => {
                const active = Math.abs(selectedStakeCents - opt.canonicalBrlCents) <= 2;
                return (
                  <button
                    key={`${opt.currency}-${opt.nativeCents}`}
                    type="button"
                    onClick={() => setSelectedStakeCents(opt.canonicalBrlCents)}
                    className={`font-mono-num flex min-h-[50px] flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-xs font-extrabold transition-colors ${
                      active
                        ? 'border-[#FACC15] bg-[#FACC15] text-black'
                        : 'border-zinc-800 bg-zinc-950 text-white hover:border-zinc-700'
                    }`}
                  >
                    <span>{opt.primaryLabel}</span>
                    <span
                      className={`text-[10px] font-semibold ${
                        active ? 'text-black/75' : 'text-zinc-500'
                      }`}
                    >
                      {opt.secondaryLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            {(() => {
              const breakdown = computeGlobalPayoutBreakdownCents(selectedStakeCents, 2);
              const entryDual = formatDualGlobalCents(
                selectedStakeCents,
                currency,
                exchangeRate,
                usdRates,
              );
              const winDual = formatDualGlobalCents(
                breakdown.winnerPayoutCents,
                currency,
                exchangeRate,
                usdRates,
              );
              return (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-950 px-3 py-2 text-[11px] text-zinc-400">
                  <span>
                    {t('stake.potBreakdown', { entry: entryDual.combined })}
                  </span>
                  <span>
                    {t('rooms.prize1v1')}{' '}
                    <strong className="font-mono-num text-[#FACC15]">{winDual.primary}</strong>{' '}
                    <span className="text-zinc-500">({winDual.secondary})</span>
                  </span>
                </div>
              );
            })()}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              {!user ? (
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-5 py-2.5 text-sm font-extrabold text-black uppercase hover:bg-[#EAB308]"
                >
                  <Lock className="h-4 w-4" />
                  <span>{t('rooms.loginToCreate')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleClickCreate}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-5 py-2.5 text-sm font-extrabold text-black uppercase hover:bg-[#EAB308]"
                >
                  <PlusCircle className="h-4 w-4" />
                  <span>
                    {t('rooms.createBtn', {
                      game: formatGameNameByLang(selectedGame, lang),
                      stake: formatDualGlobalCents(
                        selectedStakeCents,
                        currency,
                        exchangeRate,
                        usdRates,
                      ).primary,
                    })}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Independent Racing Games Cards (Underground Drift intact + F1 Grand Prix separate below) */}
      {onOpenGameMode && (
        <div className="mt-8 space-y-5">
          {/* Card 1: Underground Drift (exact original cover intact) */}
          <div className="group overflow-hidden rounded-2xl border border-zinc-800 bg-[#0D0D0F] transition-colors hover:border-[#FACC15]/60">
            <div className="grid grid-cols-1 md:grid-cols-12">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950 md:col-span-5 md:aspect-auto md:min-h-[210px]">
                <img
                  src={UNDERGROUND_DRIFT_COVER}
                  alt={t('games.corrida.title')}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0F] via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#0D0D0F]/80" />
              </div>
              <div className="flex flex-col justify-between p-5 md:col-span-7">
                <div>
                  <div className="text-xs font-semibold text-[#FACC15]">
                    {t('games.corrida.badge', { minStake: formatMoney(200) })}
                  </div>
                  <h3 className="font-display mt-1 text-2xl font-extrabold text-white uppercase">
                    {t('games.corrida.title')}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-300">
                    {t('games.corrida.desc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenGameMode('corrida')}
                  className="mt-5 min-h-[44px] w-full rounded-lg bg-[#FACC15] px-5 py-2.5 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] sm:w-auto sm:self-start"
                >
                  {t('games.corrida.cta')}
                </button>
              </div>
            </div>
          </div>

          {/* Card 2: Independent Formula 1 Grand Prix right below */}
          <div className="group overflow-hidden rounded-2xl border border-red-500/40 bg-[#0D0D0F] transition-colors hover:border-red-500">
            <div className="grid grid-cols-1 md:grid-cols-12">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950 md:col-span-5 md:aspect-auto md:min-h-[210px]">
                <img
                  src={F1_GP_COVER}
                  alt="Fórmula 1 Grand Prix"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0F] via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#0D0D0F]/80" />
              </div>
              <div className="flex flex-col justify-between p-5 md:col-span-7">
                <div>
                  <div className="text-xs font-extrabold tracking-wider text-red-400 uppercase">
                    {t('games.f1.hubBadge')}
                  </div>
                  <h3 className="font-display mt-1 text-2xl font-extrabold text-white uppercase">
                    {t('games.f1.title')}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-300">
                    {t('games.f1.desc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenGameMode('f1')}
                  className="mt-5 min-h-[44px] w-full rounded-lg bg-red-600 px-5 py-2.5 text-sm font-extrabold text-white uppercase transition-colors hover:bg-red-500 sm:w-auto sm:self-start"
                >
                  {t('games.f1.cta')}
                </button>
              </div>
            </div>
          </div>

          {/* Card 3: Damas Turcas (Türk Daması) International Supabase Lobby */}
          <div className="group overflow-hidden rounded-2xl border border-amber-500/40 bg-[#0D0D0F] transition-colors hover:border-[#FACC15]">
            <div className="grid grid-cols-1 md:grid-cols-12">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950 md:col-span-5 md:aspect-auto md:min-h-[210px]">
                <img
                  src={DAMAS_TURCAS_COVER}
                  alt={t('games.damas_turcas.title')}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0F] via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#0D0D0F]/80" />
              </div>
              <div className="flex flex-col justify-between p-5 md:col-span-7">
                <div>
                  <div className="text-xs font-extrabold tracking-wider text-amber-400 uppercase">
                    {t('games.damas_turcas.hubBadge')}
                  </div>
                  <h3 className="font-display mt-1 text-2xl font-extrabold text-white uppercase">
                    {t('games.damas_turcas.title')}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-300">
                    {t('games.damas_turcas.desc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenGameMode('damas_turcas')}
                  className="mt-5 min-h-[44px] w-full rounded-lg bg-[#FACC15] px-5 py-2.5 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] sm:w-auto sm:self-start"
                >
                  {t('games.damas_turcas.cta')}
                </button>
              </div>
            </div>
          </div>

          {/* Card 4: Ludo 1x1 Multiplayer Supabase Realtime */}
          <div className="group overflow-hidden rounded-2xl border border-[#FACC15]/45 bg-[#0D0D0F] transition-colors hover:border-[#FACC15]">
            <div className="grid grid-cols-1 md:grid-cols-12">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950 md:col-span-5 md:aspect-auto md:min-h-[210px]">
                <img
                  src={LUDO_COVER}
                  alt={t('games.ludo.title')}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0F] via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#0D0D0F]/80" />
              </div>
              <div className="flex flex-col justify-between p-5 md:col-span-7">
                <div>
                  <div className="text-xs font-extrabold tracking-wider text-[#FACC15] uppercase">
                    {t('games.ludo.hubBadge')}
                  </div>
                  <h3 className="font-display mt-1 text-2xl font-extrabold text-white uppercase">
                    {t('games.ludo.title')}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-300">
                    {t('games.ludo.desc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenGameMode('ludo')}
                  className="mt-5 min-h-[44px] w-full rounded-lg bg-[#FACC15] px-5 py-2.5 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] sm:w-auto sm:self-start"
                >
                  {t('games.ludo.cta')}
                </button>
              </div>
            </div>
          </div>

          {/* Card 5: Sinuca 1v1 Multiplayer (8-Ball Pool) Supabase Realtime */}
          <div className="group overflow-hidden rounded-2xl border border-[#FACC15]/45 bg-[#0D0D0F] transition-colors hover:border-[#FACC15]">
            <div className="grid grid-cols-1 md:grid-cols-12">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950 md:col-span-5 md:aspect-auto md:min-h-[210px]">
                <img
                  src={SINUCA_COVER}
                  alt={t('games.sinuca.title')}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0F] via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#0D0D0F]/80" />
              </div>
              <div className="flex flex-col justify-between p-5 md:col-span-7">
                <div>
                  <div className="text-xs font-extrabold tracking-wider text-[#FACC15] uppercase">
                    {t('games.sinuca.hubBadge')}
                  </div>
                  <h3 className="font-display mt-1 text-2xl font-extrabold text-white uppercase">
                    {t('games.sinuca.title')}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-300">
                    {t('games.sinuca.desc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenGameMode('sinuca')}
                  className="mt-5 min-h-[44px] w-full rounded-lg bg-[#FACC15] px-5 py-2.5 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] sm:w-auto sm:self-start"
                >
                  {t('games.sinuca.cta')}
                </button>
              </div>
            </div>
          </div>

          {/* Card 6: Battle Command: War Cards 3D Isometric 1v1 */}
          <div className="group overflow-hidden rounded-2xl border border-[#FACC15]/55 bg-[#0D0D0F] transition-colors hover:border-[#FACC15]">
            <div className="grid grid-cols-1 md:grid-cols-12">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950 md:col-span-5 md:aspect-auto md:min-h-[210px]">
                <img
                  src={BATTLE_COMMAND_COVER}
                  alt={t('games.battle_command.title')}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0F] via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#0D0D0F]/80" />
              </div>
              <div className="flex flex-col justify-between p-5 md:col-span-7">
                <div>
                  <div className="text-xs font-extrabold tracking-wider text-[#FACC15] uppercase">
                    {t('games.battle_command.hubBadge')}
                  </div>
                  <h3 className="font-display mt-1 text-2xl font-extrabold text-white uppercase">
                    {t('games.battle_command.title')}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-300">
                    {t('games.battle_command.desc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenGameMode('battle_command')}
                  className="mt-5 min-h-[44px] w-full rounded-lg bg-[#FACC15] px-5 py-2.5 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] sm:w-auto sm:self-start"
                >
                  {t('games.battle_command.cta')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
