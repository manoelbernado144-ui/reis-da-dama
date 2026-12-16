export const BC_COLS = 6;
export const BC_ROWS = 8;
export const BC_HQ_MAX_HP = 20;
export const BC_KILLS_TO_WIN = 6;
export const BC_MAX_CP = 6;
export const BC_MAX_HAND = 5;
export const BC_TURN_DURATION_SEC = 30;

export type BattleSide = 'blue' | 'red';

export type TerrainType =
  | 'grass'
  | 'road'
  | 'trench'
  | 'river'
  | 'bridge'
  | 'ford'
  | 'hq_blue'
  | 'hq_red';

export type UnitType = 'infantry' | 'sniper' | 'artillery' | 'tank';
export type OrderCardType = 'airstrike' | 'rapid_advance' | 'trench_cover';
export type CardId = UnitType | OrderCardType;

export interface CardDefinition {
  id: CardId;
  kind: 'unit' | 'order';
  cost: number;
  attack?: number;
  hp?: number;
  move?: number;
  range?: number;
  splash?: number;
  accentHex: string;
}

export const BC_CARD_CATALOG: Record<CardId, CardDefinition> = {
  infantry: {
    id: 'infantry',
    kind: 'unit',
    cost: 1,
    attack: 2,
    hp: 4,
    move: 2,
    range: 1,
    accentHex: '#60A5FA',
  },
  sniper: {
    id: 'sniper',
    kind: 'unit',
    cost: 2,
    attack: 3,
    hp: 3,
    move: 1,
    range: 3,
    accentHex: '#34D399',
  },
  artillery: {
    id: 'artillery',
    kind: 'unit',
    cost: 3,
    attack: 3,
    hp: 4,
    move: 1,
    range: 4,
    splash: 2,
    accentHex: '#F97316',
  },
  tank: {
    id: 'tank',
    kind: 'unit',
    cost: 4,
    attack: 5,
    hp: 8,
    move: 2,
    range: 2,
    accentHex: '#D4AF37',
  },
  rapid_advance: {
    id: 'rapid_advance',
    kind: 'order',
    cost: 2,
    accentHex: '#38BDF8',
  },
  trench_cover: {
    id: 'trench_cover',
    kind: 'order',
    cost: 2,
    accentHex: '#A3E635',
  },
  airstrike: {
    id: 'airstrike',
    kind: 'order',
    cost: 4,
    attack: 3,
    splash: 2,
    accentHex: '#EF4444',
  },
};

export interface HandCard {
  uid: string;
  cardId: CardId;
}

export interface BattleUnit {
  id: string;
  side: BattleSide;
  type: UnitType;
  col: number;
  row: number;
  hp: number;
  maxHp: number;
  armor: number;
  attack: number;
  moveRange: number;
  attackRange: number;
  splash: number;
  movesLeft: number;
  hasAttacked: boolean;
  facing: number; // radians in 3D world Y rotation
}

export interface DamageEvent {
  col: number;
  row: number;
  amount: number;
  targetType: 'unit' | 'hq' | 'buff';
  label?: string;
  destroyed?: boolean;
}

export interface BattleActionEvent {
  seq: number;
  type:
    | 'deploy'
    | 'move'
    | 'attack'
    | 'airstrike'
    | 'rapid_advance'
    | 'trench_cover'
    | 'end_turn';
  side: BattleSide;
  unitId?: string;
  unitType?: UnitType;
  fromCol?: number;
  fromRow?: number;
  toCol?: number;
  toRow?: number;
  damages: DamageEvent[];
}

export interface BattleCommandState {
  units: BattleUnit[];
  hqHp: Record<BattleSide, number>;
  kills: Record<BattleSide, number>;
  currentTurn: BattleSide;
  turnCount: Record<BattleSide, number>;
  cp: Record<BattleSide, number>;
  maxCp: Record<BattleSide, number>;
  hands: Record<BattleSide, HandCard[]>;
  decks: Record<BattleSide, CardId[]>;
  discards: Record<BattleSide, CardId[]>;
  winner: BattleSide | null;
  winReason: 'hq_destroyed' | 'kills_reached' | 'forfeit' | null;
  seq: number;
  lastAction: BattleActionEvent | null;
}

// Symmetric 6x8 tactical battlefield layout
// Row 0 = Red HQ base (top), Row 7 = Blue HQ base (bottom)
const TERRAIN_GRID: TerrainType[][] = [
  ['grass', 'trench', 'hq_red', 'hq_red', 'trench', 'grass'],
  ['grass', 'grass', 'road', 'road', 'grass', 'grass'],
  ['trench', 'grass', 'road', 'road', 'grass', 'trench'],
  ['ford', 'river', 'bridge', 'bridge', 'river', 'ford'],
  ['ford', 'river', 'bridge', 'bridge', 'river', 'ford'],
  ['trench', 'grass', 'road', 'road', 'grass', 'trench'],
  ['grass', 'grass', 'road', 'road', 'grass', 'grass'],
  ['grass', 'trench', 'hq_blue', 'hq_blue', 'trench', 'grass'],
];

export function getTileTerrain(col: number, row: number): TerrainType {
  if (row < 0 || row >= BC_ROWS || col < 0 || col >= BC_COLS) return 'grass';
  return TERRAIN_GRID[row][col];
}

export function isHqTile(col: number, row: number): BattleSide | null {
  const t = getTileTerrain(col, row);
  if (t === 'hq_blue') return 'blue';
  if (t === 'hq_red') return 'red';
  return null;
}

export function isTileWalkable(col: number, row: number): boolean {
  if (col < 0 || col >= BC_COLS || row < 0 || row >= BC_ROWS) return false;
  const t = getTileTerrain(col, row);
  return t !== 'river' && t !== 'hq_blue' && t !== 'hq_red';
}

export function oppositeSide(side: BattleSide): BattleSide {
  return side === 'blue' ? 'red' : 'blue';
}

export function manhattanDist(c1: number, r1: number, c2: number, r2: number): number {
  return Math.abs(c1 - c2) + Math.abs(r1 - r2);
}

function buildShuffledDeck(): CardId[] {
  const base: CardId[] = [
    'infantry',
    'infantry',
    'infantry',
    'infantry',
    'sniper',
    'sniper',
    'sniper',
    'artillery',
    'artillery',
    'artillery',
    'tank',
    'tank',
    'rapid_advance',
    'rapid_advance',
    'trench_cover',
    'trench_cover',
    'airstrike',
    'airstrike',
  ];
  for (let i = base.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = base[i];
    base[i] = base[j];
    base[j] = tmp;
  }
  return base;
}

function makeUid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}_${Date.now().toString(36).slice(-4)}`;
}

function drawCardsForSide(
  side: BattleSide,
  count: number,
  hands: Record<BattleSide, HandCard[]>,
  decks: Record<BattleSide, CardId[]>,
  discards: Record<BattleSide, CardId[]>,
): void {
  for (let i = 0; i < count; i++) {
    if (hands[side].length >= BC_MAX_HAND) break;
    if (decks[side].length === 0) {
      if (discards[side].length > 0) {
        decks[side] = [...discards[side]];
        discards[side] = [];
        for (let k = decks[side].length - 1; k > 0; k--) {
          const j = Math.floor(Math.random() * (k + 1));
          const tmp = decks[side][k];
          decks[side][k] = decks[side][j];
          decks[side][j] = tmp;
        }
      } else {
        decks[side] = buildShuffledDeck();
      }
    }
    const nextCard = decks[side].pop();
    if (nextCard) {
      hands[side].push({ uid: makeUid(side[0]), cardId: nextCard });
    }
  }
}

function ensureOpeningInfantry(hand: HandCard[], deck: CardId[]): void {
  if (hand.some((c) => c.cardId === 'infantry')) return;
  const idx = deck.indexOf('infantry');
  if (idx >= 0 && hand.length > 0) {
    const replaced = hand[0].cardId;
    hand[0] = { uid: makeUid('op'), cardId: 'infantry' };
    deck[idx] = replaced;
  }
}

export function createInitialBattleState(): BattleCommandState {
  const decks: Record<BattleSide, CardId[]> = {
    blue: buildShuffledDeck(),
    red: buildShuffledDeck(),
  };
  const hands: Record<BattleSide, HandCard[]> = { blue: [], red: [] };
  const discards: Record<BattleSide, CardId[]> = { blue: [], red: [] };

  drawCardsForSide('blue', 4, hands, decks, discards);
  drawCardsForSide('red', 4, hands, decks, discards);
  ensureOpeningInfantry(hands.blue, decks.blue);
  ensureOpeningInfantry(hands.red, decks.red);

  return {
    units: [],
    hqHp: { blue: BC_HQ_MAX_HP, red: BC_HQ_MAX_HP },
    kills: { blue: 0, red: 0 },
    currentTurn: 'blue',
    turnCount: { blue: 1, red: 0 },
    cp: { blue: 1, red: 0 },
    maxCp: { blue: 1, red: 0 },
    hands,
    decks,
    discards,
    winner: null,
    winReason: null,
    seq: 1,
    lastAction: null,
  };
}

export function getUnitAt(
  state: BattleCommandState,
  col: number,
  row: number,
): BattleUnit | null {
  return state.units.find((u) => u.col === col && u.row === row) || null;
}

export function getValidDeployTiles(
  state: BattleCommandState,
  side: BattleSide,
): Array<{ col: number; row: number }> {
  const rows = side === 'blue' ? [6, 7] : [0, 1];
  const valid: Array<{ col: number; row: number }> = [];
  for (const r of rows) {
    for (let c = 0; c < BC_COLS; c++) {
      if (!isTileWalkable(c, r)) continue;
      if (getUnitAt(state, c, r)) continue;
      valid.push({ col: c, row: r });
    }
  }
  return valid;
}

/**
 * BFS reachable move tiles respecting river obstacles & occupied units.
 */
export function getValidMoveTiles(
  state: BattleCommandState,
  unit: BattleUnit,
): Array<{ col: number; row: number }> {
  if (unit.movesLeft <= 0) return [];
  const visited = new Map<string, number>();
  const queue: Array<{ col: number; row: number; dist: number }> = [
    { col: unit.col, row: unit.row, dist: 0 },
  ];
  visited.set(`${unit.col},${unit.row}`, 0);

  const results: Array<{ col: number; row: number }> = [];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.dist >= unit.movesLeft) continue;

    for (const [dc, dr] of dirs) {
      const nc = cur.col + dc;
      const nr = cur.row + dr;
      if (!isTileWalkable(nc, nr)) continue;
      if (getUnitAt(state, nc, nr)) continue;
      const key = `${nc},${nr}`;
      const nextDist = cur.dist + 1;
      const prev = visited.get(key);
      if (prev === undefined || nextDist < prev) {
        visited.set(key, nextDist);
        results.push({ col: nc, row: nr });
        queue.push({ col: nc, row: nr, dist: nextDist });
      }
    }
  }
  return results;
}

export function getValidAttackTargets(
  state: BattleCommandState,
  unit: BattleUnit,
): Array<{ col: number; row: number; targetType: 'unit' | 'hq' }> {
  if (unit.hasAttacked) return [];
  const enemy = oppositeSide(unit.side);
  const targets: Array<{ col: number; row: number; targetType: 'unit' | 'hq' }> = [];

  for (const other of state.units) {
    if (other.side !== enemy) continue;
    const dist = manhattanDist(unit.col, unit.row, other.col, other.row);
    if (dist <= unit.attackRange) {
      targets.push({ col: other.col, row: other.row, targetType: 'unit' });
    }
  }

  // Enemy HQ occupies 2 central tiles: row 0 cols 2,3 for red; row 7 cols 2,3 for blue
  const enemyHqRow = enemy === 'red' ? 0 : 7;
  for (const hqCol of [2, 3]) {
    const dist = manhattanDist(unit.col, unit.row, hqCol, enemyHqRow);
    if (dist <= unit.attackRange) {
      targets.push({ col: hqCol, row: enemyHqRow, targetType: 'hq' });
    }
  }

  return targets;
}

export function getValidCardTargets(
  state: BattleCommandState,
  side: BattleSide,
  cardId: CardId,
): Array<{ col: number; row: number; kind: 'deploy' | 'buff' | 'strike' }> {
  const def = BC_CARD_CATALOG[cardId];
  if (state.cp[side] < def.cost) return [];

  if (def.kind === 'unit') {
    return getValidDeployTiles(state, side).map((t) => ({ ...t, kind: 'deploy' as const }));
  }

  if (cardId === 'rapid_advance' || cardId === 'trench_cover') {
    return state.units
      .filter((u) => u.side === side)
      .map((u) => ({ col: u.col, row: u.row, kind: 'buff' as const }));
  }

  if (cardId === 'airstrike') {
    const enemy = oppositeSide(side);
    const tiles: Array<{ col: number; row: number; kind: 'strike' }> = [];
    for (let r = 0; r < BC_ROWS; r++) {
      for (let c = 0; c < BC_COLS; c++) {
        // Cannot bomb own HQ directly
        const hq = isHqTile(c, r);
        if (hq === side) continue;
        // Allow bombing any enemy tile, enemy HQ, or battlefield tile
        if (hq === enemy || r >= 0) {
          tiles.push({ col: c, row: r, kind: 'strike' });
        }
      }
    }
    return tiles;
  }

  return [];
}

function applyDamageToUnit(
  unit: BattleUnit,
  rawDamage: number,
  respectTrenchCover: boolean,
): { dealt: number; destroyed: boolean } {
  const terrain = getTileTerrain(unit.col, unit.row);
  let dmg = rawDamage;
  if (respectTrenchCover && terrain === 'trench' && dmg > 1) {
    dmg -= 1;
  }
  let absorbed = 0;
  if (unit.armor > 0) {
    absorbed = Math.min(unit.armor, dmg);
    unit.armor -= absorbed;
    dmg -= absorbed;
  }
  unit.hp = Math.max(0, unit.hp - dmg);
  return { dealt: dmg + absorbed, destroyed: unit.hp <= 0 };
}

function evaluateVictory(state: BattleCommandState): void {
  if (state.winner) return;
  if (state.hqHp.red <= 0) {
    state.winner = 'blue';
    state.winReason = 'hq_destroyed';
    return;
  }
  if (state.hqHp.blue <= 0) {
    state.winner = 'red';
    state.winReason = 'hq_destroyed';
    return;
  }
  if (state.kills.blue >= BC_KILLS_TO_WIN) {
    state.winner = 'blue';
    state.winReason = 'kills_reached';
    return;
  }
  if (state.kills.red >= BC_KILLS_TO_WIN) {
    state.winner = 'red';
    state.winReason = 'kills_reached';
  }
}

function cloneState(state: BattleCommandState): BattleCommandState {
  return {
    units: state.units.map((u) => ({ ...u })),
    hqHp: { ...state.hqHp },
    kills: { ...state.kills },
    currentTurn: state.currentTurn,
    turnCount: { ...state.turnCount },
    cp: { ...state.cp },
    maxCp: { ...state.maxCp },
    hands: {
      blue: state.hands.blue.map((c) => ({ ...c })),
      red: state.hands.red.map((c) => ({ ...c })),
    },
    decks: {
      blue: [...state.decks.blue],
      red: [...state.decks.red],
    },
    discards: {
      blue: [...state.discards.blue],
      red: [...state.discards.red],
    },
    winner: state.winner,
    winReason: state.winReason,
    seq: state.seq,
    lastAction: state.lastAction,
  };
}

export function playCardAction(
  state: BattleCommandState,
  side: BattleSide,
  cardUid: string,
  targetCol: number,
  targetRow: number,
): BattleCommandState | null {
  if (state.winner || state.currentTurn !== side) return null;
  const handIndex = state.hands[side].findIndex((c) => c.uid === cardUid);
  if (handIndex < 0) return null;

  const handCard = state.hands[side][handIndex];
  const def = BC_CARD_CATALOG[handCard.cardId];
  if (state.cp[side] < def.cost) return null;

  const next = cloneState(state);
  const damages: DamageEvent[] = [];

  if (def.kind === 'unit') {
    const validTiles = getValidDeployTiles(next, side);
    if (!validTiles.some((t) => t.col === targetCol && t.row === targetRow)) {
      return null;
    }

    next.cp[side] -= def.cost;
    next.hands[side].splice(handIndex, 1);
    next.discards[side].push(handCard.cardId);

    const unitType = handCard.cardId as UnitType;
    const newUnit: BattleUnit = {
      id: makeUid(unitType.slice(0, 3)),
      side,
      type: unitType,
      col: targetCol,
      row: targetRow,
      hp: def.hp ?? 4,
      maxHp: def.hp ?? 4,
      armor: 0,
      attack: def.attack ?? 2,
      moveRange: def.move ?? 1,
      attackRange: def.range ?? 1,
      splash: def.splash ?? 0,
      // Freshly deployed units can reposition immediately (1 tile) to keep tempo snappy,
      // and fire starting next turn (or immediately if boosted via Rapid Advance)
      movesLeft: Math.min(1, def.move ?? 1),
      hasAttacked: true,
      facing: side === 'blue' ? Math.PI : 0,
    };
    next.units.push(newUnit);
    next.seq += 1;
    next.lastAction = {
      seq: next.seq,
      type: 'deploy',
      side,
      unitId: newUnit.id,
      unitType,
      toCol: targetCol,
      toRow: targetRow,
      damages: [],
    };
    return next;
  }

  if (handCard.cardId === 'rapid_advance') {
    const targetUnit = next.units.find(
      (u) => u.side === side && u.col === targetCol && u.row === targetRow,
    );
    if (!targetUnit) return null;

    next.cp[side] -= def.cost;
    next.hands[side].splice(handIndex, 1);
    next.discards[side].push(handCard.cardId);

    targetUnit.movesLeft += targetUnit.moveRange;
    targetUnit.hasAttacked = false;

    damages.push({
      col: targetCol,
      row: targetRow,
      amount: targetUnit.moveRange,
      targetType: 'buff',
      label: '+MOVE',
    });

    next.seq += 1;
    next.lastAction = {
      seq: next.seq,
      type: 'rapid_advance',
      side,
      unitId: targetUnit.id,
      toCol: targetCol,
      toRow: targetRow,
      damages,
    };
    return next;
  }

  if (handCard.cardId === 'trench_cover') {
    const targetUnit = next.units.find(
      (u) => u.side === side && u.col === targetCol && u.row === targetRow,
    );
    if (!targetUnit) return null;

    next.cp[side] -= def.cost;
    next.hands[side].splice(handIndex, 1);
    next.discards[side].push(handCard.cardId);

    targetUnit.armor = Math.min(6, targetUnit.armor + 2);
    damages.push({
      col: targetCol,
      row: targetRow,
      amount: 2,
      targetType: 'buff',
      label: '+2 ARMOR',
    });

    next.seq += 1;
    next.lastAction = {
      seq: next.seq,
      type: 'trench_cover',
      side,
      unitId: targetUnit.id,
      toCol: targetCol,
      toRow: targetRow,
      damages,
    };
    return next;
  }

  if (handCard.cardId === 'airstrike') {
    const enemy = oppositeSide(side);
    if (targetCol < 0 || targetCol >= BC_COLS || targetRow < 0 || targetRow >= BC_ROWS) {
      return null;
    }
    if (isHqTile(targetCol, targetRow) === side) return null;

    next.cp[side] -= def.cost;
    next.hands[side].splice(handIndex, 1);
    next.discards[side].push(handCard.cardId);

    const blastTiles = [
      { col: targetCol, row: targetRow, dmg: 3 },
      { col: targetCol + 1, row: targetRow, dmg: 2 },
      { col: targetCol - 1, row: targetRow, dmg: 2 },
      { col: targetCol, row: targetRow + 1, dmg: 2 },
      { col: targetCol, row: targetRow - 1, dmg: 2 },
    ];

    let hqHitAlready = false;
    const survived: BattleUnit[] = [];
    for (const u of next.units) {
      const hit = blastTiles.find((b) => b.col === u.col && b.row === u.row);
      if (hit && u.side === enemy) {
        const res = applyDamageToUnit(u, hit.dmg, false);
        damages.push({
          col: u.col,
          row: u.row,
          amount: res.dealt,
          targetType: 'unit',
          destroyed: res.destroyed,
        });
        if (res.destroyed) {
          next.kills[side] += 1;
          continue;
        }
      }
      survived.push(u);
    }
    next.units = survived;

    for (const b of blastTiles) {
      if (!hqHitAlready && isHqTile(b.col, b.row) === enemy) {
        hqHitAlready = true;
        next.hqHp[enemy] = Math.max(0, next.hqHp[enemy] - b.dmg);
        damages.push({
          col: b.col,
          row: b.row,
          amount: b.dmg,
          targetType: 'hq',
          destroyed: next.hqHp[enemy] <= 0,
        });
      }
    }

    evaluateVictory(next);
    next.seq += 1;
    next.lastAction = {
      seq: next.seq,
      type: 'airstrike',
      side,
      toCol: targetCol,
      toRow: targetRow,
      damages,
    };
    return next;
  }

  return null;
}

export function moveUnitAction(
  state: BattleCommandState,
  side: BattleSide,
  unitId: string,
  targetCol: number,
  targetRow: number,
): BattleCommandState | null {
  if (state.winner || state.currentTurn !== side) return null;
  const unit = state.units.find((u) => u.id === unitId && u.side === side);
  if (!unit) return null;

  const valid = getValidMoveTiles(state, unit);
  if (!valid.some((t) => t.col === targetCol && t.row === targetRow)) return null;

  const next = cloneState(state);
  const moving = next.units.find((u) => u.id === unitId)!;
  const fromCol = moving.col;
  const fromRow = moving.row;
  const steps = Math.max(1, manhattanDist(fromCol, fromRow, targetCol, targetRow));

  moving.col = targetCol;
  moving.row = targetRow;
  moving.movesLeft = Math.max(0, moving.movesLeft - steps);
  moving.facing = Math.atan2(targetCol - fromCol, targetRow - fromRow);

  next.seq += 1;
  next.lastAction = {
    seq: next.seq,
    type: 'move',
    side,
    unitId: moving.id,
    unitType: moving.type,
    fromCol,
    fromRow,
    toCol: targetCol,
    toRow: targetRow,
    damages: [],
  };
  return next;
}

export function attackTargetAction(
  state: BattleCommandState,
  side: BattleSide,
  unitId: string,
  targetCol: number,
  targetRow: number,
): BattleCommandState | null {
  if (state.winner || state.currentTurn !== side) return null;
  const attackerOrig = state.units.find((u) => u.id === unitId && u.side === side);
  if (!attackerOrig || attackerOrig.hasAttacked) return null;

  const validTargets = getValidAttackTargets(state, attackerOrig);
  const matched = validTargets.find((t) => t.col === targetCol && t.row === targetRow);
  if (!matched) return null;

  const next = cloneState(state);
  const attacker = next.units.find((u) => u.id === unitId)!;
  const enemy = oppositeSide(side);
  attacker.hasAttacked = true;
  attacker.movesLeft = 0;
  attacker.facing = Math.atan2(targetCol - attacker.col, targetRow - attacker.row);

  const damages: DamageEvent[] = [];

  if (matched.targetType === 'hq') {
    next.hqHp[enemy] = Math.max(0, next.hqHp[enemy] - attacker.attack);
    damages.push({
      col: targetCol,
      row: targetRow,
      amount: attacker.attack,
      targetType: 'hq',
      destroyed: next.hqHp[enemy] <= 0,
    });
  } else {
    const survived: BattleUnit[] = [];
    for (const u of next.units) {
      if (u.side === enemy && u.col === targetCol && u.row === targetRow) {
        const res = applyDamageToUnit(u, attacker.attack, attacker.type !== 'artillery');
        damages.push({
          col: u.col,
          row: u.row,
          amount: res.dealt,
          targetType: 'unit',
          destroyed: res.destroyed,
        });
        if (res.destroyed) {
          next.kills[side] += 1;
          continue;
        }
      } else if (
        attacker.splash > 0 &&
        u.side === enemy &&
        manhattanDist(u.col, u.row, targetCol, targetRow) === 1
      ) {
        const splashRes = applyDamageToUnit(u, attacker.splash, false);
        damages.push({
          col: u.col,
          row: u.row,
          amount: splashRes.dealt,
          targetType: 'unit',
          destroyed: splashRes.destroyed,
        });
        if (splashRes.destroyed) {
          next.kills[side] += 1;
          continue;
        }
      }
      survived.push(u);
    }
    next.units = survived;
  }

  evaluateVictory(next);
  next.seq += 1;
  next.lastAction = {
    seq: next.seq,
    type: 'attack',
    side,
    unitId: attacker.id,
    unitType: attacker.type,
    fromCol: attacker.col,
    fromRow: attacker.row,
    toCol: targetCol,
    toRow: targetRow,
    damages,
  };
  return next;
}

export function endTurnAction(
  state: BattleCommandState,
  side: BattleSide,
): BattleCommandState | null {
  if (state.winner || state.currentTurn !== side) return null;
  const next = cloneState(state);
  const nextSide = oppositeSide(side);

  next.currentTurn = nextSide;
  next.turnCount[nextSide] += 1;
  next.maxCp[nextSide] = Math.min(BC_MAX_CP, next.turnCount[nextSide]);
  next.cp[nextSide] = next.maxCp[nextSide];

  // Refresh next side's units
  for (const u of next.units) {
    if (u.side === nextSide) {
      u.movesLeft = u.moveRange;
      u.hasAttacked = false;
    }
  }

  drawCardsForSide(nextSide, 1, next.hands, next.decks, next.discards);

  next.seq += 1;
  next.lastAction = {
    seq: next.seq,
    type: 'end_turn',
    side,
    damages: [],
  };
  return next;
}

/**
 * Automated tactical opponent step for the free Training Mode ("Treino Tático").
 * Evaluates one high-value decision per step so animations play clearly on the 3D board.
 */
export function computeTacticalOpponentStep(
  state: BattleCommandState,
  side: BattleSide,
): BattleCommandState {
  if (state.winner || state.currentTurn !== side) return state;
  const enemy = oppositeSide(side);
  const enemyHqRow = enemy === 'blue' ? 7 : 0;

  // 1) Fire any ready unit that already has a valid target in range (prioritize lethal kills or HQ)
  for (const unit of state.units) {
    if (unit.side !== side || unit.hasAttacked) continue;
    const targets = getValidAttackTargets(state, unit);
    if (targets.length === 0) continue;

    let bestTarget = targets[0];
    let bestScore = -1;
    for (const t of targets) {
      let score = 10;
      if (t.targetType === 'hq') {
        score = state.hqHp[enemy] <= unit.attack ? 1000 : 80;
      } else {
        const enemyUnit = getUnitAt(state, t.col, t.row);
        if (enemyUnit) {
          score = enemyUnit.hp + enemyUnit.armor <= unit.attack ? 200 : 40 + enemyUnit.attack * 5;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestTarget = t;
      }
    }
    const afterAttack = attackTargetAction(state, side, unit.id, bestTarget.col, bestTarget.row);
    if (afterAttack) return afterAttack;
  }

  // 2) Play Airstrike if affordable and can hit >= 2 enemies or finish enemy HQ
  const airstrikeCard = state.hands[side].find((c) => c.cardId === 'airstrike');
  if (airstrikeCard && state.cp[side] >= BC_CARD_CATALOG.airstrike.cost) {
    let bestStrike: { col: number; row: number; score: number } | null = null;
    for (let r = 0; r < BC_ROWS; r++) {
      for (let c = 0; c < BC_COLS; c++) {
        if (isHqTile(c, r) === side) continue;
        let score = 0;
        if (isHqTile(c, r) === enemy) score += 35;
        for (const u of state.units) {
          if (u.side !== enemy) continue;
          const d = manhattanDist(c, r, u.col, u.row);
          if (d === 0) score += 45 + (u.hp <= 3 ? 35 : 0);
          else if (d === 1) score += 25 + (u.hp <= 2 ? 25 : 0);
        }
        if (score >= 45 && (!bestStrike || score > bestStrike.score)) {
          bestStrike = { col: c, row: r, score };
        }
      }
    }
    if (bestStrike) {
      const afterStrike = playCardAction(
        state,
        side,
        airstrikeCard.uid,
        bestStrike.col,
        bestStrike.row,
      );
      if (afterStrike) return afterStrike;
    }
  }

  // 3) Deploy highest-value affordable troop card toward the central bridge or defensive flank
  const affordableTroops = state.hands[side]
    .filter((c) => {
      const def = BC_CARD_CATALOG[c.cardId];
      return def.kind === 'unit' && state.cp[side] >= def.cost;
    })
    .sort((a, b) => BC_CARD_CATALOG[b.cardId].cost - BC_CARD_CATALOG[a.cardId].cost);

  if (affordableTroops.length > 0) {
    const deployTiles = getValidDeployTiles(state, side);
    if (deployTiles.length > 0) {
      const chosenCard = affordableTroops[0];
      // Prefer forward row (row 1 for red, row 6 for blue) & central road columns 2,3
      const sortedTiles = [...deployTiles].sort((a, b) => {
        const aForward = side === 'red' ? a.row : BC_ROWS - 1 - a.row;
        const bForward = side === 'red' ? b.row : BC_ROWS - 1 - b.row;
        const aCenter = Math.abs(a.col - 2.5);
        const bCenter = Math.abs(b.col - 2.5);
        return bForward * 3 - bCenter - (aForward * 3 - aCenter);
      });
      const afterDeploy = playCardAction(
        state,
        side,
        chosenCard.uid,
        sortedTiles[0].col,
        sortedTiles[0].row,
      );
      if (afterDeploy) return afterDeploy;
    }
  }

  // 4) Equip Trench Cover on damaged front-line heavy unit if affordable
  const coverCard = state.hands[side].find((c) => c.cardId === 'trench_cover');
  if (coverCard && state.cp[side] >= BC_CARD_CATALOG.trench_cover.cost) {
    const candidate = state.units
      .filter((u) => u.side === side && u.armor < 2)
      .sort((a, b) => b.maxHp - a.maxHp)[0];
    if (candidate) {
      const afterCover = playCardAction(state, side, coverCard.uid, candidate.col, candidate.row);
      if (afterCover) return afterCover;
    }
  }

  // 5) Advance friendly units toward the enemy HQ / closest enemy
  for (const unit of state.units) {
    if (unit.side !== side || unit.movesLeft <= 0) continue;
    const moves = getValidMoveTiles(state, unit);
    if (moves.length === 0) continue;

    let bestMove = moves[0];
    let bestScore = -999;
    for (const m of moves) {
      const distToHq = manhattanDist(m.col, m.row, 2, enemyHqRow);
      const curDistToHq = manhattanDist(unit.col, unit.row, 2, enemyHqRow);
      let score = (curDistToHq - distToHq) * 14;
      const terrain = getTileTerrain(m.col, m.row);
      if (terrain === 'bridge') score += 6;
      if (terrain === 'trench') score += 5;

      // Bonus if moving here puts an enemy in attack range
      const enemyInRange = state.units.some(
        (e) => e.side === enemy && manhattanDist(m.col, m.row, e.col, e.row) <= unit.attackRange,
      );
      if (enemyInRange && !unit.hasAttacked) score += 28;
      if (manhattanDist(m.col, m.row, 2, enemyHqRow) <= unit.attackRange && !unit.hasAttacked) {
        score += 36;
      }

      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }
    }

    if (bestScore > 0) {
      const afterMove = moveUnitAction(state, side, unit.id, bestMove.col, bestMove.row);
      if (afterMove) return afterMove;
    }
  }

  // 6) Use Rapid Advance on a front-line attacker that can push forward
  const advanceCard = state.hands[side].find((c) => c.cardId === 'rapid_advance');
  if (advanceCard && state.cp[side] >= BC_CARD_CATALOG.rapid_advance.cost) {
    const frontUnit = state.units
      .filter((u) => u.side === side && u.movesLeft === 0)
      .sort((a, b) => {
        const da = manhattanDist(a.col, a.row, 2, enemyHqRow);
        const db = manhattanDist(b.col, b.row, 2, enemyHqRow);
        return da - db;
      })[0];
    if (frontUnit) {
      const afterAdv = playCardAction(state, side, advanceCard.uid, frontUnit.col, frontUnit.row);
      if (afterAdv) return afterAdv;
    }
  }

  // 7) Otherwise end turn
  return endTurnAction(state, side) || state;
}
