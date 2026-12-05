export type ChessPiece =
  | 'wK'
  | 'wQ'
  | 'wR'
  | 'wB'
  | 'wN'
  | 'wP'
  | 'bK'
  | 'bQ'
  | 'bR'
  | 'bB'
  | 'bN'
  | 'bP';

export type ChessPromotionPiece = 'Q' | 'R' | 'B' | 'N';

export interface ChessMove {
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  isCapture?: boolean;
  isCastle?: 'K' | 'Q';
  isEnPassant?: boolean;
  promotion?: ChessPromotionPiece;
}

export interface ChessState {
  board: (ChessPiece | null)[][];
  turn: 1 | 2;
  castling: {
    wK: boolean;
    wQ: boolean;
    bK: boolean;
    bQ: boolean;
  };
  enPassant: { r: number; c: number } | null;
  inCheckSlot: 1 | 2 | null;
  lastMove: { fromR: number; fromC: number; toR: number; toC: number } | null;
  capturedBy1: ChessPiece[];
  capturedBy2: ChessPiece[];
  clockP1Seconds: number;
  clockP2Seconds: number;
  positionHistory: string[];
  winnerSlot: 1 | 2 | 0 | null;
  winReason: string | null;
}

export const INITIAL_CHESS_CLOCK_SECONDS = 600; // 10 minutes per player

export function computeChessPositionKey(
  board: (ChessPiece | null)[][],
  turn: 1 | 2,
  castling: ChessState['castling'],
  enPassant: ChessState['enPassant'],
): string {
  const boardStr = board
    .map((row) => row.map((cell) => cell ?? '.').join(','))
    .join('/');
  const castleStr = `${castling.wK ? 'K' : ''}${castling.wQ ? 'Q' : ''}${castling.bK ? 'k' : ''}${castling.bQ ? 'q' : ''}`;
  const epStr = enPassant ? `${enPassant.r},${enPassant.c}` : '-';
  return `${boardStr}|${turn}|${castleStr}|${epStr}`;
}

export function createInitialChessState(): ChessState {
  const board: (ChessPiece | null)[][] = [
    ['bR', 'bN', 'bB', 'bQ', 'bK', 'bB', 'bN', 'bR'],
    ['bP', 'bP', 'bP', 'bP', 'bP', 'bP', 'bP', 'bP'],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    ['wP', 'wP', 'wP', 'wP', 'wP', 'wP', 'wP', 'wP'],
    ['wR', 'wN', 'wB', 'wQ', 'wK', 'wB', 'wN', 'wR'],
  ];
  const castling = { wK: true, wQ: true, bK: true, bQ: true };

  return {
    board,
    turn: 1,
    castling,
    enPassant: null,
    inCheckSlot: null,
    lastMove: null,
    capturedBy1: [],
    capturedBy2: [],
    clockP1Seconds: INITIAL_CHESS_CLOCK_SECONDS,
    clockP2Seconds: INITIAL_CHESS_CLOCK_SECONDS,
    positionHistory: [computeChessPositionKey(board, 1, castling, null)],
    winnerSlot: null,
    winReason: null,
  };
}

export function isChessPieceOfSlot(piece: ChessPiece | null, slot: 1 | 2): boolean {
  if (!piece) return false;
  return slot === 1 ? piece.startsWith('w') : piece.startsWith('b');
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function cloneBoard(board: (ChessPiece | null)[][]): (ChessPiece | null)[][] {
  return board.map((row) => [...row]);
}

function pieceValue(piece: ChessPiece | null): number {
  if (!piece) return 0;
  switch (piece[1]) {
    case 'P':
      return 10;
    case 'N':
    case 'B':
      return 30;
    case 'R':
      return 50;
    case 'Q':
      return 90;
    case 'K':
      return 900;
    default:
      return 0;
  }
}

export function isSquareAttacked(
  board: (ChessPiece | null)[][],
  targetR: number,
  targetC: number,
  bySlot: 1 | 2,
): boolean {
  const pawnDir = bySlot === 1 ? -1 : 1;
  const enemyPawn: ChessPiece = bySlot === 1 ? 'wP' : 'bP';
  for (const dc of [-1, 1]) {
    const pr = targetR - pawnDir;
    const pc = targetC + dc;
    if (inBounds(pr, pc) && board[pr][pc] === enemyPawn) return true;
  }

  const enemyKnight: ChessPiece = bySlot === 1 ? 'wN' : 'bN';
  const knightOffsets = [
    [-2, -1],
    [-2, 1],
    [-1, -2],
    [-1, 2],
    [1, -2],
    [1, 2],
    [2, -1],
    [2, 1],
  ];
  for (const [dr, dc] of knightOffsets) {
    const nr = targetR + dr;
    const nc = targetC + dc;
    if (inBounds(nr, nc) && board[nr][nc] === enemyKnight) return true;
  }

  const enemyKing: ChessPiece = bySlot === 1 ? 'wK' : 'bK';
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const kr = targetR + dr;
      const kc = targetC + dc;
      if (inBounds(kr, kc) && board[kr][kc] === enemyKing) return true;
    }
  }

  const enemyRook: ChessPiece = bySlot === 1 ? 'wR' : 'bR';
  const enemyQueen: ChessPiece = bySlot === 1 ? 'wQ' : 'bQ';
  const enemyBishop: ChessPiece = bySlot === 1 ? 'wB' : 'bB';

  const orthoDirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (const [dr, dc] of orthoDirs) {
    let r = targetR + dr;
    let c = targetC + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p === enemyRook || p === enemyQueen) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  const diagDirs = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  for (const [dr, dc] of diagDirs) {
    let r = targetR + dr;
    let c = targetC + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p === enemyBishop || p === enemyQueen) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  return false;
}

export function isKingInCheck(board: (ChessPiece | null)[][], slot: 1 | 2): boolean {
  const kingPiece: ChessPiece = slot === 1 ? 'wK' : 'bK';
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (board[r][c] === kingPiece) {
        return isSquareAttacked(board, r, c, slot === 1 ? 2 : 1);
      }
    }
  }
  return false;
}

function getPseudoMovesForSquare(
  state: ChessState,
  r: number,
  c: number,
  slot: 1 | 2,
): ChessMove[] {
  const piece = state.board[r][c];
  if (!piece || !isChessPieceOfSlot(piece, slot)) return [];
  const kind = piece[1];
  const moves: ChessMove[] = [];

  if (kind === 'P') {
    const dir = slot === 1 ? -1 : 1;
    const startRow = slot === 1 ? 6 : 1;
    const promoRow = slot === 1 ? 0 : 7;

    const r1 = r + dir;
    if (inBounds(r1, c) && !state.board[r1][c]) {
      moves.push({
        fromR: r,
        fromC: c,
        toR: r1,
        toC: c,
        promotion: r1 === promoRow ? 'Q' : undefined,
      });
      const r2 = r + dir * 2;
      if (r === startRow && inBounds(r2, c) && !state.board[r2][c]) {
        moves.push({ fromR: r, fromC: c, toR: r2, toC: c });
      }
    }

    for (const dc of [-1, 1]) {
      const cr = r + dir;
      const cc = c + dc;
      if (!inBounds(cr, cc)) continue;
      const target = state.board[cr][cc];
      if (target && !isChessPieceOfSlot(target, slot)) {
        moves.push({
          fromR: r,
          fromC: c,
          toR: cr,
          toC: cc,
          isCapture: true,
          promotion: cr === promoRow ? 'Q' : undefined,
        });
      } else if (state.enPassant && state.enPassant.r === cr && state.enPassant.c === cc) {
        moves.push({
          fromR: r,
          fromC: c,
          toR: cr,
          toC: cc,
          isCapture: true,
          isEnPassant: true,
        });
      }
    }
    return moves;
  }

  if (kind === 'N') {
    const offsets = [
      [-2, -1],
      [-2, 1],
      [-1, -2],
      [-1, 2],
      [1, -2],
      [1, 2],
      [2, -1],
      [2, 1],
    ];
    for (const [dr, dc] of offsets) {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const target = state.board[nr][nc];
      if (!target || !isChessPieceOfSlot(target, slot)) {
        moves.push({
          fromR: r,
          fromC: c,
          toR: nr,
          toC: nc,
          isCapture: Boolean(target),
        });
      }
    }
    return moves;
  }

  if (kind === 'B' || kind === 'R' || kind === 'Q') {
    const dirs: number[][] = [];
    if (kind === 'B' || kind === 'Q') {
      dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    }
    if (kind === 'R' || kind === 'Q') {
      dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    }
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const target = state.board[nr][nc];
        if (!target) {
          moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
        } else {
          if (!isChessPieceOfSlot(target, slot)) {
            moves.push({ fromR: r, fromC: c, toR: nr, toC: nc, isCapture: true });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
    return moves;
  }

  if (kind === 'K') {
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const target = state.board[nr][nc];
        if (!target || !isChessPieceOfSlot(target, slot)) {
          moves.push({
            fromR: r,
            fromC: c,
            toR: nr,
            toC: nc,
            isCapture: Boolean(target),
          });
        }
      }
    }

    const opp: 1 | 2 = slot === 1 ? 2 : 1;
    const homeRow = slot === 1 ? 7 : 0;
    const canK = slot === 1 ? state.castling.wK : state.castling.bK;
    const canQ = slot === 1 ? state.castling.wQ : state.castling.bQ;

    if (r === homeRow && c === 4 && !isSquareAttacked(state.board, homeRow, 4, opp)) {
      if (
        canK &&
        !state.board[homeRow][5] &&
        !state.board[homeRow][6] &&
        state.board[homeRow][7] === (slot === 1 ? 'wR' : 'bR') &&
        !isSquareAttacked(state.board, homeRow, 5, opp) &&
        !isSquareAttacked(state.board, homeRow, 6, opp)
      ) {
        moves.push({ fromR: homeRow, fromC: 4, toR: homeRow, toC: 6, isCastle: 'K' });
      }
      if (
        canQ &&
        !state.board[homeRow][3] &&
        !state.board[homeRow][2] &&
        !state.board[homeRow][1] &&
        state.board[homeRow][0] === (slot === 1 ? 'wR' : 'bR') &&
        !isSquareAttacked(state.board, homeRow, 3, opp) &&
        !isSquareAttacked(state.board, homeRow, 2, opp)
      ) {
        moves.push({ fromR: homeRow, fromC: 4, toR: homeRow, toC: 2, isCastle: 'Q' });
      }
    }
  }

  return moves;
}

function simulateMoveOnBoard(
  board: (ChessPiece | null)[][],
  move: ChessMove,
  slot: 1 | 2,
): (ChessPiece | null)[][] {
  const next = cloneBoard(board);
  const piece = next[move.fromR][move.fromC];
  next[move.fromR][move.fromC] = null;

  if (move.isEnPassant) {
    next[move.fromR][move.toC] = null;
  }
  if (move.isCastle === 'K') {
    const rook = next[move.fromR][7];
    next[move.fromR][7] = null;
    next[move.fromR][5] = rook;
  } else if (move.isCastle === 'Q') {
    const rook = next[move.fromR][0];
    next[move.fromR][0] = null;
    next[move.fromR][3] = rook;
  }

  let placed = piece;
  if (move.promotion && piece && piece[1] === 'P') {
    const prefix = slot === 1 ? 'w' : 'b';
    const promo =
      move.promotion === 'R' || move.promotion === 'B' || move.promotion === 'N'
        ? move.promotion
        : 'Q';
    placed = `${prefix}${promo}` as ChessPiece;
  }
  next[move.toR][move.toC] = placed;
  return next;
}

export function getLegalChessMoves(state: ChessState, slot: 1 | 2): ChessMove[] {
  const legal: ChessMove[] = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (!isChessPieceOfSlot(state.board[r][c], slot)) continue;
      const pseudo = getPseudoMovesForSquare(state, r, c, slot);
      for (const m of pseudo) {
        const simBoard = simulateMoveOnBoard(state.board, m, slot);
        if (!isKingInCheck(simBoard, slot)) {
          legal.push(m);
        }
      }
    }
  }
  return legal;
}

function hasOnlyInsufficientMaterial(board: (ChessPiece | null)[][]): boolean {
  const nonKings: ChessPiece[] = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (p && p[1] !== 'K') nonKings.push(p);
    }
  }
  if (nonKings.length === 0) return true;
  if (nonKings.length === 1 && (nonKings[0][1] === 'N' || nonKings[0][1] === 'B')) return true;
  return false;
}

export function applyChessMove(
  state: ChessState,
  slot: 1 | 2,
  fromR: number,
  fromC: number,
  toR: number,
  toC: number,
  promotionChoice?: ChessPromotionPiece,
): { valid: boolean; isGoodMove: boolean } {
  if (state.turn !== slot || state.winnerSlot !== null) {
    return { valid: false, isGoodMove: false };
  }
  const legal = getLegalChessMoves(state, slot);
  const chosen = legal.find(
    (m) => m.fromR === fromR && m.fromC === fromC && m.toR === toR && m.toC === toC,
  );
  if (!chosen) return { valid: false, isGoodMove: false };

  const effectiveMove: ChessMove = chosen.promotion
    ? {
        ...chosen,
        promotion:
          promotionChoice === 'R' ||
          promotionChoice === 'B' ||
          promotionChoice === 'N' ||
          promotionChoice === 'Q'
            ? promotionChoice
            : 'Q',
      }
    : chosen;

  const movingPiece = state.board[fromR][fromC]!;
  let capturedPiece = state.board[toR][toC];
  if (effectiveMove.isEnPassant) {
    capturedPiece = state.board[fromR][toC];
  }

  state.board = simulateMoveOnBoard(state.board, effectiveMove, slot);

  if (capturedPiece) {
    if (slot === 1) state.capturedBy1.push(capturedPiece);
    else state.capturedBy2.push(capturedPiece);
  }

  // Update castling rights
  if (movingPiece === 'wK') {
    state.castling.wK = false;
    state.castling.wQ = false;
  } else if (movingPiece === 'bK') {
    state.castling.bK = false;
    state.castling.bQ = false;
  } else if (movingPiece === 'wR') {
    if (fromR === 7 && fromC === 7) state.castling.wK = false;
    if (fromR === 7 && fromC === 0) state.castling.wQ = false;
  } else if (movingPiece === 'bR') {
    if (fromR === 0 && fromC === 7) state.castling.bK = false;
    if (fromR === 0 && fromC === 0) state.castling.bQ = false;
  }
  if (toR === 0 && toC === 7) state.castling.bK = false;
  if (toR === 0 && toC === 0) state.castling.bQ = false;
  if (toR === 7 && toC === 7) state.castling.wK = false;
  if (toR === 7 && toC === 0) state.castling.wQ = false;

  // Update enPassant target
  if (movingPiece[1] === 'P' && Math.abs(toR - fromR) === 2) {
    state.enPassant = { r: (fromR + toR) / 2, c: fromC };
  } else {
    state.enPassant = null;
  }

  state.lastMove = { fromR, fromC, toR, toC };

  const nextSlot: 1 | 2 = slot === 1 ? 2 : 1;
  const oppInCheck = isKingInCheck(state.board, nextSlot);
  state.inCheckSlot = oppInCheck ? nextSlot : null;

  const isGoodMove =
    Boolean(capturedPiece && pieceValue(capturedPiece) >= 10) ||
    oppInCheck ||
    Boolean(effectiveMove.promotion) ||
    Boolean(effectiveMove.isCastle);

  const oppMoves = getLegalChessMoves({ ...state, turn: nextSlot }, nextSlot);
  if (oppMoves.length === 0) {
    if (oppInCheck) {
      state.winnerSlot = slot;
      state.winReason = 'Xeque-mate!';
    } else {
      state.winnerSlot = 0;
      state.winReason = 'Empate por afogamento! Apostas devolvidas aos 2 jogadores.';
    }
    return { valid: true, isGoodMove: true };
  }

  if (hasOnlyInsufficientMaterial(state.board)) {
    state.winnerSlot = 0;
    state.winReason = 'Empate por material insuficiente! Apostas devolvidas aos 2 jogadores.';
    return { valid: true, isGoodMove };
  }

  state.turn = nextSlot;
  if (!Array.isArray(state.positionHistory)) {
    state.positionHistory = [];
  }
  const posKey = computeChessPositionKey(state.board, nextSlot, state.castling, state.enPassant);
  state.positionHistory.push(posKey);
  const occurrences = state.positionHistory.filter((k) => k === posKey).length;
  if (occurrences >= 3) {
    state.winnerSlot = 0;
    state.winReason = 'Empate por repetição tripla! Apostas devolvidas aos 2 jogadores.';
    return { valid: true, isGoodMove };
  }

  return { valid: true, isGoodMove };
}

export function evaluateChessMaterialDiff(board: (ChessPiece | null)[][]): number {
  let diff = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (!p || p[1] === 'K') continue;
      diff += p.startsWith('w') ? pieceValue(p) : -pieceValue(p);
    }
  }
  return diff;
}

