export type DominoMode = '1v1' | '4p_free' | '2v2';
export type DominoSlot = 1 | 2 | 3 | 4;
export type DominoEnd = 'left' | 'right';

export interface DominoTile {
  id: string;
  a: number;
  b: number;
}

export interface DominoBoardTile {
  id: string;
  left: number;
  right: number;
  isDouble: boolean;
  playedBySlot: DominoSlot;
}

export interface DominoBubbleMessage {
  id: string;
  slot: DominoSlot;
  senderName: string;
  kind: 'emoji' | 'phrase' | 'text';
  text: string;
  ts: number;
}

export interface DominoSeatPublic {
  slot: DominoSlot;
  userId: string | null;
  name: string | null;
  avatarUrl?: string | null;
  badge?: 'ouro' | 'prata' | 'bronze';
  countryCode?: string;
  countryFlag?: string;
  lang?: string;
  team: 1 | 2 | null;
  tileCount: number;
  revealedHand?: DominoTile[];
  handPoints?: number;
  passedLastTurn?: boolean;
}

export interface DominoPublicState {
  dominoMode: DominoMode;
  maxPlayers: 2 | 4;
  seats: DominoSeatPublic[];
  board: DominoBoardTile[];
  leftEnd: number | null;
  rightEnd: number | null;
  boneyardCount: number;
  turn: DominoSlot;
  openingTileId: string | null;
  myHand: DominoTile[];
  lastAction: string | null;
  consecutivePasses: number;
  winnerSlots: DominoSlot[];
  winnerTeam: 1 | 2 | null;
  winType: 'bateu' | 'trancado' | 'abandonment' | 'draw' | null;
  winReason: string | null;
}

export interface DominoServerInternalState {
  dominoMode: DominoMode;
  maxPlayers: 2 | 4;
  hands: Record<DominoSlot, DominoTile[]>;
  boneyard: DominoTile[];
  board: DominoBoardTile[];
  leftEnd: number | null;
  rightEnd: number | null;
  turn: DominoSlot;
  openingTileId: string | null;
  lastAction: string | null;
  passedSlots: Partial<Record<DominoSlot, boolean>>;
  consecutivePasses: number;
  winnerSlots: DominoSlot[];
  winnerTeam: 1 | 2 | null;
  winType: 'bateu' | 'trancado' | 'abandonment' | 'draw' | null;
  winReason: string | null;
}

export function createDominoDeck(): DominoTile[] {
  const deck: DominoTile[] = [];
  for (let a = 0; a <= 6; a++) {
    for (let b = a; b <= 6; b++) {
      deck.push({ id: `${a}-${b}`, a, b });
    }
  }
  return deck;
}

export function shuffleTiles<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function sumHandPoints(hand: DominoTile[]): number {
  let total = 0;
  for (const t of hand) {
    total += t.a + t.b;
  }
  return total;
}

export function getDominoMaxPlayers(mode: DominoMode): 2 | 4 {
  return mode === '1v1' ? 2 : 4;
}

export function getSlotTeam(mode: DominoMode, slot: DominoSlot): 1 | 2 | null {
  if (mode !== '2v2') return null;
  return slot === 1 || slot === 3 ? 1 : 2;
}

export function getNextDominoSlot(current: DominoSlot, maxPlayers: 2 | 4): DominoSlot {
  return (((current % maxPlayers) + 1) as DominoSlot);
}

export function getTilePlayableEnds(
  tile: DominoTile,
  leftEnd: number | null,
  rightEnd: number | null,
  openingTileId: string | null,
  boardEmpty: boolean,
): DominoEnd[] {
  if (boardEmpty) {
    if (openingTileId && tile.id !== openingTileId) return [];
    return ['left'];
  }
  const ends: DominoEnd[] = [];
  if (leftEnd !== null && (tile.a === leftEnd || tile.b === leftEnd)) {
    ends.push('left');
  }
  if (rightEnd !== null && (tile.a === rightEnd || tile.b === rightEnd)) {
    // Avoid duplicating when leftEnd === rightEnd? Keep both so user can pick which visual side!
    ends.push('right');
  }
  return ends;
}

export function hasAnyPlayableTile(
  hand: DominoTile[],
  leftEnd: number | null,
  rightEnd: number | null,
  openingTileId: string | null,
  boardEmpty: boolean,
): boolean {
  return hand.some(
    (tile) => getTilePlayableEnds(tile, leftEnd, rightEnd, openingTileId, boardEmpty).length > 0,
  );
}

export function createInitialDominoState(
  dominoMode: DominoMode,
  seatNames?: Partial<Record<DominoSlot, string>>,
): DominoServerInternalState {
  const maxPlayers = getDominoMaxPlayers(dominoMode);
  const deck = shuffleTiles(createDominoDeck());
  const hands: Record<DominoSlot, DominoTile[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
  };

  for (let s = 1; s <= maxPlayers; s++) {
    hands[s as DominoSlot] = deck.splice(0, 7);
  }

  // Official rule: Player holding the highest double (6-6 down to 0-0) starts!
  // Fallback in 2P if all 7 doubles are in the boneyard: highest pip sum tile starts.
  let starterSlot: DominoSlot = 1;
  let openingTile: DominoTile | null = null;
  let bestDoubleVal = -1;

  for (let s = 1; s <= maxPlayers; s++) {
    const slot = s as DominoSlot;
    for (const tile of hands[slot]) {
      if (tile.a === tile.b && tile.a > bestDoubleVal) {
        bestDoubleVal = tile.a;
        starterSlot = slot;
        openingTile = tile;
      }
    }
  }

  if (!openingTile) {
    let bestScore = -1;
    for (let s = 1; s <= maxPlayers; s++) {
      const slot = s as DominoSlot;
      for (const tile of hands[slot]) {
        const score = (tile.a + tile.b) * 10 + Math.max(tile.a, tile.b);
        if (score > bestScore) {
          bestScore = score;
          starterSlot = slot;
          openingTile = tile;
        }
      }
    }
  }

  const starterName = seatNames?.[starterSlot] || `Jogador ${starterSlot}`;
  const openLabel = openingTile ? `[${openingTile.a}|${openingTile.b}]` : 'maior bucha';

  return {
    dominoMode,
    maxPlayers,
    hands,
    boneyard: deck,
    board: [],
    leftEnd: null,
    rightEnd: null,
    turn: starterSlot,
    openingTileId: openingTile ? openingTile.id : null,
    lastAction: `${starterName} inicia com a maior bucha ${openLabel}!`,
    passedSlots: {},
    consecutivePasses: 0,
    winnerSlots: [],
    winnerTeam: null,
    winType: null,
    winReason: null,
  };
}

export function resolveBlockedDominoGame(
  state: DominoServerInternalState,
  seatNames: Partial<Record<DominoSlot, string>>,
): void {
  const maxPlayers = state.maxPlayers;
  const pts: Partial<Record<DominoSlot, number>> = {};
  for (let s = 1; s <= maxPlayers; s++) {
    const slot = s as DominoSlot;
    pts[slot] = sumHandPoints(state.hands[slot]);
  }

  if (state.dominoMode === '2v2') {
    const team1Pts = (pts[1] ?? 0) + (pts[3] ?? 0);
    const team2Pts = (pts[2] ?? 0) + (pts[4] ?? 0);
    if (team1Pts < team2Pts) {
      state.winnerSlots = [1, 3];
      state.winnerTeam = 1;
      state.winType = 'trancado';
      state.winReason = `Jogo trancado! Dupla A venceu com menos pontos (${team1Pts} pts contra ${team2Pts} pts da Dupla B).`;
    } else if (team2Pts < team1Pts) {
      state.winnerSlots = [2, 4];
      state.winnerTeam = 2;
      state.winType = 'trancado';
      state.winReason = `Jogo trancado! Dupla B venceu com menos pontos (${team2Pts} pts contra ${team1Pts} pts da Dupla A).`;
    } else {
      state.winnerSlots = [];
      state.winnerTeam = null;
      state.winType = 'draw';
      state.winReason = `Jogo trancado empatado (${team1Pts} pts x ${team2Pts} pts)! Apostas devolvidas.`;
    }
    state.lastAction = state.winReason;
    return;
  }

  // Individual (1v1 or 4p_free): lowest pip count wins
  let minPts = Infinity;
  let winners: DominoSlot[] = [];
  const breakdown: string[] = [];

  for (let s = 1; s <= maxPlayers; s++) {
    const slot = s as DominoSlot;
    const p = pts[slot] ?? 0;
    const label = seatNames[slot] || `Jogador ${slot}`;
    breakdown.push(`${label}: ${p} pts`);
    if (p < minPts) {
      minPts = p;
      winners = [slot];
    } else if (p === minPts) {
      winners.push(slot);
    }
  }

  if (winners.length === 1) {
    const wSlot = winners[0];
    const wName = seatNames[wSlot] || `Jogador ${wSlot}`;
    state.winnerSlots = [wSlot];
    state.winnerTeam = null;
    state.winType = 'trancado';
    state.winReason = `Jogo trancado! ${wName} venceu com menos pontos (${minPts} pts · ${breakdown.join(' / ')}).`;
  } else {
    state.winnerSlots = [];
    state.winnerTeam = null;
    state.winType = 'draw';
    state.winReason = `Jogo trancado empatado em ${minPts} pts (${breakdown.join(' / ')})! Apostas devolvidas.`;
  }
  state.lastAction = state.winReason;
}

export function advanceTurnWithAutoPass(
  state: DominoServerInternalState,
  seatNames: Partial<Record<DominoSlot, string>>,
): { finished: boolean; autoPassedNames: string[] } {
  const autoPassedNames: string[] = [];
  let nextSlot = getNextDominoSlot(state.turn, state.maxPlayers);

  for (let tries = 0; tries < state.maxPlayers; tries++) {
    const hand = state.hands[nextSlot];
    const boardEmpty = state.board.length === 0;
    const canPlay = hasAnyPlayableTile(hand, state.leftEnd, state.rightEnd, state.openingTileId, boardEmpty);

    if (canPlay) {
      state.turn = nextSlot;
      return { finished: false, autoPassedNames };
    }

    // If boneyard still has tiles (2P mode), let the player draw from the monte!
    if (state.boneyard.length > 0) {
      state.turn = nextSlot;
      return { finished: false, autoPassedNames };
    }

    // Boneyard is empty AND player has no compatible tile -> Automatic pass!
    state.passedSlots[nextSlot] = true;
    state.consecutivePasses += 1;
    autoPassedNames.push(seatNames[nextSlot] || `Jogador ${nextSlot}`);

    if (state.consecutivePasses >= state.maxPlayers) {
      resolveBlockedDominoGame(state, seatNames);
      return { finished: true, autoPassedNames };
    }

    nextSlot = getNextDominoSlot(nextSlot, state.maxPlayers);
  }

  // Fallback check if everyone is blocked
  resolveBlockedDominoGame(state, seatNames);
  return { finished: true, autoPassedNames };
}

export function applyDominoMove(
  state: DominoServerInternalState,
  slot: DominoSlot,
  tileId: string,
  end: DominoEnd,
  seatNames: Partial<Record<DominoSlot, string>>,
): { ok: boolean; error?: string; finished?: boolean } {
  if (state.winType !== null) {
    return { ok: false, error: 'A partida já foi encerrada.' };
  }
  if (state.turn !== slot) {
    return { ok: false, error: 'Aguarde a sua vez de jogar.' };
  }

  const hand = state.hands[slot];
  const tileIndex = hand.findIndex((t) => t.id === tileId);
  if (tileIndex === -1) {
    return { ok: false, error: 'Pedra não encontrada na sua mão.' };
  }
  const tile = hand[tileIndex];
  const boardEmpty = state.board.length === 0;

  if (boardEmpty && state.openingTileId && tile.id !== state.openingTileId) {
    return { ok: false, error: 'A saída oficial deve ser feita com a maior bucha da mesa.' };
  }

  const allowedEnds = getTilePlayableEnds(tile, state.leftEnd, state.rightEnd, state.openingTileId, boardEmpty);
  if (allowedEnds.length === 0) {
    return { ok: false, error: 'Esta pedra não encaixa nas pontas da mesa.' };
  }

  const chosenEnd: DominoEnd = allowedEnds.includes(end) ? end : allowedEnds[0];
  let placed: DominoBoardTile;

  if (boardEmpty) {
    placed = {
      id: tile.id,
      left: tile.a,
      right: tile.b,
      isDouble: tile.a === tile.b,
      playedBySlot: slot,
    };
    state.board.push(placed);
    state.leftEnd = placed.left;
    state.rightEnd = placed.right;
    state.openingTileId = null;
  } else if (chosenEnd === 'left') {
    const target = state.leftEnd!;
    const leftVal = tile.a === target ? tile.b : tile.a;
    const rightVal = target;
    placed = {
      id: tile.id,
      left: leftVal,
      right: rightVal,
      isDouble: tile.a === tile.b,
      playedBySlot: slot,
    };
    state.board.unshift(placed);
    state.leftEnd = placed.left;
  } else {
    const target = state.rightEnd!;
    const leftVal = target;
    const rightVal = tile.a === target ? tile.b : tile.a;
    placed = {
      id: tile.id,
      left: leftVal,
      right: rightVal,
      isDouble: tile.a === tile.b,
      playedBySlot: slot,
    };
    state.board.push(placed);
    state.rightEnd = placed.right;
  }

  // Remove played tile from player's hand
  hand.splice(tileIndex, 1);
  state.passedSlots = {};
  state.consecutivePasses = 0;

  const actorName = seatNames[slot] || `Jogador ${slot}`;

  // Check "Bateu!" (0 tiles remaining)
  if (hand.length === 0) {
    if (state.dominoMode === '2v2') {
      const team = getSlotTeam('2v2', slot) || 1;
      state.winnerSlots = team === 1 ? [1, 3] : [2, 4];
      state.winnerTeam = team;
      state.winType = 'bateu';
      state.winReason = `${actorName} bateu! Dupla ${team === 1 ? 'A' : 'B'} venceu a partida!`;
    } else {
      state.winnerSlots = [slot];
      state.winnerTeam = null;
      state.winType = 'bateu';
      state.winReason = `${actorName} bateu com [${tile.a}|${tile.b}] e venceu a partida!`;
    }
    state.lastAction = state.winReason;
    return { ok: true, finished: true };
  }

  // Advance turn & handle automatic passes if next players have no compatible tile
  const { finished, autoPassedNames } = advanceTurnWithAutoPass(state, seatNames);
  if (!finished) {
    if (autoPassedNames.length > 0) {
      state.lastAction = `${actorName} jogou [${tile.a}|${tile.b}] · Passou automaticamente: ${autoPassedNames.join(', ')}.`;
    } else {
      state.lastAction = `${actorName} jogou [${tile.a}|${tile.b}].`;
    }
  }
  return { ok: true, finished };
}

export function applyDominoDraw(
  state: DominoServerInternalState,
  slot: DominoSlot,
  seatNames: Partial<Record<DominoSlot, string>>,
): { ok: boolean; error?: string; drawnTile?: DominoTile; finished?: boolean } {
  if (state.winType !== null) {
    return { ok: false, error: 'A partida já foi encerrada.' };
  }
  if (state.turn !== slot) {
    return { ok: false, error: 'Aguarde a sua vez.' };
  }
  const hand = state.hands[slot];
  const boardEmpty = state.board.length === 0;
  if (hasAnyPlayableTile(hand, state.leftEnd, state.rightEnd, state.openingTileId, boardEmpty)) {
    return { ok: false, error: 'Você já possui uma pedra compatível na mão.' };
  }
  if (state.boneyard.length === 0) {
    // Auto-pass immediately if boneyard is already empty
    const actorName = seatNames[slot] || `Jogador ${slot}`;
    state.passedSlots[slot] = true;
    state.consecutivePasses += 1;
    if (state.consecutivePasses >= state.maxPlayers) {
      resolveBlockedDominoGame(state, seatNames);
      return { ok: true, finished: true };
    }
    const { finished, autoPassedNames } = advanceTurnWithAutoPass(state, seatNames);
    if (!finished) {
      state.lastAction = `${actorName} passou a vez automaticamente.${autoPassedNames.length ? ` (${autoPassedNames.join(', ')})` : ''}`;
    }
    return { ok: true, finished };
  }

  const drawn = state.boneyard.pop()!;
  hand.push(drawn);
  const actorName = seatNames[slot] || `Jogador ${slot}`;

  const canPlayNow = hasAnyPlayableTile(hand, state.leftEnd, state.rightEnd, state.openingTileId, boardEmpty);
  if (!canPlayNow && state.boneyard.length === 0) {
    // Drew the very last tile from monte and STILL cannot play -> automatic pass!
    state.passedSlots[slot] = true;
    state.consecutivePasses += 1;
    if (state.consecutivePasses >= state.maxPlayers) {
      resolveBlockedDominoGame(state, seatNames);
      return { ok: true, drawnTile: drawn, finished: true };
    }
    const { finished } = advanceTurnWithAutoPass(state, seatNames);
    if (!finished) {
      state.lastAction = `${actorName} comprou a última pedra do monte e passou a vez automaticamente.`;
    }
    return { ok: true, drawnTile: drawn, finished };
  }

  state.lastAction = `${actorName} comprou 1 pedra do monte (${state.boneyard.length} restantes).`;
  return { ok: true, drawnTile: drawn, finished: false };
}

export function pickDominoAiMove(
  state: DominoServerInternalState,
  slot: DominoSlot,
): { action: 'play'; tileId: string; end: DominoEnd } | { action: 'draw' } | null {
  const hand = state.hands[slot];
  const boardEmpty = state.board.length === 0;
  let bestChoice: { tileId: string; end: DominoEnd; score: number } | null = null;

  for (const tile of hand) {
    const ends = getTilePlayableEnds(tile, state.leftEnd, state.rightEnd, state.openingTileId, boardEmpty);
    for (const end of ends) {
      // Heuristic: prefer playing high-pip tiles and doubles first to reduce hand risk
      const score = tile.a + tile.b + (tile.a === tile.b ? 4 : 0);
      if (!bestChoice || score > bestChoice.score) {
        bestChoice = { tileId: tile.id, end, score };
      }
    }
  }

  if (bestChoice) {
    return { action: 'play', tileId: bestChoice.tileId, end: bestChoice.end };
  }
  if (state.boneyard.length > 0) {
    return { action: 'draw' };
  }
  return null;
}
