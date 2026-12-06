import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Crown,
  Flag,
  Lock,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trophy,
  Users,
} from 'lucide-react';
import {
  createF1Room,
  fetchF1RoomDetails,
  finishF1RoomWithWinner,
  joinF1Room,
  leaveF1Room,
  listOpenF1Rooms,
  normalizeF1Room,
  transitionF1RoomToRacing,
  updateF1PlayerColor,
  updateF1PlayerReady,
  type F1Room,
  type F1RoomPlayer,
} from '../lib/f1Multiplayer';
import { F1_MAX_PLAYERS, F1_TEAMS, getF1TeamById } from '../lib/f1Teams';
import {
  RacingEngine,
  TOTAL_LAPS,
  getCircuitMinimapData,
  type F1CarMovePacket,
  type F1GridCarConfig,
  type RaceControlsInput,
  type RaceHudSnapshot,
  type RaceRacerSnapshot,
} from '../lib/racingEngine';
import { supabase } from '../lib/supabase';
import type { User } from '../types';
import { RaceTopHud } from './RaceTopHud';
import { UndergroundDriftControls } from './UndergroundDriftControls';

interface F1MultiplayerGameProps {
  user: User | null;
  onBack: () => void;
  onRequireLogin: () => void;
  onArenaActiveChange?: (active: boolean) => void;
}

interface PodiumEntry {
  userId: string;
  username: string;
  colorId: string;
  hexColor: string;
  teamName: string;
  progress: number;
  finishTimeMs?: number | null;
  isWinner: boolean;
}

const INITIAL_HUD: RaceHudSnapshot = {
  speedKmh: 0,
  gear: 1,
  nitro: 100,
  nitroActive: false,
  lap: 1,
  totalLaps: TOTAL_LAPS,
  totalProgress: 0,
  opponentProgress: 0,
  position: 1,
  totalRacers: 1,
  racers: [],
  playerX: 0,
  playerZ: 0,
  opponentX: 0,
  opponentZ: 0,
  wrongWay: false,
  drifting: false,
  inShortcut: false,
  shortcutLabel: null,
  airborne: false,
  distanceMeters: 0,
  totalDistanceMeters: 3000,
  elapsedMs: 0,
  steerAngle: 0,
  driftAngleDeg: 0,
  driftScore: 0,
  motionBlur: 0,
  rpmRatio: 0.25,
  currentLapMs: 0,
  bestLapMs: null,
  penaltyMs: 0,
  inDrsZone: false,
  drsOpen: false,
  inPitLane: false,
  trackLimitsCount: 0,
  jumpStartPenalty: false,
  stewardAlert: null,
  f1LightsLit: 0,
};

function formatRaceTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export const F1MultiplayerGame: React.FC<F1MultiplayerGameProps> = ({
  user,
  onBack,
  onRequireLogin,
  onArenaActiveChange,
}) => {
  const minimap = useMemo(() => getCircuitMinimapData(), []);

  // Lobby state
  const [openRooms, setOpenRooms] = useState<F1Room[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [newRoomName, setNewRoomName] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Active room & players state
  const [activeRoom, setActiveRoom] = useState<F1Room | null>(null);
  const [roomPlayers, setRoomPlayers] = useState<F1RoomPlayer[]>([]);
  const [raceGridPlayers, setRaceGridPlayers] = useState<F1RoomPlayer[] | null>(null);
  const [raceStartAtMs, setRaceStartAtMs] = useState<number | null>(null);
  const [podiumStandings, setPodiumStandings] = useState<PodiumEntry[] | null>(null);
  const [winnerFinishMs, setWinnerFinishMs] = useState<number | null>(null);

  // Solo training fallback state
  const [soloActive, setSoloActive] = useState(false);
  const [soloFinishMs, setSoloFinishMs] = useState<number | null>(null);
  const [soloRunId, setSoloRunId] = useState(0);

  // 3D race HUD & controls state
  const [hud, setHud] = useState<RaceHudSnapshot>(INITIAL_HUD);
  const [f1StartLights, setF1StartLights] = useState(0);
  const [f1LightsOverlay, setF1LightsOverlay] = useState<'hidden' | 'red' | 'go'>('hidden');
  const [muted, setMuted] = useState(false);
  const [touchState, setTouchState] = useState<RaceControlsInput>({
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    nitro: false,
  });

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const roomChannelRef = useRef<RealtimeChannel | null>(null);
  const roomChannelReadyRef = useRef(false);
  const autoStartTriggeredRef = useRef<string | null>(null);
  const finishClaimedRef = useRef(false);
  const activeRoomRef = useRef<F1Room | null>(null);
  activeRoomRef.current = activeRoom;
  const roomPlayersRef = useRef<F1RoomPlayer[]>([]);
  roomPlayersRef.current = roomPlayers;
  const raceGridPlayersRef = useRef<F1RoomPlayer[] | null>(null);
  raceGridPlayersRef.current = raceGridPlayers;
  const latestRacersRef = useRef<RaceRacerSnapshot[]>([]);
  const userRef = useRef<User | null>(user);
  userRef.current = user;

  const isRacingView = Boolean(
    soloActive || (activeRoom && (activeRoom.status === 'racing' || activeRoom.status === 'finished')),
  );

  // Notify AppShell to hide bottom navigation during fullscreen 3D race
  useEffect(() => {
    onArenaActiveChange?.(isRacingView);
    return () => {
      onArenaActiveChange?.(false);
    };
  }, [isRacingView, onArenaActiveChange]);

  // ============================================================================
  // 1. LOBBY: LOAD OPEN ROOMS & SUBSCRIBE TO REALTIME postgres_changes
  // ============================================================================
  const refreshOpenRooms = useCallback(async (silent = false) => {
    if (!silent) setLoadingRooms(true);
    const { rooms, error: listErr } = await listOpenF1Rooms();
    if (listErr) {
      setError(listErr);
    } else {
      setOpenRooms(rooms);
    }
    if (!silent) setLoadingRooms(false);
  }, []);

  useEffect(() => {
    if (activeRoom || soloActive) return;

    void refreshOpenRooms(false);

    const lobbyChannel = supabase
      .channel('f1-lobby-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'f1_rooms' },
        () => {
          void refreshOpenRooms(true);
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'f1_room_players' },
        () => {
          void refreshOpenRooms(true);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(lobbyChannel);
    };
  }, [activeRoom, soloActive, refreshOpenRooms]);

  // Build final podium standings from latest live telemetry + winner_id
  const buildStandingsFromLatest = useCallback(
    (winnerId: string | null, winMs?: number | null): PodiumEntry[] => {
      const grid = raceGridPlayersRef.current || roomPlayersRef.current;
      const latestMap = new Map<string, RaceRacerSnapshot>();
      for (const r of latestRacersRef.current) {
        latestMap.set(r.userId, r);
      }

      const entries: PodiumEntry[] = grid.map((p) => {
        const team = getF1TeamById(p.color);
        const snap = latestMap.get(p.user_id);
        const isWinner = Boolean(winnerId && p.user_id === winnerId);
        return {
          userId: p.user_id,
          username: p.username,
          colorId: team.id,
          hexColor: team.hex,
          teamName: team.name,
          progress: isWinner ? TOTAL_LAPS : snap?.progress ?? 0,
          finishTimeMs: isWinner ? winMs ?? null : null,
          isWinner,
        };
      });

      entries.sort((a, b) => {
        if (a.isWinner && !b.isWinner) return -1;
        if (!a.isWinner && b.isWinner) return 1;
        return b.progress - a.progress;
      });

      return entries;
    },
    [],
  );

  // ============================================================================
  // 2. ACTIVE ROOM: REALTIME postgres_changes (LOBBY) + BROADCAST (car_move)
  // ============================================================================
  const activeRoomId = activeRoom?.id || null;

  const syncActiveRoomState = useCallback(
    async (roomId: string) => {
      const { room: latestRoom, players: latestPlayers } = await fetchF1RoomDetails(roomId);
      if (!latestRoom) return;
      setRoomPlayers(latestPlayers);
      setActiveRoom(latestRoom);

      if (latestRoom.status === 'racing') {
        setRaceGridPlayers((prev) => (prev && prev.length > 0 ? prev : latestPlayers));
        setRaceStartAtMs((prev) => prev ?? Date.now() + 5600);
      } else if (latestRoom.status === 'finished') {
        engineRef.current?.stopRace();
        setPodiumStandings((prev) =>
          prev && prev.length > 0
            ? prev
            : buildStandingsFromLatest(latestRoom.winner_id, winnerFinishMs),
        );
      }
    },
    [buildStandingsFromLatest, winnerFinishMs],
  );

  useEffect(() => {
    if (!activeRoomId) {
      roomChannelRef.current = null;
      roomChannelReadyRef.current = false;
      return;
    }

    const channel = supabase.channel(`f1-room-${activeRoomId}`, {
      config: { broadcast: { self: false, ack: false } },
    });

    channel
      // Live players list updates (join, leave, team color change, ready toggle)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'f1_room_players',
          filter: `room_id=eq.${activeRoomId}`,
        },
        () => {
          void syncActiveRoomState(activeRoomId);
        },
      )
      // Live room status updates (waiting -> racing -> finished + winner_id)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'f1_rooms',
          filter: `id=eq.${activeRoomId}`,
        },
        (payload) => {
          const updatedRow = payload.new as Record<string, unknown> | undefined;
          if (!updatedRow) return;
          const updated = normalizeF1Room(updatedRow, roomPlayersRef.current.length);
          setActiveRoom(updated);
          if (updated.status === 'racing') {
            setRaceGridPlayers((prev) =>
              prev && prev.length > 0 ? prev : roomPlayersRef.current,
            );
            setRaceStartAtMs((prev) => prev ?? Date.now() + 5600);
          } else if (updated.status === 'finished') {
            engineRef.current?.stopRace();
            setPodiumStandings((prev) =>
              prev && prev.length > 0
                ? prev
                : buildStandingsFromLatest(updated.winner_id, null),
            );
          }
        },
      )
      // Synchronized race countdown broadcast
      .on('broadcast', { event: 'race_start' }, ({ payload }) => {
        const data = payload as { startAt?: number; players?: F1RoomPlayer[] } | undefined;
        if (data?.players && data.players.length > 0) {
          setRaceGridPlayers(data.players);
        } else {
          setRaceGridPlayers((prev) =>
            prev && prev.length > 0 ? prev : roomPlayersRef.current,
          );
        }
        if (typeof data?.startAt === 'number' && Number.isFinite(data.startAt)) {
          setRaceStartAtMs(data.startAt);
        } else {
          setRaceStartAtMs((prev) => prev ?? Date.now() + 5600);
        }
        setActiveRoom((prev) => (prev ? { ...prev, status: 'racing' } : prev));
      })
      // High-frequency real-time car telemetry (no DB writes!)
      .on('broadcast', { event: 'car_move' }, ({ payload }) => {
        const packet = payload as F1CarMovePacket | undefined;
        if (!packet || !packet.user_id) return;
        if (userRef.current && packet.user_id === userRef.current.id) return;
        engineRef.current?.setRemoteCarMove(packet);
      })
      // Instant shared podium broadcast when first car crosses the finish line
      .on('broadcast', { event: 'race_finished' }, ({ payload }) => {
        const data = payload as
          | {
              winner_id?: string;
              finish_time_ms?: number;
              standings?: PodiumEntry[];
            }
          | undefined;
        engineRef.current?.stopRace();
        if (typeof data?.finish_time_ms === 'number') {
          setWinnerFinishMs(data.finish_time_ms);
        }
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                status: 'finished',
                winner_id: data?.winner_id || prev.winner_id,
              }
            : prev,
        );
        if (Array.isArray(data?.standings) && data.standings.length > 0) {
          setPodiumStandings(data.standings);
        } else {
          setPodiumStandings(
            buildStandingsFromLatest(data?.winner_id || null, data?.finish_time_ms ?? null),
          );
        }
      })
      .subscribe((status) => {
        roomChannelReadyRef.current = status === 'SUBSCRIBED';
      });

    roomChannelRef.current = channel;

    return () => {
      roomChannelReadyRef.current = false;
      roomChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [activeRoomId, syncActiveRoomState, buildStandingsFromLatest]);

  // ============================================================================
  // 3. AUTO-START WHEN ALL READY (MIN 2) OR ROOM REACHES 8 PLAYERS
  // ============================================================================
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'waiting' || !user) return;
    const count = roomPlayers.length;
    if (count === 0) return;

    const maxPlayers = activeRoom.max_players || F1_MAX_PLAYERS;
    const reachedMax = count >= maxPlayers;
    const allReady = count >= 2 && roomPlayers.every((p) => p.is_ready);

    if (!reachedMax && !allReady) return;
    if (autoStartTriggeredRef.current === activeRoom.id) return;
    autoStartTriggeredRef.current = activeRoom.id;

    void (async () => {
      const { transitioned } = await transitionF1RoomToRacing(activeRoom.id);
      if (transitioned) {
        const startAt = Date.now() + 5600;
        const snapshotPlayers = [...roomPlayers];
        setRaceGridPlayers(snapshotPlayers);
        setRaceStartAtMs(startAt);
        setActiveRoom((prev) => (prev ? { ...prev, status: 'racing' } : prev));
        if (roomChannelRef.current && roomChannelReadyRef.current) {
          void roomChannelRef.current.send({
            type: 'broadcast',
            event: 'race_start',
            payload: { startAt, players: snapshotPlayers },
          });
        }
      }
    })();
  }, [activeRoom, roomPlayers, user]);

  // ============================================================================
  // 4. MOUNT 3D RACING ENGINE (UP TO 8 F1 CARS WITH TEAM LIVERIES)
  // ============================================================================
  const engineSessionKey = useMemo(() => {
    if (soloActive) return `f1-solo-${soloRunId}`;
    if (activeRoom && (activeRoom.status === 'racing' || activeRoom.status === 'finished')) {
      return `f1-multi-${activeRoom.id}`;
    }
    return '';
  }, [soloActive, soloRunId, activeRoom?.id, activeRoom?.status]);

  useEffect(() => {
    if (!engineSessionKey || !canvasMountRef.current) return;

    const mountEl = canvasMountRef.current;
    setHud(INITIAL_HUD);
    finishClaimedRef.current = false;

    const playersForGrid = !soloActive
      ? raceGridPlayersRef.current || roomPlayersRef.current
      : null;

    const multiplayerGrid: F1GridCarConfig[] | null =
      playersForGrid && playersForGrid.length > 0 && userRef.current
        ? playersForGrid.slice(0, F1_MAX_PLAYERS).map((p, idx) => {
            const team = getF1TeamById(p.color);
            return {
              userId: p.user_id,
              username: p.username,
              gridIndex: idx,
              primaryColor: team.primaryColor,
              accentColor: team.accentColor,
              underglowColor: team.underglowColor,
              hexColor: team.hex,
              isLocal: p.user_id === userRef.current?.id,
            };
          })
        : null;

    const engine = new RacingEngine({
      container: mountEl,
      playerSlot: 1,
      totalLaps: TOTAL_LAPS,
      soloAiOpponent: soloActive,
      gameMode: 'f1',
      multiplayerGrid,
      callbacks: {
        onHudUpdate: (snapshot) => {
          if (snapshot.racers) {
            latestRacersRef.current = snapshot.racers;
          }
          setHud(snapshot);
        },
        onCarMoveSend: (packet) => {
          const currRoom = activeRoomRef.current;
          if (!currRoom || currRoom.status !== 'racing') return;
          if (roomChannelRef.current && roomChannelReadyRef.current) {
            void roomChannelRef.current.send({
              type: 'broadcast',
              event: 'car_move',
              payload: packet,
            });
          }
        },
        onFinish: (finishTimeMs) => {
          const currRoom = activeRoomRef.current;
          const currUser = userRef.current;
          if (soloActive || !currRoom || !currUser) {
            setSoloFinishMs(finishTimeMs);
            return;
          }
          if (currRoom.status !== 'racing' || finishClaimedRef.current) return;
          finishClaimedRef.current = true;

          void (async () => {
            const { claimedWin } = await finishF1RoomWithWinner({
              roomId: currRoom.id,
              winnerId: currUser.id,
            });

            if (claimedWin) {
              const finalStandings = buildStandingsFromLatest(currUser.id, finishTimeMs);
              setWinnerFinishMs(finishTimeMs);
              setPodiumStandings(finalStandings);
              setActiveRoom((prev) =>
                prev ? { ...prev, status: 'finished', winner_id: currUser.id } : prev,
              );
              engineRef.current?.stopRace();

              if (roomChannelRef.current && roomChannelReadyRef.current) {
                void roomChannelRef.current.send({
                  type: 'broadcast',
                  event: 'race_finished',
                  payload: {
                    winner_id: currUser.id,
                    winner_name: currUser.name,
                    finish_time_ms: finishTimeMs,
                    standings: finalStandings,
                  },
                });
              }
            }
          })();
        },
      },
    });

    engine.setMuted(muted);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [engineSessionKey, soloActive, buildStandingsFromLatest]);

  // Keep mute synced
  useEffect(() => {
    engineRef.current?.setMuted(muted);
  }, [muted]);

  // Unlock Web Audio on first gesture
  useEffect(() => {
    if (!isRacingView) return;
    const unlock = () => engineRef.current?.unlockAudio();
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [isRacingView]);

  // ============================================================================
  // 5. SYNCHRONIZED OFFICIAL 5-RED-LIGHTS FIA COUNTDOWN
  // ============================================================================
  useEffect(() => {
    if (!isRacingView) {
      setF1LightsOverlay('hidden');
      setF1StartLights(0);
      return;
    }

    if (activeRoom?.status === 'finished') {
      setF1LightsOverlay('hidden');
      setF1StartLights(0);
      engineRef.current?.stopRace();
      return;
    }

    const targetStartMs =
      !soloActive && raceStartAtMs !== null
        ? raceStartAtMs
        : Date.now() + 5500;
    const seqStartMs = targetStartMs - 5500;

    let lastLit = -1;
    let launched = false;
    let goHideTimer: number | null = null;

    const tickLights = () => {
      const now = Date.now();
      const remaining = targetStartMs - now;

      if (remaining <= 0) {
        if (!launched) {
          launched = true;
          setF1StartLights(0);
          setF1LightsOverlay('go');
          engineRef.current?.setF1LightsSequence(0, true);
          engineRef.current?.startRace();
          goHideTimer = window.setTimeout(() => {
            setF1LightsOverlay('hidden');
          }, 950);
        }
        return;
      }

      const elapsed = Math.max(0, now - seqStartMs);
      const litCount = Math.min(5, Math.max(1, Math.floor(elapsed / 1000) + 1));
      if (litCount !== lastLit) {
        lastLit = litCount;
        setF1StartLights(litCount);
        setF1LightsOverlay('red');
        engineRef.current?.setF1LightsSequence(litCount, false);
      }
    };

    tickLights();
    const intervalId = window.setInterval(tickLights, 50);

    return () => {
      window.clearInterval(intervalId);
      if (goHideTimer !== null) window.clearTimeout(goHideTimer);
    };
  }, [isRacingView, soloActive, activeRoom?.status, raceStartAtMs, soloRunId]);

  // Keyboard Controls (W/A/S/D, Arrow Keys, Space/Shift for ERS)
  useEffect(() => {
    if (!isRacingView) return;

    const applyKey = (code: string, pressed: boolean, e: KeyboardEvent) => {
      if (code === 'KeyW' || code === 'ArrowUp') {
        e.preventDefault();
        engineRef.current?.setControls({ accelerate: pressed });
        setTouchState((prev) => (prev.accelerate === pressed ? prev : { ...prev, accelerate: pressed }));
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        e.preventDefault();
        engineRef.current?.setControls({ brake: pressed });
        setTouchState((prev) => (prev.brake === pressed ? prev : { ...prev, brake: pressed }));
      } else if (code === 'KeyA' || code === 'ArrowLeft') {
        e.preventDefault();
        engineRef.current?.setControls({ left: pressed });
        setTouchState((prev) => (prev.left === pressed ? prev : { ...prev, left: pressed }));
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        e.preventDefault();
        engineRef.current?.setControls({ right: pressed });
        setTouchState((prev) => (prev.right === pressed ? prev : { ...prev, right: pressed }));
      } else if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
        e.preventDefault();
        engineRef.current?.setControls({ nitro: pressed });
        setTouchState((prev) => (prev.nitro === pressed ? prev : { ...prev, nitro: pressed }));
      }
    };

    const onKeyDown = (e: KeyboardEvent) => applyKey(e.code, true, e);
    const onKeyUp = (e: KeyboardEvent) => applyKey(e.code, false, e);
    const onBlur = () => {
      const cleared: RaceControlsInput = {
        accelerate: false,
        brake: false,
        left: false,
        right: false,
        nitro: false,
      };
      engineRef.current?.setControls(cleared);
      setTouchState(cleared);
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp, { passive: false });
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [isRacingView]);

  const setTouchControl = useCallback((key: keyof RaceControlsInput, active: boolean) => {
    engineRef.current?.setControls({ [key]: active });
    setTouchState((prev) => (prev[key] === active ? prev : { ...prev, [key]: active }));
  }, []);

  const setAnalogSteer = useCallback((value: number | null) => {
    engineRef.current?.setControls({ steerAnalog: value });
  }, []);

  // ============================================================================
  // ROOM ACTIONS
  // ============================================================================
  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireLogin();
      return;
    }
    if (busyAction) return;
    setBusyAction(true);
    setError(null);
    autoStartTriggeredRef.current = null;
    setPodiumStandings(null);
    setWinnerFinishMs(null);
    setRaceGridPlayers(null);
    setRaceStartAtMs(null);

    const { room, players, error: createErr } = await createF1Room({
      roomName: newRoomName,
      userId: user.id,
      username: user.name || 'Piloto F1',
    });

    setBusyAction(false);
    if (createErr || !room) {
      setError(createErr || 'Não foi possível criar a sala de Fórmula 1.');
      return;
    }
    setNewRoomName('');
    setRoomPlayers(players);
    setActiveRoom(room);
  }

  async function handleJoinRoom(roomId: string) {
    if (!user) {
      onRequireLogin();
      return;
    }
    if (busyAction) return;
    setBusyAction(true);
    setError(null);
    autoStartTriggeredRef.current = null;
    setPodiumStandings(null);
    setWinnerFinishMs(null);
    setRaceGridPlayers(null);
    setRaceStartAtMs(null);

    const { room, players, error: joinErr } = await joinF1Room({
      roomId,
      userId: user.id,
      username: user.name || 'Piloto F1',
    });

    setBusyAction(false);
    if (joinErr || !room) {
      setError(joinErr || 'Não foi possível entrar na sala.');
      void refreshOpenRooms(true);
      return;
    }
    setRoomPlayers(players);
    setActiveRoom(room);
  }

  async function handleSelectColor(colorId: string) {
    if (!activeRoom || !user || busyAction) return;
    const takenByOther = roomPlayers.some(
      (p) => p.user_id !== user.id && getF1TeamById(p.color).id === colorId,
    );
    if (takenByOther) return;

    // Optimistic update
    setRoomPlayers((prev) =>
      prev.map((p) => (p.user_id === user.id ? { ...p, color: colorId } : p)),
    );
    setError(null);

    const { ok, error: updateErr } = await updateF1PlayerColor({
      roomId: activeRoom.id,
      userId: user.id,
      colorId,
    });
    if (!ok) {
      setError(updateErr || 'Cor já escolhida por outro piloto.');
      void syncActiveRoomState(activeRoom.id);
    }
  }

  async function handleToggleReady() {
    if (!activeRoom || !user || busyAction) return;
    const me = roomPlayers.find((p) => p.user_id === user.id);
    if (!me) return;
    const nextReady = !me.is_ready;

    setRoomPlayers((prev) =>
      prev.map((p) => (p.user_id === user.id ? { ...p, is_ready: nextReady } : p)),
    );
    setError(null);

    const { ok, error: readyErr } = await updateF1PlayerReady({
      roomId: activeRoom.id,
      userId: user.id,
      isReady: nextReady,
    });
    if (!ok) {
      setError(readyErr || 'Erro ao confirmar status Pronto.');
      void syncActiveRoomState(activeRoom.id);
    }
  }

  async function handleLeaveRoom() {
    const leavingRoom = activeRoom;
    const currUser = user;
    setActiveRoom(null);
    setRoomPlayers([]);
    setRaceGridPlayers(null);
    setRaceStartAtMs(null);
    setPodiumStandings(null);
    setWinnerFinishMs(null);
    setSoloActive(false);
    setSoloFinishMs(null);
    autoStartTriggeredRef.current = null;
    finishClaimedRef.current = false;

    if (leavingRoom && currUser && leavingRoom.status === 'waiting') {
      await leaveF1Room({ roomId: leavingRoom.id, userId: currUser.id });
    }
    void refreshOpenRooms(false);
  }

  function handleStartSolo() {
    setError(null);
    setActiveRoom(null);
    setRoomPlayers([]);
    setRaceGridPlayers(null);
    setPodiumStandings(null);
    setSoloFinishMs(null);
    setSoloActive(true);
    setSoloRunId((id) => id + 1);
  }

  // ============================================================================
  // VIEW A: ACTIVE 3D RACE + LIVE 8-CAR TELEMETRY + SHARED PODIUM
  // ============================================================================
  if (isRacingView) {
    const isFinished = Boolean(activeRoom?.status === 'finished' || soloFinishMs !== null);
    const totalRacers = soloActive
      ? 2
      : Math.max(1, hud.totalRacers || raceGridPlayers?.length || roomPlayers.length || 1);
    const myPct = Math.min(100, Math.max(0, (hud.totalProgress / TOTAL_LAPS) * 100));
    const oppPct = Math.min(100, Math.max(0, (hud.opponentProgress / TOTAL_LAPS) * 100));
    const racers = hud.racers || [];
    const leaderName =
      !soloActive && racers.length > 0
        ? racers[0].username
        : soloActive
          ? 'Rival IA (Treino)'
          : 'Líder';

    const pMinimap = minimap.project(hud.playerX, hud.playerZ);
    const oMinimap = minimap.project(hud.opponentX, hud.opponentZ);

    const minimapNode = (
      <>
        <svg viewBox="0 0 100 100" className="h-full w-full">
          <path
            d={minimap.svgPath}
            fill="none"
            stroke="#334155"
            strokeWidth="6.5"
            strokeLinejoin="round"
          />
          <path
            d={minimap.svgPath}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect
            x={minimap.startPoint.x - 2.6}
            y={minimap.startPoint.y - 2.6}
            width="5.2"
            height="5.2"
            fill="#f8fafc"
            stroke="#0f172a"
            strokeWidth="1"
          />
          {!soloActive && racers.length > 0 ? (
            racers.map((r) => {
              const pt = minimap.project(r.x, r.z);
              return (
                <circle
                  key={r.userId}
                  cx={pt.x}
                  cy={pt.y}
                  r={r.isLocal ? '4.8' : '3.8'}
                  fill={r.hexColor}
                  stroke={r.isLocal ? '#FACC15' : '#ffffff'}
                  strokeWidth={r.isLocal ? '1.8' : '1.1'}
                />
              );
            })
          ) : (
            <>
              <circle
                cx={oMinimap.x}
                cy={oMinimap.y}
                r="4.2"
                fill="#3b82f6"
                stroke="#ffffff"
                strokeWidth="1.2"
              />
              <circle
                cx={pMinimap.x}
                cy={pMinimap.y}
                r="4.8"
                fill="#dc0000"
                stroke="#facc15"
                strokeWidth="1.6"
              />
            </>
          )}
        </svg>
        <span className="absolute bottom-0.5 left-1 text-[8px] font-bold tracking-wider text-slate-400 uppercase">
          MAPA
        </span>
      </>
    );

    const resolvedStandings =
      podiumStandings ||
      (activeRoom?.status === 'finished'
        ? buildStandingsFromLatest(activeRoom.winner_id, winnerFinishMs)
        : []);
    const firstPlace = resolvedStandings[0] || null;
    const secondPlace = resolvedStandings[1] || null;
    const thirdPlace = resolvedStandings[2] || null;
    const iWon = Boolean(
      (activeRoom?.winner_id && user?.id && activeRoom.winner_id === user.id) ||
        (soloActive && soloFinishMs !== null),
    );

    return (
      <div
        onTouchStart={() => engineRef.current?.unlockAudio()}
        onPointerDown={() => engineRef.current?.unlockAudio()}
        className="fixed inset-0 z-[55] overflow-hidden bg-sky-500 select-none"
      >
        <div ref={canvasMountRef} className="absolute inset-0" />

        <RaceTopHud
          speedKmh={hud.speedKmh}
          maxSpeedKmh={380}
          gear={hud.gear}
          nitroActive={hud.nitroActive}
          distanceMeters={hud.distanceMeters}
          totalDistanceMeters={hud.totalDistanceMeters}
          elapsedMs={soloFinishMs ?? hud.elapsedMs}
          position={hud.position}
          totalRacers={totalRacers}
          stageLabel={`Volta ${hud.lap}/${TOTAL_LAPS}`}
          prizeDisplay={soloActive ? 'Treino Livre' : `${totalRacers} Pilotos`}
          multiplierDisplay={soloActive ? 'SOLO' : 'LIVE GP'}
          isRealMatch={!soloActive}
          myName={user?.name || 'Você'}
          oppName={leaderName}
          myPct={myPct}
          oppPct={oppPct}
          exitLabel={isFinished ? 'Voltar ao Lobby' : 'Sair da Corrida'}
          onExit={() => void handleLeaveRoom()}
          muted={muted}
          onToggleMute={() => {
            engineRef.current?.unlockAudio();
            setMuted((m) => !m);
          }}
          minimapNode={minimapNode}
          f1Mode
          currentLapMs={hud.currentLapMs}
          bestLapMs={hud.bestLapMs}
          ersPct={hud.nitro}
          inDrsZone={hud.inDrsZone}
          drsOpen={hud.drsOpen}
          inPitLane={hud.inPitLane}
          penaltyMs={hud.penaltyMs}
          trackLimitsCount={hud.trackLimitsCount}
        />

        {/* LIVE 8-CAR F1 BROADCAST TIMING TOWER (LEFT) */}
        {!soloActive && racers.length > 0 && !isFinished && (
          <div className="pointer-events-none absolute top-32 left-2.5 z-10 hidden w-48 rounded-xl border border-white/15 bg-[#090B12]/90 p-2 shadow-xl md:block">
            <div className="mb-1.5 flex items-center justify-between border-b border-white/10 pb-1">
              <span className="font-mono text-[10px] font-black tracking-widest text-red-400 uppercase">
                F1 LIVE · {racers.length}/8
              </span>
              <span className="font-mono text-[9px] font-bold text-slate-400">
                V {hud.lap}/{TOTAL_LAPS}
              </span>
            </div>
            <div className="space-y-1">
              {racers.map((r, idx) => (
                <div
                  key={r.userId}
                  className={`flex items-center justify-between gap-1.5 rounded px-1.5 py-0.5 text-[11px] ${
                    r.isLocal ? 'bg-[#FACC15]/20 font-black text-white' : 'text-slate-200'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="w-4 font-mono text-[10px] font-black text-slate-400">
                      P{idx + 1}
                    </span>
                    <span
                      className="h-3 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: r.hexColor }}
                    />
                    <span className="truncate font-semibold">{r.username}</span>
                  </div>
                  <span className="font-mono text-[9px] text-slate-400 tabular-nums">
                    {Math.min(100, Math.round((r.progress / TOTAL_LAPS) * 100))}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* FIA RACE STEWARDS ALERTS */}
        {hud.stewardAlert && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-20 flex justify-center md:top-32">
            <div className="rounded-lg border-2 border-red-500 bg-red-950/95 px-5 py-2 font-mono text-xs font-black tracking-widest text-white uppercase shadow-[0_0_24px_rgba(239,68,68,0.65)] sm:text-sm">
              FIA STEWARDS · {hud.stewardAlert}
            </div>
          </div>
        )}

        {hud.wrongWay && !hud.stewardAlert && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-10 flex justify-center md:top-32">
            <div className="rounded-lg border-2 border-red-500 bg-red-950/95 px-5 py-2 text-sm font-black tracking-widest text-red-100 uppercase">
              SENTIDO CONTRÁRIO! VIRE O CARRO
            </div>
          </div>
        )}

        {hud.inPitLane && !hud.stewardAlert && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-10 flex justify-center md:top-32">
            <div className="rounded-md border border-amber-400 bg-slate-950/92 px-3.5 py-1 font-mono text-xs font-black tracking-widest text-amber-300 uppercase">
              PIT LANE · LIMITADOR 80 KM/H ATIVO
            </div>
          </div>
        )}

        {hud.nitroActive && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-48 z-10 flex justify-center md:top-40">
            <div className="rounded-md border border-sky-300/90 bg-sky-950/92 px-3 py-0.5 font-mono text-[11px] font-black tracking-[0.22em] text-sky-200 uppercase shadow-[0_0_20px_rgba(56,189,248,0.6)]">
              TURBO / ERS ULTRAPASSAGEM ATIVO
            </div>
          </div>
        )}

        {/* OFFICIAL FORMULA 1 5-RED-LIGHTS START GANTRY OVERLAY */}
        {f1LightsOverlay !== 'hidden' && !isFinished && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div className="rounded-2xl border-2 border-slate-700 bg-[#070910]/95 px-6 py-4 text-center shadow-[0_18px_50px_rgba(0,0,0,0.85)]">
              <div className="mb-2 font-mono text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase">
                LARGADA SINCRONIZADA · {totalRacers} PILOTOS NO GRID
              </div>
              <div className="flex items-center justify-center gap-3 sm:gap-4">
                {[1, 2, 3, 4, 5].map((pod) => {
                  const lit = f1LightsOverlay === 'red' && pod <= f1StartLights;
                  return (
                    <div
                      key={pod}
                      className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2"
                    >
                      <span
                        className={`h-6 w-6 rounded-full sm:h-8 sm:w-8 ${
                          lit
                            ? 'bg-red-500 shadow-[0_0_22px_rgba(239,68,68,1)]'
                            : 'bg-slate-800/80'
                        }`}
                      />
                      <span
                        className={`h-6 w-6 rounded-full sm:h-8 sm:w-8 ${
                          lit
                            ? 'bg-red-500 shadow-[0_0_22px_rgba(239,68,68,1)]'
                            : 'bg-slate-800/80'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <div
                className={`mt-3 font-mono text-xs font-black tracking-[0.22em] uppercase sm:text-sm ${
                  f1LightsOverlay === 'go' ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {f1LightsOverlay === 'go'
                  ? 'LUZES APAGADAS! LARGADA LIBERADA!'
                  : 'AGUARDE AS 5 LUZES APAGAREM (NÃO QUEIME A LARGADA!)'}
              </div>
            </div>
          </div>
        )}

        {/* SHARED F1 GRAND PRIX PODIUM OVERLAY */}
        {isFinished && (
          <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-sm">
            <div className="w-full max-w-2xl rounded-2xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5 text-center shadow-2xl sm:p-7">
              <div
                className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
                  iWon ? 'bg-[#FACC15]/20 text-[#FACC15]' : 'bg-red-500/20 text-red-400'
                }`}
              >
                <Trophy className="h-8 w-8" />
              </div>

              <div className="mt-2 font-mono text-[11px] font-bold tracking-[0.22em] text-[#FACC15] uppercase">
                BANDEIRA QUADRICULADA · PÓDIO OFICIAL F1
              </div>
              <h2 className="mt-1 font-display text-2xl font-black text-white uppercase sm:text-3xl">
                {soloActive
                  ? 'TREINO F1 CONCLUÍDO!'
                  : iWon
                    ? 'VOCÊ VENCEU O GRANDE PRÊMIO!'
                    : `${firstPlace?.username || 'Piloto'} VENCEU A CORRIDA!`}
              </h2>
              {soloActive && soloFinishMs !== null && (
                <p className="mt-1 font-mono text-sm text-zinc-300">
                  Tempo total ({TOTAL_LAPS} voltas): {formatRaceTime(soloFinishMs)}
                </p>
              )}

              {/* 3-Step Visual Podium for Multiplayer */}
              {!soloActive && resolvedStandings.length > 0 && (
                <>
                  <div className="mt-6 grid grid-cols-3 items-end gap-2 sm:gap-4">
                    {/* 2nd Place */}
                    <div className="flex flex-col items-center">
                      {secondPlace ? (
                        <>
                          <span
                            className="mb-1 h-2.5 w-10 rounded-full"
                            style={{ backgroundColor: secondPlace.hexColor }}
                          />
                          <div className="max-w-full truncate text-xs font-bold text-white sm:text-sm">
                            {secondPlace.username}
                          </div>
                          <div className="text-[10px] text-zinc-400">{secondPlace.teamName}</div>
                        </>
                      ) : (
                        <div className="text-xs text-zinc-600">—</div>
                      )}
                      <div className="mt-2 flex h-20 w-full flex-col items-center justify-center rounded-t-xl border border-zinc-700 bg-zinc-900">
                        <span className="font-mono text-xl font-black text-zinc-300">2º</span>
                        {secondPlace && (
                          <span className="font-mono text-[10px] text-zinc-400">
                            {Math.min(100, Math.round((secondPlace.progress / TOTAL_LAPS) * 100))}%
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 1st Place */}
                    <div className="flex flex-col items-center">
                      {firstPlace && (
                        <>
                          <Crown className="mb-1 h-5 w-5 text-[#FACC15]" />
                          <span
                            className="mb-1 h-2.5 w-12 rounded-full"
                            style={{ backgroundColor: firstPlace.hexColor }}
                          />
                          <div className="max-w-full truncate text-sm font-black text-[#FACC15] sm:text-base">
                            {firstPlace.username}
                          </div>
                          <div className="text-[10px] text-zinc-300">{firstPlace.teamName}</div>
                        </>
                      )}
                      <div className="mt-2 flex h-28 w-full flex-col items-center justify-center rounded-t-xl border-2 border-[#FACC15]/70 bg-gradient-to-b from-[#FACC15]/25 to-zinc-900">
                        <span className="font-mono text-2xl font-black text-[#FACC15]">1º</span>
                        {firstPlace?.finishTimeMs ? (
                          <span className="font-mono text-[11px] font-bold text-white">
                            {formatRaceTime(firstPlace.finishTimeMs)}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] font-bold text-[#FACC15]">
                            CAMPEÃO
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 3rd Place */}
                    <div className="flex flex-col items-center">
                      {thirdPlace ? (
                        <>
                          <span
                            className="mb-1 h-2.5 w-10 rounded-full"
                            style={{ backgroundColor: thirdPlace.hexColor }}
                          />
                          <div className="max-w-full truncate text-xs font-bold text-white sm:text-sm">
                            {thirdPlace.username}
                          </div>
                          <div className="text-[10px] text-zinc-400">{thirdPlace.teamName}</div>
                        </>
                      ) : (
                        <div className="text-xs text-zinc-600">—</div>
                      )}
                      <div className="mt-2 flex h-16 w-full flex-col items-center justify-center rounded-t-xl border border-amber-700/50 bg-zinc-900/90">
                        <span className="font-mono text-lg font-black text-amber-500">3º</span>
                        {thirdPlace && (
                          <span className="font-mono text-[10px] text-zinc-400">
                            {Math.min(100, Math.round((thirdPlace.progress / TOTAL_LAPS) * 100))}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Remaining Drivers P4..P8 */}
                  {resolvedStandings.length > 3 && (
                    <div className="mt-4 divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-950 text-left">
                      {resolvedStandings.slice(3).map((entry, i) => (
                        <div
                          key={entry.userId}
                          className="flex items-center justify-between px-3.5 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="w-6 font-mono font-black text-zinc-400">
                              {i + 4}º
                            </span>
                            <span
                              className="h-3 w-3 rounded-full"
                              style={{ backgroundColor: entry.hexColor }}
                            />
                            <span className="font-bold text-white">{entry.username}</span>
                            <span className="hidden text-[11px] text-zinc-500 sm:inline">
                              · {entry.teamName}
                            </span>
                          </div>
                          <span className="font-mono text-zinc-400">
                            {Math.min(100, Math.round((entry.progress / TOTAL_LAPS) * 100))}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              <div className="mt-6 flex flex-wrap gap-2.5">
                {soloActive && (
                  <button
                    type="button"
                    onClick={handleStartSolo}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] py-3 text-sm font-black text-black hover:bg-[#EAB308]"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Correr Novamente
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleLeaveRoom()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] py-3 text-sm font-black text-black hover:bg-[#EAB308]"
                >
                  <Flag className="h-4 w-4" />
                  Voltar ao Lobby F1
                </button>
              </div>
            </div>
          </div>
        )}

        <UndergroundDriftControls
          mode="f1"
          steerAngle={hud.steerAngle}
          speedKmh={hud.speedKmh}
          gear={hud.gear}
          rpmRatio={hud.rpmRatio}
          nitro={hud.nitro}
          nitroActive={hud.nitroActive}
          inDrsZone={hud.inDrsZone}
          controlState={touchState}
          onControlChange={setTouchControl}
          onSteerAnalogChange={setAnalogSteer}
          onFirstTouch={() => engineRef.current?.unlockAudio()}
        />
      </div>
    );
  }

  // ============================================================================
  // VIEW B: ACTIVE WAITING ROOM (8-COLOR TEAM PICKER + READY + LIVE PLAYERS)
  // ============================================================================
  if (activeRoom && activeRoom.status === 'waiting') {
    const me = roomPlayers.find((p) => p.user_id === user?.id) || null;
    const myColorId = me ? getF1TeamById(me.color).id : null;
    const readyCount = roomPlayers.filter((p) => p.is_ready).length;
    const maxPlayers = activeRoom.max_players || F1_MAX_PLAYERS;

    return (
      <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void handleLeaveRoom()}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 hover:bg-zinc-900"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Sair da Sala</span>
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-xl font-black tracking-wide text-white uppercase sm:text-2xl">
                  {activeRoom.name}
                </h1>
                <span className="rounded-md border border-[#FACC15]/40 bg-[#FACC15]/15 px-2 py-0.5 font-mono text-xs font-black text-[#FACC15]">
                  {roomPlayers.length}/{maxPlayers} PILOTOS
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Escolha sua equipe/cor e clique em Pronto. A largada inicia automaticamente quando todos estiverem prontos ou atingir 8/8.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleToggleReady()}
            disabled={!me}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-black uppercase transition-all ${
              me?.is_ready
                ? 'border border-emerald-400/60 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                : 'bg-[#FACC15] text-black shadow-[0_0_24px_rgba(250,204,21,0.3)] hover:bg-[#EAB308]'
            }`}
          >
            <CheckCircle2 className="h-5 w-5" />
            <span>{me?.is_ready ? 'Pronto! (Cancelar)' : 'Estou Pronto'}</span>
          </button>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: 8-Team Color Picker */}
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-black tracking-wider text-white uppercase">
                1. Escolha sua Equipe / Cor (8 Equipes)
              </h2>
              <span className="text-xs text-zinc-400">Cores exclusivas por sala</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {F1_TEAMS.map((team) => {
                const owner = roomPlayers.find((p) => getF1TeamById(p.color).id === team.id);
                const isMine = myColorId === team.id;
                const isTakenByOther = Boolean(owner && owner.user_id !== user?.id);

                return (
                  <button
                    key={team.id}
                    type="button"
                    disabled={isTakenByOther}
                    onClick={() => void handleSelectColor(team.id)}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-all ${
                      isMine
                        ? 'border-[#FACC15] bg-[#FACC15]/10 shadow-[0_0_20px_rgba(250,204,21,0.18)]'
                        : isTakenByOther
                          ? 'cursor-not-allowed border-zinc-800/80 bg-zinc-950/60 opacity-55'
                          : 'border-zinc-800 bg-zinc-950 hover:border-zinc-600'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/15 font-mono text-xs font-black text-white shadow-inner"
                        style={{
                          background: `linear-gradient(135deg, ${team.hex} 0%, ${team.hex}cc 65%, ${team.accentHex} 100%)`,
                        }}
                      >
                        {team.shortCode}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-black text-white">{team.name}</div>
                        <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                          {isMine
                            ? 'Sua equipe selecionada'
                            : isTakenByOther
                              ? `Ocupada por ${owner?.username}`
                              : 'Disponível'}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isMine ? (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FACC15] text-black">
                          <Check className="h-4 w-4" />
                        </span>
                      ) : isTakenByOther ? (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-800 text-zinc-400">
                          <Lock className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <span
                          className="block h-4 w-4 rounded-full border border-white/25"
                          style={{ backgroundColor: team.hex }}
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Live Grid of Players (1..8) */}
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-black tracking-wider text-white uppercase">
                2. Grid de Largada ({roomPlayers.length}/{maxPlayers})
              </h2>
              <span className="font-mono text-xs font-bold text-emerald-400">
                {readyCount}/{roomPlayers.length} Prontos
              </span>
            </div>

            <div className="space-y-2">
              {Array.from({ length: maxPlayers }).map((_, slotIdx) => {
                const player = roomPlayers[slotIdx];
                if (!player) {
                  return (
                    <div
                      key={`empty-${slotIdx}`}
                      className="flex items-center justify-between rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-3.5 py-2.5 text-xs text-zinc-500"
                    >
                      <span className="font-mono font-bold text-zinc-600">P{slotIdx + 1}</span>
                      <span>Vaga aberta no grid...</span>
                    </div>
                  );
                }

                const team = getF1TeamById(player.color);
                const isMe = player.user_id === user?.id;

                return (
                  <div
                    key={player.user_id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
                      isMe
                        ? 'border-[#FACC15]/50 bg-[#FACC15]/10'
                        : 'border-zinc-800 bg-zinc-950'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="w-6 font-mono text-xs font-black text-zinc-400">
                        P{slotIdx + 1}
                      </span>
                      <span
                        className="h-4 w-4 shrink-0 rounded-full border border-white/25"
                        style={{ backgroundColor: team.hex }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-white">
                          {player.username}{' '}
                          {isMe && <span className="text-[#FACC15]">(Você)</span>}
                        </div>
                        <div className="truncate text-[10px] text-zinc-400">{team.name}</div>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-md px-2 py-1 font-mono text-[10px] font-black uppercase ${
                        player.is_ready
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {player.is_ready ? 'PRONTO' : 'AGUARDANDO'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-[11px] leading-relaxed text-zinc-400">
              {roomPlayers.length < 2
                ? 'Aguardando pelo menos 2 pilotos na sala para iniciar a largada sincronizada.'
                : 'Assim que todos clicarem em "Estou Pronto" (ou a sala atingir 8/8), as 5 luzes vermelhas da FIA acenderão para todos simultaneamente!'}
            </div>
          </div>
        </div>
      </section>
    );
  }

  // ============================================================================
  // VIEW C: F1 MULTIPLAYER LOBBY (OPEN ROOMS LIST + CREATE 8-PLAYER ROOM)
  // ============================================================================
  return (
    <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 hover:bg-zinc-900"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Voltar</span>
          </button>
          <div>
            <h1 className="font-display text-2xl font-black tracking-wide text-white uppercase sm:text-3xl">
              FÓRMULA 1 <span className="text-red-500">GRAND PRIX</span>{' '}
              <span className="text-[#FACC15]">8P</span>
            </h1>
            <p className="text-xs text-zinc-400">
              Multiplayer em Tempo Real para até 8 pilotos • 8 Equipes Exclusivas • 5 Luzes FIA • DRS, ERS &amp; Pódio Oficial
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleStartSolo}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-red-500/50 bg-red-600/20 px-4 py-2 text-xs font-black text-red-200 uppercase transition-colors hover:bg-red-600/30"
        >
          <Play className="h-4 w-4" />
          <span>Treino Solo (IA)</span>
        </button>
      </div>

      {error && (
        <div className="mb-5 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Create New 8-Player Room */}
        <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-black text-white uppercase">Criar Nova Sala F1</h2>
            <span className="rounded-md bg-[#FACC15]/15 px-2 py-0.5 font-mono text-[11px] font-black text-[#FACC15]">
              ATÉ {F1_MAX_PLAYERS} PILOTOS
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Abra um grid oficial para até 8 jogadores simultâneos. Cada piloto escolhe uma das 8 equipes exclusivas.
          </p>

          <form onSubmit={(e) => void handleCreateRoom(e)} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="f1-room-name"
                className="block text-xs font-semibold text-zinc-300"
              >
                Nome do Grande Prêmio (opcional)
              </label>
              <input
                id="f1-room-name"
                type="text"
                maxLength={40}
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="Ex: GP de Interlagos · Noturno"
                className="mt-1.5 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm font-semibold text-white placeholder:text-zinc-600 focus:border-[#FACC15] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {F1_TEAMS.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: t.hex }}
                  />
                  <span className="font-mono text-[10px] font-bold text-zinc-300">
                    {t.shortCode}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={busyAction}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-4 py-3 text-sm font-black text-black uppercase transition-colors hover:bg-[#EAB308] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              <span>{busyAction ? 'Criando Sala...' : 'Criar Sala F1 (Limite 8)'}</span>
            </button>
          </form>
        </div>

        {/* Open Rooms List (Realtime) */}
        <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#FACC15]" />
              <h2 className="text-base font-black text-white uppercase">
                Salas Abertas ({openRooms.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void refreshOpenRooms(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-bold text-zinc-300 hover:border-zinc-700 hover:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>

          {loadingRooms ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 py-10 text-center text-xs text-zinc-400">
              Carregando salas abertas de Fórmula 1...
            </div>
          ) : openRooms.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 px-4 py-10 text-center">
              <Flag className="mx-auto h-8 w-8 text-zinc-600" />
              <p className="mt-2 text-sm font-bold text-zinc-300">
                Nenhuma sala aberta no momento
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Crie uma nova sala ao lado para abrir o grid de até 8 pilotos ou corra no Treino Solo.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {openRooms.map((r) => {
                const count = r.player_count ?? 0;
                const max = r.max_players || F1_MAX_PLAYERS;
                const isFull = count >= max;
                const pct = Math.min(100, Math.round((count / max) * 100));

                return (
                  <div
                    key={r.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-black text-white">{r.name}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-black ${
                            isFull
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {count}/{max} jogadores
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#FACC15] to-red-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyAction || isFull}
                      onClick={() => void handleJoinRoom(r.id)}
                      className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] px-5 py-2 text-xs font-black text-black uppercase transition-colors hover:bg-[#EAB308] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{isFull ? 'Lotada' : 'Entrar'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
