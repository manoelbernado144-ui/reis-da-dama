export type TabId = 'inicio' | 'jogar' | 'convites' | 'ranking' | 'perfil' | 'chat';

export type BadgeTier = 'ouro' | 'prata' | 'bronze';

export type PlayMode =
  | 'hub'
  | 'dama'
  | 'damas_turcas'
  | 'ludo'
  | 'sinuca'
  | 'battle_command'
  | 'velha'
  | 'xadrez'
  | 'corrida'
  | 'f1'
  | 'downhill'
  | 'domino'
  | 'truco'
  | 'ww2_fps';

export type OnlineGameType = 'dama' | 'ludo' | 'sinuca' | 'battle_command' | 'velha' | 'xadrez' | 'corrida' | 'downhill' | 'domino' | 'truco';

export const STAKE_OPTIONS_CENTS = [200, 500, 1000, 2000, 5000, 10000] as const;

export type CurrencyCode =
  | 'BRL'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'ARS'
  | 'MXN'
  | 'CAD'
  | 'AUD'
  | 'CLP'
  | 'COP'
  | 'PEN'
  | 'CHF'
  | 'JPY';

export type LangCode =
  | 'pt'
  | 'en'
  | 'es'
  | 'fr'
  | 'de'
  | 'it'
  | 'ru'
  | 'zh'
  | 'ja'
  | 'ko'
  | 'ar'
  | 'hi'
  | 'tr'
  | 'nl'
  | 'pl'
  | 'uk';

export type BanDuration = '1d' | '7d' | '30d' | 'permanent';

export interface UserBanInfo {
  active: boolean;
  reason: string;
  duration: BanDuration;
  bannedAt: string;
  bannedUntil: string | null; // null = permanent
}

export type ViolationType = 'abandonment' | 'profanity' | 'fraud';

export interface ViolationRecord {
  id: string;
  userId: string;
  userName: string;
  type: ViolationType;
  details: string;
  createdAt: string;
}

export interface SupabaseAuthSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'player';
  avatarUrl?: string | null;
  badge?: BadgeTier;
  rankPosition?: number;
  countryCode: string;
  currency: CurrencyCode;
  preferredLanguage?: LangCode;
  hasSavedProfileLocale?: boolean;
  balanceCents: number;
  withdrawBalanceCents?: number;
  saldoFichas?: number;
  saldoDolar?: number;
  referralCode: string;
  matchesPlayed?: number;
  wins: number;
  draws: number;
  losses: number;
  points?: number;
  rulesAcceptedAt?: string | null;
  abandonmentCount?: number;
  ban?: UserBanInfo | null;
  createdAt: string;
}

export interface MatchHistoryRecord {
  id: string;
  userId: string;
  jogador: string;
  adversario: string;
  resultado: 'vitoria' | 'derrota' | 'empate';
  data: string;
  premioCents: number;
  gameName?: string;
}

export interface ChatMessage {
  id: string;
  userId: string;
  userName: string;
  role: 'admin' | 'player';
  text: string;
  lang?: LangCode;
  countryFlag?: string;
  avatarUrl?: string;
  isOnline?: boolean;
  createdAt: string;
}

export interface OnlinePlayer {
  id: string;
  name: string;
  countryCode: string;
  countryFlag: string;
  lang: LangCode;
  avatarUrl: string;
  hasCustomAvatar?: boolean;
  badge?: BadgeTier;
  rankPosition?: number;
  online: boolean;
  wins: number;
  isRealUser?: boolean;
}

export type NotificationKind = 'online' | 'invite' | 'message';

export interface SocialNotification {
  id: string;
  kind: NotificationKind;
  fromUserId: string;
  fromUserName: string;
  fromCountryFlag: string;
  fromLang: LangCode;
  gameType?: OnlineGameType;
  messageText?: string;
  inviteId?: string;
  createdAt: string;
  read: boolean;
}

export interface RoomInviteItem {
  id: string;
  roomId?: string;
  direction: 'incoming' | 'outgoing';
  fromUserId: string;
  fromUserName: string;
  fromCountryFlag: string;
  fromLang: LangCode;
  fromAvatarUrl?: string;
  toUserId: string;
  toUserName: string;
  toCountryFlag: string;
  toLang: LangCode;
  toAvatarUrl?: string;
  gameType: OnlineGameType;
  stakeCents?: number;
  roomCode?: string;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  roomStatus?: 'waiting' | 'active' | 'declined' | 'expired';
  createdAt: string;
  expiresAt?: string;
}

export type PaymentMethod = 'pix' | 'paypal';

export type TransactionType =
  | 'deposit'
  | 'withdraw'
  | 'bet'
  | 'bet_win'
  | 'bet_refund'
  | 'admin_adjust'
  | 'referral_bonus';

export type TransactionStatus =
  | 'pending'
  | 'paid'
  | 'approved'
  | 'auto_approved'
  | 'rejected'
  | 'completed';

export interface WalletTransaction {
  id: string;
  userId: string;
  userName: string;
  type: TransactionType;
  amountCents: number;
  displayCurrency?: CurrencyCode;
  displayAmountCents?: number;
  status: TransactionStatus;
  paymentMethod?: PaymentMethod;
  description: string;
  pixCode?: string;
  pixKey?: string;
  pixKeyType?: string;
  pixHolderName?: string;
  bankInfo?: string;
  supabaseAdminSaqueId?: string;
  mpPaymentId?: string;
  paypalEmail?: string;
  paypalOrderCode?: string;
  checkoutUrl?: string;
  payoutQueueStatus?: 'queued' | 'paid' | 'manual_review';
  createdAt: string;
  processedAt?: string;
}

export interface CarteiraAdmMovement {
  id: string;
  tipo: 'entrada' | 'saida';
  valorCents: number;
  status: 'concluido' | 'pendente' | 'erro';
  destino?: string;
  referencia?: string;
  descricao: string;
  createdAt: string;
}

export interface CarteiraAdmData {
  ok: boolean;
  saldoCents: number;
  totalEntradasCents: number;
  totalSaidasCents: number;
  destinoEmail: string;
  paypalConfigured: boolean;
  paypalMode: 'sandbox' | 'live';
  hasWebhookId: boolean;
  supabaseSynced: boolean;
  movimentacoes: CarteiraAdmMovement[];
}

export interface RoomSummary {
  id: string;
  code: string;
  gameType: OnlineGameType;
  hostUserId?: string;
  hostName: string;
  hostAvatarUrl?: string | null;
  hostBadge?: BadgeTier;
  stakeCents: number;
  dominoMode?: import('./lib/dominoEngine').DominoMode;
  trucoMode?: import('./lib/trucoEngine').TrucoMode;
  maxPlayers?: 2 | 4 | 6;
  currentPlayers?: number;
  createdAt?: string;
}

export interface DamaState {
  // 8x8: 0=empty, 1=red man, 2=red king, 3=black man, 4=black king
  board: number[][];
  turn: 1 | 2;
  mustContinueFrom: { r: number; c: number } | null;
  redCount: number;
  blackCount: number;
  winnerSlot: 1 | 2 | null;
  winReason: string | null;
}

export interface VelhaState {
  board: (0 | 1 | 2)[]; // 9 cells: 0=empty, 1=X, 2=O
  turn: 1 | 2;
  startingSlot: 1 | 2;
  matchNumber: number;
  scoreP1: number;
  scoreP2: number;
  draws: number;
  winnerSlot: 1 | 2 | 0 | null;
  winLine: number[] | null;
  winReason: string | null;
}

export interface CorridaState {
  totalLaps: number;
  countdownStartAt: number | null;
  raceStartAt: number | null;
  p1Lap: number;
  p2Lap: number;
  p1Progress: number;
  p2Progress: number;
  p1FinishMs: number | null;
  p2FinishMs: number | null;
  winnerSlot: 1 | 2 | 0 | null;
  winReason: string | null;
}

export interface CorridaTelemetryPacket {
  slot: 1 | 2;
  x: number;
  y?: number;
  z: number;
  heading: number;
  vx?: number;
  vz?: number;
  speed: number;
  steer: number;
  braking: boolean;
  nitro: boolean;
  lap: number;
  progress: number;
  ts: number;
}

export interface GameRoomState {
  id: string;
  code: string;
  gameType: OnlineGameType;
  mode: 'online';
  stakeCents: number;
  payoutCents: number;
  status: 'waiting' | 'playing' | 'finished';
  p1Name: string;
  p2Name: string | null;
  p1AvatarUrl?: string | null;
  p2AvatarUrl?: string | null;
  p1Badge?: BadgeTier;
  p2Badge?: BadgeTier;
  winnerSlot: 1 | 2 | 0 | null;
  decisionSecondsLeft?: number;
  timeoutsP1?: number;
  timeoutsP2?: number;
  drawOfferFromSlot?: 1 | 2 | null;
  goodMoveEvent?: { slot: 1 | 2; seq: number; label: string } | null;
  timeoutNotice?: { slot: 1 | 2; reason: string; seq: number } | null;
  dama?: DamaState;
  velha?: VelhaState;
  xadrez?: import('./lib/chessEngine').ChessState;
  corrida?: CorridaState;
  domino?: import('./lib/dominoEngine').DominoPublicState;
  truco?: import('./lib/trucoEngine').TrucoPublicState;
  trucoMode?: import('./lib/trucoEngine').TrucoMode;
  maxPlayers?: 2 | 4 | 6;
  winReason?: string | null;
}

export interface AdminEarningEntry {
  id: string;
  gameName: string;
  roomOrMatchId: string;
  currency: CurrencyCode;
  stakeCents: number;
  potCents: number;
  feeCents: number;
  brlFeeCents: number;
  createdAt: string;
}

export interface AdminWithdrawalEntry {
  id: string;
  currency: CurrencyCode;
  amountCents: number;
  paymentMethod: PaymentMethod;
  destination: string;
  bankSummary?: string;
  status: 'completed';
  createdAt: string;
}

export interface AdminBankBrl {
  fullName: string;
  cpf: string;
  bankName: string;
  agency: string;
  accountNumber: string;
  pixKey: string;
  updatedAt?: string;
}

export interface AdminBankUsd {
  fullName: string;
  paypalEmail: string;
  usBankName: string;
  routingNumber: string;
  accountNumber: string;
  updatedAt?: string;
}

export interface AdminBankDetails {
  brl: AdminBankBrl | null;
  usd: AdminBankUsd | null;
}

export interface RoomChatMessage {
  id: string;
  senderName: string;
  senderSlot: 1 | 2;
  text: string;
  createdAt: string;
}

export interface InvitedFriendInfo {
  id: string;
  name: string;
  joinedAt: string;
  hasDeposited: boolean;
  hasPlayed: boolean;
  bonusEarnedCents: number;
}

export interface ReferralOverview {
  referralCode: string;
  invitesSentCount: number;
  invitedCount: number;
  playedCount: number;
  bonusEarnedCents: number;
  bonusPerInviteCents: number;
  invitedFriends: InvitedFriendInfo[];
}

export interface AdminReferralStats {
  totalInvitesSent: number;
  totalReferredSignups: number;
  totalReferredDeposited: number;
  totalReferredPlayed: number;
  totalReferralBonusCents: number;
}

export interface PlayInvite {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  gameType: OnlineGameType;
  status: 'pending' | 'accepted' | 'declined';
  roomId?: string;
  roomCode?: string;
  createdAt: string;
}

export interface AvailablePlayer {
  id: string;
  name: string;
  online: boolean;
  wins: number;
}
