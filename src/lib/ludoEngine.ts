export type LudoSide = 'gold' | 'crimson';

export type LudoTurnPhase = 'roll' | 'move';

export type LudoWinReason = 'finished_all' | 'timeout_wo' | 'resign' | null;

export interface LudoCoord {
  row: number; // 0..14
  col: number; // 0..14
}

export interface LudoLastEvent {
  seq: number;
  side: LudoSide;
  kind: 'roll' | 'move' | 'capture' | 'finish' | 'no_moves' | 'auto_timeout' | 'win';
  dice?: number;
  pawnIndex?: number;
  capturedCount?: number;
  bonusRoll?: boolean;
  wasAuto?: boolean;
}

export interface LudoGameState {
  /**
   * 4 pawn progress values per player:
   * -1      = inside starting base
   *  0..50  = on shared 52-square main track (relative to player's start square)
   * 51..55  = inside player's own 5-square home stretch
   * 56      = reached center finish crown
   */
  pawns: Record<LudoSide, [number, number, number, number]>;
  currentTurn: LudoSide;
  turnPhase: LudoTurnPhase;
  diceValue: number | null;
  consecutiveSixes: number;
  consecutiveTimeouts: Record<LudoSide, number>;
  moveCount: number;
  winner: LudoSide | null;
  winReason: LudoWinReason;
  lastEvent: LudoLastEvent | null;
}

export interface LudoLegalMove {
  pawnIndex: number;
  fromProgress: number;
  toProgress: number;
  willReleaseFromBase: boolean;
  willCapture: boolean;
  capturedPawns: number[];
  willFinish: boolean;
  grantsExtraRoll: boolean;
  targetCoord: LudoCoord;
}

/**
 * Standard 52-square clockwise perimeter track on a 15×15 Ludo board.
 * Index 0  = (13, 6): Gold (Bottom-Left) start square
 * Index 26 = (1, 8):  Crimson (Top-Right) start square
 */
export const LUDO_MAIN_TRACK: readonly LudoCoord[] = [
  // 0..4: Bottom arm left column going UP
  { row: 13, col: 6 },
  { row: 12, col: 6 },
  { row: 11, col: 6 },
  { row: 10, col: 6 },
  { row: 9, col: 6 },
  // 5..10: Left arm bottom row going LEFT
  { row: 8, col: 5 },
  { row: 8, col: 4 },
  { row: 8, col: 3 },
  { row: 8, col: 2 },
  { row: 8, col: 1 },
  { row: 8, col: 0 },
  // 11: Left edge middle
  { row: 7, col: 0 },
  // 12..17: Left arm top row going RIGHT
  { row: 6, col: 0 },
  { row: 6, col: 1 },
  { row: 6, col: 2 },
  { row: 6, col: 3 },
  { row: 6, col: 4 },
  { row: 6, col: 5 },
  // 18..23: Top arm left column going UP
  { row: 5, col: 6 },
  { row: 4, col: 6 },
  { row: 3, col: 6 },
  { row: 2, col: 6 },
  { row: 1, col: 6 },
  { row: 0, col: 6 },
  // 24: Top edge middle (Crimson home entry)
  { row: 0, col: 7 },
  // 25..30: Top arm right column going DOWN
  { row: 0, col: 8 },
  { row: 1, col: 8 }, // 26: Crimson start
  { row: 2, col: 8 },
  { row: 3, col: 8 },
  { row: 4, col: 8 },
  { row: 5, col: 8 },
  // 31..36: Right arm top row going RIGHT
  { row: 6, col: 9 },
  { row: 6, col: 10 },
  { row: 6, col: 11 },
  { row: 6, col: 12 },
  { row: 6, col: 13 },
  { row: 6, col: 14 },
  // 37: Right edge middle
  { row: 7, col: 14 },
  // 38..43: Right arm bottom row going LEFT
  { row: 8, col: 14 },
  { row: 8, col: 13 },
  { row: 8, col: 12 },
  { row: 8, col: 11 },
  { row: 8, col: 10 },
  { row: 8, col: 9 },
  // 44..49: Bottom arm right column going DOWN
  { row: 9, col: 8 },
  { row: 10, col: 8 },
  { row: 11, col: 8 },
  { row: 12, col: 8 },
  { row: 13, col: 8 },
  { row: 14, col: 8 },
  // 50: Bottom edge middle (Gold home entry)
  { row: 14, col: 7 },
  // 51: Bottom-left turn before index 0
  { row: 14, col: 6 },
];

export const LUDO_START_TRACK_INDEX: Record<LudoSide, number> = {
  gold: 0,
  crimson: 26,
};

/** 8 official safe squares (4 start squares + 4 star squares) where captures cannot happen */
export const LUDO_SAFE_TRACK_INDICES = new Set<number>([0, 8, 13, 21, 26, 34, 39, 47]);

/** Star-marked neutral safe squares + inactive start safe squares */
export const LUDO_STAR_TRACK_INDICES = new Set<number>([8, 13, 21, 34, 39, 47]);

export const LUDO_HOME_STRETCH: Record<LudoSide, readonly LudoCoord[]> = {
  // Steps 51..55 going UP column 7 into center
  gold: [
    { row: 13, col: 7 },
    { row: 12, col: 7 },
    { row: 11, col: 7 },
    { row: 10, col: 7 },
    { row: 9, col: 7 },
  ],
  // Steps 51..55 going DOWN column 7 into center
  crimson: [
    { row: 1, col: 7 },
    { row: 2, col: 7 },
    { row: 3, col: 7 },
    { row: 4, col: 7 },
    { row: 5, col: 7 },
  ],
};

/** Yard (base) slot coordinates for each player's 4 pawns */
export const LUDO_BASE_SLOTS: Record<LudoSide, readonly LudoCoord[]> = {
  gold: [
    { row: 10.5, col: 1.5 },
    { row: 10.5, col: 3.5 },
    { row: 12.5, col: 1.5 },
    { row: 12.5, col: 3.5 },
  ],
  crimson: [
    { row: 1.5, col: 10.5 },
    { row: 1.5, col: 12.5 },
    { row: 3.5, col: 10.5 },
    { row: 3.5, col: 12.5 },
  ],
};

/** Center finish crown anchor coordinates */
export const LUDO_FINISH_SLOTS: Record<LudoSide, readonly LudoCoord[]> = {
  gold: [
    { row: 7.55, col: 6.55 },
    { row: 7.55, col: 7.45 },
    { row: 8.15, col: 6.75 },
    { row: 8.15, col: 7.25 },
  ],
  crimson: [
    { row: 6.45, col: 6.55 },
    { row: 6.45, col: 7.45 },
    { row: 5.85, col: 6.75 },
    { row: 5.85, col: 7.25 },
  ],
};

export const LUDO_MAX_TIMEOUTS_WO = 3;
export const LUDO_TURN_DURATION_SEC = 15;

export function opponentSideOf(side: LudoSide): LudoSide {
  return side === 'gold' ? 'crimson' : 'gold';
}

export function createInitialLudoState(): LudoGameState {
  return {
    pawns: {
      gold: [-1, -1, -1, -1],
      crimson: [-1, -1, -1, -1],
    },
    currentTurn: 'gold',
    turnPhase: 'roll',
    diceValue: null,
    consecutiveSixes: 0,
    consecutiveTimeouts: { gold: 0, crimson: 0 },
    moveCount: 0,
    winner: null,
    winReason: null,
    lastEvent: null,
  };
}

export function getMainTrackIndex(side: LudoSide, progress: number): number | null {
  if (progress < 0 || progress > 50) return null;
  return (LUDO_START_TRACK_INDEX[side] + progress) % 52;
}

export function getPawnBoardCoord(side: LudoSide, pawnIndex: number, progress: number): LudoCoord {
  if (progress < 0) {
    return LUDO_BASE_SLOTS[side][pawnIndex] || LUDO_BASE_SLOTS[side][0];
  }
  if (progress <= 50) {
    const trackIdx = (LUDO_START_TRACK_INDEX[side] + progress) % 52;
    return LUDO_MAIN_TRACK[trackIdx];
  }
  if (progress <= 55) {
    return LUDO_HOME_STRETCH[side][progress - 51];
  }
  return LUDO_FINISH_SLOTS[side][pawnIndex] || { row: 7, col: 7 };
}

export function rollCryptographicDie(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return (arr[0] % 6) + 1;
  }
  return Math.floor(Math.random() * 6) + 1;
}

export function getLegalLudoMoves(
  state: LudoGameState,
  side: LudoSide = state.currentTurn,
  dice: number | null = state.diceValue,
): LudoLegalMove[] {
  if (state.winner || !dice || dice < 1 || dice > 6) return [];
  const myPawns = state.pawns[side];
  const oppSide = opponentSideOf(side);
  const oppPawns = state.pawns[oppSide];
  const moves: LudoLegalMove[] = [];

  for (let i = 0; i < 4; i++) {
    const p = myPawns[i];
    if (p >= 56) continue;

    let toProgress: number | null = null;
    let willReleaseFromBase = false;

    if (p === -1) {
      if (dice === 6) {
        toProgress = 0;
        willReleaseFromBase = true;
      }
    } else if (p + dice <= 56) {
      toProgress = p + dice;
    }

    if (toProgress === null) continue;

    const capturedPawns: number[] = [];
    if (toProgress >= 0 && toProgress <= 50) {
      const targetTrackIdx = getMainTrackIndex(side, toProgress);
      if (targetTrackIdx !== null && !LUDO_SAFE_TRACK_INDICES.has(targetTrackIdx)) {
        for (let oi = 0; oi < 4; oi++) {
          const oppTrackIdx = getMainTrackIndex(oppSide, oppPawns[oi]);
          if (oppTrackIdx !== null && oppTrackIdx === targetTrackIdx) {
            capturedPawns.push(oi);
          }
        }
      }
    }

    const willCapture = capturedPawns.length > 0;
    const willFinish = toProgress === 56;
    const grantsExtraRoll = dice === 6 || willCapture || willFinish;

    moves.push({
      pawnIndex: i,
      fromProgress: p,
      toProgress,
      willReleaseFromBase,
      willCapture,
      capturedPawns,
      willFinish,
      grantsExtraRoll,
      targetCoord: getPawnBoardCoord(side, i, toProgress),
    });
  }

  return moves;
}

/**
 * Applies a dice roll for the current player.
 * - If no legal moves exist, automatically passes the turn to the opponent.
 * - If 3 consecutive 6s are rolled, passes the turn cleanly to prevent stalling.
 */
export function applyLudoDiceRoll(
  state: LudoGameState,
  dice: number,
  options?: { wasAuto?: boolean },
): { nextState: LudoGameState; legalMoves: LudoLegalMove[]; turnPassed: boolean } {
  if (state.winner || state.turnPhase !== 'roll') {
    return { nextState: state, legalMoves: [], turnPassed: false };
  }

  const side = state.currentTurn;
  const safeDice = Math.max(1, Math.min(6, Math.round(dice)));
  const nextSixes = safeDice === 6 ? state.consecutiveSixes + 1 : 0;
  const nextTimeouts = { ...state.consecutiveTimeouts };
  if (!options?.wasAuto) {
    nextTimeouts[side] = 0;
  }

  // Three consecutive 6s forfeit the roll to keep 1v1 matches fair and dynamic
  if (nextSixes >= 3) {
    const nextState: LudoGameState = {
      ...state,
      currentTurn: opponentSideOf(side),
      turnPhase: 'roll',
      diceValue: safeDice,
      consecutiveSixes: 0,
      consecutiveTimeouts: nextTimeouts,
      moveCount: state.moveCount + 1,
      lastEvent: {
        seq: state.moveCount + 1,
        side,
        kind: 'no_moves',
        dice: safeDice,
        wasAuto: options?.wasAuto,
      },
    };
    return { nextState, legalMoves: [], turnPassed: true };
  }

  const rolledState: LudoGameState = {
    ...state,
    turnPhase: 'move',
    diceValue: safeDice,
    consecutiveSixes: nextSixes,
    consecutiveTimeouts: nextTimeouts,
    moveCount: state.moveCount + 1,
    lastEvent: {
      seq: state.moveCount + 1,
      side,
      kind: 'roll',
      dice: safeDice,
      wasAuto: options?.wasAuto,
    },
  };

  const legalMoves = getLegalLudoMoves(rolledState, side, safeDice);

  if (legalMoves.length === 0) {
    const passedState: LudoGameState = {
      ...rolledState,
      currentTurn: opponentSideOf(side),
      turnPhase: 'roll',
      consecutiveSixes: 0,
      lastEvent: {
        seq: rolledState.moveCount,
        side,
        kind: 'no_moves',
        dice: safeDice,
        wasAuto: options?.wasAuto,
      },
    };
    return { nextState: passedState, legalMoves: [], turnPassed: true };
  }

  return { nextState: rolledState, legalMoves, turnPassed: false };
}

/**
 * Applies a validated pawn move and computes captures, extra rolls, and victory.
 */
export function applyLudoPawnMove(
  state: LudoGameState,
  pawnIndex: number,
  options?: { wasAuto?: boolean },
): {
  nextState: LudoGameState;
  move: LudoLegalMove | null;
} {
  if (state.winner || state.turnPhase !== 'move' || !state.diceValue) {
    return { nextState: state, move: null };
  }

  const side = state.currentTurn;
  const oppSide = opponentSideOf(side);
  const legal = getLegalLudoMoves(state, side, state.diceValue);
  const chosen = legal.find((m) => m.pawnIndex === pawnIndex);
  if (!chosen) {
    return { nextState: state, move: null };
  }

  const nextMyPawns: [number, number, number, number] = [...state.pawns[side]];
  const nextOppPawns: [number, number, number, number] = [...state.pawns[oppSide]];

  nextMyPawns[chosen.pawnIndex] = chosen.toProgress;
  for (const capturedIdx of chosen.capturedPawns) {
    nextOppPawns[capturedIdx] = -1;
  }

  const nextTimeouts = { ...state.consecutiveTimeouts };
  if (!options?.wasAuto) {
    nextTimeouts[side] = 0;
  }

  const allFinished = nextMyPawns.every((p) => p >= 56);
  const nextMoveCount = state.moveCount + 1;

  if (allFinished) {
    return {
      move: chosen,
      nextState: {
        ...state,
        pawns: {
          ...state.pawns,
          [side]: nextMyPawns,
          [oppSide]: nextOppPawns,
        },
        turnPhase: 'roll',
        consecutiveSixes: 0,
        consecutiveTimeouts: nextTimeouts,
        moveCount: nextMoveCount,
        winner: side,
        winReason: 'finished_all',
        lastEvent: {
          seq: nextMoveCount,
          side,
          kind: 'win',
          dice: state.diceValue,
          pawnIndex: chosen.pawnIndex,
          capturedCount: chosen.capturedPawns.length,
          wasAuto: options?.wasAuto,
        },
      },
    };
  }

  const keepTurn = chosen.grantsExtraRoll;
  const nextTurn = keepTurn ? side : oppSide;
  const nextSixes = keepTurn && state.diceValue === 6 ? state.consecutiveSixes : 0;

  const eventKind: LudoLastEvent['kind'] = chosen.willFinish
    ? 'finish'
    : chosen.willCapture
      ? 'capture'
      : 'move';

  return {
    move: chosen,
    nextState: {
      ...state,
      pawns: {
        ...state.pawns,
        [side]: nextMyPawns,
        [oppSide]: nextOppPawns,
      },
      currentTurn: nextTurn,
      turnPhase: 'roll',
      consecutiveSixes: nextSixes,
      consecutiveTimeouts: nextTimeouts,
      moveCount: nextMoveCount,
      lastEvent: {
        seq: nextMoveCount,
        side,
        kind: eventKind,
        dice: state.diceValue,
        pawnIndex: chosen.pawnIndex,
        capturedCount: chosen.capturedPawns.length,
        bonusRoll: keepTurn,
        wasAuto: options?.wasAuto,
      },
    },
  };
}

/**
 * Picks the smartest legal move for AI training or anti-stall auto-play on timeout.
 */
export function chooseSmartLudoMove(state: LudoGameState): LudoLegalMove | null {
  const legal = getLegalLudoMoves(state);
  if (legal.length === 0) return null;

  let best = legal[0];
  let bestScore = -Infinity;

  for (const m of legal) {
    let score = 0;
    if (m.willFinish) score += 1000;
    if (m.willCapture) score += 600 + m.capturedPawns.length * 150;
    if (m.willReleaseFromBase) score += 420;
    if (m.toProgress >= 51 && m.fromProgress <= 50) score += 320; // entering safe home stretch
    const targetTrack = getMainTrackIndex(state.currentTurn, m.toProgress);
    if (targetTrack !== null && LUDO_SAFE_TRACK_INDICES.has(targetTrack)) score += 140;
    score += m.toProgress * 3;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }

  return best;
}

/**
 * Handles the 15-second turn timeout anti-stall rule:
 * - Increments consecutive timeouts for currentTurn.
 * - If consecutive timeouts reach 3, declares W.O. victory for opponent.
 * - Otherwise auto-rolls (if needed) and auto-moves a valid pawn so the room never stalls.
 */
export function applyLudoTurnTimeout(state: LudoGameState): {
  nextState: LudoGameState;
  triggeredWo: boolean;
  rolledDice: number | null;
  movedPawnIndex: number | null;
} {
  if (state.winner) {
    return { nextState: state, triggeredWo: false, rolledDice: null, movedPawnIndex: null };
  }

  const side = state.currentTurn;
  const oppSide = opponentSideOf(side);
  const nextCount = (state.consecutiveTimeouts[side] || 0) + 1;
  const updatedTimeouts = {
    ...state.consecutiveTimeouts,
    [side]: nextCount,
  };

  if (nextCount >= LUDO_MAX_TIMEOUTS_WO) {
    return {
      triggeredWo: true,
      rolledDice: null,
      movedPawnIndex: null,
      nextState: {
        ...state,
        consecutiveTimeouts: updatedTimeouts,
        winner: oppSide,
        winReason: 'timeout_wo',
        moveCount: state.moveCount + 1,
        lastEvent: {
          seq: state.moveCount + 1,
          side: oppSide,
          kind: 'win',
          wasAuto: true,
        },
      },
    };
  }

  let working: LudoGameState = {
    ...state,
    consecutiveTimeouts: updatedTimeouts,
  };
  let rolledDice: number | null = working.diceValue;

  if (working.turnPhase === 'roll') {
    const d = rollCryptographicDie();
    rolledDice = d;
    const rollRes = applyLudoDiceRoll(working, d, { wasAuto: true });
    working = rollRes.nextState;
    if (rollRes.turnPassed) {
      return {
        nextState: {
          ...working,
          lastEvent: {
            seq: working.moveCount,
            side,
            kind: 'auto_timeout',
            dice: d,
            wasAuto: true,
          },
        },
        triggeredWo: false,
        rolledDice: d,
        movedPawnIndex: null,
      };
    }
  }

  const autoMove = chooseSmartLudoMove(working);
  if (!autoMove) {
    return {
      triggeredWo: false,
      rolledDice,
      movedPawnIndex: null,
      nextState: {
        ...working,
        currentTurn: oppSide,
        turnPhase: 'roll',
        consecutiveSixes: 0,
        moveCount: working.moveCount + 1,
        lastEvent: {
          seq: working.moveCount + 1,
          side,
          kind: 'auto_timeout',
          dice: rolledDice ?? undefined,
          wasAuto: true,
        },
      },
    };
  }

  const moved = applyLudoPawnMove(working, autoMove.pawnIndex, { wasAuto: true });
  return {
    nextState: moved.nextState,
    triggeredWo: false,
    rolledDice,
    movedPawnIndex: autoMove.pawnIndex,
  };
}

export function countFinishedPawns(state: LudoGameState): Record<LudoSide, number> {
  return {
    gold: state.pawns.gold.filter((p) => p >= 56).length,
    crimson: state.pawns.crimson.filter((p) => p >= 56).length,
  };
}
