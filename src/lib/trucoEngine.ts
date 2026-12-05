export type TrucoMode = '1v1' | '2v2' | '3v3';
export type TrucoSlot = 1 | 2 | 3 | 4 | 5 | 6;
export type TrucoTeam = 1 | 2;
export type TrucoSuit = 'clubs' | 'hearts' | 'spades' | 'diamonds';
export type TrucoRank = '4' | '5' | '6' | '7' | 'Q' | 'J' | 'K' | 'A' | '2' | '3';
export type TrucoPhase = 'mao_de_10_decision' | 'playing' | 'truco_response' | 'finished';

export interface TrucoCard {
  id: string;
  rank: TrucoRank;
  suit: TrucoSuit;
}

export interface TrucoPlayedCard {
  slot: TrucoSlot;
  team: TrucoTeam;
  card: TrucoCard | null; // null when hidden face-down to other players (or faceDown bluff)
  faceDown: boolean;
  power: number; // 0 if faceDown
}

export interface TrucoBubbleMessage {
  id: string;
  slot: TrucoSlot;
  senderName: string;
  kind: 'emoji' | 'phrase' | 'text';
  text: string;
  ts: number;
}

export interface TrucoPendingRaise {
  requestedBySlot: TrucoSlot;
  requestedByTeam: TrucoTeam;
  requestedByName: string;
  fromValue: number;
  toValue: number;
  label: string;
}

export interface TrucoSeatPublic {
  slot: TrucoSlot;
  userId: string | null;
  name: string | null;
  avatarUrl?: string | null;
  badge?: 'ouro' | 'prata' | 'bronze';
  countryCode?: string;
  countryFlag?: string;
  lang?: string;
  team: TrucoTeam;
  cardCount: number;
}

export interface TrucoPublicState {
  trucoMode: TrucoMode;
  maxPlayers: 2 | 4 | 6;
  seats: TrucoSeatPublic[];
  scoreTeam1: number;
  scoreTeam2: number;
  handNumber: number;
  dealerSlot: TrucoSlot;
  turn: TrucoSlot;
  phase: TrucoPhase;
  stakeValue: number; // 2, 4, 6, 9, 12
  lastRaiseTeam: TrucoTeam | null;
  pendingRaise: TrucoPendingRaise | null;
  isMaoDe10: boolean;
  maoDe10Team: TrucoTeam | null;
  isMaoDeFerro: boolean;
  trickIndex: number; // 0, 1, 2
  trickWinners: Array<TrucoTeam | 'tie'>;
  tableCards: TrucoPlayedCard[];
  lastCompletedTrick: TrucoPlayedCard[];
  myHand: Array<TrucoCard | null>; // null entries during Mão de Ferro (dark hand)
  partnerHands?: Array<{ slot: TrucoSlot; name: string; cards: TrucoCard[] }>; // visible only to Mão de 10 deciding team
  lastAction: string | null;
  dealSeq: number;
  winnerTeam: TrucoTeam | null;
  winnerSlots: TrucoSlot[];
  winReason: string | null;
}

export interface TrucoServerInternalState {
  trucoMode: TrucoMode;
  maxPlayers: 2 | 4 | 6;
  scoreTeam1: number;
  scoreTeam2: number;
  handNumber: number;
  dealerSlot: TrucoSlot;
  handStarterSlot: TrucoSlot;
  trickStarterSlot: TrucoSlot;
  turn: TrucoSlot;
  phase: TrucoPhase;
  stakeValue: number;
  lastRaiseTeam: TrucoTeam | null;
  pendingRaise: TrucoPendingRaise | null;
  isMaoDe10: boolean;
  maoDe10Team: TrucoTeam | null;
  isMaoDeFerro: boolean;
  trickIndex: number;
  trickWinners: Array<TrucoTeam | 'tie'>;
  tableCards: Array<{
    slot: TrucoSlot;
    team: TrucoTeam;
    card: TrucoCard;
    faceDown: boolean;
    power: number;
  }>;
  lastCompletedTrick: TrucoPlayedCard[];
  hands: Record<TrucoSlot, TrucoCard[]>;
  lastAction: string | null;
  dealSeq: number;
  winnerTeam: TrucoTeam | null;
  winnerSlots: TrucoSlot[];
  winReason: string | null;
}

const RANKS: TrucoRank[] = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'];
const SUITS: TrucoSuit[] = ['clubs', 'hearts', 'spades', 'diamonds'];

const BASE_RANK_POWER: Record<TrucoRank, number> = {
  '4': 1,
  '5': 2,
  '6': 3,
  '7': 4,
  Q: 5,
  J: 6,
  K: 7,
  A: 8,
  '2': 9,
  '3': 10,
};

export function getTrucoMaxPlayers(mode: TrucoMode): 2 | 4 | 6 {
  if (mode === '3v3') return 6;
  if (mode === '2v2') return 4;
  return 2;
}

export function getTrucoSlotTeam(slot: TrucoSlot): TrucoTeam {
  return slot % 2 === 1 ? 1 : 2;
}

export function getTrucoTeamSlots(mode: TrucoMode, team: TrucoTeam): TrucoSlot[] {
  const maxP = getTrucoMaxPlayers(mode);
  const out: TrucoSlot[] = [];
  for (let s = 1; s <= maxP; s++) {
    const slot = s as TrucoSlot;
    if (getTrucoSlotTeam(slot) === team) out.push(slot);
  }
  return out;
}

export function getNextTrucoSlot(current: TrucoSlot, maxPlayers: 2 | 4 | 6): TrucoSlot {
  return (((current % maxPlayers) + 1) as TrucoSlot);
}

/**
 * Official Truco Mineiro fixed manilhas:
 * 4♣ (Zap) = 104 > 7♥ (Copas) = 103 > A♠ (Espadilha) = 102 > 7♦ (Ouros / Pica-fumo) = 101
 */
export function getMineiroManilhaLabel(card: TrucoCard): string | null {
  if (card.rank === '4' && card.suit === 'clubs') return 'ZAP';
  if (card.rank === '7' && card.suit === 'hearts') return 'COPAS';
  if (card.rank === 'A' && card.suit === 'spades') return 'ESPADILHA';
  if (card.rank === '7' && card.suit === 'diamonds') return 'OUROS';
  return null;
}

export function getMineiroCardPower(card: TrucoCard): number {
  if (card.rank === '4' && card.suit === 'clubs') return 104;
  if (card.rank === '7' && card.suit === 'hearts') return 103;
  if (card.rank === 'A' && card.suit === 'spades') return 102;
  if (card.rank === '7' && card.suit === 'diamonds') return 101;
  return BASE_RANK_POWER[card.rank];
}

export function getNextRaiseValue(currentValue: number): number | null {
  if (currentValue === 2) return 4;
  if (currentValue === 4) return 6;
  if (currentValue === 6) return 9;
  if (currentValue === 9) return 12;
  return null;
}

export function getRaiseLabel(toValue: number): string {
  if (toValue === 4) return 'TRUCO!';
  if (toValue === 6) return 'SEIS!';
  if (toValue === 9) return 'NOVE!';
  if (toValue === 12) return 'DOZE!';
  return `${toValue} PONTOS!`;
}

export function createTrucoDeck(): TrucoCard[] {
  const deck: TrucoCard[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ id: `${rank}_${suit}`, rank, suit });
    }
  }
  return deck;
}

function shuffleCards<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function formatTrucoCardShort(card: TrucoCard): string {
  const suitSym: Record<TrucoSuit, string> = {
    clubs: '♣',
    hearts: '♥',
    spades: '♠',
    diamonds: '♦',
  };
  const manilha = getMineiroManilhaLabel(card);
  return manilha ? `${card.rank}${suitSym[card.suit]} (${manilha})` : `${card.rank}${suitSym[card.suit]}`;
}

export function dealNewTrucoHand(
  state: TrucoServerInternalState,
  seatNames?: Partial<Record<TrucoSlot, string>>,
): void {
  const deck = shuffleCards(createTrucoDeck());
  const hands: Record<TrucoSlot, TrucoCard[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
    6: [],
  };

  let cursor = 0;
  for (let s = 1; s <= state.maxPlayers; s++) {
    const slot = s as TrucoSlot;
    hands[slot] = [deck[cursor++], deck[cursor++], deck[cursor++]];
  }

  state.hands = hands;
  state.handNumber += 1;
  state.dealSeq += 1;
  state.dealerSlot =
    state.handNumber === 1 ? 1 : getNextTrucoSlot(state.dealerSlot, state.maxPlayers);
  const starter = getNextTrucoSlot(state.dealerSlot, state.maxPlayers);
  state.handStarterSlot = starter;
  state.trickStarterSlot = starter;
  state.turn = starter;
  state.stakeValue = 2;
  state.lastRaiseTeam = null;
  state.pendingRaise = null;
  state.trickIndex = 0;
  state.trickWinners = [];
  state.tableCards = [];

  const t1 = state.scoreTeam1;
  const t2 = state.scoreTeam2;

  if (t1 === 10 && t2 === 10) {
    state.isMaoDeFerro = true;
    state.isMaoDe10 = false;
    state.maoDe10Team = null;
    state.phase = 'playing';
    state.lastAction = '🔥 MÃO DE FERRO (10 × 10)! Todos jogam NO ESCURO pela vitória!';
  } else if (t1 === 10 || t2 === 10) {
    state.isMaoDeFerro = false;
    state.isMaoDe10 = true;
    state.maoDe10Team = t1 === 10 ? 1 : 2;
    state.phase = 'mao_de_10_decision';
    const teamLabel = state.maoDe10Team === 1 ? 'Equipe A' : 'Equipe B';
    state.lastAction = `⚡ MÃO DE 10! ${teamLabel} decide se joga (vale 4 pts) ou corre (dá 2 pts).`;
  } else {
    state.isMaoDeFerro = false;
    state.isMaoDe10 = false;
    state.maoDe10Team = null;
    state.phase = 'playing';
    const starterName = seatNames?.[starter] || `Jogador ${starter}`;
    state.lastAction = `Mão #${state.handNumber} distribuída! Saída de ${starterName}.`;
  }
}

export function createInitialTrucoState(
  trucoMode: TrucoMode,
  seatNames?: Partial<Record<TrucoSlot, string>>,
): TrucoServerInternalState {
  const maxPlayers = getTrucoMaxPlayers(trucoMode);
  const state: TrucoServerInternalState = {
    trucoMode,
    maxPlayers,
    scoreTeam1: 0,
    scoreTeam2: 0,
    handNumber: 0,
    dealerSlot: 1,
    handStarterSlot: 1,
    trickStarterSlot: 1,
    turn: 1,
    phase: 'playing',
    stakeValue: 2,
    lastRaiseTeam: null,
    pendingRaise: null,
    isMaoDe10: false,
    maoDe10Team: null,
    isMaoDeFerro: false,
    trickIndex: 0,
    trickWinners: [],
    tableCards: [],
    lastCompletedTrick: [],
    hands: { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] },
    lastAction: null,
    dealSeq: 0,
    winnerTeam: null,
    winnerSlots: [],
    winReason: null,
  };
  dealNewTrucoHand(state, seatNames);
  return state;
}

function awardHandPoints(
  state: TrucoServerInternalState,
  winningTeam: TrucoTeam | 'tie',
  points: number,
  reasonPrefix: string,
  seatNames?: Partial<Record<TrucoSlot, string>>,
): { matchFinished: boolean } {
  if (winningTeam === 1) {
    state.scoreTeam1 = Math.min(12, state.scoreTeam1 + points);
  } else if (winningTeam === 2) {
    state.scoreTeam2 = Math.min(12, state.scoreTeam2 + points);
  }

  if (state.scoreTeam1 >= 12 || state.scoreTeam2 >= 12) {
    const winTeam: TrucoTeam = state.scoreTeam1 >= 12 ? 1 : 2;
    state.phase = 'finished';
    state.winnerTeam = winTeam;
    state.winnerSlots = getTrucoTeamSlots(state.trucoMode, winTeam);
    const winnersText = state.winnerSlots
      .map((s) => seatNames?.[s] || `Jogador ${s}`)
      .join(' & ');
    state.winReason =
      state.trucoMode === '1v1'
        ? `${winnersText} completou 12 pontos e venceu a partida de Truco Mineiro! (${state.scoreTeam1} × ${state.scoreTeam2})`
        : `Equipe ${winTeam === 1 ? 'A' : 'B'} (${winnersText}) bateu 12 pontos e venceu o Truco Mineiro! (${state.scoreTeam1} × ${state.scoreTeam2})`;
    state.lastAction = state.winReason;
    return { matchFinished: true };
  }

  dealNewTrucoHand(state, seatNames);
  state.lastAction = `${reasonPrefix} ${state.lastAction || ''}`.trim();
  return { matchFinished: false };
}

function evaluateHandWinner(trickWinners: Array<TrucoTeam | 'tie'>): TrucoTeam | 'tie' | null {
  if (trickWinners.length < 2) return null;
  const [t1, t2, t3] = trickWinners;

  // After 2 tricks:
  if (trickWinners.length === 2) {
    if (t1 === 'tie' && t2 !== 'tie') return t2; // Tie on 1st -> 2nd decides
    if (t1 !== 'tie' && t2 === 'tie') return t1; // Won 1st + tie on 2nd -> 1st winner wins
    if (t1 !== 'tie' && t1 === t2) return t1; // Won both 1st and 2nd
    return null; // Need 3rd trick (1-1 or tie-tie)
  }

  // After 3 tricks:
  if (t3 !== 'tie') return t3;
  // 3rd trick tied: whoever won 1st trick wins; if all 3 tied, hand is a draw (0 pts)
  if (t1 !== 'tie') return t1;
  return 'tie';
}

export function applyTrucoMaoDe10Decision(
  state: TrucoServerInternalState,
  slot: TrucoSlot,
  action: 'play' | 'run',
  seatNames?: Partial<Record<TrucoSlot, string>>,
): { ok: boolean; error?: string; matchFinished?: boolean } {
  if (state.phase !== 'mao_de_10_decision' || !state.maoDe10Team) {
    return { ok: false, error: 'Não há decisão de Mão de 10 ativa.' };
  }
  const slotTeam = getTrucoSlotTeam(slot);
  if (slotTeam !== state.maoDe10Team) {
    return { ok: false, error: 'Apenas a equipe com 10 pontos decide a Mão de 10.' };
  }

  const actorName = seatNames?.[slot] || `Jogador ${slot}`;
  const teamLabel = slotTeam === 1 ? 'Equipe A' : 'Equipe B';

  if (action === 'play') {
    state.stakeValue = 4;
    state.phase = 'playing';
    state.lastAction = `${actorName} aceitou a Mão de 10! ${teamLabel} joga valendo 4 pontos!`;
    return { ok: true, matchFinished: false };
  }

  // Run from Mão de 10 -> opposing team gets 2 points
  const oppTeam: TrucoTeam = slotTeam === 1 ? 2 : 1;
  const oppLabel = oppTeam === 1 ? 'Equipe A' : 'Equipe B';
  const { matchFinished } = awardHandPoints(
    state,
    oppTeam,
    2,
    `${actorName} correu da Mão de 10! +2 pts para ${oppLabel}.`,
    seatNames,
  );
  return { ok: true, matchFinished };
}

export function canSlotCallTruco(state: TrucoServerInternalState, slot: TrucoSlot): boolean {
  if (state.phase !== 'playing') return false;
  if (state.isMaoDe10 || state.isMaoDeFerro) return false;
  if (state.turn !== slot) return false;
  const nextVal = getNextRaiseValue(state.stakeValue);
  if (!nextVal) return false;
  const myTeam = getTrucoSlotTeam(slot);
  if (state.lastRaiseTeam === myTeam) return false;
  return true;
}

export function applyTrucoCallRaise(
  state: TrucoServerInternalState,
  slot: TrucoSlot,
  seatNames?: Partial<Record<TrucoSlot, string>>,
): { ok: boolean; error?: string; raiseLabel?: string; toValue?: number } {
  if (state.phase !== 'playing') {
    return { ok: false, error: 'Não é possível pedir Truco neste momento.' };
  }
  if (state.isMaoDe10 || state.isMaoDeFerro) {
    return { ok: false, error: 'Não é permitido pedir Truco na Mão de 10 ou Mão de Ferro.' };
  }
  if (state.turn !== slot) {
    return { ok: false, error: 'Você só pode pedir Truco na sua vez de jogar.' };
  }
  const myTeam = getTrucoSlotTeam(slot);
  if (state.lastRaiseTeam === myTeam) {
    return { ok: false, error: 'Sua equipe já pediu o último aumento. Aguarde o adversário.' };
  }
  const nextVal = getNextRaiseValue(state.stakeValue);
  if (!nextVal) {
    return { ok: false, error: 'A mão já está no valor máximo (12 pontos).' };
  }

  const label = getRaiseLabel(nextVal);
  const actorName = seatNames?.[slot] || `Jogador ${slot}`;
  state.pendingRaise = {
    requestedBySlot: slot,
    requestedByTeam: myTeam,
    requestedByName: actorName,
    fromValue: state.stakeValue,
    toValue: nextVal,
    label,
  };
  state.phase = 'truco_response';
  state.lastAction = `🔥 ${actorName} gritou ${label} (valendo ${nextVal} pontos)!`;
  return { ok: true, raiseLabel: label, toValue: nextVal };
}

export function applyTrucoRespondRaise(
  state: TrucoServerInternalState,
  slot: TrucoSlot,
  action: 'accept' | 'run' | 'raise',
  seatNames?: Partial<Record<TrucoSlot, string>>,
): { ok: boolean; error?: string; matchFinished?: boolean; shoutText?: string } {
  if (state.phase !== 'truco_response' || !state.pendingRaise) {
    return { ok: false, error: 'Não há pedido de Truco aguardando resposta.' };
  }
  const myTeam = getTrucoSlotTeam(slot);
  if (myTeam === state.pendingRaise.requestedByTeam) {
    return { ok: false, error: 'Aguarde a equipe adversária responder ao pedido.' };
  }

  const actorName = seatNames?.[slot] || `Jogador ${slot}`;
  const req = state.pendingRaise;

  if (action === 'run') {
    const winTeam = req.requestedByTeam;
    const pts = req.fromValue;
    const winLabel = winTeam === 1 ? 'Equipe A' : 'Equipe B';
    state.pendingRaise = null;
    const { matchFinished } = awardHandPoints(
      state,
      winTeam,
      pts,
      `${actorName} correu do ${req.label}! +${pts} pts para ${winLabel}.`,
      seatNames,
    );
    return { ok: true, matchFinished, shoutText: 'CORREU! 😅' };
  }

  if (action === 'accept') {
    state.stakeValue = req.toValue;
    state.lastRaiseTeam = req.requestedByTeam;
    state.pendingRaise = null;
    state.phase = 'playing';
    state.lastAction = `${actorName} ACEITOU! Mão agora vale ${state.stakeValue} pontos!`;
    return { ok: true, matchFinished: false, shoutText: `DESCE! (${state.stakeValue} pts) 🔥` };
  }

  // Retrucar / Raise immediately to next tier
  const nextTier = getNextRaiseValue(req.toValue);
  if (!nextTier) {
    return { ok: false, error: 'Não é possível aumentar além de 12 pontos.' };
  }
  const nextLabel = getRaiseLabel(nextTier);
  state.stakeValue = req.toValue;
  state.lastRaiseTeam = req.requestedByTeam;
  state.pendingRaise = {
    requestedBySlot: slot,
    requestedByTeam: myTeam,
    requestedByName: actorName,
    fromValue: req.toValue,
    toValue: nextTier,
    label: nextLabel,
  };
  state.lastAction = `💥 ${actorName} RETRUCOU! ${nextLabel} (valendo ${nextTier} pontos)!`;
  return { ok: true, matchFinished: false, shoutText: `${nextLabel} 💥` };
}

export function applyTrucoPlayCard(
  state: TrucoServerInternalState,
  slot: TrucoSlot,
  cardId: string,
  faceDownRequested: boolean,
  seatNames?: Partial<Record<TrucoSlot, string>>,
): { ok: boolean; error?: string; trickCompleted?: boolean; handCompleted?: boolean; matchFinished?: boolean } {
  if (state.phase !== 'playing') {
    return { ok: false, error: 'Aguarde a decisão atual antes de jogar uma carta.' };
  }
  if (state.turn !== slot) {
    return { ok: false, error: 'Aguarde a sua vez de jogar.' };
  }
  const hand = state.hands[slot];
  const idx = hand.findIndex((c) => c.id === cardId);
  if (idx === -1) {
    return { ok: false, error: 'Carta não encontrada na sua mão.' };
  }

  // Face-down hidden card bluff is ONLY allowed on 2nd or 3rd trick (and not in Mão de Ferro)
  const faceDown = Boolean(faceDownRequested && state.trickIndex >= 1 && !state.isMaoDeFerro);
  const [card] = hand.splice(idx, 1);
  const team = getTrucoSlotTeam(slot);
  const power = faceDown ? 0 : getMineiroCardPower(card);
  const actorName = seatNames?.[slot] || `Jogador ${slot}`;

  state.tableCards.push({
    slot,
    team,
    card,
    faceDown,
    power,
  });

  state.lastAction = faceDown
    ? `${actorName} jogou uma Carta Coberta 🤫.`
    : `${actorName} bateu ${formatTrucoCardShort(card)} na mesa!`;

  // Check if everyone played in this trick
  if (state.tableCards.length < state.maxPlayers) {
    state.turn = getNextTrucoSlot(slot, state.maxPlayers);
    return { ok: true, trickCompleted: false, handCompleted: false, matchFinished: false };
  }

  // Resolve trick winner!
  let maxPower = -1;
  let bestTeam1Power = -1;
  let bestTeam2Power = -1;
  let winningSlot: TrucoSlot = state.trickStarterSlot;

  for (const pc of state.tableCards) {
    if (pc.team === 1 && pc.power > bestTeam1Power) bestTeam1Power = pc.power;
    if (pc.team === 2 && pc.power > bestTeam2Power) bestTeam2Power = pc.power;
    if (pc.power > maxPower) {
      maxPower = pc.power;
      winningSlot = pc.slot;
    }
  }

  let trickResult: TrucoTeam | 'tie';
  if (bestTeam1Power > bestTeam2Power) {
    trickResult = 1;
  } else if (bestTeam2Power > bestTeam1Power) {
    trickResult = 2;
  } else {
    trickResult = 'tie';
    winningSlot = state.trickStarterSlot;
  }

  state.lastCompletedTrick = state.tableCards.map((pc) => ({
    slot: pc.slot,
    team: pc.team,
    card: pc.faceDown ? null : pc.card,
    faceDown: pc.faceDown,
    power: pc.power,
  }));
  state.trickWinners.push(trickResult);
  state.tableCards = [];

  const handWinner = evaluateHandWinner(state.trickWinners);
  if (handWinner !== null) {
    if (handWinner === 'tie') {
      const { matchFinished } = awardHandPoints(
        state,
        'tie',
        0,
        'Empachou as 3 vazas! Ninguém pontua nesta mão.',
        seatNames,
      );
      return { ok: true, trickCompleted: true, handCompleted: true, matchFinished };
    }
    const winLabel = handWinner === 1 ? 'Equipe A' : 'Equipe B';
    const { matchFinished } = awardHandPoints(
      state,
      handWinner,
      state.stakeValue,
      `🏆 ${winLabel} levou a mão (+${state.stakeValue} pts)!`,
      seatNames,
    );
    return { ok: true, trickCompleted: true, handCompleted: true, matchFinished };
  }

  // Advance to next trick
  state.trickIndex += 1;
  state.trickStarterSlot = winningSlot;
  state.turn = winningSlot;

  const trickSummary =
    trickResult === 'tie'
      ? `Vaza ${state.trickIndex} empachou (cangou)!`
      : `Vaza ${state.trickIndex}: ponto da Equipe ${trickResult === 1 ? 'A' : 'B'}!`;
  state.lastAction = `${trickSummary} Próximo a jogar: ${seatNames?.[winningSlot] || `Jogador ${winningSlot}`}.`;

  return { ok: true, trickCompleted: true, handCompleted: false, matchFinished: false };
}

export function buildTrucoPublicStateForSlot(
  state: TrucoServerInternalState,
  seats: TrucoSeatPublic[],
  forSlot?: TrucoSlot,
  seatNames?: Partial<Record<TrucoSlot, string>>,
): TrucoPublicState {
  const myTeam = forSlot ? getTrucoSlotTeam(forSlot) : null;
  const rawMyHand = forSlot ? state.hands[forSlot] || [] : [];
  // In Mão de Ferro (10x10), hide even your own cards until played!
  const myHand: Array<TrucoCard | null> = state.isMaoDeFerro
    ? rawMyHand.map(() => null)
    : rawMyHand;

  let partnerHands: Array<{ slot: TrucoSlot; name: string; cards: TrucoCard[] }> | undefined;
  if (
    state.phase === 'mao_de_10_decision' &&
    forSlot &&
    myTeam &&
    myTeam === state.maoDe10Team &&
    state.maxPlayers > 2
  ) {
    partnerHands = getTrucoTeamSlots(state.trucoMode, myTeam)
      .filter((s) => s !== forSlot)
      .map((s) => ({
        slot: s,
        name: seatNames?.[s] || `Parceiro ${s}`,
        cards: state.hands[s] || [],
      }));
  }

  return {
    trucoMode: state.trucoMode,
    maxPlayers: state.maxPlayers,
    seats: seats.map((s) => ({
      ...s,
      cardCount: (state.hands[s.slot] || []).length,
    })),
    scoreTeam1: state.scoreTeam1,
    scoreTeam2: state.scoreTeam2,
    handNumber: state.handNumber,
    dealerSlot: state.dealerSlot,
    turn: state.turn,
    phase: state.phase,
    stakeValue: state.stakeValue,
    lastRaiseTeam: state.lastRaiseTeam,
    pendingRaise: state.pendingRaise,
    isMaoDe10: state.isMaoDe10,
    maoDe10Team: state.maoDe10Team,
    isMaoDeFerro: state.isMaoDeFerro,
    trickIndex: state.trickIndex,
    trickWinners: state.trickWinners,
    tableCards: state.tableCards.map((pc) => ({
      slot: pc.slot,
      team: pc.team,
      card: pc.faceDown ? null : pc.card,
      faceDown: pc.faceDown,
      power: pc.power,
    })),
    lastCompletedTrick: state.lastCompletedTrick,
    myHand,
    ...(partnerHands ? { partnerHands } : {}),
    lastAction: state.lastAction,
    dealSeq: state.dealSeq,
    winnerTeam: state.winnerTeam,
    winnerSlots: state.winnerSlots,
    winReason: state.winReason,
  };
}

/**
 * Tactical AI decision helper (used by Solo Practice mode and Server 1st-timeout auto-move)
 */
export function pickTrucoAiAction(
  state: TrucoServerInternalState,
  slot: TrucoSlot,
  allowStrategicRaise = true,
):
  | { type: 'mao10'; action: 'play' | 'run' }
  | { type: 'respond_raise'; action: 'accept' | 'run' | 'raise' }
  | { type: 'call_raise' }
  | { type: 'play_card'; cardId: string; faceDown: boolean }
  | null {
  const hand = state.hands[slot] || [];
  const myTeam = getTrucoSlotTeam(slot);
  const powers = hand.map((c) => getMineiroCardPower(c)).sort((a, b) => b - a);
  const hasManilha = powers.some((p) => p >= 101);
  const handStrength = powers.reduce((acc, p) => acc + (p >= 101 ? 18 : p), 0);

  if (state.phase === 'mao_de_10_decision' && state.maoDe10Team === myTeam) {
    return { type: 'mao10', action: hasManilha || handStrength >= 22 ? 'play' : 'run' };
  }

  if (
    state.phase === 'truco_response' &&
    state.pendingRaise &&
    state.pendingRaise.requestedByTeam !== myTeam
  ) {
    const canRetruco = Boolean(getNextRaiseValue(state.pendingRaise.toValue));
    if (allowStrategicRaise && canRetruco && (powers[0] >= 103 || (hasManilha && handStrength >= 26))) {
      return { type: 'respond_raise', action: 'raise' };
    }
    if (hasManilha || handStrength >= 16 || state.trickWinners[0] === myTeam) {
      return { type: 'respond_raise', action: 'accept' };
    }
    return { type: 'respond_raise', action: 'run' };
  }

  if (state.phase === 'playing' && state.turn === slot && hand.length > 0) {
    // Consider calling Truco/Seis strategically
    if (
      allowStrategicRaise &&
      canSlotCallTruco(state, slot) &&
      ((hasManilha && Math.random() < 0.35) || (handStrength >= 26 && Math.random() < 0.25))
    ) {
      return { type: 'call_raise' };
    }

    // Pick card tactically
    const sorted = [...hand].sort((a, b) => getMineiroCardPower(a) - getMineiroCardPower(b));
    let oppBest = -1;
    let partnerBest = -1;
    for (const pc of state.tableCards) {
      if (pc.team === myTeam && pc.power > partnerBest) partnerBest = pc.power;
      if (pc.team !== myTeam && pc.power > oppBest) oppBest = pc.power;
    }

    // If partner is already winning strongly, throw weakest card (optionally faceDown on trick 2+)
    if (partnerBest > oppBest && partnerBest >= 9) {
      const weak = sorted[0];
      const hide = Boolean(state.trickIndex >= 1 && !state.isMaoDeFerro && Math.random() < 0.35);
      return { type: 'play_card', cardId: weak.id, faceDown: hide };
    }

    // Otherwise try to beat oppBest with the smallest winning card
    if (oppBest > 0) {
      const winner = sorted.find((c) => getMineiroCardPower(c) > oppBest);
      if (winner) {
        return { type: 'play_card', cardId: winner.id, faceDown: false };
      }
      // Can't beat: discard weakest card (sometimes face-down bluff on trick 2+)
      const weak = sorted[0];
      const hide = Boolean(state.trickIndex >= 1 && !state.isMaoDeFerro && Math.random() < 0.45);
      return { type: 'play_card', cardId: weak.id, faceDown: hide };
    }

    // Leading the trick: play strongest card on trick 1 or 3, or medium on trick 2
    const chosen = sorted[sorted.length - 1];
    return { type: 'play_card', cardId: chosen.id, faceDown: false };
  }

  return null;
}
