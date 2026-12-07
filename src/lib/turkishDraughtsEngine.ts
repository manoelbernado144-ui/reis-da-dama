/**
 * Strict Türk Daması (Turkish Draughts) Rules Engine
 *
 * Rules implemented 100% faithfully:
 * 1. Monochrome 8x8 board (all 64 squares playable; no checkered pattern).
 * 2. Initial setup: 16 pieces per player on rows 1 & 2 (black) and rows 5 & 6 (white).
 *    Back rows (0, 7) and center rows (3, 4) start empty.
 * 3. Common piece (man) moves 1 square orthogonally: forward, left, or right (never backward or diagonally).
 * 4. Common piece captures orthogonally (forward, left, right) over 1 adjacent opponent piece
 *    onto an empty square immediately behind. Captured pieces are removed IMMEDIATELY on each jump.
 * 5. Law of Majority: If captures exist, capturing is mandatory and the player MUST choose a path
 *    that captures the maximum possible number of opponent pieces.
 * 6. Promotion (Dama / King): Reaching the opponent's back rank promotes the piece to a Flying King.
 *    A King moves and captures any number of free orthogonal squares (like a Chess Rook),
 *    may turn 90 degrees during chain captures, and may NEVER reverse 180 degrees immediately.
 * 7. Victory conditions: All opponent pieces captured, opponent has zero legal moves (blocked),
 *    or only 1 common piece remains against a King (1 man vs King = King wins immediately).
 */

export type TurkishSide = 'white' | 'black';

export interface TurkishPiece {
  id: string;
  side: TurkishSide;
  king: boolean;
}

export type TurkishBoard = (TurkishPiece | null)[][];

export interface BoardPos {
  row: number;
  col: number;
}

export interface CaptureStep {
  from: BoardPos;
  to: BoardPos;
  capturedPos: BoardPos;
  capturedPieceId: string;
  dir: { dr: number; dc: number };
  promoted: boolean;
}

export interface MoveSequence {
  from: BoardPos;
  steps: CaptureStep[];
  /** For non-capture single moves */
  simpleTo?: BoardPos;
  promoted?: boolean;
  captureCount: number;
}

export interface TurkishGameState {
  board: TurkishBoard;
  currentTurn: TurkishSide;
  /** If player is mid-chain-capture, piece at this square must finish the chain */
  chainPos: BoardPos | null;
  /** Last direction taken by a flying king in the current chain (to forbid 180° reversal) */
  chainLastDir: { dr: number; dc: number } | null;
  /** Remaining required captures from chainPos so Law of Majority is enforced mid-chain */
  lastMove: {
    from: BoardPos;
    to: BoardPos;
    capturedPos?: BoardPos | null;
    side: TurkishSide;
    pieceId: string;
  } | null;
  capturedByWhite: number;
  capturedByBlack: number;
  moveCount: number;
  winner: TurkishSide | null;
  winReason: 'all_captured' | 'blocked' | 'king_vs_single_man' | 'timeout' | 'resign' | null;
}

const ALL_ORTHO_DIRS: ReadonlyArray<{ dr: number; dc: number }> = [
  { dr: -1, dc: 0 }, // up
  { dr: 1, dc: 0 },  // down
  { dr: 0, dc: -1 }, // left
  { dr: 0, dc: 1 },  // right
];

function getManDirs(side: TurkishSide): ReadonlyArray<{ dr: number; dc: number }> {
  // White starts at rows 5 & 6 and advances toward row 0 (up)
  // Black starts at rows 1 & 2 and advances toward row 7 (down)
  return side === 'white'
    ? [
        { dr: -1, dc: 0 },
        { dr: 0, dc: -1 },
        { dr: 0, dc: 1 },
      ]
    : [
        { dr: 1, dc: 0 },
        { dr: 0, dc: -1 },
        { dr: 0, dc: 1 },
      ];
}

export function isInsideBoard(row: number, col: number): boolean {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}

export function isPromotionRow(side: TurkishSide, row: number): boolean {
  return side === 'white' ? row === 0 : row === 7;
}

export function opponentOf(side: TurkishSide): TurkishSide {
  return side === 'white' ? 'black' : 'white';
}

export function cloneBoard(board: TurkishBoard): TurkishBoard {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function createInitialBoard(): TurkishBoard {
  const board: TurkishBoard = Array.from({ length: 8 }, () =>
    Array.from({ length: 8 }, () => null),
  );

  let blackIdx = 1;
  for (const row of [1, 2]) {
    for (let col = 0; col < 8; col++) {
      board[row][col] = { id: `b-${blackIdx++}`, side: 'black', king: false };
    }
  }

  let whiteIdx = 1;
  for (const row of [5, 6]) {
    for (let col = 0; col < 8; col++) {
      board[row][col] = { id: `w-${whiteIdx++}`, side: 'white', king: false };
    }
  }

  return board;
}

export function createInitialGameState(): TurkishGameState {
  return {
    board: createInitialBoard(),
    currentTurn: 'white',
    chainPos: null,
    chainLastDir: null,
    lastMove: null,
    capturedByWhite: 0,
    capturedByBlack: 0,
    moveCount: 0,
    winner: null,
    winReason: null,
  };
}

/**
 * Recursively computes ALL maximal capture sequences starting from (row, col).
 * Captured opponent pieces are removed IMMEDIATELY from the simulated board at each jump,
 * strictly enforcing Türk Daması's immediate-removal & no-180°-king-reversal rules.
 */
function findCaptureSequencesFrom(
  board: TurkishBoard,
  row: number,
  col: number,
  piece: TurkishPiece,
  lastDir: { dr: number; dc: number } | null,
): CaptureStep[][] {
  const results: CaptureStep[][] = [];

  if (!piece.king) {
    const dirs = getManDirs(piece.side);
    for (const dir of dirs) {
      const midR = row + dir.dr;
      const midC = col + dir.dc;
      const landR = row + dir.dr * 2;
      const landC = col + dir.dc * 2;

      if (!isInsideBoard(landR, landC)) continue;
      const midPiece = board[midR][midC];
      if (!midPiece || midPiece.side === piece.side) continue;
      if (board[landR][landC] !== null) continue;

      // Apply jump with IMMEDIATE removal of captured piece
      const nextBoard = cloneBoard(board);
      const promoted = isPromotionRow(piece.side, landR);
      const movedPiece: TurkishPiece = { ...piece, king: piece.king || promoted };
      nextBoard[row][col] = null;
      nextBoard[midR][midC] = null;
      nextBoard[landR][landC] = movedPiece;

      const step: CaptureStep = {
        from: { row, col },
        to: { row: landR, col: landC },
        capturedPos: { row: midR, col: midC },
        capturedPieceId: midPiece.id,
        dir,
        promoted,
      };

      const continuations = findCaptureSequencesFrom(
        nextBoard,
        landR,
        landC,
        movedPiece,
        promoted ? dir : null,
      );

      if (continuations.length === 0) {
        results.push([step]);
      } else {
        for (const cont of continuations) {
          results.push([step, ...cont]);
        }
      }
    }
  } else {
    // Flying King (Dama): orthogonal capture along any distance, 90° turns allowed, NO 180° reversal
    for (const dir of ALL_ORTHO_DIRS) {
      if (lastDir && dir.dr === -lastDir.dr && dir.dc === -lastDir.dc) {
        continue; // 180-degree reversal is strictly forbidden in Türk Daması
      }

      let r = row + dir.dr;
      let c = col + dir.dc;
      // Slide over empty squares until hitting the first piece
      while (isInsideBoard(r, c) && board[r][c] === null) {
        r += dir.dr;
        c += dir.dc;
      }

      if (!isInsideBoard(r, c)) continue;
      const targetPiece = board[r][c];
      if (!targetPiece || targetPiece.side === piece.side) continue;

      // Found an opponent piece at (r, c); king may land on ANY consecutive empty square beyond it
      let landR = r + dir.dr;
      let landC = c + dir.dc;
      while (isInsideBoard(landR, landC) && board[landR][landC] === null) {
        const nextBoard = cloneBoard(board);
        const movedKing: TurkishPiece = { ...piece, king: true };
        nextBoard[row][col] = null;
        nextBoard[r][c] = null; // Immediate removal
        nextBoard[landR][landC] = movedKing;

        const step: CaptureStep = {
          from: { row, col },
          to: { row: landR, col: landC },
          capturedPos: { row: r, col: c },
          capturedPieceId: targetPiece.id,
          dir,
          promoted: false,
        };

        const continuations = findCaptureSequencesFrom(
          nextBoard,
          landR,
          landC,
          movedKing,
          dir,
        );

        if (continuations.length === 0) {
          results.push([step]);
        } else {
          for (const cont of continuations) {
            results.push([step, ...cont]);
          }
        }

        landR += dir.dr;
        landC += dir.dc;
      }
    }
  }

  return results;
}

/**
 * Computes ALL legal moves (enforcing Law of Majority and active chain locks).
 * If any captures exist, ONLY sequences with the maximum capture count are returned.
 */
export function getLegalMoveSequences(state: TurkishGameState): {
  mustCapture: boolean;
  maxCaptureCount: number;
  sequences: MoveSequence[];
} {
  if (state.winner) {
    return { mustCapture: false, maxCaptureCount: 0, sequences: [] };
  }

  const { board, currentTurn, chainPos, chainLastDir } = state;

  // Mid-chain capture: only continuations from chainPos with maximum remaining captures are legal
  if (chainPos) {
    const piece = board[chainPos.row]?.[chainPos.col];
    if (!piece || piece.side !== currentTurn) {
      return { mustCapture: false, maxCaptureCount: 0, sequences: [] };
    }
    const rawSeqs = findCaptureSequencesFrom(
      board,
      chainPos.row,
      chainPos.col,
      piece,
      chainLastDir,
    );
    let maxCap = 0;
    for (const seq of rawSeqs) {
      if (seq.length > maxCap) maxCap = seq.length;
    }
    const best = rawSeqs
      .filter((s) => s.length === maxCap && maxCap > 0)
      .map(
        (steps): MoveSequence => ({
          from: { ...chainPos },
          steps,
          captureCount: steps.length,
        }),
      );
    return { mustCapture: maxCap > 0, maxCaptureCount: maxCap, sequences: best };
  }

  // Normal turn start: evaluate ALL captures across ALL pieces of currentTurn
  const allCaptureSeqs: MoveSequence[] = [];
  let maxCap = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece.side !== currentTurn) continue;
      const rawSeqs = findCaptureSequencesFrom(board, r, c, piece, null);
      for (const steps of rawSeqs) {
        if (steps.length > maxCap) maxCap = steps.length;
        allCaptureSeqs.push({
          from: { row: r, col: c },
          steps,
          captureCount: steps.length,
        });
      }
    }
  }

  if (maxCap > 0) {
    // LAW OF MAJORITY: strictly keep only sequences that capture the maximum number of pieces
    const majoritySeqs = allCaptureSeqs.filter((s) => s.captureCount === maxCap);
    return { mustCapture: true, maxCaptureCount: maxCap, sequences: majoritySeqs };
  }

  // No captures exist: generate non-capture orthogonal moves
  const quietMoves: MoveSequence[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece.side !== currentTurn) continue;

      if (!piece.king) {
        for (const dir of getManDirs(piece.side)) {
          const nr = r + dir.dr;
          const nc = c + dir.dc;
          if (!isInsideBoard(nr, nc) || board[nr][nc] !== null) continue;
          quietMoves.push({
            from: { row: r, col: c },
            steps: [],
            simpleTo: { row: nr, col: nc },
            promoted: isPromotionRow(piece.side, nr),
            captureCount: 0,
          });
        }
      } else {
        for (const dir of ALL_ORTHO_DIRS) {
          let nr = r + dir.dr;
          let nc = c + dir.dc;
          while (isInsideBoard(nr, nc) && board[nr][nc] === null) {
            quietMoves.push({
              from: { row: r, col: c },
              steps: [],
              simpleTo: { row: nr, col: nc },
              promoted: false,
              captureCount: 0,
            });
            nr += dir.dr;
            nc += dir.dc;
          }
        }
      }
    }
  }

  return { mustCapture: false, maxCaptureCount: 0, sequences: quietMoves };
}

export interface NextStepOption {
  from: BoardPos;
  to: BoardPos;
  isCapture: boolean;
  capturedPos?: BoardPos;
  dir?: { dr: number; dc: number };
  promoted: boolean;
  totalChainCaptures: number;
}

/**
 * Returns deduplicated immediate step options (single move or next jump in a max-capture chain)
 * for a specific square (fromRow, fromCol).
 */
export function getImmediateStepsForSquare(
  state: TurkishGameState,
  fromRow: number,
  fromCol: number,
): NextStepOption[] {
  const { mustCapture, sequences } = getLegalMoveSequences(state);
  const matching = sequences.filter(
    (s) => s.from.row === fromRow && s.from.col === fromCol,
  );

  const byDest = new Map<string, NextStepOption>();
  for (const seq of matching) {
    if (mustCapture && seq.steps.length > 0) {
      const first = seq.steps[0];
      const key = `${first.to.row},${first.to.col}`;
      if (!byDest.has(key)) {
        byDest.set(key, {
          from: { row: fromRow, col: fromCol },
          to: first.to,
          isCapture: true,
          capturedPos: first.capturedPos,
          dir: first.dir,
          promoted: first.promoted,
          totalChainCaptures: seq.captureCount,
        });
      }
    } else if (!mustCapture && seq.simpleTo) {
      const key = `${seq.simpleTo.row},${seq.simpleTo.col}`;
      if (!byDest.has(key)) {
        byDest.set(key, {
          from: { row: fromRow, col: fromCol },
          to: seq.simpleTo,
          isCapture: false,
          promoted: Boolean(seq.promoted),
          totalChainCaptures: 0,
        });
      }
    }
  }

  return Array.from(byDest.values());
}

/**
 * Returns the set of square keys ("r,c") that contain pieces allowed to move right now.
 */
export function getMovablePieceKeys(state: TurkishGameState): Set<string> {
  const { sequences } = getLegalMoveSequences(state);
  const set = new Set<string>();
  for (const seq of sequences) {
    set.add(`${seq.from.row},${seq.from.col}`);
  }
  return set;
}

export function countPieces(board: TurkishBoard): {
  whiteMen: number;
  whiteKings: number;
  blackMen: number;
  blackKings: number;
} {
  let whiteMen = 0;
  let whiteKings = 0;
  let blackMen = 0;
  let blackKings = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      if (p.side === 'white') {
        if (p.king) whiteKings++;
        else whiteMen++;
      } else {
        if (p.king) blackKings++;
        else blackMen++;
      }
    }
  }
  return { whiteMen, whiteKings, blackMen, blackKings };
}

/**
 * Evaluates official Türk Daması victory conditions after a turn ends.
 */
export function evaluateWinner(state: TurkishGameState): {
  winner: TurkishSide | null;
  winReason: TurkishGameState['winReason'];
} {
  if (state.winner) {
    return { winner: state.winner, winReason: state.winReason };
  }

  const counts = countPieces(state.board);
  const whiteTotal = counts.whiteMen + counts.whiteKings;
  const blackTotal = counts.blackMen + counts.blackKings;

  // 1. All opponent pieces captured
  if (blackTotal === 0) return { winner: 'white', winReason: 'all_captured' };
  if (whiteTotal === 0) return { winner: 'black', winReason: 'all_captured' };

  // 2. Türk Daması rule: 1 common piece remaining vs a King => King wins immediately
  if (blackTotal === 1 && counts.blackMen === 1 && counts.whiteKings >= 1) {
    return { winner: 'white', winReason: 'king_vs_single_man' };
  }
  if (whiteTotal === 1 && counts.whiteMen === 1 && counts.blackKings >= 1) {
    return { winner: 'black', winReason: 'king_vs_single_man' };
  }

  // 3. Current turn player has zero legal moves (blocked)
  const { sequences } = getLegalMoveSequences(state);
  if (sequences.length === 0) {
    return { winner: opponentOf(state.currentTurn), winReason: 'blocked' };
  }

  return { winner: null, winReason: null };
}

/**
 * Executes ONE validated step (either a simple move or one capture jump in a sequence).
 * Immediately removes the captured piece from the board.
 * If more mandatory jumps exist in the chain, keeps the turn on the same player and locks `chainPos`.
 */
export function applyTurkishStep(
  state: TurkishGameState,
  from: BoardPos,
  to: BoardPos,
): {
  ok: boolean;
  nextState: TurkishGameState;
  wasCapture: boolean;
  wasPromotion: boolean;
  chainContinues: boolean;
} {
  if (state.winner) {
    return {
      ok: false,
      nextState: state,
      wasCapture: false,
      wasPromotion: false,
      chainContinues: false,
    };
  }

  const options = getImmediateStepsForSquare(state, from.row, from.col);
  const chosen = options.find((opt) => opt.to.row === to.row && opt.to.col === to.col);
  if (!chosen) {
    return {
      ok: false,
      nextState: state,
      wasCapture: false,
      wasPromotion: false,
      chainContinues: false,
    };
  }

  const nextBoard = cloneBoard(state.board);
  const piece = nextBoard[from.row][from.col];
  if (!piece || piece.side !== state.currentTurn) {
    return {
      ok: false,
      nextState: state,
      wasCapture: false,
      wasPromotion: false,
      chainContinues: false,
    };
  }

  const wasPromotion = !piece.king && chosen.promoted;
  const movedPiece: TurkishPiece = { ...piece, king: piece.king || wasPromotion };

  nextBoard[from.row][from.col] = null;
  if (chosen.isCapture && chosen.capturedPos) {
    // Immediate capture removal on each jump
    nextBoard[chosen.capturedPos.row][chosen.capturedPos.col] = null;
  }
  nextBoard[to.row][to.col] = movedPiece;

  const capturedByWhite =
    state.capturedByWhite + (chosen.isCapture && state.currentTurn === 'white' ? 1 : 0);
  const capturedByBlack =
    state.capturedByBlack + (chosen.isCapture && state.currentTurn === 'black' ? 1 : 0);

  // Check whether this piece MUST continue a mandatory chain capture
  let chainContinues = false;
  if (chosen.isCapture) {
    const nextDirForKing = movedPiece.king ? chosen.dir ?? null : null;
    const further = findCaptureSequencesFrom(
      nextBoard,
      to.row,
      to.col,
      movedPiece,
      nextDirForKing,
    );
    if (further.length > 0) {
      chainContinues = true;
      const midChainState: TurkishGameState = {
        board: nextBoard,
        currentTurn: state.currentTurn,
        chainPos: { row: to.row, col: to.col },
        chainLastDir: nextDirForKing,
        lastMove: {
          from,
          to,
          capturedPos: chosen.capturedPos ?? null,
          side: state.currentTurn,
          pieceId: movedPiece.id,
        },
        capturedByWhite,
        capturedByBlack,
        moveCount: state.moveCount + 1,
        winner: null,
        winReason: null,
      };
      return {
        ok: true,
        nextState: midChainState,
        wasCapture: true,
        wasPromotion,
        chainContinues: true,
      };
    }
  }

  // Turn ends -> switch to opponent and check victory conditions
  const endedTurnState: TurkishGameState = {
    board: nextBoard,
    currentTurn: opponentOf(state.currentTurn),
    chainPos: null,
    chainLastDir: null,
    lastMove: {
      from,
      to,
      capturedPos: chosen.capturedPos ?? null,
      side: state.currentTurn,
      pieceId: movedPiece.id,
    },
    capturedByWhite,
    capturedByBlack,
    moveCount: state.moveCount + 1,
    winner: null,
    winReason: null,
  };

  const verdict = evaluateWinner(endedTurnState);
  if (verdict.winner) {
    endedTurnState.winner = verdict.winner;
    endedTurnState.winReason = verdict.winReason;
  }

  return {
    ok: true,
    nextState: endedTurnState,
    wasCapture: chosen.isCapture,
    wasPromotion,
    chainContinues: false,
  };
}

/**
 * Selects a strong tactical next step for solo/practice AI opponent (respects 100% of Türk Daması rules).
 */
export function chooseTurkishAiNextStep(state: TurkishGameState): {
  from: BoardPos;
  to: BoardPos;
} | null {
  const { mustCapture, sequences } = getLegalMoveSequences(state);
  if (sequences.length === 0) return null;

  const aiSide = state.currentTurn;
  let bestScore = -Infinity;
  let bestChoice: { from: BoardPos; to: BoardPos } | null = null;

  const candidates = new Map<string, { from: BoardPos; to: BoardPos; seq: MoveSequence }>();
  for (const seq of sequences) {
    const to = mustCapture && seq.steps.length > 0 ? seq.steps[0].to : seq.simpleTo;
    if (!to) continue;
    const key = `${seq.from.row},${seq.from.col}->${to.row},${to.col}`;
    if (!candidates.has(key)) {
      candidates.set(key, { from: seq.from, to, seq });
    }
  }

  for (const cand of candidates.values()) {
    const res = applyTurkishStep(state, cand.from, cand.to);
    if (!res.ok) continue;

    let score = 0;
    if (res.nextState.winner === aiSide) {
      score += 10000;
    } else if (res.nextState.winner === opponentOf(aiSide)) {
      score -= 10000;
    }

    if (res.wasCapture) score += 250;
    if (res.wasPromotion) score += 450;

    // Evaluate material & positional advancement
    const counts = countPieces(res.nextState.board);
    const myMat =
      aiSide === 'white'
        ? counts.whiteMen * 100 + counts.whiteKings * 420
        : counts.blackMen * 100 + counts.blackKings * 420;
    const oppMat =
      aiSide === 'white'
        ? counts.blackMen * 100 + counts.blackKings * 420
        : counts.whiteMen * 100 + counts.whiteKings * 420;
    score += myMat - oppMat;

    // Forward advancement & center control bonus
    const progress = aiSide === 'white' ? 7 - cand.to.row : cand.to.row;
    score += progress * 8;
    score += (3.5 - Math.abs(3.5 - cand.to.col)) * 4;

    // 1-ply danger check: penalize moves that hand opponent a big capture next turn
    if (!res.chainContinues && !res.nextState.winner) {
      const oppReply = getLegalMoveSequences(res.nextState);
      if (oppReply.mustCapture) {
        score -= oppReply.maxCaptureCount * 165;
      }
    }

    // Tiny tie-breaking jitter so practice matches feel varied
    score += Math.random() * 6;

    if (score > bestScore) {
      bestScore = score;
      bestChoice = { from: cand.from, to: cand.to };
    }
  }

  return bestChoice;
}

export function formatSquareCoord(pos: BoardPos): string {
  const file = String.fromCharCode(65 + pos.col); // A..H
  const rank = 8 - pos.row; // 8..1
  return `${file}${rank}`;
}
