import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import QRCode from 'qrcode';
import * as webPush from 'web-push';
import { WebSocket, WebSocketServer } from 'ws';
import {
  type ChessPromotionPiece,
  type ChessState,
  applyChessMove,
  createInitialChessState,
} from './src/lib/chessEngine.ts';
import {
  type DominoEnd,
  type DominoMode,
  type DominoPublicState,
  type DominoSeatPublic,
  type DominoServerInternalState,
  type DominoSlot,
  applyDominoDraw,
  applyDominoMove,
  createInitialDominoState,
  getDominoMaxPlayers,
  getSlotTeam,
  pickDominoAiMove,
  sumHandPoints,
} from './src/lib/dominoEngine.ts';
import {
  type TrucoMode,
  type TrucoPublicState,
  type TrucoSeatPublic,
  type TrucoServerInternalState,
  type TrucoSlot,
  type TrucoTeam,
  applyTrucoCallRaise,
  applyTrucoMaoDe10Decision,
  applyTrucoPlayCard,
  applyTrucoRespondRaise,
  buildTrucoPublicStateForSlot,
  createInitialTrucoState,
  getTrucoMaxPlayers,
  getTrucoSlotTeam,
  getTrucoTeamSlots,
  pickTrucoAiAction,
} from './src/lib/trucoEngine.ts';
import { containsProfanity } from './src/lib/profanity.ts';
import {
  SITE_MAINTENANCE_MESSAGE,
  SITE_MAINTENANCE_MODE,
} from './src/lib/maintenanceMode.ts';
import {
  type SupabaseProfileRecord,
  approveSupabasePaymentAndCreditFichas,
  checkSupabaseTablesStatus,
  creditSupabaseSaldoFichas,
  debitSupabaseSaldoFichas,
  deleteSupabaseAdminBanco,
  deleteSupabaseAdminCarteira,
  fetchAllSupabaseProfiles,
  fetchSupabaseAdminBancos,
  fetchSupabaseAdminCarteiras,
  fetchSupabaseAdminEarnings,
  fetchSupabaseAdminSaques,
  fetchSupabaseCarteiraAdm,
  fetchSupabaseComissoes,
  fetchSupabaseMatchHistory,
  fetchSupabasePagamentos,
  fetchSupabasePlatformFxAndFeeSettings,
  fetchSupabasePlatformProfitsBundle,
  fetchSupabaseProfileByIdOrEmail,
  fetchSupabaseRecentPendingPayments,
  fetchSupabaseUserPagamentos,
  findSupabasePaymentByRef,
  getPublicSupabaseAnonKey,
  getSupabaseSaldoFichasCents,
  getSupabaseUrl,
  insertSupabaseAdminBanco,
  insertSupabaseAdminCarteira,
  insertSupabaseAdminSaque,
  invokeSupabaseCriarPix,
  markSupabaseAdminSaquePaid,
  markSupabasePaymentRejected,
  recordSupabaseAdminLedgerEntry,
  supabaseAuthLogin,
  supabaseAuthRefreshSession,
  supabaseAuthRegister,
  supabaseAuthVerifyToken,
  syncCarteiraAdmToSupabase,
  syncComissaoToSupabase,
  syncGameToSupabase,
  syncMatchHistoryToSupabase,
  syncPagamentoToSupabase,
  syncPedidoToSupabase,
  syncProfileToSupabase,
  updateSupabasePlatformFeePercentage,
  updateSupabaseProfilePointsAndBalance,
  uploadAvatarToSupabaseStorage,
  verifySupabaseWriteAccess,
} from './src/lib/supabaseServer.ts';
import {
  capturePayPalOrder,
  createPayPalCheckoutOrder,
  getPayPalConfigStatus,
  getPayPalOrderDetails,
  sendPayPalPayout,
  testPayPalLiveConnection,
  verifyPayPalWebhookSignature,
} from './src/lib/paypalServer.ts';

type CurrencyCode =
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

const SERVER_DEFAULT_USD_RATES: Record<CurrencyCode, number> = {
  BRL: 5.8,
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  ARS: 1050,
  MXN: 20.1,
  CAD: 1.4,
  AUD: 1.54,
  CLP: 960,
  COP: 4300,
  PEN: 3.75,
  CHF: 0.88,
  JPY: 152,
};

function normalizeServerCurrencyCode(raw: unknown, fallback: CurrencyCode = 'USD'): CurrencyCode {
  if (typeof raw === 'string') {
    const upper = raw.trim().toUpperCase() as CurrencyCode;
    if (Object.prototype.hasOwnProperty.call(SERVER_DEFAULT_USD_RATES, upper)) {
      return upper;
    }
  }
  return fallback;
}
type LangCode =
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
const SUPPORTED_LANG_CODES = new Set<LangCode>([
  'pt',
  'en',
  'es',
  'fr',
  'de',
  'it',
  'ru',
  'zh',
  'ja',
  'ko',
  'ar',
  'hi',
  'tr',
  'nl',
  'pl',
  'uk',
]);
function normalizeLangCode(raw: unknown): LangCode {
  if (typeof raw === 'string') {
    const code = raw.trim().toLowerCase() as LangCode;
    if (SUPPORTED_LANG_CODES.has(code)) return code;
  }
  return 'pt';
}
const LANG_FLAG_EMOJI: Record<LangCode, string> = {
  pt: '🇧🇷',
  en: '🇺🇸',
  es: '🇪🇸',
  fr: '🇫🇷',
  de: '🇩🇪',
  it: '🇮🇹',
  ru: '🇷🇺',
  zh: '🇨🇳',
  ja: '🇯🇵',
  ko: '🇰🇷',
  ar: '🇸🇦',
  hi: '🇮🇳',
  tr: '🇹🇷',
  nl: '🇳🇱',
  pl: '🇵🇱',
  uk: '🇺🇦',
};
function countryCodeToFlagEmoji(cc?: string): string {
  if (!cc || cc.length !== 2) return '🇧🇷';
  const up = cc.toUpperCase();
  const base = 0x1f1e6;
  const c1 = up.charCodeAt(0) - 65;
  const c2 = up.charCodeAt(1) - 65;
  if (c1 < 0 || c1 > 25 || c2 < 0 || c2 > 25) return '🇧🇷';
  return String.fromCodePoint(base + c1, base + c2);
}
function getUserFlagEmoji(u?: UserRecord): string {
  if (!u) return '🇧🇷';
  if (u.preferredLanguage && LANG_FLAG_EMOJI[normalizeLangCode(u.preferredLanguage)]) {
    return LANG_FLAG_EMOJI[normalizeLangCode(u.preferredLanguage)];
  }
  return countryCodeToFlagEmoji(u.countryCode);
}
type PaymentMethod = 'pix' | 'paypal';
type TransactionType =
  | 'deposit'
  | 'withdraw'
  | 'bet'
  | 'bet_win'
  | 'bet_refund'
  | 'admin_adjust'
  | 'referral_bonus';
type TransactionStatus =
  | 'pending'
  | 'paid'
  | 'approved'
  | 'auto_approved'
  | 'rejected'
  | 'completed';
type OnlineGameType = 'dama' | 'velha' | 'xadrez' | 'corrida' | 'downhill' | 'domino' | 'truco';
type BanDuration = '1d' | '7d' | '30d' | 'permanent';
type ViolationType = 'abandonment' | 'profanity' | 'fraud';

interface UserBanInfo {
  active: boolean;
  reason: string;
  duration: BanDuration;
  bannedAt: string;
  bannedUntil: string | null;
  bannedBy: string;
}

interface ViolationRecord {
  id: string;
  userId: string;
  userName: string;
  type: ViolationType;
  details: string;
  createdAt: string;
}

type BadgeTier = 'ouro' | 'prata' | 'bronze';

interface MatchHistoryRecord {
  id: string;
  userId: string;
  jogador: string;
  adversario: string;
  resultado: 'vitoria' | 'derrota' | 'empate';
  data: string;
  premioCents: number;
  gameName?: string;
}

interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'admin' | 'player';
  avatarUrl?: string | null;
  countryCode: string;
  currency: CurrencyCode;
  preferredLanguage?: LangCode;
  balanceCents: number; // saldo_fichas (Fichas — recargas PIX e apostas)
  withdrawBalanceCents: number; // saldo_dolar (Saldo pra saque — prêmios de partidas e saques)
  referralCode: string;
  referredByUserId?: string;
  referredByCode?: string;
  referralBonusPaid?: boolean;
  invitesSentCount: number;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  pointsOffset?: number;
  rulesAcceptedAt?: string | null;
  abandonmentCount: number;
  ban?: UserBanInfo | null;
  createdAt: string;
}

interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'player';
  avatarUrl: string | null;
  badge: BadgeTier;
  rankPosition: number;
  countryCode: string;
  currency: CurrencyCode;
  preferredLanguage?: LangCode;
  balanceCents: number;
  withdrawBalanceCents: number;
  saldoFichas: number;
  saldoDolar: number;
  referralCode: string;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  rulesAcceptedAt: string | null;
  abandonmentCount: number;
  ban: UserBanInfo | null;
  createdAt: string;
}

interface ChatMessage {
  id: string;
  userId: string;
  userName: string;
  role: 'admin' | 'player';
  text: string;
  lang?: LangCode;
  countryFlag?: string;
  createdAt: string;
}

interface WalletTransaction {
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
  pixProvider?: 'mercadopago' | 'apps_script' | 'local';
  paypalEmail?: string;
  paypalOrderCode?: string;
  checkoutUrl?: string;
  payoutQueueStatus?: 'queued' | 'paid' | 'manual_review';
  createdAt: string;
  processedAt?: string;
}

interface CarteiraAdmMovementRecord {
  id: string;
  tipo: 'entrada' | 'saida';
  valorCents: number;
  status: 'concluido' | 'pendente' | 'erro';
  destino?: string;
  referencia?: string;
  descricao: string;
  createdAt: string;
}

interface CarteiraAdmState {
  saldoCents: number;
  destinoEmail: string;
  movimentacoes: CarteiraAdmMovementRecord[];
}

interface AdminEarningEntry {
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

interface AdminWithdrawalEntry {
  id: string;
  currency: CurrencyCode;
  amountCents: number;
  paymentMethod: PaymentMethod;
  destination: string;
  bankSummary?: string;
  status: 'completed';
  createdAt: string;
}

interface AdminBankBrl {
  fullName: string;
  cpf: string;
  bankName: string;
  agency: string;
  accountNumber: string;
  pixKey: string;
  updatedAt: string;
}

interface AdminBankUsd {
  fullName: string;
  paypalEmail: string;
  usBankName: string;
  routingNumber: string;
  accountNumber: string;
  updatedAt: string;
}

interface AdminBankDetails {
  brl: AdminBankBrl | null;
  usd: AdminBankUsd | null;
}

interface PlayInviteRecord {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  gameType: OnlineGameType;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  roomId?: string;
  roomCode?: string;
  createdAt: string;
  expiresAt?: string;
}

interface PushSubscriptionRecord {
  userId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  updatedAt: string;
}

interface CommissionRecord {
  id: string;
  id_jogador: string;
  email: string;
  playerName: string;
  loserUserId?: string;
  loserName?: string;
  loserEmail?: string;
  winnerPointsDelta?: number;
  loserPointsDelta?: number;
  gameName: string;
  roomCode: string;
  stakeCents: number;
  totalPrizeCents: number;
  commission10Cents: number;
  playerPayout90Cents: number;
  status: 'pago';
  data: string;
}

interface AdminSavedWallet {
  id: string;
  nome: string;
  chavePix: string;
  tipo: string;
  createdAt: string;
}

interface AdminSavedBank {
  id: string;
  banco: string;
  agencia: string;
  conta: string;
  nome: string;
  cpf: string;
  chavePix: string;
  createdAt: string;
}

interface AdminCommissionWithdrawal {
  id: string;
  amountCents: number;
  destinationType: 'carteira' | 'banco';
  destinationId: string;
  destinationLabel: string;
  status: 'pendente' | 'pago';
  createdAt: string;
  paidAt?: string;
  pixKey?: string;
  pixKeyType?: string;
  pixHolderName?: string;
  bankInfo?: string;
  playerName?: string;
  playerEmail?: string;
  isPlayerWithdrawal?: boolean;
}

interface StoreData {
  users: UserRecord[];
  chatMessages: ChatMessage[];
  transactions: WalletTransaction[];
  playInvites: PlayInviteRecord[];
  pushSubscriptions: PushSubscriptionRecord[];
  violations: ViolationRecord[];
  vapidKeys?: { publicKey: string; privateKey: string };
  autoWithdrawEnabled: boolean;
  totalInvitesSent: number;
  adminWalletBalanceCents: number;
  adminWalletUsdBalanceCents: number;
  adminEarnings: AdminEarningEntry[];
  adminWithdrawals: AdminWithdrawalEntry[];
  adminBank: AdminBankDetails;
  adminCaixaPixKey?: string;
  adminCommissionBalanceCents: number;
  commissions: CommissionRecord[];
  adminSavedWallets: AdminSavedWallet[];
  adminSavedBanks: AdminSavedBank[];
  adminCommissionWithdrawals: AdminCommissionWithdrawal[];
  matchHistory: MatchHistoryRecord[];
  creditedPaymentIds?: string[];
  carteiraAdm?: CarteiraAdmState;
}

interface TokenPayload {
  sub: string;
  role: 'admin' | 'player';
  exp: number;
}

interface AdminSessionRecord {
  id: string;
  email: string;
  createdAt: number;
  lastActivityAt: number;
}

interface AuthedRequest extends Request {
  user?: UserRecord;
  adminSession?: AdminSessionRecord;
}

interface DamaMove {
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  capR?: number;
  capC?: number;
}

interface DamaState {
  board: number[][];
  turn: 1 | 2;
  mustContinueFrom: { r: number; c: number } | null;
  redCount: number;
  blackCount: number;
  winnerSlot: 1 | 2 | null;
  winReason: string | null;
}

interface VelhaState {
  board: (0 | 1 | 2)[];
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

interface VelhaPairSession {
  lastStarterKey: string | null;
  matchNumber: number;
  scoresByUserKey: Record<string, number>;
  draws: number;
}

interface GameRoom {
  id: string;
  code: string;
  gameType: OnlineGameType;
  mode: 'online';
  stakeCents: number;
  payoutCents: number;
  status: 'waiting' | 'playing' | 'finished';
  winnerSlot: 1 | 2 | 0 | null;
  settled: boolean;
  createdAt: string;
  p1UserId: string;
  p1Name: string;
  p2UserId: string | null;
  p2Name: string | null;
  sockets: Map<1 | 2, WebSocket>;
  // Shared 15s turn decision & abandonment tracking (Velha, Xadrez, Dama)
  decisionSecondsLeft: number;
  timeoutsP1: number;
  timeoutsP2: number;
  lastTurnTickAt: number;
  goodMoveEvent: { slot: 1 | 2; seq: number; label: string } | null;
  timeoutNotice: { slot: 1 | 2; reason: string; seq: number } | null;
  drawOfferFromSlot: 1 | 2 | null;
  p1RpcStakePaid?: boolean;
  rpcBetHandled?: boolean;
  // Dama state
  dama?: DamaState;
  // Velha state
  velha?: VelhaState;
  // Xadrez state
  xadrez?: ChessState;
  // Corrida 3D state
  corrida?: {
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
  };
  // Dominó Online state (2P 1v1, 4P Individual, 4P Duplas 2x2)
  dominoMode?: DominoMode;
  maxPlayers?: 2 | 4 | 6;
  dominoSeats?: Array<{ slot: DominoSlot; userId: string; name: string }>;
  dominoSockets?: Map<DominoSlot, WebSocket>;
  dominoTimeouts?: Partial<Record<DominoSlot, number>>;
  domino?: DominoServerInternalState;
  // Truco Mineiro Online state (2P 1v1, 4P Duplas 2x2, 6P Trios 3x3)
  trucoMode?: TrucoMode;
  trucoSeats?: Array<{ slot: TrucoSlot; userId: string; name: string }>;
  trucoSockets?: Map<TrucoSlot, WebSocket>;
  trucoTimeouts?: Partial<Record<TrucoSlot, number>>;
  truco?: TrucoServerInternalState;
}

const parsedEnvPort = Number(process.env.PORT);
const PORT =
  Number.isInteger(parsedEnvPort) && parsedEnvPort > 0 && parsedEnvPort <= 65535
    ? parsedEnvPort
    : 3000;

function resolveWritableDataDir(): string {
  const preferred = path.resolve(process.cwd(), 'data');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = path.resolve('/tmp', 'reis-da-dama-data');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

const DATA_DIR = resolveWritableDataDir();
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

const ADMIN_EMAIL = 'manoelbernado144@gmail.com';
const REMOVED_LEGACY_ADMIN_EMAILS = new Set(['admin@reisdama.com']);
const ADMIN_PASSWORD_HASH =
  '57cccf41486c812d0dbefc3d8f647267:3046ebad97bbcb3a06931ba078cdbfce84ffeaab65509c7125977fa26a567903255729657eaf361ab4c5a3550ff996f68a95034bb5e03e867c4d17f3221671d4';
const ADMIN_MAX_FAILED_ATTEMPTS = 3;
const ADMIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutos
const ADMIN_SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutos sem atividade

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const DEPOSIT_MIN_CENTS = 200; // R$ 2,00
const DEPOSIT_MAX_CENTS = 500_000; // R$ 5.000,00
const WITHDRAW_MIN_CENTS = 1_000; // R$ 10,00
const WITHDRAW_MIN_USD_CENTS = 1_000; // US$ 10,00
const WITHDRAW_MAX_CENTS = 500_000; // R$ 5.000,00
const REFERRAL_BONUS_CENTS = 0; // Sem créditos fake — apenas saldo real de Pix aprovado
const QUICK_ROOM_CHAT_MESSAGES = ['Bora jogar?', 'Sua vez!', 'Boa jogada!'] as const;
const GLOBAL_MIN_STAKE_BRL_CENTS = 200; // R$ 2,00
const GLOBAL_MIN_STAKE_USD_CENTS = 500; // US$ 5,00
const GLOBAL_MAX_STAKE_BRL_CENTS = 500_000; // R$ 5.000,00
const GLOBAL_MAX_STAKE_USD_CENTS = 100_000; // US$ 1.000,00
const ARENA_FEE_RATE = 0.1;
let currentAdminFeeRate = ARENA_FEE_RATE;
const APPS_SCRIPT_PIX_URL = (
  process.env.APPS_SCRIPT_PIX_URL ||
  'https://script.google.com/macros/s/AKfycbxWr_aO28Vk763kdTgs1bbl7pgPFYExY3LLiCaAHo66r77VNJCJKO98pitNTxNDA7hgjg/exec'
).trim();
const PIX_VERIFY_APPS_SCRIPT_URL = (
  process.env.PIX_VERIFY_APPS_SCRIPT_URL ||
  'https://script.google.com/macros/s/AKfycbyrpImI40lj1EKeLpRTn6RaFoSYk9vOL48nMJ3ieAQcTG4AHLNNcF-Q0H-fo4Y-JClJdQ/exec'
).trim();
const MERCADOPAGO_PAYER_EMAIL = (process.env.MERCADOPAGO_PAYER_EMAIL || ADMIN_EMAIL).trim();

const DEFAULT_BRL_PER_USD = 5.5;
const envUsdRate = Number(process.env.USD_TO_BRL_RATE);
let currentBrlPerUsdRate =
  Number.isFinite(envUsdRate) && envUsdRate > 1 && envUsdRate < 50
    ? Math.round(envUsdRate * 100) / 100
    : DEFAULT_BRL_PER_USD;

const BRAZIL_TIMEZONES = new Set([
  'america/sao_paulo',
  'america/fortaleza',
  'america/recife',
  'america/belem',
  'america/manaus',
  'america/bahia',
  'america/cuiaba',
  'america/porto_velho',
  'america/boa_vista',
  'america/rio_branco',
  'america/maceio',
  'america/noronha',
  'america/araguaina',
  'america/campo_grande',
  'america/santarem',
  'america/eirunepe',
]);

async function refreshLiveFxRate(): Promise<void> {
  // 1. Prefer configurable base exchange rate and admin fee from Supabase `platform_settings` (id = 1)
  try {
    const sbSettings = await fetchSupabasePlatformFxAndFeeSettings();
    if (sbSettings.ok) {
      currentAdminFeeRate = Math.min(1, Math.max(0, sbSettings.adminFeePercentage / 100));
      if (
        typeof sbSettings.usdToBrlRate === 'number' &&
        Number.isFinite(sbSettings.usdToBrlRate) &&
        sbSettings.usdToBrlRate >= 1 &&
        sbSettings.usdToBrlRate <= 50
      ) {
        currentBrlPerUsdRate = Math.round(sbSettings.usdToBrlRate * 10000) / 10000;
        return;
      }
    }
  } catch {
    // fallback below
  }

  if (Number.isFinite(envUsdRate) && envUsdRate > 1 && envUsdRate < 50) return;
  try {
    const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=BRL', {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { rates?: { BRL?: unknown } };
    const rate = Number(data?.rates?.BRL);
    if (Number.isFinite(rate) && rate > 1 && rate < 50) {
      currentBrlPerUsdRate = Math.round(rate * 100) / 100;
    }
  } catch {
    // Keep fallback FX rate silently
  }
}

void refreshLiveFxRate();
setInterval(() => {
  void refreshLiveFxRate();
}, 1000 * 60 * 15).unref();

const BAN_MESSAGE = 'Conta suspensa por violação das regras';

function computeAdminFeeCents(stakeCents: number, players = 2): number {
  const safePlayers = Math.max(2, Math.floor(players));
  const totalPrizeCents = stakeCents * safePlayers;
  return Math.round(totalPrizeCents * currentAdminFeeRate);
}

function computePayoutCents(stakeCents: number, players = 2): number {
  const safePlayers = Math.max(2, Math.floor(players));
  const totalPrizeCents = stakeCents * safePlayers;
  return Math.max(0, totalPrizeCents - computeAdminFeeCents(stakeCents, safePlayers));
}

function brlCentsToUsdCents(brlCents: number): number {
  return Math.round(brlCents / currentBrlPerUsdRate);
}

function usdCentsToBrlCents(usdCents: number): number {
  return Math.round(usdCents * currentBrlPerUsdRate);
}

function formatBrlServer(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatUsdServer(usdCents: number): string {
  const formatted = (usdCents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `US$ ${formatted}`;
}

function getBrlPerCurrencyRateServer(currency: CurrencyCode): number {
  if (currency === 'BRL') return 1;
  if (currency === 'USD') return currentBrlPerUsdRate;
  const perUsd = SERVER_DEFAULT_USD_RATES[currency] ?? 1;
  return currentBrlPerUsdRate / perUsd;
}

function formatNativeCurrencyServer(cents: number, currency: CurrencyCode): string {
  if (currency === 'BRL') return formatBrlServer(cents);
  if (currency === 'USD') return formatUsdServer(cents);
  if (currency === 'EUR') {
    const formatted = (cents / 100).toLocaleString('de-DE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `€ ${formatted}`;
  }
  if (currency === 'GBP') {
    const formatted = (cents / 100).toLocaleString('en-GB', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `£ ${formatted}`;
  }
  const zeroDec = currency === 'JPY' || currency === 'CLP';
  const formatted = (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: zeroDec ? 0 : 2,
    maximumFractionDigits: zeroDec ? 0 : 2,
  });
  return `${currency} ${formatted}`;
}

function formatMoneyServer(brlCents: number, currency: CurrencyCode): string {
  if (currency === 'BRL') return formatBrlServer(brlCents);
  const converted = Math.round(brlCents / getBrlPerCurrencyRateServer(currency));
  return formatNativeCurrencyServer(converted, currency);
}

function detectCountryFromRequest(
  req: Request,
  hints?: { countryCode?: unknown; timezone?: unknown; language?: unknown },
): { countryCode: string; currency: CurrencyCode; source: string } {
  const explicit =
    typeof hints?.countryCode === 'string' ? hints.countryCode.trim().toUpperCase() : '';
  if (explicit === 'BR') {
    return { countryCode: 'BR', currency: 'BRL', source: 'explicit' };
  }
  if (explicit === 'INTL' || (/^[A-Z]{2}$/.test(explicit) && explicit !== 'ZZ' && explicit !== 'XX')) {
    return { countryCode: explicit, currency: 'USD', source: 'explicit' };
  }

  const geoHeaderNames = [
    'cf-ipcountry',
    'x-appengine-country',
    'x-vercel-ip-country',
    'cloudfront-viewer-country',
    'x-country-code',
  ];
  for (const h of geoHeaderNames) {
    const raw = req.headers[h];
    const val = (Array.isArray(raw) ? raw[0] : raw || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(val) && val !== 'ZZ' && val !== 'XX' && val !== 'T1') {
      return {
        countryCode: val,
        currency: val === 'BR' ? 'BRL' : 'USD',
        source: 'geo-ip',
      };
    }
  }

  const tzHint = typeof hints?.timezone === 'string' ? hints.timezone.trim().toLowerCase() : '';
  if (tzHint) {
    const isBrTz = BRAZIL_TIMEZONES.has(tzHint) || tzHint.startsWith('brazil/');
    return {
      countryCode: isBrTz ? 'BR' : 'INTL',
      currency: isBrTz ? 'BRL' : 'USD',
      source: 'timezone',
    };
  }

  const langHint =
    (typeof hints?.language === 'string' ? hints.language : '') ||
    (typeof req.headers['accept-language'] === 'string' ? req.headers['accept-language'] : '');
  const langLower = langHint.toLowerCase();
  if (langLower.includes('pt-br')) {
    return { countryCode: 'BR', currency: 'BRL', source: 'language' };
  }

  return { countryCode: 'INTL', currency: 'USD', source: 'default' };
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

function signToken(user: UserRecord): string {
  const payload: TokenPayload = {
    sub: user.id,
    role: user.role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string | undefined): TokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.sub || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface AdminLockoutRecord {
  failedAttempts: number;
  lockedUntil: number;
}

const adminLoginGuard = new Map<string, AdminLockoutRecord>();
const adminSessions = new Map<string, AdminSessionRecord>();

setInterval(() => {
  const now = Date.now();
  for (const [sid, session] of adminSessions.entries()) {
    if (now - session.lastActivityAt > ADMIN_SESSION_IDLE_TIMEOUT_MS) {
      adminSessions.delete(sid);
    }
  }
  for (const [ipKey, rec] of adminLoginGuard.entries()) {
    if (rec.lockedUntil > 0 && now > rec.lockedUntil) {
      adminLoginGuard.delete(ipKey);
    }
  }
}, 1000 * 60 * 5).unref();

function getClientIpKey(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  const firstHop = Array.isArray(xff) ? xff[0] : (xff || '').split(',')[0];
  const raw = (firstHop || req.socket.remoteAddress || 'unknown').trim();
  return raw || 'unknown';
}

function checkAdminLockout(req: Request): { locked: boolean; lockedUntil: number } {
  const key = getClientIpKey(req);
  const rec = adminLoginGuard.get(key);
  if (!rec) return { locked: false, lockedUntil: 0 };
  if (rec.lockedUntil > Date.now()) {
    return { locked: true, lockedUntil: rec.lockedUntil };
  }
  if (rec.lockedUntil > 0 && rec.lockedUntil <= Date.now()) {
    adminLoginGuard.delete(key);
  }
  return { locked: false, lockedUntil: 0 };
}

function recordAdminPasswordFailure(req: Request): {
  locked: boolean;
  remainingAttempts: number;
  lockedUntil: number;
} {
  const key = getClientIpKey(req);
  const existing = adminLoginGuard.get(key);
  const currentFails =
    existing && (existing.lockedUntil === 0 || existing.lockedUntil <= Date.now())
      ? existing.failedAttempts
      : 0;
  const nextFails = currentFails + 1;
  if (nextFails >= ADMIN_MAX_FAILED_ATTEMPTS) {
    const lockedUntil = Date.now() + ADMIN_LOCKOUT_MS;
    adminLoginGuard.set(key, { failedAttempts: nextFails, lockedUntil });
    return { locked: true, remainingAttempts: 0, lockedUntil };
  }
  adminLoginGuard.set(key, { failedAttempts: nextFails, lockedUntil: 0 });
  return {
    locked: false,
    remainingAttempts: ADMIN_MAX_FAILED_ATTEMPTS - nextFails,
    lockedUntil: 0,
  };
}

function resetAdminLockout(req: Request): void {
  adminLoginGuard.delete(getClientIpKey(req));
}

function verifyAdminPassword(password: string): boolean {
  if (typeof password !== 'string' || password.length === 0) return false;
  const envAdminPwd = process.env.ADMIN_PASSWORD?.trim();
  if (envAdminPwd) {
    const a = crypto.createHash('sha256').update(password).digest();
    const b = crypto.createHash('sha256').update(envAdminPwd).digest();
    return crypto.timingSafeEqual(a, b);
  }
  return verifyPassword(password, ADMIN_PASSWORD_HASH);
}

function createAdminSession(): { token: string; session: AdminSessionRecord } {
  const now = Date.now();
  const id = crypto.randomBytes(24).toString('hex');
  const session: AdminSessionRecord = {
    id,
    email: ADMIN_EMAIL,
    createdAt: now,
    lastActivityAt: now,
  };
  adminSessions.set(id, session);
  const encoded = Buffer.from(
    JSON.stringify({ sid: id, role: 'admin_session', email: ADMIN_EMAIL }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return { token: `adm.${encoded}.${sig}`, session };
}

function parseAdminSessionToken(token: string | undefined): string | null {
  if (!token || !token.startsWith('adm.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sid?: string;
      role?: string;
      email?: string;
    };
    if (
      parsed.role !== 'admin_session' ||
      parsed.email !== ADMIN_EMAIL ||
      typeof parsed.sid !== 'string' ||
      !parsed.sid
    ) {
      return null;
    }
    return parsed.sid;
  } catch {
    return null;
  }
}

function toSaoPauloDateKey(isoStr: string | undefined): string {
  const dt = isoStr ? new Date(isoStr) : new Date();
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

function generateUniqueReferralCode(name: string, existingUsers: Pick<UserRecord, 'referralCode'>[]): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 14);
  const base = cleaned || 'JOGADOR';
  const taken = new Set(existingUsers.map((u) => (u.referralCode || '').toUpperCase()));
  for (let i = 0; i < 40; i += 1) {
    const num = Math.floor(100 + Math.random() * 900);
    const candidate = `${base}-${num}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function getActiveBan(user: UserRecord | undefined): UserBanInfo | null {
  if (!user) return null;
  if (user.role === 'admin' || user.email.toLowerCase() === ADMIN_EMAIL) return null;
  const ban = user.ban;
  if (!ban || !ban.active) return null;
  if (ban.bannedUntil) {
    const untilMs = new Date(ban.bannedUntil).getTime();
    if (Number.isFinite(untilMs) && Date.now() >= untilMs) {
      user.ban = null;
      persistStore(store);
      return null;
    }
  }
  return ban;
}

function getUserPoints(u: UserRecord): number {
  const base = u.wins * 3 + u.draws;
  const offset =
    typeof u.pointsOffset === 'number' && Number.isFinite(u.pointsOffset)
      ? Math.trunc(u.pointsOffset)
      : 0;
  return Math.max(0, base + offset);
}

function getSortedPlayersForWinsRanking(): UserRecord[] {
  if (!store || !Array.isArray(store.users)) return [];
  return store.users
    .filter((u) => u.role !== 'admin' && u.email.toLowerCase() !== ADMIN_EMAIL)
    .slice()
    .sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (a.losses !== b.losses) return a.losses - b.losses;
      const ptsDiff = getUserPoints(b) - getUserPoints(a);
      if (ptsDiff !== 0) return ptsDiff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
}

function getPlayerRankAndBadge(userId: string): { rankPosition: number; badge: BadgeTier } {
  const ranked = getSortedPlayersForWinsRanking();
  const idx = ranked.findIndex((u) => u.id === userId);
  if (idx === -1) {
    return { rankPosition: ranked.length + 1, badge: 'bronze' };
  }
  const rankPosition = idx + 1;
  // 1º lugar do ranking por vitórias = OURO, 2º lugar = PRATA, demais = BRONZE
  const badge: BadgeTier = rankPosition === 1 ? 'ouro' : rankPosition === 2 ? 'prata' : 'bronze';
  return { rankPosition, badge };
}

function toPublicUser(u: UserRecord): PublicUser {
  const pref = u.preferredLanguage;
  const activeBan =
    u.role === 'admin' || u.email.toLowerCase() === ADMIN_EMAIL
      ? null
      : u.ban && u.ban.active
        ? u.ban.bannedUntil && Date.now() >= new Date(u.ban.bannedUntil).getTime()
          ? null
          : u.ban
        : null;
  const safeBalanceCents =
    (typeof u.balanceCents === 'number' && Number.isFinite(u.balanceCents) ? Math.max(0, u.balanceCents) : 0) +
    (typeof u.withdrawBalanceCents === 'number' && Number.isFinite(u.withdrawBalanceCents)
      ? Math.max(0, u.withdrawBalanceCents)
      : 0);
  const { rankPosition, badge } =
    u.role === 'admin' || u.email.toLowerCase() === ADMIN_EMAIL
      ? { rankPosition: 0, badge: 'ouro' as BadgeTier }
      : getPlayerRankAndBadge(u.id);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    avatarUrl: typeof u.avatarUrl === 'string' && u.avatarUrl.trim() ? u.avatarUrl.trim() : null,
    badge,
    rankPosition,
    countryCode: u.countryCode || (u.currency === 'USD' ? 'INTL' : 'BR'),
    currency: u.currency === 'USD' ? 'USD' : 'BRL',
    preferredLanguage: normalizeLangCode(pref),
    balanceCents: safeBalanceCents,
    withdrawBalanceCents: safeBalanceCents,
    saldoFichas: Math.round(safeBalanceCents / 100),
    saldoDolar: Number((safeBalanceCents / 100).toFixed(2)),
    referralCode: u.referralCode,
    matchesPlayed: u.matchesPlayed || u.wins + u.draws + u.losses,
    wins: u.wins,
    draws: u.draws,
    losses: u.losses,
    points: getUserPoints(u),
    rulesAcceptedAt: u.rulesAcceptedAt || null,
    abandonmentCount: typeof u.abandonmentCount === 'number' ? u.abandonmentCount : 0,
    ban: activeBan,
    createdAt: u.createdAt,
  };
}

function ensureStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  let store: StoreData = {
    users: [],
    chatMessages: [],
    transactions: [],
    playInvites: [],
    pushSubscriptions: [],
    violations: [],
    autoWithdrawEnabled: false,
    totalInvitesSent: 0,
    adminWalletBalanceCents: 0,
    adminWalletUsdBalanceCents: 0,
    adminEarnings: [],
    adminWithdrawals: [],
    adminBank: { brl: null, usd: null },
    adminCommissionBalanceCents: 0,
    commissions: [],
    adminSavedWallets: [],
    adminSavedBanks: [],
    adminCommissionWithdrawals: [],
    matchHistory: [],
    creditedPaymentIds: [],
    carteiraAdm: {
      saldoCents: 0,
      destinoEmail: (process.env.PAYPAL_DESTINO_EMAIL || ADMIN_EMAIL).trim(),
      movimentacoes: [],
    },
  };
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
      const normalizedUsers: UserRecord[] = [];
      for (const u of rawUsers) {
        const emailLower = (u.email || '').trim().toLowerCase();
        // Remover definitivamente qualquer conta ADM antiga (ex: admin@reisdama.com)
        if (REMOVED_LEGACY_ADMIN_EMAILS.has(emailLower)) {
          continue;
        }
        const isAdminEmail = emailLower === ADMIN_EMAIL;
        const cc = typeof u.countryCode === 'string' && u.countryCode ? u.countryCode.toUpperCase() : 'BR';
        const cur: CurrencyCode = u.currency === 'USD' ? 'USD' : cc !== 'BR' ? 'USD' : 'BRL';
        const existingCode =
          typeof u.referralCode === 'string' && u.referralCode.trim().length >= 4
            ? u.referralCode.trim().toUpperCase()
            : generateUniqueReferralCode(u.name || 'JOGADOR', normalizedUsers);
        const wins = typeof u.wins === 'number' ? u.wins : 0;
        const draws = typeof u.draws === 'number' ? u.draws : 0;
        const losses = typeof u.losses === 'number' ? u.losses : 0;
        const pref = normalizeLangCode(u.preferredLanguage);
        normalizedUsers.push({
          id: u.id,
          name: u.name,
          email: emailLower,
          passwordHash: u.passwordHash,
          role: isAdminEmail ? 'admin' : 'player',
          avatarUrl: typeof u.avatarUrl === 'string' && u.avatarUrl.trim() ? u.avatarUrl.trim() : null,
          countryCode: cc,
          currency: cur,
          preferredLanguage: pref,
          balanceCents: isAdminEmail
            ? 0
            : (typeof u.balanceCents === 'number' ? Math.max(0, u.balanceCents) : 0) +
              (typeof u.withdrawBalanceCents === 'number' ? Math.max(0, u.withdrawBalanceCents) : 0),
          withdrawBalanceCents: 0,
          referralCode: existingCode,
          referredByUserId: typeof u.referredByUserId === 'string' ? u.referredByUserId : undefined,
          referredByCode: typeof u.referredByCode === 'string' ? u.referredByCode : undefined,
          referralBonusPaid: Boolean(u.referralBonusPaid),
          invitesSentCount: typeof u.invitesSentCount === 'number' ? u.invitesSentCount : 0,
          matchesPlayed:
            typeof u.matchesPlayed === 'number' ? u.matchesPlayed : wins + draws + losses,
          wins,
          draws,
          losses,
          pointsOffset:
            typeof u.pointsOffset === 'number' && Number.isFinite(u.pointsOffset)
              ? Math.trunc(u.pointsOffset)
              : 0,
          rulesAcceptedAt: typeof u.rulesAcceptedAt === 'string' ? u.rulesAcceptedAt : null,
          abandonmentCount: typeof u.abandonmentCount === 'number' ? u.abandonmentCount : 0,
          ban: u.ban && typeof u.ban === 'object' && u.ban.active ? u.ban : null,
          createdAt: u.createdAt || new Date().toISOString(),
        });
      }
      const parsedBank = parsed.adminBank as Partial<AdminBankDetails> | undefined;
      const sumUserInvites = normalizedUsers.reduce((acc, u) => acc + (u.invitesSentCount || 0), 0);
      store = {
        users: normalizedUsers,
        chatMessages: Array.isArray(parsed.chatMessages) ? parsed.chatMessages : [],
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
        playInvites: Array.isArray(parsed.playInvites)
          ? parsed.playInvites.filter((inv) =>
              ['dama', 'velha', 'xadrez', 'corrida', 'downhill', 'domino', 'truco'].includes(
                inv.gameType as string,
              ),
            )
          : [],
        pushSubscriptions: Array.isArray(parsed.pushSubscriptions) ? parsed.pushSubscriptions : [],
        violations: Array.isArray(parsed.violations) ? parsed.violations : [],
        vapidKeys:
          parsed.vapidKeys &&
          typeof parsed.vapidKeys.publicKey === 'string' &&
          typeof parsed.vapidKeys.privateKey === 'string'
            ? parsed.vapidKeys
            : undefined,
        autoWithdrawEnabled: false,
        totalInvitesSent:
          typeof parsed.totalInvitesSent === 'number' && parsed.totalInvitesSent >= sumUserInvites
            ? parsed.totalInvitesSent
            : sumUserInvites,
        adminWalletBalanceCents:
          typeof parsed.adminWalletBalanceCents === 'number' && parsed.adminWalletBalanceCents >= 0
            ? parsed.adminWalletBalanceCents
            : 0,
        adminWalletUsdBalanceCents:
          typeof parsed.adminWalletUsdBalanceCents === 'number' && parsed.adminWalletUsdBalanceCents >= 0
            ? parsed.adminWalletUsdBalanceCents
            : 0,
        adminEarnings: Array.isArray(parsed.adminEarnings)
          ? parsed.adminEarnings.map((e) => ({
              ...e,
              currency: e.currency === 'USD' ? 'USD' : 'BRL',
              brlFeeCents: typeof e.brlFeeCents === 'number' ? e.brlFeeCents : e.feeCents,
            }))
          : [],
        adminWithdrawals: Array.isArray(parsed.adminWithdrawals)
          ? parsed.adminWithdrawals.map((w) => ({
              ...w,
              currency: w.currency === 'USD' ? 'USD' : 'BRL',
            }))
          : [],
        adminBank: {
          brl: parsedBank?.brl && typeof parsedBank.brl.pixKey === 'string' ? parsedBank.brl : null,
          usd: parsedBank?.usd && typeof parsedBank.usd.paypalEmail === 'string' ? parsedBank.usd : null,
        },
        adminCaixaPixKey:
          typeof parsed.adminCaixaPixKey === 'string' && parsed.adminCaixaPixKey.trim()
            ? parsed.adminCaixaPixKey.trim()
            : parsedBank?.brl && typeof parsedBank.brl.pixKey === 'string'
              ? parsedBank.brl.pixKey.trim()
              : '',
        adminCommissionBalanceCents:
          typeof parsed.adminCommissionBalanceCents === 'number' &&
          parsed.adminCommissionBalanceCents >= 0
            ? parsed.adminCommissionBalanceCents
            : typeof parsed.adminWalletBalanceCents === 'number' &&
                parsed.adminWalletBalanceCents >= 0
              ? parsed.adminWalletBalanceCents
              : 0,
        commissions: Array.isArray(parsed.commissions) ? parsed.commissions : [],
        adminSavedWallets: Array.isArray(parsed.adminSavedWallets) ? parsed.adminSavedWallets : [],
        adminSavedBanks: Array.isArray(parsed.adminSavedBanks) ? parsed.adminSavedBanks : [],
        adminCommissionWithdrawals: Array.isArray(parsed.adminCommissionWithdrawals)
          ? parsed.adminCommissionWithdrawals
          : [],
        matchHistory: Array.isArray(parsed.matchHistory) ? parsed.matchHistory : [],
        creditedPaymentIds: Array.isArray(parsed.creditedPaymentIds)
          ? parsed.creditedPaymentIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).slice(-5000)
          : [],
        carteiraAdm:
          parsed.carteiraAdm && typeof parsed.carteiraAdm === 'object'
            ? {
                saldoCents:
                  typeof parsed.carteiraAdm.saldoCents === 'number' && parsed.carteiraAdm.saldoCents >= 0
                    ? Math.round(parsed.carteiraAdm.saldoCents)
                    : 0,
                destinoEmail:
                  typeof parsed.carteiraAdm.destinoEmail === 'string' && parsed.carteiraAdm.destinoEmail.trim()
                    ? parsed.carteiraAdm.destinoEmail.trim()
                    : (process.env.PAYPAL_DESTINO_EMAIL || ADMIN_EMAIL).trim(),
                movimentacoes: Array.isArray(parsed.carteiraAdm.movimentacoes)
                  ? parsed.carteiraAdm.movimentacoes.slice(0, 300)
                  : [],
              }
            : {
                saldoCents: 0,
                destinoEmail: (process.env.PAYPAL_DESTINO_EMAIL || ADMIN_EMAIL).trim(),
                movimentacoes: [],
              },
      };
    } catch {
      store = {
        users: [],
        chatMessages: [],
        transactions: [],
        playInvites: [],
        pushSubscriptions: [],
        violations: [],
        autoWithdrawEnabled: false,
        totalInvitesSent: 0,
        adminWalletBalanceCents: 0,
        adminWalletUsdBalanceCents: 0,
        adminEarnings: [],
        adminWithdrawals: [],
        adminBank: { brl: null, usd: null },
        adminCommissionBalanceCents: 0,
        commissions: [],
        adminSavedWallets: [],
        adminSavedBanks: [],
        adminCommissionWithdrawals: [],
        matchHistory: [],
        creditedPaymentIds: [],
        carteiraAdm: {
          saldoCents: 0,
          destinoEmail: (process.env.PAYPAL_DESTINO_EMAIL || ADMIN_EMAIL).trim(),
          movimentacoes: [],
        },
      };
    }
  }
  if (!store.vapidKeys) {
    store.vapidKeys = webPush.generateVAPIDKeys();
  }
  return store;
}

function persistStore(storeData: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(storeData, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

// ==========================================
// DAMA 8x8 ENGINE
// ==========================================
function createInitialDamaBoard(): number[][] {
  const b: number[][] = Array.from({ length: 8 }, () => Array(8).fill(0));
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if ((r + c) % 2 === 1) {
        if (r < 3) b[r][c] = 3; // Pretas (Jogador 2)
        else if (r > 4) b[r][c] = 1; // Vermelhas (Jogador 1)
      }
    }
  }
  return b;
}

function isPieceOfSlot(piece: number, slot: 1 | 2): boolean {
  if (slot === 1) return piece === 1 || piece === 2;
  return piece === 3 || piece === 4;
}

function isKing(piece: number): boolean {
  return piece === 2 || piece === 4;
}

function countDamaPieces(board: number[][]): { red: number; black: number } {
  let red = 0;
  let black = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (p === 1 || p === 2) red += 1;
      else if (p === 3 || p === 4) black += 1;
    }
  }
  return { red, black };
}

function getCapturesFromSquare(board: number[][], r: number, c: number, slot: 1 | 2): DamaMove[] {
  const piece = board[r][c];
  if (!isPieceOfSlot(piece, slot)) return [];
  const king = isKing(piece);
  const dirs = king
    ? [
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, 1],
      ]
    : slot === 1
      ? [
          [-1, -1],
          [-1, 1],
          [1, -1],
          [1, 1],
        ]
      : [
          [1, -1],
          [1, 1],
          [-1, -1],
          [-1, 1],
        ];
  const moves: DamaMove[] = [];
  for (const [dr, dc] of dirs) {
    const midR = r + dr;
    const midC = c + dc;
    const landR = r + dr * 2;
    const landC = c + dc * 2;
    if (landR < 0 || landR >= 8 || landC < 0 || landC >= 8) continue;
    const midPiece = board[midR][midC];
    if (midPiece !== 0 && !isPieceOfSlot(midPiece, slot) && board[landR][landC] === 0) {
      moves.push({ fromR: r, fromC: c, toR: landR, toC: landC, capR: midR, capC: midC });
    }
  }
  return moves;
}

function getSimpleMovesFromSquare(board: number[][], r: number, c: number, slot: 1 | 2): DamaMove[] {
  const piece = board[r][c];
  if (!isPieceOfSlot(piece, slot)) return [];
  const king = isKing(piece);
  const dirs = king
    ? [
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, 1],
      ]
    : slot === 1
      ? [
          [-1, -1],
          [-1, 1],
        ]
      : [
          [1, -1],
          [1, 1],
        ];
  const moves: DamaMove[] = [];
  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr][nc] === 0) {
      moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
    }
  }
  return moves;
}

function getLegalDamaMoves(
  board: number[][],
  slot: 1 | 2,
  mustContinueFrom: { r: number; c: number } | null,
): DamaMove[] {
  if (mustContinueFrom) {
    return getCapturesFromSquare(board, mustContinueFrom.r, mustContinueFrom.c, slot);
  }
  const captures: DamaMove[] = [];
  const simples: DamaMove[] = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (isPieceOfSlot(board[r][c], slot)) {
        captures.push(...getCapturesFromSquare(board, r, c, slot));
        simples.push(...getSimpleMovesFromSquare(board, r, c, slot));
      }
    }
  }
  return captures.length > 0 ? captures : simples;
}

function applyDamaMove(
  dama: DamaState,
  slot: 1 | 2,
  fromR: number,
  fromC: number,
  toR: number,
  toC: number,
): { valid: boolean; isGoodMove: boolean } {
  if (dama.turn !== slot || dama.winnerSlot) return { valid: false, isGoodMove: false };
  const legal = getLegalDamaMoves(dama.board, slot, dama.mustContinueFrom);
  const chosen = legal.find(
    (m) => m.fromR === fromR && m.fromC === fromC && m.toR === toR && m.toC === toC,
  );
  if (!chosen) return { valid: false, isGoodMove: false };

  const piece = dama.board[fromR][fromC];
  dama.board[fromR][fromC] = 0;
  let promoted = false;
  let nextPiece = piece;
  if (slot === 1 && toR === 0 && piece === 1) {
    nextPiece = 2;
    promoted = true;
  } else if (slot === 2 && toR === 7 && piece === 3) {
    nextPiece = 4;
    promoted = true;
  }
  dama.board[toR][toC] = nextPiece;

  const wasCapture = chosen.capR !== undefined && chosen.capC !== undefined;
  if (wasCapture) {
    dama.board[chosen.capR!][chosen.capC!] = 0;
  }

  const counts = countDamaPieces(dama.board);
  dama.redCount = counts.red;
  dama.blackCount = counts.black;

  const isGoodMove = wasCapture || promoted;

  // Check if opponent lost all pieces
  if (dama.redCount === 0) {
    dama.winnerSlot = 2;
    dama.winReason = 'Todas as peças vermelhas foram capturadas!';
    return { valid: true, isGoodMove: true };
  }
  if (dama.blackCount === 0) {
    dama.winnerSlot = 1;
    dama.winReason = 'Todas as peças pretas foram capturadas!';
    return { valid: true, isGoodMove: true };
  }

  // Multi-jump check (stop chain if promoted)
  if (wasCapture && !promoted) {
    const followUps = getCapturesFromSquare(dama.board, toR, toC, slot);
    if (followUps.length > 0) {
      dama.mustContinueFrom = { r: toR, c: toC };
      return { valid: true, isGoodMove: true };
    }
  }

  dama.mustContinueFrom = null;
  const nextSlot: 1 | 2 = slot === 1 ? 2 : 1;
  const nextMoves = getLegalDamaMoves(dama.board, nextSlot, null);
  if (nextMoves.length === 0) {
    dama.winnerSlot = slot;
    dama.winReason =
      nextSlot === 1
        ? 'Jogador Vermelho ficou sem movimentos legais!'
        : 'Jogador Preto ficou sem movimentos legais!';
    return { valid: true, isGoodMove: true };
  }

  dama.turn = nextSlot;
  return { valid: true, isGoodMove };
}

// ==========================================
// JOGO DA VELHA 3x3 ENGINE
// ==========================================
const VELHA_WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const velhaSessionByPair = new Map<string, VelhaPairSession>();

function getVelhaPairKey(p1UserId: string, p2UserId: string): string {
  return [p1UserId, p2UserId].sort().join('::');
}

function createInitialVelhaState(
  p1UserId?: string,
  p2UserId?: string | null,
  advanceTurnCounter = false,
): VelhaState {
  if (!p1UserId || !p2UserId || !advanceTurnCounter) {
    return {
      board: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      turn: 1,
      startingSlot: 1,
      matchNumber: 1,
      scoreP1: 0,
      scoreP2: 0,
      draws: 0,
      winnerSlot: null,
      winLine: null,
      winReason: null,
    };
  }
  const pairKey = getVelhaPairKey(p1UserId, p2UserId);
  let session = velhaSessionByPair.get(pairKey);
  if (!session) {
    session = {
      lastStarterKey: null,
      matchNumber: 0,
      scoresByUserKey: {},
      draws: 0,
    };
    velhaSessionByPair.set(pairKey, session);
  }
  session.matchNumber += 1;
  // Alternate who starts every match between these 2 real players
  const startingSlot: 1 | 2 = session.lastStarterKey === p1UserId ? 2 : 1;
  session.lastStarterKey = startingSlot === 1 ? p1UserId : p2UserId;
  return {
    board: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    turn: startingSlot,
    startingSlot,
    matchNumber: session.matchNumber,
    scoreP1: session.scoresByUserKey[p1UserId] || 0,
    scoreP2: session.scoresByUserKey[p2UserId] || 0,
    draws: session.draws,
    winnerSlot: null,
    winLine: null,
    winReason: null,
  };
}

function checkVelhaLineForSlot(board: (0 | 1 | 2)[], slot: 1 | 2): number[] | null {
  for (const line of VELHA_WIN_LINES) {
    if (board[line[0]] === slot && board[line[1]] === slot && board[line[2]] === slot) {
      return line;
    }
  }
  return null;
}

function applyVelhaMove(
  velha: VelhaState,
  slot: 1 | 2,
  cellIndex: number,
): { valid: boolean; isGoodMove: boolean } {
  if (velha.turn !== slot || velha.winnerSlot !== null) {
    return { valid: false, isGoodMove: false };
  }
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex > 8) {
    return { valid: false, isGoodMove: false };
  }
  if (velha.board[cellIndex] !== 0) {
    return { valid: false, isGoodMove: false };
  }

  const opp: 1 | 2 = slot === 1 ? 2 : 1;
  // Detect whether this square blocked an opponent immediate 2-in-a-row threat
  const wasBlock = VELHA_WIN_LINES.some((line) => {
    if (!line.includes(cellIndex)) return false;
    const vals = line.map((idx) => (idx === cellIndex ? -1 : velha.board[idx]));
    return vals.filter((v) => v === opp).length === 2;
  });

  velha.board[cellIndex] = slot;

  const winLine = checkVelhaLineForSlot(velha.board, slot);
  if (winLine) {
    velha.winnerSlot = slot;
    velha.winLine = winLine;
    velha.winReason = `${slot === 1 ? 'Jogador X' : 'Jogador O'} completou a linha!`;
    return { valid: true, isGoodMove: true };
  }

  if (velha.board.every((cell) => cell !== 0)) {
    velha.winnerSlot = 0;
    velha.winLine = null;
    velha.winReason = 'Deu velha! Empate no tabuleiro 3×3.';
    return { valid: true, isGoodMove: wasBlock };
  }

  // Detect creating a double-threat or 2-in-a-row threat
  const threatsCreated = VELHA_WIN_LINES.filter((line) => {
    const mine = line.filter((idx) => velha.board[idx] === slot).length;
    const empty = line.filter((idx) => velha.board[idx] === 0).length;
    return mine === 2 && empty === 1;
  }).length;

  velha.turn = opp;
  return { valid: true, isGoodMove: wasBlock || threatsCreated >= 2 };
}

const store = ensureStore();
if (store.vapidKeys) {
  webPush.setVapidDetails(
    `mailto:${ADMIN_EMAIL}`,
    store.vapidKeys.publicKey,
    store.vapidKeys.privateKey,
  );
}
const rooms = new Map<string, GameRoom>();
const allSockets = new Set<WebSocket>();
const userSockets = new Map<string, Set<WebSocket>>();

function sendToUserSockets(userId: string, payloadObj: unknown): void {
  const set = userSockets.get(userId);
  if (!set || set.size === 0) return;
  const msg = JSON.stringify(payloadObj);
  for (const client of set) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

function applyBanToUser(
  user: UserRecord,
  duration: BanDuration,
  reason: string,
  bannedBy = 'Sistema',
): UserBanInfo {
  const now = Date.now();
  const durationMsMap: Record<BanDuration, number | null> = {
    '1d': 1000 * 60 * 60 * 24,
    '7d': 1000 * 60 * 60 * 24 * 7,
    '30d': 1000 * 60 * 60 * 24 * 30,
    permanent: null,
  };
  const ms = durationMsMap[duration];
  const banInfo: UserBanInfo = {
    active: true,
    reason: reason.trim() || 'Violação das regras da plataforma',
    duration,
    bannedAt: new Date(now).toISOString(),
    bannedUntil: ms ? new Date(now + ms).toISOString() : null,
    bannedBy,
  };
  user.ban = banInfo;
  persistStore(store);

  // Remove any waiting rooms created by banned user (Saldo em R$ is never touched by matches)
  for (const [rmId, rm] of rooms.entries()) {
    if (rm.status === 'waiting' && rm.p1UserId === user.id) {
      rooms.delete(rmId);
      broadcastRoomList();
      persistStore(store);
    }
  }

  sendToUserSockets(user.id, {
    type: 'auth:banned',
    error: BAN_MESSAGE,
    ban: banInfo,
  });
  return banInfo;
}

function recordViolation(
  user: UserRecord | undefined,
  type: ViolationType,
  details: string,
): { autoBanned: boolean } {
  if (!user) return { autoBanned: false };
  const record: ViolationRecord = {
    id: `VIO${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId: user.id,
    userName: user.name,
    type,
    details,
    createdAt: new Date().toISOString(),
  };
  store.violations.unshift(record);
  if (store.violations.length > 400) {
    store.violations.length = 400;
  }

  let autoBanned = false;
  if (type === 'abandonment' && user.role !== 'admin' && user.email.toLowerCase() !== ADMIN_EMAIL) {
    user.abandonmentCount = (user.abandonmentCount || 0) + 1;
    if (user.abandonmentCount >= 3 && !getActiveBan(user)) {
      applyBanToUser(
        user,
        '1d',
        'Banimento automático (1 dia): 3 abandonos de partida',
        'Sistema Automático',
      );
      autoBanned = true;
    }
  }
  persistStore(store);
  return { autoBanned };
}

function getPendingPlayInvitesForUser(userId: string): PlayInviteRecord[] {
  return store.playInvites.filter((inv) => inv.toUserId === userId && inv.status === 'pending');
}

function broadcastPlayInvitesSync(userId: string): void {
  sendToUserSockets(userId, {
    type: 'invites:sync',
    invites: getPendingPlayInvitesForUser(userId),
  });
}

function localizedInvitePushCopy(
  inviterName: string,
  gameType: OnlineGameType,
  lang: LangCode | undefined,
): { title: string; body: string } {
  const l = normalizeLangCode(lang);
  const g = gameLabel(gameType);
  if (l === 'en') {
    return {
      title: 'REIS DA DAMA — Game Invite!',
      body: `${inviterName} invited you to play ${g}!`,
    };
  }
  if (l === 'es') {
    return {
      title: 'REIS DA DAMA — ¡Invitación!',
      body: `¡${inviterName} te invitó a jugar ${g}!`,
    };
  }
  if (l === 'fr') {
    return {
      title: 'REIS DA DAMA — Invitation !',
      body: `${inviterName} vous invite à jouer à ${g} !`,
    };
  }
  return {
    title: 'REIS DA DAMA — Convite de Jogo!',
    body: `${inviterName} te convidou para jogar ${g}!`,
  };
}

async function sendPushToUser(
  targetUser: UserRecord,
  inviterName: string,
  gameType: OnlineGameType,
  inviteId: string,
): Promise<void> {
  const subs = store.pushSubscriptions.filter((s) => s.userId === targetUser.id);
  if (subs.length === 0) return;
  const copy = localizedInvitePushCopy(inviterName, gameType, targetUser.preferredLanguage);
  const payload = JSON.stringify({
    title: copy.title,
    body: copy.body,
    inviteId,
    gameType,
    url: '/jogar',
  });
  let removed = false;
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webPush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          payload,
        );
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          store.pushSubscriptions = store.pushSubscriptions.filter(
            (s) => s.endpoint !== sub.endpoint,
          );
          removed = true;
        }
      }
    }),
  );
  if (removed) persistStore(store);
}

function recordTransaction(tx: WalletTransaction): void {
  store.transactions.unshift(tx);
  if (store.transactions.length > 600) {
    store.transactions.length = 600;
  }
}

function buildDominoPublicState(room: GameRoom, forSlot?: DominoSlot): DominoPublicState {
  const mode: DominoMode = room.dominoMode || '1v1';
  const maxPlayers: 2 | 4 = room.maxPlayers === 4 ? 4 : getDominoMaxPlayers(mode);
  const seatsList = room.dominoSeats || [{ slot: 1 as DominoSlot, userId: room.p1UserId, name: room.p1Name }];
  const seats: DominoSeatPublic[] = [];

  for (let s = 1; s <= maxPlayers; s++) {
    const slot = s as DominoSlot;
    const seated = seatsList.find((x) => x.slot === slot);
    const u = seated ? store.users.find((x) => x.id === seated.userId) : undefined;
    const rank = seated ? getPlayerRankAndBadge(seated.userId) : null;
    const hand = room.domino ? room.domino.hands[slot] || [] : [];
    const showRevealed = room.status === 'finished' && Boolean(room.domino);
    seats.push({
      slot,
      userId: seated?.userId || null,
      name: seated?.name || null,
      avatarUrl: u?.avatarUrl || null,
      badge: rank?.badge || 'bronze',
      countryCode: u?.countryCode || 'BR',
      countryFlag: getUserFlagEmoji(u),
      lang: normalizeLangCode(u?.preferredLanguage),
      team: getSlotTeam(mode, slot),
      tileCount: hand.length,
      ...(showRevealed ? { revealedHand: hand, handPoints: sumHandPoints(hand) } : {}),
      passedLastTurn: Boolean(room.domino?.passedSlots?.[slot]),
    });
  }

  if (!room.domino) {
    return {
      dominoMode: mode,
      maxPlayers,
      seats,
      board: [],
      leftEnd: null,
      rightEnd: null,
      boneyardCount: mode === '1v1' ? 14 : 0,
      turn: 1,
      openingTileId: null,
      myHand: [],
      lastAction: `Aguardando jogadores (${seatsList.length}/${maxPlayers})...`,
      consecutivePasses: 0,
      winnerSlots: [],
      winnerTeam: null,
      winType: null,
      winReason: null,
    };
  }

  return {
    dominoMode: room.domino.dominoMode,
    maxPlayers: room.domino.maxPlayers,
    seats,
    board: room.domino.board,
    leftEnd: room.domino.leftEnd,
    rightEnd: room.domino.rightEnd,
    boneyardCount: room.domino.boneyard.length,
    turn: room.domino.turn,
    openingTileId: room.domino.openingTileId,
    myHand: forSlot ? room.domino.hands[forSlot] || [] : [],
    lastAction: room.domino.lastAction,
    consecutivePasses: room.domino.consecutivePasses,
    winnerSlots: room.domino.winnerSlots,
    winnerTeam: room.domino.winnerTeam,
    winType: room.domino.winType,
    winReason: room.domino.winReason,
  };
}

function buildTrucoPublicState(room: GameRoom, forSlot?: TrucoSlot): TrucoPublicState {
  const mode: TrucoMode = room.trucoMode || '1v1';
  const maxPlayers: 2 | 4 | 6 =
    room.maxPlayers === 6 || room.maxPlayers === 4 || room.maxPlayers === 2
      ? room.maxPlayers
      : getTrucoMaxPlayers(mode);
  const seatsList = room.trucoSeats || [{ slot: 1 as TrucoSlot, userId: room.p1UserId, name: room.p1Name }];
  const seats: TrucoSeatPublic[] = [];
  const seatNames: Partial<Record<TrucoSlot, string>> = {};

  for (let s = 1; s <= maxPlayers; s++) {
    const slot = s as TrucoSlot;
    const seated = seatsList.find((x) => x.slot === slot);
    const u = seated ? store.users.find((x) => x.id === seated.userId) : undefined;
    const rank = seated ? getPlayerRankAndBadge(seated.userId) : null;
    if (seated?.name) seatNames[slot] = seated.name;
    seats.push({
      slot,
      userId: seated?.userId || null,
      name: seated?.name || null,
      avatarUrl: u?.avatarUrl || null,
      badge: rank?.badge || 'bronze',
      countryCode: u?.countryCode || 'BR',
      countryFlag: getUserFlagEmoji(u),
      lang: normalizeLangCode(u?.preferredLanguage),
      team: getTrucoSlotTeam(slot),
      cardCount: room.truco ? (room.truco.hands[slot] || []).length : 0,
    });
  }

  if (!room.truco) {
    return {
      trucoMode: mode,
      maxPlayers,
      seats,
      scoreTeam1: 0,
      scoreTeam2: 0,
      handNumber: 0,
      dealerSlot: 1,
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
      myHand: [],
      lastAction: `Aguardando jogadores (${seatsList.length}/${maxPlayers})...`,
      dealSeq: 0,
      winnerTeam: null,
      winnerSlots: [],
      winReason: null,
    };
  }

  return buildTrucoPublicStateForSlot(room.truco, seats, forSlot, seatNames);
}

function serializeRoom(room: GameRoom, forSlot?: TrucoSlot) {
  const u1 = store.users.find((u) => u.id === room.p1UserId);
  const u2 = room.p2UserId ? store.users.find((u) => u.id === room.p2UserId) : undefined;
  const p1Rank = getPlayerRankAndBadge(room.p1UserId);
  const p2Rank = room.p2UserId ? getPlayerRankAndBadge(room.p2UserId) : null;
  const dominoSlot: DominoSlot | undefined =
    forSlot && forSlot <= 4 ? (forSlot as DominoSlot) : undefined;
  return {
    id: room.id,
    code: room.code,
    gameType: room.gameType,
    mode: room.mode,
    stakeCents: room.stakeCents,
    payoutCents: room.payoutCents,
    status: room.status,
    p1Name: room.p1Name,
    p2Name: room.p2Name,
    p1AvatarUrl: u1?.avatarUrl || null,
    p2AvatarUrl: u2?.avatarUrl || null,
    p1Badge: p1Rank.badge,
    p2Badge: p2Rank?.badge || 'bronze',
    winnerSlot: room.winnerSlot,
    decisionSecondsLeft: room.decisionSecondsLeft,
    timeoutsP1: room.timeoutsP1,
    timeoutsP2: room.timeoutsP2,
    goodMoveEvent: room.goodMoveEvent,
    timeoutNotice: room.timeoutNotice,
    drawOfferFromSlot: room.drawOfferFromSlot,
    dama: room.dama,
    velha: room.velha,
    xadrez: room.xadrez,
    corrida: room.corrida,
    domino: room.gameType === 'domino' ? buildDominoPublicState(room, dominoSlot) : undefined,
    truco: room.gameType === 'truco' ? buildTrucoPublicState(room, forSlot) : undefined,
    trucoMode: room.trucoMode,
    maxPlayers: room.maxPlayers,
  };
}

function getOpenRoomsSummary() {
  return Array.from(rooms.values())
    .filter((r) => r.mode === 'online' && r.status === 'waiting' && r.stakeCents > 0)
    .map((r) => {
      const host = store.users.find((u) => u.id === r.p1UserId);
      const { badge } = getPlayerRankAndBadge(r.p1UserId);
      return {
        id: r.id,
        code: r.code,
        gameType: r.gameType,
        hostUserId: r.p1UserId,
        hostName: r.p1Name,
        hostAvatarUrl: host?.avatarUrl || null,
        hostBadge: badge,
        stakeCents: r.stakeCents,
        createdAt: r.createdAt,
        ...(r.gameType === 'domino'
          ? {
              dominoMode: r.dominoMode || '1v1',
              maxPlayers: r.maxPlayers || 2,
              currentPlayers: r.dominoSeats?.length || 1,
            }
          : {}),
        ...(r.gameType === 'truco'
          ? {
              trucoMode: r.trucoMode || '1v1',
              maxPlayers: r.maxPlayers || 2,
              currentPlayers: r.trucoSeats?.length || 1,
            }
          : {}),
      };
    });
}

function getRealOnlinePlayersList() {
  return Array.from(userSockets.entries())
    .filter(([, socks]) => socks.size > 0)
    .map(([uid]) => store.users.find((u) => u.id === uid))
    .filter((u): u is UserRecord => Boolean(u && u.role === 'player' && !getActiveBan(u)))
    .map((u) => {
      const { badge, rankPosition } = getPlayerRankAndBadge(u.id);
      return {
        id: u.id,
        name: u.name,
        avatarUrl: u.avatarUrl || null,
        badge,
        rankPosition,
        countryCode: u.countryCode || 'BR',
        lang: normalizeLangCode(u.preferredLanguage),
        wins: u.wins,
      };
    });
}

function broadcastPresenceGlobal(): void {
  const syncPayload = JSON.stringify({
    type: 'presence:sync',
    players: getRealOnlinePlayersList(),
  });
  for (const client of allSockets) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(syncPayload);
    }
  }
}

function broadcastRoomList(): void {
  const waiting = getOpenRoomsSummary();
  const payload = JSON.stringify({ type: 'room:list', rooms: waiting });
  for (const ws of allSockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function sendToRoom(room: GameRoom, payloadObj: unknown): void {
  const msg = JSON.stringify(payloadObj);
  if (room.gameType === 'domino' && room.dominoSockets) {
    for (const ws of room.dominoSockets.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(msg);
      }
    }
    return;
  }
  if (room.gameType === 'truco' && room.trucoSockets) {
    for (const ws of room.trucoSockets.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(msg);
      }
    }
    return;
  }
  for (const ws of room.sockets.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
    }
  }
}

function sendDominoRoomEvent(
  room: GameRoom,
  eventType: string,
  extra?: Record<string, unknown>,
): void {
  if (!room.dominoSockets) return;
  for (const [slot, ws] of room.dominoSockets.entries()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: eventType,
          room: serializeRoom(room, slot),
          ...(extra || {}),
        }),
      );
    }
  }
}

function sendTrucoRoomEvent(
  room: GameRoom,
  eventType: string,
  extra?: Record<string, unknown>,
): void {
  if (!room.trucoSockets) return;
  for (const [slot, ws] of room.trucoSockets.entries()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: eventType,
          room: serializeRoom(room, slot),
          ...(extra || {}),
        }),
      );
    }
  }
}

function getDominoSeatNames(room: GameRoom): Partial<Record<DominoSlot, string>> {
  const names: Partial<Record<DominoSlot, string>> = {};
  for (const s of room.dominoSeats || []) {
    names[s.slot] = s.name;
  }
  return names;
}

function getTrucoSeatNames(room: GameRoom): Partial<Record<TrucoSlot, string>> {
  const names: Partial<Record<TrucoSlot, string>> = {};
  for (const s of room.trucoSeats || []) {
    names[s.slot] = s.name;
  }
  return names;
}

function gameLabel(gt: OnlineGameType): string {
  if (gt === 'dama') return 'Jogo de Dama';
  if (gt === 'velha') return 'Jogo da Velha';
  if (gt === 'corrida') return 'Corrida 3D';
  if (gt === 'downhill') return 'Downhill 3D';
  if (gt === 'domino') return 'Dominó Online';
  if (gt === 'truco') return 'Truco Mineiro';
  return 'Xadrez';
}

function ensureCarteiraAdmState(): CarteiraAdmState {
  if (!store.carteiraAdm) {
    store.carteiraAdm = {
      saldoCents: 0,
      destinoEmail: (process.env.PAYPAL_DESTINO_EMAIL || store.adminBank.usd?.paypalEmail || ADMIN_EMAIL).trim(),
      movimentacoes: [],
    };
  }
  if (!Array.isArray(store.carteiraAdm.movimentacoes)) {
    store.carteiraAdm.movimentacoes = [];
  }
  return store.carteiraAdm;
}

async function recordCarteiraAdmEntrada(input: {
  amountCents: number;
  referencia: string;
  descricao: string;
}): Promise<void> {
  if (!Number.isFinite(input.amountCents) || input.amountCents <= 0) return;
  const carteira = ensureCarteiraAdmState();
  const ref = input.referencia.trim();
  if (ref && carteira.movimentacoes.some((m) => m.tipo === 'entrada' && m.referencia === ref)) {
    return;
  }
  const nowIso = new Date().toISOString();
  const movement: CarteiraAdmMovementRecord = {
    id: `CADM_IN_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    tipo: 'entrada',
    valorCents: Math.round(input.amountCents),
    status: 'concluido',
    referencia: ref || undefined,
    descricao: input.descricao,
    createdAt: nowIso,
  };
  carteira.saldoCents = Math.max(0, Math.round(carteira.saldoCents + movement.valorCents));
  carteira.movimentacoes.unshift(movement);
  if (carteira.movimentacoes.length > 300) {
    carteira.movimentacoes = carteira.movimentacoes.slice(0, 300);
  }
  persistStore(store);
  await syncCarteiraAdmToSupabase({
    saldoCents: carteira.saldoCents,
    destinoEmail: carteira.destinoEmail,
    movement,
  });
}

function recordAdminEarning(
  gameName: string,
  roomOrMatchId: string,
  currency: CurrencyCode,
  stakeBrlCents: number,
  brlFeeCents: number,
  createdAt: string,
): void {
  if (brlFeeCents <= 0) return;
  if (currency === 'USD') {
    const usdFeeCents = Math.max(1, brlCentsToUsdCents(brlFeeCents));
    const usdStakeCents = brlCentsToUsdCents(stakeBrlCents);
    store.adminWalletUsdBalanceCents += usdFeeCents;
    store.adminEarnings.unshift({
      id: `FEE${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      gameName,
      roomOrMatchId,
      currency: 'USD',
      stakeCents: usdStakeCents,
      potCents: usdStakeCents * 2,
      feeCents: usdFeeCents,
      brlFeeCents,
      createdAt,
    });
  } else {
    store.adminWalletBalanceCents += brlFeeCents;
    store.adminEarnings.unshift({
      id: `FEE${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      gameName,
      roomOrMatchId,
      currency: 'BRL',
      stakeCents: stakeBrlCents,
      potCents: stakeBrlCents * 2,
      feeCents: brlFeeCents,
      brlFeeCents,
      createdAt,
    });
  }
  if (store.adminEarnings.length > 500) {
    store.adminEarnings = store.adminEarnings.slice(0, 500);
  }
}

function creditAdminPlatformFee(
  gameName: string,
  roomOrMatchId: string,
  stakeBrlCents: number,
  p1Currency: CurrencyCode,
  p2Currency: CurrencyCode | null,
  createdAt: string,
): void {
  const totalBrlFeeCents = computeAdminFeeCents(stakeBrlCents);
  if (totalBrlFeeCents <= 0) return;

  if (!p2Currency || p1Currency === p2Currency) {
    recordAdminEarning(gameName, roomOrMatchId, p1Currency, stakeBrlCents, totalBrlFeeCents, createdAt);
    return;
  }

  // Cross-border match (one player BR, one player outside BR): split fee into R$ and $ Dólar
  const brlPart = Math.floor(totalBrlFeeCents / 2);
  const usdPart = totalBrlFeeCents - brlPart;
  recordAdminEarning(gameName, `${roomOrMatchId} (BR)`, 'BRL', stakeBrlCents, brlPart, createdAt);
  recordAdminEarning(gameName, `${roomOrMatchId} (INTL)`, 'USD', stakeBrlCents, usdPart, createdAt);
}

async function syncAndVerifyStakeInSupabase(
  user: UserRecord,
  stakeCents: number,
): Promise<{ ok: boolean; balanceCents: number }> {
  if (stakeCents <= 0) {
    return { ok: true, balanceCents: user.balanceCents || 0 };
  }
  const liveCents = await getSupabaseSaldoFichasCents(user.id, user.email);
  if (liveCents !== null) {
    user.balanceCents = liveCents;
    user.withdrawBalanceCents = liveCents;
    persistStore(store);
    return { ok: liveCents >= stakeCents, balanceCents: liveCents };
  }
  return { ok: (user.balanceCents || 0) >= stakeCents, balanceCents: user.balanceCents || 0 };
}

async function debitMatchStakeForUsers(
  users: UserRecord[],
  stakeCents: number,
  description: string,
): Promise<{ ok: boolean; failedUser?: UserRecord; error?: string }> {
  if (stakeCents <= 0) return { ok: true };

  // 1. Verifica saldo_fichas diretamente na tabela `profiles` do Supabase para TODOS antes de descontar
  for (const u of users) {
    const check = await syncAndVerifyStakeInSupabase(u, stakeCents);
    if (!check.ok) {
      return {
        ok: false,
        failedUser: u,
        error: `${u.name} não possui saldo suficiente (${formatMoneyServer(stakeCents, u.currency)}) para iniciar esta partida.`,
      };
    }
  }

  // 2. Desconta `stakeCents` diretamente em `profiles.saldo_fichas` no Supabase (com rollback se algum falhar)
  const debitedInSupabase: UserRecord[] = [];
  const debitedMemory: Array<{ user: UserRecord; prevCents: number }> = [];
  const betNowIso = new Date().toISOString();

  for (const u of users) {
    const prevCents = u.balanceCents || 0;
    const sbDebit = await debitSupabaseSaldoFichas({
      userId: u.id,
      email: u.email,
      amountCents: stakeCents,
    });

    if (sbDebit.configured) {
      if (!sbDebit.ok || typeof sbDebit.newBalanceCents !== 'number') {
        // Rollback dos jogadores já debitados
        for (const rolled of debitedInSupabase) {
          const rollbackRes = await creditSupabaseSaldoFichas({
            userId: rolled.id,
            email: rolled.email,
            amountCents: stakeCents,
          });
          if (rollbackRes.ok && typeof rollbackRes.newBalanceCents === 'number') {
            rolled.balanceCents = rollbackRes.newBalanceCents;
            rolled.withdrawBalanceCents = rollbackRes.newBalanceCents;
          }
        }
        for (const m of debitedMemory) {
          m.user.balanceCents = m.prevCents;
          m.user.withdrawBalanceCents = m.prevCents;
        }
        persistStore(store);
        return {
          ok: false,
          failedUser: u,
          error:
            sbDebit.error ||
            `${u.name} não possui saldo suficiente para iniciar esta partida.`,
        };
      }
      u.balanceCents = sbDebit.newBalanceCents;
      u.withdrawBalanceCents = sbDebit.newBalanceCents;
      debitedInSupabase.push(u);
    } else {
      if (prevCents < stakeCents) {
        for (const m of debitedMemory) {
          m.user.balanceCents = m.prevCents;
          m.user.withdrawBalanceCents = m.prevCents;
        }
        return {
          ok: false,
          failedUser: u,
          error: `${u.name} não possui saldo suficiente para iniciar esta partida.`,
        };
      }
      u.balanceCents = Math.max(0, prevCents - stakeCents);
      u.withdrawBalanceCents = u.balanceCents;
      debitedMemory.push({ user: u, prevCents });
    }
  }

  for (const u of users) {
    store.transactions.unshift({
      id: `BET${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      userId: u.id,
      userName: u.name,
      type: 'bet',
      amountCents: stakeCents,
      status: 'completed',
      description,
      createdAt: betNowIso,
      processedAt: betNowIso,
    });
    sendToUserSockets(u.id, {
      type: 'wallet:credited',
      balanceCents: u.balanceCents,
      withdrawBalanceCents: u.balanceCents,
    });
  }
  persistStore(store);
  return { ok: true };
}

function creditMatchPrizeInSupabase(
  user: UserRecord,
  amountCents: number,
  txType: 'bet_win' | 'bet_refund',
  description: string,
): void {
  if (amountCents <= 0) return;
  const nowIso = new Date().toISOString();
  const txPrefix = txType === 'bet_win' ? 'WIN' : 'REF';

  // Atualização imediata otimista + confirmação autoritativa em `profiles.saldo_fichas` no Supabase
  user.balanceCents = Math.max(0, (user.balanceCents || 0) + amountCents);
  user.withdrawBalanceCents = user.balanceCents;
  store.transactions.unshift({
    id: `${txPrefix}${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId: user.id,
    userName: user.name,
    type: txType,
    amountCents,
    status: 'completed',
    description,
    createdAt: nowIso,
    processedAt: nowIso,
  });
  sendToUserSockets(user.id, {
    type: 'wallet:credited',
    balanceCents: user.balanceCents,
    withdrawBalanceCents: user.balanceCents,
  });

  void creditSupabaseSaldoFichas({
    userId: user.id,
    email: user.email,
    amountCents,
  }).then((sbRes) => {
    if (sbRes.ok && typeof sbRes.newBalanceCents === 'number') {
      user.balanceCents = sbRes.newBalanceCents;
      user.withdrawBalanceCents = sbRes.newBalanceCents;
      persistStore(store);
      sendToUserSockets(user.id, {
        type: 'wallet:credited',
        balanceCents: user.balanceCents,
        withdrawBalanceCents: user.balanceCents,
      });
    }
  });
}

function settleRoom(room: GameRoom, winnerSlot: 1 | 2 | 0): void {
  if (room.settled) return;
  room.settled = true;
  room.status = 'finished';
  room.winnerSlot = winnerSlot;
  room.drawOfferFromSlot = null;

  // Update Velha match session scoreboard before emitting match:ended
  if (room.gameType === 'velha' && room.velha && room.p2UserId) {
    const pairKey = getVelhaPairKey(room.p1UserId, room.p2UserId);
    const p2Key = room.p2UserId;
    let session = velhaSessionByPair.get(pairKey);
    if (!session) {
      session = {
        lastStarterKey: room.velha.startingSlot === 1 ? room.p1UserId : p2Key,
        matchNumber: room.velha.matchNumber || 1,
        scoresByUserKey: {},
        draws: 0,
      };
      velhaSessionByPair.set(pairKey, session);
    }
    if (winnerSlot === 1) {
      session.scoresByUserKey[room.p1UserId] = (session.scoresByUserKey[room.p1UserId] || 0) + 1;
    } else if (winnerSlot === 2) {
      session.scoresByUserKey[p2Key] = (session.scoresByUserKey[p2Key] || 0) + 1;
    } else {
      session.draws += 1;
    }
    room.velha.scoreP1 = session.scoresByUserKey[room.p1UserId] || 0;
    room.velha.scoreP2 = session.scoresByUserKey[p2Key] || 0;
    room.velha.draws = session.draws;
  }

  const u1 = store.users.find((u) => u.id === room.p1UserId);
  const u2 = room.p2UserId ? store.users.find((u) => u.id === room.p2UserId) : undefined;
  if (u1) u1.matchesPlayed = (u1.matchesPlayed || 0) + 1;
  if (u2) u2.matchesPlayed = (u2.matchesPlayed || 0) + 1;
  const nowIso = new Date().toISOString();

  // Saldo fictício da partida — regra automática 90% vencedor / 10% ADM (NUNCA altera Saldo em R$)
  const stakePoints = Math.max(1, Math.round(room.stakeCents / 100));
  const totalPrizeCents = room.stakeCents * 2;
  const playerPayout90Cents = computePayoutCents(room.stakeCents);
  const commission10Cents = Math.max(0, totalPrizeCents - playerPayout90Cents);
  const winnerNetGainPoints = Math.max(
    1,
    Math.round((playerPayout90Cents - room.stakeCents) / 100),
  );
  const p1PrevPoints = u1 ? getUserPoints(u1) : 0;
  const p2PrevPoints = u2 ? getUserPoints(u2) : 0;

  let p1PointsDelta = 0;
  let p2PointsDelta = 0;

  if (winnerSlot === 1) {
    if (u1) {
      u1.wins += 1;
      p1PointsDelta = winnerNetGainPoints;
      const nextP1Points = p1PrevPoints + winnerNetGainPoints;
      u1.pointsOffset = nextP1Points - (u1.wins * 3 + u1.draws);
    }
    if (u2) {
      u2.losses += 1;
      const nextP2Points = Math.max(0, p2PrevPoints - stakePoints);
      p2PointsDelta = nextP2Points - p2PrevPoints;
      u2.pointsOffset = nextP2Points - (u2.wins * 3 + u2.draws);
    }
  } else if (winnerSlot === 2) {
    if (u2) {
      u2.wins += 1;
      p2PointsDelta = winnerNetGainPoints;
      const nextP2Points = p2PrevPoints + winnerNetGainPoints;
      u2.pointsOffset = nextP2Points - (u2.wins * 3 + u2.draws);
    }
    if (u1) {
      u1.losses += 1;
      const nextP1Points = Math.max(0, p1PrevPoints - stakePoints);
      p1PointsDelta = nextP1Points - p1PrevPoints;
      u1.pointsOffset = nextP1Points - (u1.wins * 3 + u1.draws);
    }
  } else {
    // Empate: mantém o saldo fictício atual sem alterar Saldo em R$
    if (u1) {
      u1.draws += 1;
      u1.pointsOffset = p1PrevPoints - (u1.wins * 3 + u1.draws);
    }
    if (u2) {
      u2.draws += 1;
      u2.pointsOffset = p2PrevPoints - (u2.wins * 3 + u2.draws);
    }
  }

  // Registra automaticamente no ADM os 10% da vitória e os 90% do vencedor (e desconto do perdedor)
  let commissionRecordToSync: CommissionRecord | null = null;
  if (winnerSlot === 1 || winnerSlot === 2) {
    const winnerUser = winnerSlot === 1 ? u1 : u2;
    const loserUser = winnerSlot === 1 ? u2 : u1;
    const loserDeducted = winnerSlot === 1 ? Math.abs(p2PointsDelta) : Math.abs(p1PointsDelta);

    if (commission10Cents > 0) {
      store.adminCommissionBalanceCents =
        (store.adminCommissionBalanceCents || 0) + commission10Cents;
      commissionRecordToSync = {
        id: `COM${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        id_jogador: winnerUser?.id || (winnerSlot === 1 ? room.p1UserId : room.p2UserId || ''),
        email: (winnerUser?.email || '').toLowerCase(),
        playerName:
          winnerUser?.name || (winnerSlot === 1 ? room.p1Name : room.p2Name || 'Jogador'),
        loserUserId: loserUser?.id || (winnerSlot === 1 ? room.p2UserId || '' : room.p1UserId),
        loserName:
          loserUser?.name || (winnerSlot === 1 ? room.p2Name || 'Adversário' : room.p1Name),
        loserEmail: (loserUser?.email || '').toLowerCase(),
        winnerPointsDelta: winnerNetGainPoints,
        loserPointsDelta: -loserDeducted,
        gameName: gameLabel(room.gameType),
        roomCode: room.code,
        stakeCents: room.stakeCents,
        totalPrizeCents,
        commission10Cents,
        playerPayout90Cents,
        status: 'pago',
        data: nowIso,
      };
      store.commissions.unshift(commissionRecordToSync);
      if (store.commissions.length > 1000) {
        store.commissions = store.commissions.slice(0, 1000);
      }
    }

    creditAdminPlatformFee(
      gameLabel(room.gameType),
      `Sala ${room.code}`,
      room.stakeCents,
      u1?.currency ?? 'BRL',
      u2 ? u2.currency : null,
      nowIso,
    );
  }

  // Registra histórico de partidas para ambos os jogadores (local + Supabase `historico_partidas`)
  const gameTitle = gameLabel(room.gameType);
  const historyRecordsToSync: Array<{
    record: MatchHistoryRecord;
    email: string;
  }> = [];

  if (u1) {
    const p1Result: 'vitoria' | 'derrota' | 'empate' =
      winnerSlot === 1 ? 'vitoria' : winnerSlot === 2 ? 'derrota' : 'empate';
    const rec1: MatchHistoryRecord = {
      id: `HIS${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      userId: u1.id,
      jogador: u1.name,
      adversario: u2?.name || room.p2Name || 'Adversário',
      resultado: p1Result,
      data: nowIso,
      premioCents: winnerSlot === 1 ? playerPayout90Cents : 0,
      gameName: gameTitle,
    };
    store.matchHistory.unshift(rec1);
    historyRecordsToSync.push({ record: rec1, email: u1.email });
  }
  if (u2) {
    const p2Result: 'vitoria' | 'derrota' | 'empate' =
      winnerSlot === 2 ? 'vitoria' : winnerSlot === 1 ? 'derrota' : 'empate';
    const rec2: MatchHistoryRecord = {
      id: `HIS${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      userId: u2.id,
      jogador: u2.name,
      adversario: u1?.name || room.p1Name || 'Adversário',
      resultado: p2Result,
      data: nowIso,
      premioCents: winnerSlot === 2 ? playerPayout90Cents : 0,
      gameName: gameTitle,
    };
    store.matchHistory.unshift(rec2);
    historyRecordsToSync.push({ record: rec2, email: u2.email });
  }
  if (store.matchHistory.length > 2000) {
    store.matchHistory = store.matchHistory.slice(0, 2000);
  }

  // Premiação automática em `profiles.saldo_fichas` no Supabase para TODAS as partidas pagas (Dama, Xadrez, Velha, Corrida 3D, Downhill 3D)
  if (room.stakeCents > 0) {
    const matchTitle = gameLabel(room.gameType);
    const feePrefix = `${room.gameType.toUpperCase()}_ADM_FEE`;
    if (winnerSlot === 1 || winnerSlot === 2) {
      const winnerUser = winnerSlot === 1 ? u1 : u2;
      if (winnerUser && playerPayout90Cents > 0) {
        if (room.gameType === 'dama' && room.rpcBetHandled) {
          // O crédito de saldo_fichas na Dama é feito pelo vencedor via supabase.rpc('premiar_vencedor')
          const winNowIso = new Date().toISOString();
          store.transactions.unshift({
            id: `WIN${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            userId: winnerUser.id,
            userName: winnerUser.name,
            type: 'bet_win',
            amountCents: playerPayout90Cents,
            status: 'completed',
            description: `Prêmio ${matchTitle} (Sala #${room.code})`,
            createdAt: winNowIso,
            processedAt: winNowIso,
          });
        } else {
          creditMatchPrizeInSupabase(
            winnerUser,
            playerPayout90Cents,
            'bet_win',
            `Prêmio ${matchTitle} (Sala #${room.code})`,
          );
        }
      }
      if (commission10Cents > 0) {
        const winnerName =
          winnerUser?.name || (winnerSlot === 1 ? room.p1Name : room.p2Name || 'Jogador');
        const feePctApplied = Math.round(currentAdminFeeRate * 10000) / 100;
        void recordCarteiraAdmEntrada({
          amountCents: commission10Cents,
          referencia: `${feePrefix}_${room.id}`,
          descricao: `Taxa ADM (${feePctApplied}%) · ${matchTitle} Sala #${room.code} · Vencedor: ${winnerName}`,
        });
        void recordSupabaseAdminLedgerEntry({
          gameSlug: room.gameType,
          roomId: room.id,
          currency: 'BRL',
          totalPot: totalPrizeCents / 100,
          feePercentageApplied: feePctApplied,
          adminProfit: commission10Cents / 100,
          winnerPayout: playerPayout90Cents / 100,
        });
      }
    } else if (winnerSlot === 0) {
      for (const participant of [u1, u2]) {
        if (!participant) continue;
        creditMatchPrizeInSupabase(
          participant,
          room.stakeCents,
          'bet_refund',
          `Reembolso Empate ${matchTitle} (Sala #${room.code})`,
        );
      }
    }
  }

  persistStore(store);
  broadcastPresenceGlobal();

  // Emite atualização instantânea do Ranking/Pontos
  if (u1) {
    sendToUserSockets(u1.id, {
      type: 'points:updated',
      points: getUserPoints(u1),
      wins: u1.wins,
      draws: u1.draws,
      losses: u1.losses,
      matchesPlayed: u1.matchesPlayed,
      deltaPoints: p1PointsDelta,
    });
  }
  if (u2) {
    sendToUserSockets(u2.id, {
      type: 'points:updated',
      points: getUserPoints(u2),
      wins: u2.wins,
      draws: u2.draws,
      losses: u2.losses,
      matchesPlayed: u2.matchesPlayed,
      deltaPoints: p2PointsDelta,
    });
  }

  // Atualiza Supabase `profiles` (pontos/estatísticas — `saldo_fichas` já foi somado atomicamente acima) e registra 10% ADM em `comissoes`
  void (async () => {
    if (u1) {
      await updateSupabaseProfilePointsAndBalance({
        id: u1.id,
        email: u1.email,
        name: u1.name,
        points: getUserPoints(u1),
        wins: u1.wins,
        draws: u1.draws,
        losses: u1.losses,
        matchesPlayed: u1.matchesPlayed,
      });
    }
    if (u2) {
      await updateSupabaseProfilePointsAndBalance({
        id: u2.id,
        email: u2.email,
        name: u2.name,
        points: getUserPoints(u2),
        wins: u2.wins,
        draws: u2.draws,
        losses: u2.losses,
        matchesPlayed: u2.matchesPlayed,
      });
    }
    if (commissionRecordToSync) {
      await syncComissaoToSupabase({
        id_jogador: commissionRecordToSync.id_jogador,
        email: commissionRecordToSync.email,
        valor_total_premio: Number((commissionRecordToSync.totalPrizeCents / 100).toFixed(2)),
        valor_comissao_10: Number((commissionRecordToSync.commission10Cents / 100).toFixed(2)),
        valor_jogador_90: Number((commissionRecordToSync.playerPayout90Cents / 100).toFixed(2)),
        data: commissionRecordToSync.data,
      });
    }
    for (const item of historyRecordsToSync) {
      await syncMatchHistoryToSupabase({
        userId: item.record.userId,
        email: item.email,
        jogador: item.record.jogador,
        adversario: item.record.adversario,
        resultado: item.record.resultado,
        data: item.record.data,
        premioReais: Number((item.record.premioCents / 100).toFixed(2)),
        gameName: item.record.gameName,
      });
    }
    await syncGameToSupabase({
      roomId: room.id,
      roomCode: room.code,
      gameType: room.gameType,
      p1UserId: room.p1UserId,
      p1Name: room.p1Name,
      p1Email: u1?.email,
      p2UserId: room.p2UserId,
      p2Name: room.p2Name,
      p2Email: u2?.email ?? null,
      winnerSlot,
      stakeCents: room.stakeCents,
      payoutCents: playerPayout90Cents,
      finishedAt: nowIso,
    });
  })();

  sendToRoom(room, {
    type: 'match:ended',
    room: serializeRoom(room),
    pointsUpdate: {
      matchPoints: winnerNetGainPoints,
      stakePoints,
      commission10Cents,
      playerPayout90Cents,
      p1Points: u1 ? getUserPoints(u1) : null,
      p2Points: u2 ? getUserPoints(u2) : null,
      p1Delta: p1PointsDelta,
      p2Delta: p2PointsDelta,
    },
  });
}

function settleDominoRoom(room: GameRoom): void {
  if (room.settled || !room.domino) return;
  room.settled = true;
  room.status = 'finished';

  const d = room.domino;
  const seats = room.dominoSeats || [];
  const maxPlayers = room.maxPlayers || d.maxPlayers || 2;
  const nowIso = new Date().toISOString();
  const winnerSlots = d.winnerSlots || [];
  room.winnerSlot =
    winnerSlots.length === 0 ? 0 : winnerSlots[0] === 1 || winnerSlots[0] === 2 ? winnerSlots[0] : 1;

  const totalPotCents = room.stakeCents * maxPlayers;
  const commission10Cents =
    winnerSlots.length > 0 ? Math.round(totalPotCents * currentAdminFeeRate) : 0;
  const netPayoutCents = winnerSlots.length > 0 ? Math.max(0, totalPotCents - commission10Cents) : 0;
  const modeLabel =
    d.dominoMode === '2v2' ? 'Duplas 2x2' : d.dominoMode === '4p_free' ? '4 Jogadores' : '1x1';
  const gameTitle = `Dominó Online (${modeLabel})`;
  const stakePoints = Math.max(1, Math.round(room.stakeCents / 100));

  const usersToSync: UserRecord[] = [];
  const historyRecordsToSync: Array<{ record: MatchHistoryRecord; email: string }> = [];
  let commissionRecordToSync: CommissionRecord | null = null;

  if (winnerSlots.length > 0) {
    // Split net payout evenly among winning slots (1 winner = 100%, 2v2 duo = 50% each)
    const shareBase = Math.floor(netPayoutCents / winnerSlots.length);
    const shareRemainder = netPayoutCents - shareBase * winnerSlots.length;
    const winnerNames: string[] = [];

    seats.forEach((seat) => {
      const u = store.users.find((x) => x.id === seat.userId);
      if (!u) return;
      u.matchesPlayed = (u.matchesPlayed || 0) + 1;
      const winIdx = winnerSlots.indexOf(seat.slot);
      const isWinner = winIdx !== -1;
      const prevPoints = getUserPoints(u);
      const oppNames = seats
        .filter((s) => s.slot !== seat.slot)
        .map((s) => s.name)
        .join(', ');

      if (isWinner) {
        winnerNames.push(u.name);
        const myShareCents = shareBase + (winIdx === 0 ? shareRemainder : 0);
        const netGainPoints = Math.max(1, Math.round((myShareCents - room.stakeCents) / 100));
        u.wins += 1;
        const nextPoints = prevPoints + netGainPoints;
        u.pointsOffset = nextPoints - (u.wins * 3 + u.draws);
        creditMatchPrizeInSupabase(
          u,
          myShareCents,
          'bet_win',
          `Prêmio ${gameTitle} (Sala #${room.code})`,
        );
        sendToUserSockets(u.id, {
          type: 'points:updated',
          points: getUserPoints(u),
          wins: u.wins,
          draws: u.draws,
          losses: u.losses,
          matchesPlayed: u.matchesPlayed,
          deltaPoints: netGainPoints,
        });
        const rec: MatchHistoryRecord = {
          id: `HIS${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          userId: u.id,
          jogador: u.name,
          adversario: oppNames || 'Mesa Dominó',
          resultado: 'vitoria',
          data: nowIso,
          premioCents: myShareCents,
          gameName: gameTitle,
        };
        store.matchHistory.unshift(rec);
        historyRecordsToSync.push({ record: rec, email: u.email });
      } else {
        u.losses += 1;
        const nextPoints = Math.max(0, prevPoints - stakePoints);
        const delta = nextPoints - prevPoints;
        u.pointsOffset = nextPoints - (u.wins * 3 + u.draws);
        sendToUserSockets(u.id, {
          type: 'points:updated',
          points: getUserPoints(u),
          wins: u.wins,
          draws: u.draws,
          losses: u.losses,
          matchesPlayed: u.matchesPlayed,
          deltaPoints: delta,
        });
        const rec: MatchHistoryRecord = {
          id: `HIS${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          userId: u.id,
          jogador: u.name,
          adversario: oppNames || 'Mesa Dominó',
          resultado: 'derrota',
          data: nowIso,
          premioCents: 0,
          gameName: gameTitle,
        };
        store.matchHistory.unshift(rec);
        historyRecordsToSync.push({ record: rec, email: u.email });
      }
      usersToSync.push(u);
    });

    if (commission10Cents > 0) {
      const firstWinnerSeat = seats.find((s) => s.slot === winnerSlots[0]);
      const firstLoserSeat = seats.find((s) => !winnerSlots.includes(s.slot));
      const firstWinnerUser = firstWinnerSeat
        ? store.users.find((x) => x.id === firstWinnerSeat.userId)
        : undefined;
      const firstLoserUser = firstLoserSeat
        ? store.users.find((x) => x.id === firstLoserSeat.userId)
        : undefined;

      store.adminCommissionBalanceCents =
        (store.adminCommissionBalanceCents || 0) + commission10Cents;
      commissionRecordToSync = {
        id: `COM${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        id_jogador: firstWinnerUser?.id || firstWinnerSeat?.userId || room.p1UserId,
        email: (firstWinnerUser?.email || '').toLowerCase(),
        playerName: winnerNames.join(' & ') || firstWinnerSeat?.name || 'Vencedor',
        loserUserId: firstLoserUser?.id || firstLoserSeat?.userId || '',
        loserName: firstLoserUser?.name || firstLoserSeat?.name || 'Adversário',
        loserEmail: (firstLoserUser?.email || '').toLowerCase(),
        winnerPointsDelta: Math.max(1, Math.round((netPayoutCents - room.stakeCents) / 100)),
        loserPointsDelta: -stakePoints,
        gameName: gameTitle,
        roomCode: room.code,
        stakeCents: room.stakeCents,
        totalPrizeCents: totalPotCents,
        commission10Cents,
        playerPayout90Cents: netPayoutCents,
        status: 'pago',
        data: nowIso,
      };
      store.commissions.unshift(commissionRecordToSync);
      if (store.commissions.length > 1000) {
        store.commissions = store.commissions.slice(0, 1000);
      }

      recordAdminEarning(
        gameTitle,
        `Sala ${room.code}`,
        firstWinnerUser?.currency ?? 'BRL',
        room.stakeCents,
        commission10Cents,
        nowIso,
      );

      const feePctApplied = Math.round(currentAdminFeeRate * 10000) / 100;
      void recordCarteiraAdmEntrada({
        amountCents: commission10Cents,
        referencia: `DOMINO_ADM_FEE_${room.id}`,
        descricao: `Taxa ADM (${feePctApplied}%) · ${gameTitle} Sala #${room.code} · Vencedor: ${winnerNames.join(' & ') || 'Jogador'}`,
      });
      void recordSupabaseAdminLedgerEntry({
        gameSlug: 'domino',
        roomId: room.id,
        currency: 'BRL',
        totalPot: totalPotCents / 100,
        feePercentageApplied: feePctApplied,
        adminProfit: commission10Cents / 100,
        winnerPayout: netPayoutCents / 100,
      });
    }
  } else {
    // Empate (Jogo Trancado empatado): devolve aposta integral a todos os jogadores
    seats.forEach((seat) => {
      const u = store.users.find((x) => x.id === seat.userId);
      if (!u) return;
      u.matchesPlayed = (u.matchesPlayed || 0) + 1;
      const prevPoints = getUserPoints(u);
      u.draws += 1;
      u.pointsOffset = prevPoints - (u.wins * 3 + u.draws);
      if (room.stakeCents > 0) {
        creditMatchPrizeInSupabase(
          u,
          room.stakeCents,
          'bet_refund',
          `Reembolso Empate ${gameTitle} (Sala #${room.code})`,
        );
      }
      sendToUserSockets(u.id, {
        type: 'points:updated',
        points: getUserPoints(u),
        wins: u.wins,
        draws: u.draws,
        losses: u.losses,
        matchesPlayed: u.matchesPlayed,
        deltaPoints: 0,
      });
      const rec: MatchHistoryRecord = {
        id: `HIS${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        userId: u.id,
        jogador: u.name,
        adversario: seats
          .filter((s) => s.slot !== seat.slot)
          .map((s) => s.name)
          .join(', '),
        resultado: 'empate',
        data: nowIso,
        premioCents: 0,
        gameName: gameTitle,
      };
      store.matchHistory.unshift(rec);
      historyRecordsToSync.push({ record: rec, email: u.email });
      usersToSync.push(u);
    });
  }

  if (store.matchHistory.length > 2000) {
    store.matchHistory = store.matchHistory.slice(0, 2000);
  }
  persistStore(store);
  broadcastPresenceGlobal();

  void (async () => {
    for (const u of usersToSync) {
      await updateSupabaseProfilePointsAndBalance({
        id: u.id,
        email: u.email,
        name: u.name,
        points: getUserPoints(u),
        wins: u.wins,
        draws: u.draws,
        losses: u.losses,
        matchesPlayed: u.matchesPlayed,
      });
    }
    if (commissionRecordToSync) {
      await syncComissaoToSupabase({
        id_jogador: commissionRecordToSync.id_jogador,
        email: commissionRecordToSync.email,
        valor_total_premio: Number((commissionRecordToSync.totalPrizeCents / 100).toFixed(2)),
        valor_comissao_10: Number((commissionRecordToSync.commission10Cents / 100).toFixed(2)),
        valor_jogador_90: Number((commissionRecordToSync.playerPayout90Cents / 100).toFixed(2)),
        data: commissionRecordToSync.data,
      });
    }
    for (const item of historyRecordsToSync) {
      await syncMatchHistoryToSupabase({
        userId: item.record.userId,
        email: item.email,
        jogador: item.record.jogador,
        adversario: item.record.adversario,
        resultado: item.record.resultado,
        data: item.record.data,
        premioReais: Number((item.record.premioCents / 100).toFixed(2)),
        gameName: item.record.gameName,
      });
    }
    const u1 = store.users.find((x) => x.id === room.p1UserId);
    const u2 = room.p2UserId ? store.users.find((x) => x.id === room.p2UserId) : undefined;
    await syncGameToSupabase({
      roomId: room.id,
      roomCode: room.code,
      gameType: room.gameType,
      p1UserId: room.p1UserId,
      p1Name: room.p1Name,
      p1Email: u1?.email,
      p2UserId: room.p2UserId,
      p2Name: room.p2Name,
      p2Email: u2?.email ?? null,
      winnerSlot: room.winnerSlot ?? 0,
      stakeCents: room.stakeCents,
      payoutCents: netPayoutCents,
      finishedAt: nowIso,
    });
  })();

  sendDominoRoomEvent(room, 'match:ended', {
    payoutBreakdown: {
      totalPotCents,
      commission10Cents,
      netPayoutCents,
      winnerSlots,
      winnerTeam: d.winnerTeam,
    },
  });
}

function settleDominoAbandonment(room: GameRoom, leavingSlot: DominoSlot, reason: string): void {
  if (!room.domino || room.settled) return;
  const d = room.domino;
  if (d.dominoMode === '1v1') {
    const opp: DominoSlot = leavingSlot === 1 ? 2 : 1;
    d.winnerSlots = [opp];
    d.winnerTeam = null;
  } else if (d.dominoMode === '2v2') {
    const leavingTeam = getSlotTeam('2v2', leavingSlot) || 1;
    const winTeam: 1 | 2 = leavingTeam === 1 ? 2 : 1;
    d.winnerSlots = winTeam === 1 ? [1, 3] : [2, 4];
    d.winnerTeam = winTeam;
  } else {
    // 4p_free: remaining player with lowest hand pip count wins
    let bestSlot: DominoSlot = leavingSlot === 1 ? 2 : 1;
    let bestPts = Infinity;
    for (let s = 1; s <= d.maxPlayers; s++) {
      const slot = s as DominoSlot;
      if (slot === leavingSlot) continue;
      const pts = sumHandPoints(d.hands[slot] || []);
      if (pts < bestPts) {
        bestPts = pts;
        bestSlot = slot;
      }
    }
    d.winnerSlots = [bestSlot];
    d.winnerTeam = null;
  }
  d.winType = 'abandonment';
  d.winReason = reason;
  d.lastAction = reason;
  settleDominoRoom(room);
}

function settleTrucoRoom(room: GameRoom): void {
  if (room.settled || !room.truco) return;
  room.settled = true;
  room.status = 'finished';

  const t = room.truco;
  const seats = room.trucoSeats || [];
  const maxPlayers = room.maxPlayers || t.maxPlayers || 2;
  const nowIso = new Date().toISOString();
  const winnerSlots = t.winnerSlots || [];
  room.winnerSlot = t.winnerTeam === 1 ? 1 : t.winnerTeam === 2 ? 2 : 0;

  const totalPotCents = room.stakeCents * maxPlayers;
  const commission10Cents =
    winnerSlots.length > 0 ? Math.round(totalPotCents * currentAdminFeeRate) : 0;
  const netPayoutCents = winnerSlots.length > 0 ? Math.max(0, totalPotCents - commission10Cents) : 0;
  const modeLabel =
    t.trucoMode === '3v3' ? 'Trios 3x3' : t.trucoMode === '2v2' ? 'Duplas 2x2' : '1x1';
  const gameTitle = `Truco Mineiro (${modeLabel})`;
  const stakePoints = Math.max(1, Math.round(room.stakeCents / 100));

  const usersToSync: UserRecord[] = [];
  const historyRecordsToSync: Array<{ record: MatchHistoryRecord; email: string }> = [];
  let commissionRecordToSync: CommissionRecord | null = null;

  if (winnerSlots.length > 0) {
    const shareBase = Math.floor(netPayoutCents / winnerSlots.length);
    const shareRemainder = netPayoutCents - shareBase * winnerSlots.length;
    const winnerNames: string[] = [];

    seats.forEach((seat) => {
      const u = store.users.find((x) => x.id === seat.userId);
      if (!u) return;
      u.matchesPlayed = (u.matchesPlayed || 0) + 1;
      const winIdx = winnerSlots.indexOf(seat.slot);
      const isWinner = winIdx !== -1;
      const prevPoints = getUserPoints(u);
      const oppNames = seats
        .filter((s) => s.slot !== seat.slot)
        .map((s) => s.name)
        .join(', ');

      if (isWinner) {
        winnerNames.push(u.name);
        const myShareCents = shareBase + (winIdx === 0 ? shareRemainder : 0);
        const netGainPoints = Math.max(1, Math.round((myShareCents - room.stakeCents) / 100));
        u.wins += 1;
        const nextPoints = prevPoints + netGainPoints;
        u.pointsOffset = nextPoints - (u.wins * 3 + u.draws);
        creditMatchPrizeInSupabase(
          u,
          myShareCents,
          'bet_win',
          `Prêmio ${gameTitle} (Sala #${room.code})`,
        );
        sendToUserSockets(u.id, {
          type: 'points:updated',
          points: getUserPoints(u),
          wins: u.wins,
          draws: u.draws,
          losses: u.losses,
          matchesPlayed: u.matchesPlayed,
          deltaPoints: netGainPoints,
        });
        const rec: MatchHistoryRecord = {
          id: `HIS${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          userId: u.id,
          jogador: u.name,
          adversario: oppNames || 'Mesa Truco',
          resultado: 'vitoria',
          data: nowIso,
          premioCents: myShareCents,
          gameName: gameTitle,
        };
        store.matchHistory.unshift(rec);
        historyRecordsToSync.push({ record: rec, email: u.email });
      } else {
        u.losses += 1;
        const nextPoints = Math.max(0, prevPoints - stakePoints);
        const delta = nextPoints - prevPoints;
        u.pointsOffset = nextPoints - (u.wins * 3 + u.draws);
        sendToUserSockets(u.id, {
          type: 'points:updated',
          points: getUserPoints(u),
          wins: u.wins,
          draws: u.draws,
          losses: u.losses,
          matchesPlayed: u.matchesPlayed,
          deltaPoints: delta,
        });
        const rec: MatchHistoryRecord = {
          id: `HIS${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          userId: u.id,
          jogador: u.name,
          adversario: oppNames || 'Mesa Truco',
          resultado: 'derrota',
          data: nowIso,
          premioCents: 0,
          gameName: gameTitle,
        };
        store.matchHistory.unshift(rec);
        historyRecordsToSync.push({ record: rec, email: u.email });
      }
      usersToSync.push(u);
    });

    if (commission10Cents > 0) {
      const firstWinnerSeat = seats.find((s) => s.slot === winnerSlots[0]);
      const firstLoserSeat = seats.find((s) => !winnerSlots.includes(s.slot));
      const firstWinnerUser = firstWinnerSeat
        ? store.users.find((x) => x.id === firstWinnerSeat.userId)
        : undefined;
      const firstLoserUser = firstLoserSeat
        ? store.users.find((x) => x.id === firstLoserSeat.userId)
        : undefined;

      store.adminCommissionBalanceCents =
        (store.adminCommissionBalanceCents || 0) + commission10Cents;
      commissionRecordToSync = {
        id: `COM${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        id_jogador: firstWinnerUser?.id || firstWinnerSeat?.userId || room.p1UserId,
        email: (firstWinnerUser?.email || '').toLowerCase(),
        playerName: winnerNames.join(' & ') || firstWinnerSeat?.name || 'Vencedor',
        loserUserId: firstLoserUser?.id || firstLoserSeat?.userId || '',
        loserName: firstLoserUser?.name || firstLoserSeat?.name || 'Adversário',
        loserEmail: (firstLoserUser?.email || '').toLowerCase(),
        winnerPointsDelta: Math.max(1, Math.round((netPayoutCents - room.stakeCents) / 100)),
        loserPointsDelta: -stakePoints,
        gameName: gameTitle,
        roomCode: room.code,
        stakeCents: room.stakeCents,
        totalPrizeCents: totalPotCents,
        commission10Cents,
        playerPayout90Cents: netPayoutCents,
        status: 'pago',
        data: nowIso,
      };
      store.commissions.unshift(commissionRecordToSync);
      if (store.commissions.length > 1000) {
        store.commissions = store.commissions.slice(0, 1000);
      }

      recordAdminEarning(
        gameTitle,
        `Sala ${room.code}`,
        firstWinnerUser?.currency ?? 'BRL',
        room.stakeCents,
        commission10Cents,
        nowIso,
      );

      const feePctApplied = Math.round(currentAdminFeeRate * 10000) / 100;
      void recordCarteiraAdmEntrada({
        amountCents: commission10Cents,
        referencia: `TRUCO_ADM_FEE_${room.id}`,
        descricao: `Taxa ADM (${feePctApplied}%) · ${gameTitle} Sala #${room.code} · Vencedor: ${winnerNames.join(' & ') || 'Equipe'}`,
      });
      void recordSupabaseAdminLedgerEntry({
        gameSlug: 'truco',
        roomId: room.id,
        currency: 'BRL',
        totalPot: totalPotCents / 100,
        feePercentageApplied: feePctApplied,
        adminProfit: commission10Cents / 100,
        winnerPayout: netPayoutCents / 100,
      });
    }
  }

  if (store.matchHistory.length > 2000) {
    store.matchHistory = store.matchHistory.slice(0, 2000);
  }
  persistStore(store);
  broadcastPresenceGlobal();

  void (async () => {
    for (const u of usersToSync) {
      await updateSupabaseProfilePointsAndBalance({
        id: u.id,
        email: u.email,
        name: u.name,
        points: getUserPoints(u),
        wins: u.wins,
        draws: u.draws,
        losses: u.losses,
        matchesPlayed: u.matchesPlayed,
      });
    }
    if (commissionRecordToSync) {
      await syncComissaoToSupabase({
        id_jogador: commissionRecordToSync.id_jogador,
        email: commissionRecordToSync.email,
        valor_total_premio: Number((commissionRecordToSync.totalPrizeCents / 100).toFixed(2)),
        valor_comissao_10: Number((commissionRecordToSync.commission10Cents / 100).toFixed(2)),
        valor_jogador_90: Number((commissionRecordToSync.playerPayout90Cents / 100).toFixed(2)),
        data: commissionRecordToSync.data,
      });
    }
    for (const item of historyRecordsToSync) {
      await syncMatchHistoryToSupabase({
        userId: item.record.userId,
        email: item.email,
        jogador: item.record.jogador,
        adversario: item.record.adversario,
        resultado: item.record.resultado,
        data: item.record.data,
        premioReais: Number((item.record.premioCents / 100).toFixed(2)),
        gameName: item.record.gameName,
      });
    }
    const u1 = store.users.find((x) => x.id === room.p1UserId);
    const u2 = room.p2UserId ? store.users.find((x) => x.id === room.p2UserId) : undefined;
    await syncGameToSupabase({
      roomId: room.id,
      roomCode: room.code,
      gameType: room.gameType,
      p1UserId: room.p1UserId,
      p1Name: room.p1Name,
      p1Email: u1?.email,
      p2UserId: room.p2UserId,
      p2Name: room.p2Name,
      p2Email: u2?.email ?? null,
      winnerSlot: room.winnerSlot ?? 0,
      stakeCents: room.stakeCents,
      payoutCents: netPayoutCents,
      finishedAt: nowIso,
    });
  })();

  sendTrucoRoomEvent(room, 'match:ended', {
    payoutBreakdown: {
      totalPotCents,
      commission10Cents,
      netPayoutCents,
      winnerSlots,
      winnerTeam: t.winnerTeam,
    },
  });
}

function settleTrucoAbandonment(room: GameRoom, leavingSlot: TrucoSlot, reason: string): void {
  if (!room.truco || room.settled) return;
  const leavingTeam = getTrucoSlotTeam(leavingSlot);
  const winTeam: TrucoTeam = leavingTeam === 1 ? 2 : 1;
  room.truco.phase = 'finished';
  room.truco.winnerTeam = winTeam;
  room.truco.winnerSlots = getTrucoTeamSlots(room.truco.trucoMode, winTeam);
  room.truco.winReason = reason;
  room.truco.lastAction = reason;
  settleTrucoRoom(room);
}

function triggerGoodMove(room: GameRoom, slot: 1 | 2, label = 'Jogada top!'): void {
  room.goodMoveEvent = {
    slot,
    seq: (room.goodMoveEvent?.seq ?? 0) + 1,
    label,
  };
}

// 1-second authoritative decision-timer loop for Velha, Xadrez, Dama, Dominó, and Truco
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.status !== 'playing') continue;

    if (room.gameType === 'domino' && room.domino) {
      const activeSlot = room.domino.turn;
      room.decisionSecondsLeft = Math.max(0, (room.decisionSecondsLeft ?? 25) - 1);
      if (room.decisionSecondsLeft <= 0) {
        if (!room.dominoTimeouts) room.dominoTimeouts = {};
        room.dominoTimeouts[activeSlot] = (room.dominoTimeouts[activeSlot] ?? 0) + 1;
        const seat = room.dominoSeats?.find((s) => s.slot === activeSlot);
        const activeName = seat?.name || `Jogador ${activeSlot}`;
        const activeUser = seat ? store.users.find((u) => u.id === seat.userId) : undefined;
        if ((room.dominoTimeouts[activeSlot] ?? 0) >= 2) {
          if (activeUser) {
            recordViolation(
              activeUser,
              'abandonment',
              `Abandono por inatividade em Dominó Online (Sala ${room.code})`,
            );
          }
          settleDominoAbandonment(
            room,
            activeSlot,
            `${activeName} perdeu a partida por inatividade (2 vezes sem jogar no tempo).`,
          );
          continue;
        }
        // First timeout: auto-play a legal move (or draw/pass) so the table flows smoothly
        const seatNames = getDominoSeatNames(room);
        const autoChoice = pickDominoAiMove(room.domino, activeSlot);
        let finished = false;
        if (autoChoice?.action === 'play') {
          const res = applyDominoMove(room.domino, activeSlot, autoChoice.tileId, autoChoice.end, seatNames);
          finished = Boolean(res.finished);
        } else {
          const res = applyDominoDraw(room.domino, activeSlot, seatNames);
          finished = Boolean(res.finished);
        }
        room.decisionSecondsLeft = 25;
        room.timeoutNotice = {
          slot: activeSlot === 1 ? 1 : 2,
          reason: `${activeName} demorou para jogar · jogada automática (aviso 1/2).`,
          seq: (room.timeoutNotice?.seq ?? 0) + 1,
        };
        if (finished) {
          settleDominoRoom(room);
        } else {
          sendDominoRoomEvent(room, 'match:state');
        }
        continue;
      }
      sendDominoRoomEvent(room, 'match:timer');
      continue;
    }

    if (room.gameType === 'truco' && room.truco) {
      const t = room.truco;
      room.decisionSecondsLeft = Math.max(0, (room.decisionSecondsLeft ?? 25) - 1);
      if (room.decisionSecondsLeft <= 0) {
        // Determine responsible slot depending on phase
        let activeSlot: TrucoSlot = t.turn;
        if (t.phase === 'mao_de_10_decision' && t.maoDe10Team) {
          activeSlot = getTrucoTeamSlots(t.trucoMode, t.maoDe10Team)[0] || 1;
        } else if (t.phase === 'truco_response' && t.pendingRaise) {
          const defTeam: TrucoTeam = t.pendingRaise.requestedByTeam === 1 ? 2 : 1;
          activeSlot = getTrucoTeamSlots(t.trucoMode, defTeam)[0] || 2;
        }
        if (!room.trucoTimeouts) room.trucoTimeouts = {};
        room.trucoTimeouts[activeSlot] = (room.trucoTimeouts[activeSlot] ?? 0) + 1;
        const seat = room.trucoSeats?.find((s) => s.slot === activeSlot);
        const activeName = seat?.name || `Jogador ${activeSlot}`;
        const activeUser = seat ? store.users.find((u) => u.id === seat.userId) : undefined;
        if ((room.trucoTimeouts[activeSlot] ?? 0) >= 2) {
          if (activeUser) {
            recordViolation(
              activeUser,
              'abandonment',
              `Abandono por inatividade em Truco Mineiro (Sala ${room.code})`,
            );
          }
          settleTrucoAbandonment(
            room,
            activeSlot,
            `${activeName} perdeu a partida por inatividade (2 vezes sem jogar no tempo).`,
          );
          continue;
        }
        const seatNames = getTrucoSeatNames(room);
        const aiMove = pickTrucoAiAction(t, activeSlot, false);
        let finished = false;
        if (aiMove?.type === 'mao10') {
          const r = applyTrucoMaoDe10Decision(t, activeSlot, aiMove.action, seatNames);
          finished = Boolean(r.matchFinished);
        } else if (aiMove?.type === 'respond_raise') {
          const r = applyTrucoRespondRaise(t, activeSlot, aiMove.action === 'raise' ? 'accept' : aiMove.action, seatNames);
          finished = Boolean(r.matchFinished);
        } else if (aiMove?.type === 'play_card') {
          const r = applyTrucoPlayCard(t, activeSlot, aiMove.cardId, false, seatNames);
          finished = Boolean(r.matchFinished);
        }
        room.decisionSecondsLeft = 25;
        room.timeoutNotice = {
          slot: activeSlot === 1 ? 1 : 2,
          reason: `${activeName} demorou para jogar · jogada automática (aviso 1/2).`,
          seq: (room.timeoutNotice?.seq ?? 0) + 1,
        };
        if (finished) {
          settleTrucoRoom(room);
        } else {
          sendTrucoRoomEvent(room, 'match:state');
        }
        continue;
      }
      sendTrucoRoomEvent(room, 'match:timer');
      continue;
    }

    if (room.gameType !== 'velha' && room.gameType !== 'xadrez' && room.gameType !== 'dama') {
      continue;
    }

    const activeSlot: 1 | 2 =
      room.gameType === 'velha'
        ? room.velha?.turn ?? 1
        : room.gameType === 'xadrez'
          ? room.xadrez?.turn ?? 1
          : room.dama?.turn ?? 1;

    // Decrement Xadrez chess clock every second during the active player's turn
    if (room.gameType === 'xadrez' && room.xadrez) {
      if (activeSlot === 1) {
        room.xadrez.clockP1Seconds = Math.max(0, room.xadrez.clockP1Seconds - 1);
        if (room.xadrez.clockP1Seconds === 0) {
          room.xadrez.winnerSlot = 2;
          room.xadrez.winReason = `Tempo esgotado no relógio de ${room.p1Name}!`;
          settleRoom(room, 2);
          continue;
        }
      } else {
        room.xadrez.clockP2Seconds = Math.max(0, room.xadrez.clockP2Seconds - 1);
        if (room.xadrez.clockP2Seconds === 0) {
          room.xadrez.winnerSlot = 1;
          room.xadrez.winReason = `Tempo esgotado no relógio de ${room.p2Name || 'Jogador 2'}!`;
          settleRoom(room, 1);
          continue;
        }
      }
    }

    room.decisionSecondsLeft = Math.max(0, (room.decisionSecondsLeft ?? 15) - 1);

    if (room.decisionSecondsLeft <= 0) {
      const oppSlot: 1 | 2 = activeSlot === 1 ? 2 : 1;
      const activeName = activeSlot === 1 ? room.p1Name : room.p2Name || 'Jogador 2';
      const activeUserId = activeSlot === 1 ? room.p1UserId : room.p2UserId;
      const activeUser = activeUserId ? store.users.find((u) => u.id === activeUserId) : undefined;

      if (activeSlot === 1) room.timeoutsP1 = (room.timeoutsP1 ?? 0) + 1;
      else room.timeoutsP2 = (room.timeoutsP2 ?? 0) + 1;

      const activeTimeouts = activeSlot === 1 ? room.timeoutsP1 : room.timeoutsP2;

      // Rule across ALL 3 games: 2 timeouts = loss by abandonment
      if (activeTimeouts >= 2) {
        const reason = `${activeName} perdeu a partida por abandono (2 vezes sem jogar no tempo).`;
        if (room.gameType === 'velha' && room.velha) {
          room.velha.winnerSlot = oppSlot;
          room.velha.winReason = reason;
        } else if (room.gameType === 'xadrez' && room.xadrez) {
          room.xadrez.winnerSlot = oppSlot;
          room.xadrez.winReason = reason;
        } else if (room.gameType === 'dama' && room.dama) {
          room.dama.winnerSlot = oppSlot;
          room.dama.winReason = reason;
        }
        if (activeUser) {
          recordViolation(
            activeUser,
            'abandonment',
            `Abandono por inatividade em ${gameLabel(room.gameType)} (Sala ${room.code})`,
          );
        }
        settleRoom(room, oppSlot);
        continue;
      }

      // First timeout handling (Velha, Dama & Xadrez):
      if (room.gameType === 'velha' && room.velha) {
        room.velha.turn = oppSlot;
        room.decisionSecondsLeft = 15;
        room.timeoutNotice = {
          slot: activeSlot,
          reason: `${activeName} perdeu a vez por tempo (aviso 1/2).`,
          seq: (room.timeoutNotice?.seq ?? 0) + 1,
        };
        sendToRoom(room, { type: 'match:state', room: serializeRoom(room) });
        continue;
      }

      if (room.gameType === 'dama' && room.dama) {
        room.dama.mustContinueFrom = null;
        const oppMoves = getLegalDamaMoves(room.dama.board, oppSlot, null);
        if (oppMoves.length === 0) {
          room.dama.winnerSlot = activeSlot;
          room.dama.winReason = 'Adversário sem movimentos legais!';
          settleRoom(room, activeSlot);
          continue;
        }
        room.dama.turn = oppSlot;
        room.decisionSecondsLeft = 15;
        room.timeoutNotice = {
          slot: activeSlot,
          reason: `${activeName} perdeu a vez por tempo (aviso 1/2).`,
          seq: (room.timeoutNotice?.seq ?? 0) + 1,
        };
        sendToRoom(room, { type: 'match:state', room: serializeRoom(room) });
        continue;
      }

      if (room.gameType === 'xadrez' && room.xadrez) {
        if (activeSlot === 1) {
          room.xadrez.clockP1Seconds = Math.max(0, room.xadrez.clockP1Seconds - 60);
          if (room.xadrez.clockP1Seconds === 0) {
            room.xadrez.winnerSlot = 2;
            room.xadrez.winReason = `${activeName} perdeu 1 min por tempo e zerou o relógio!`;
            settleRoom(room, 2);
            continue;
          }
        } else {
          room.xadrez.clockP2Seconds = Math.max(0, room.xadrez.clockP2Seconds - 60);
          if (room.xadrez.clockP2Seconds === 0) {
            room.xadrez.winnerSlot = 1;
            room.xadrez.winReason = `${activeName} perdeu 1 min por tempo e zerou o relógio!`;
            settleRoom(room, 1);
            continue;
          }
        }
        room.decisionSecondsLeft = 15;
        room.timeoutNotice = {
          slot: activeSlot,
          reason: `${activeName} demorou 15s e perdeu 1 minuto do relógio (aviso 1/2).`,
          seq: (room.timeoutNotice?.seq ?? 0) + 1,
        };
        sendToRoom(room, { type: 'match:state', room: serializeRoom(room) });
        continue;
      }
    }

    sendToRoom(room, { type: 'match:timer', room: serializeRoom(room) });
  }
}, 1000);

const supabaseTokenUserCache = new Map<string, { userId: string; cachedAt: number }>();
const SUPABASE_TOKEN_CACHE_TTL_MS = 15_000;

function hydrateUserFromSupabaseProfile(
  sbProfile: SupabaseProfileRecord,
  regionHints?: { countryCode?: string; currency?: CurrencyCode; inviter?: UserRecord },
): UserRecord {
  const emailLower = sbProfile.email.trim().toLowerCase();
  let user =
    store.users.find((u) => u.id === sbProfile.id) ||
    store.users.find((u) => u.email.toLowerCase() === emailLower && u.role === 'player');

  if (user) {
    let changed = false;
    if (user.id !== sbProfile.id) {
      user.id = sbProfile.id;
      changed = true;
    }
    if (user.email.toLowerCase() !== emailLower) {
      user.email = emailLower;
      changed = true;
    }
    if (sbProfile.nome && user.name !== sbProfile.nome) {
      user.name = sbProfile.nome;
      changed = true;
    }
    const sbUnifiedCents =
      Math.max(0, sbProfile.balanceCents || 0) + Math.max(0, sbProfile.withdrawBalanceCents || 0);
    if (user.balanceCents !== sbUnifiedCents || (user.withdrawBalanceCents || 0) !== 0) {
      user.balanceCents = sbUnifiedCents;
      user.withdrawBalanceCents = 0;
      changed = true;
    }
    if (sbProfile.avatarUrl && user.avatarUrl !== sbProfile.avatarUrl) {
      user.avatarUrl = sbProfile.avatarUrl;
      changed = true;
    }
    if (typeof sbProfile.points === 'number' && Number.isFinite(sbProfile.points)) {
      const basePoints = user.wins * 3 + user.draws;
      const nextOffset = sbProfile.points - basePoints;
      if ((user.pointsOffset || 0) !== nextOffset) {
        user.pointsOffset = nextOffset;
        changed = true;
      }
    }
    if (changed) {
      persistStore(store);
    }
    return user;
  }

  const unifiedInitialCents =
    Math.max(0, sbProfile.balanceCents || 0) + Math.max(0, sbProfile.withdrawBalanceCents || 0);
  const newUser: UserRecord = {
    id: sbProfile.id,
    name: sbProfile.nome || emailLower.split('@')[0] || 'Jogador',
    email: emailLower,
    passwordHash: '',
    role: 'player',
    avatarUrl: sbProfile.avatarUrl || null,
    countryCode: regionHints?.countryCode || 'BR',
    currency: regionHints?.currency || 'BRL',
    balanceCents: unifiedInitialCents,
    withdrawBalanceCents: 0,
    referralCode: generateUniqueReferralCode(sbProfile.nome || 'JOGADOR', store.users),
    referredByUserId: regionHints?.inviter?.id,
    referredByCode: regionHints?.inviter?.referralCode,
    referralBonusPaid: false,
    invitesSentCount: 0,
    matchesPlayed: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    rulesAcceptedAt: null,
    abandonmentCount: 0,
    ban: null,
    createdAt: sbProfile.createdAt || new Date().toISOString(),
  };
  store.users.push(newUser);
  persistStore(store);
  return newUser;
}

async function resolveUserFromBearerToken(
  token: string | undefined,
  forceFreshProfile = false,
): Promise<UserRecord | null> {
  if (!token) return null;

  if (!forceFreshProfile) {
    const cached = supabaseTokenUserCache.get(token);
    if (cached && Date.now() - cached.cachedAt < SUPABASE_TOKEN_CACHE_TTL_MS) {
      const existing = store.users.find((u) => u.id === cached.userId);
      if (existing) return existing;
    }
  }

  // Primary path: verify real Supabase Auth session JWT and load profile by Auth user ID
  const sbCheck = await supabaseAuthVerifyToken(token);
  if (sbCheck.ok) {
    const emailLower = sbCheck.profile.email.trim().toLowerCase();
    if (emailLower === ADMIN_EMAIL || REMOVED_LEGACY_ADMIN_EMAILS.has(emailLower)) {
      return null;
    }
    const hydrated = hydrateUserFromSupabaseProfile(sbCheck.profile);
    supabaseTokenUserCache.set(token, { userId: hydrated.id, cachedAt: Date.now() });
    if (supabaseTokenUserCache.size > 500) {
      const now = Date.now();
      for (const [k, v] of supabaseTokenUserCache.entries()) {
        if (now - v.cachedAt > SUPABASE_TOKEN_CACHE_TTL_MS) {
          supabaseTokenUserCache.delete(k);
        }
      }
    }
    return hydrated;
  }

  // Legacy HMAC token fallback (kept only for backward compatibility with in-flight sessions)
  const payload = verifyToken(token);
  if (!payload) return null;
  const legacyUser = store.users.find((u) => u.id === payload.sub) ?? null;
  if (!legacyUser) return null;
  if (forceFreshProfile && legacyUser.role !== 'admin' && legacyUser.email.toLowerCase() !== ADMIN_EMAIL) {
    const freshSbProfile = await fetchSupabaseProfileByIdOrEmail(
      legacyUser.id,
      legacyUser.email,
      legacyUser.name,
    );
    if (freshSbProfile) {
      return hydrateUserFromSupabaseProfile(freshSbProfile);
    }
  }
  return legacyUser;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    const forceFreshProfile = req.path === '/api/auth/me';
    const user = await resolveUserFromBearerToken(token, forceFreshProfile);
    if (!user) {
      res.status(401).json({ error: 'Sessão expirada ou não autenticada.' });
      return;
    }
    if (
      user.email.toLowerCase() === ADMIN_EMAIL &&
      (user.role !== 'admin' || user.balanceCents !== 0 || (user.withdrawBalanceCents || 0) !== 0)
    ) {
      user.role = 'admin';
      user.balanceCents = 0;
      user.withdrawBalanceCents = 0;
      persistStore(store);
    }
    const activeBan = getActiveBan(user);
    if (activeBan) {
      res.status(403).json({
        error: BAN_MESSAGE,
        banned: true,
        ban: activeBan,
      });
      return;
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Sessão expirada ou não autenticada.' });
  }
}

function requireAdminSession(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
  const sid = parseAdminSessionToken(token);
  if (!sid) {
    res.status(401).json({
      error: 'Acesso restrito. Faça login administrativo.',
      code: 'ADMIN_AUTH_REQUIRED',
    });
    return;
  }
  const session = adminSessions.get(sid);
  if (!session) {
    res.status(401).json({
      error: 'Sessão ADM expirada. Faça login novamente.',
      code: 'ADMIN_SESSION_EXPIRED',
    });
    return;
  }
  const now = Date.now();
  if (now - session.lastActivityAt > ADMIN_SESSION_IDLE_TIMEOUT_MS) {
    adminSessions.delete(sid);
    res.status(401).json({
      error: 'Sessão ADM expirada após 30 minutos sem atividade. Faça login novamente.',
      code: 'ADMIN_SESSION_EXPIRED',
    });
    return;
  }
  session.lastActivityAt = now;
  req.adminSession = session;
  next();
}

function verifySensitiveAdminPassword(
  req: AuthedRequest,
  res: Response,
  rawPassword: unknown,
): boolean {
  const lockout = checkAdminLockout(req);
  if (lockout.locked) {
    res.status(429).json({
      error: 'Muitas tentativas, tente depois',
      lockedUntil: lockout.lockedUntil,
      lockedOut: true,
    });
    return false;
  }
  const password = typeof rawPassword === 'string' ? rawPassword : '';
  if (!password) {
    res.status(400).json({ error: 'Confirme sua senha ADM para continuar.' });
    return false;
  }
  if (!verifyAdminPassword(password)) {
    const fail = recordAdminPasswordFailure(req);
    if (fail.locked) {
      if (req.adminSession) {
        adminSessions.delete(req.adminSession.id);
      }
      res.status(429).json({
        error: 'Muitas tentativas, tente depois',
        lockedUntil: fail.lockedUntil,
        lockedOut: true,
      });
      return false;
    }
    res.status(401).json({
      error: `Senha ADM incorreta. (${fail.remainingAttempts} tentativa(s) restante(s))`,
      remainingAttempts: fail.remainingAttempts,
    });
    return false;
  }
  resetAdminLockout(req);
  return true;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Global maintenance/lockdown middleware: blocks player auth, signup, deposits, withdrawals,
  // match entry, rooms, chat, and invites while preserving /api/admin/* for the /adm dashboard.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (!SITE_MAINTENANCE_MODE) return next();
    const p = req.path || '';
    if (
      p === '/admin' ||
      p.startsWith('/admin/') ||
      p === '/supabase/public-config' ||
      p === '/region'
    ) {
      return next();
    }
    return res.status(503).json({
      ok: false,
      maintenance: true,
      error: SITE_MAINTENANCE_MESSAGE,
    });
  });

  // Region & Currency Detection (BR -> R$, Outside BR -> $ USD)
  app.get('/api/region', (req: Request, res: Response) => {
    const info = detectCountryFromRequest(req, {
      timezone: req.query.tz,
      language: req.query.lang,
    });
    res.json({
      countryCode: info.countryCode,
      currency: info.currency,
      exchangeRateBrlPerUsd: currentBrlPerUsdRate,
      source: info.source,
    });
  });

  // Auth routes (backed by Supabase Auth + profiles table by Auth user ID)
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    const body = req.body as {
      name?: unknown;
      email?: unknown;
      password?: unknown;
      countryCode?: unknown;
      timezone?: unknown;
      language?: unknown;
      inviteCode?: unknown;
    };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const rawInvite = typeof body.inviteCode === 'string' ? body.inviteCode.trim().toUpperCase() : '';

    if (name.length < 2 || name.length > 40) {
      res.status(400).json({ error: 'Informe um nome entre 2 e 40 caracteres.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Informe um e-mail válido.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' });
      return;
    }
    if (email === ADMIN_EMAIL || REMOVED_LEGACY_ADMIN_EMAILS.has(email)) {
      res.status(403).json({ error: 'Este e-mail não pode ser cadastrado.' });
      return;
    }

    const region = detectCountryFromRequest(req, {
      countryCode: body.countryCode,
      timezone: body.timezone,
      language: body.language,
    });

    const inviter =
      rawInvite.length >= 4
        ? store.users.find(
            (u) =>
              u.role === 'player' &&
              u.email.toLowerCase() !== ADMIN_EMAIL &&
              u.referralCode.toUpperCase() === rawInvite,
          )
        : undefined;

    // 1. Cria o usuário no Supabase Auth E cria a linha em `profiles` com mesmo id, email e saldo 0
    const sbReg = await supabaseAuthRegister({ name, email, password });
    if (!sbReg.ok) {
      res.status(sbReg.alreadyExists ? 409 : 400).json({ error: sbReg.error });
      return;
    }

    const newUser = hydrateUserFromSupabaseProfile(sbReg.profile, {
      countryCode: region.countryCode,
      currency: region.currency,
      inviter,
    });
    supabaseTokenUserCache.set(sbReg.session.access_token, {
      userId: newUser.id,
      cachedAt: Date.now(),
    });

    res.status(201).json({
      token: sbReg.session.access_token,
      session: sbReg.session,
      user: toPublicUser(newUser),
      exchangeRateBrlPerUsd: currentBrlPerUsdRate,
    });
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const body = req.body as { email?: unknown; password?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Preencha e-mail e senha.' });
      return;
    }

    // Bloqueia login de conta ADM (ou antigo admin@reisdama.com) na área pública dos jogadores
    if (email === ADMIN_EMAIL || REMOVED_LEGACY_ADMIN_EMAILS.has(email)) {
      res.status(401).json({ error: 'E-mail ou senha inválidos.' });
      return;
    }

    // 2. Autentica no Supabase Auth e busca perfil em `profiles` pelo id (cria linha se faltar)
    const sbLogin = await supabaseAuthLogin({ email, password });
    if (!sbLogin.ok) {
      res.status(401).json({ error: sbLogin.error || 'E-mail ou senha inválidos.' });
      return;
    }

    const user = hydrateUserFromSupabaseProfile(sbLogin.profile);

    const activeBan = getActiveBan(user);
    if (activeBan) {
      res.status(403).json({
        error: BAN_MESSAGE,
        banned: true,
        ban: activeBan,
      });
      return;
    }

    supabaseTokenUserCache.set(sbLogin.session.access_token, {
      userId: user.id,
      cachedAt: Date.now(),
    });

    res.json({
      token: sbLogin.session.access_token,
      session: sbLogin.session,
      user: toPublicUser(user),
      exchangeRateBrlPerUsd: currentBrlPerUsdRate,
    });
  });

  app.post('/api/auth/refresh', async (req: Request, res: Response) => {
    const body = (req.body || {}) as { refresh_token?: unknown };
    const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token.trim() : '';
    if (!refreshToken) {
      res.status(400).json({ error: 'refresh_token ausente.' });
      return;
    }

    const refreshed = await supabaseAuthRefreshSession(refreshToken);
    if (!refreshed.ok) {
      res.status(401).json({ error: refreshed.error || 'Sessão expirada.' });
      return;
    }

    const emailLower = refreshed.profile.email.trim().toLowerCase();
    if (emailLower === ADMIN_EMAIL || REMOVED_LEGACY_ADMIN_EMAILS.has(emailLower)) {
      res.status(401).json({ error: 'Sessão inválida.' });
      return;
    }

    const user = hydrateUserFromSupabaseProfile(refreshed.profile);
    const activeBan = getActiveBan(user);
    if (activeBan) {
      res.status(403).json({
        error: BAN_MESSAGE,
        banned: true,
        ban: activeBan,
      });
      return;
    }

    supabaseTokenUserCache.set(refreshed.session.access_token, {
      userId: user.id,
      cachedAt: Date.now(),
    });

    res.json({
      token: refreshed.session.access_token,
      session: refreshed.session,
      user: toPublicUser(user),
      exchangeRateBrlPerUsd: currentBrlPerUsdRate,
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ user: toPublicUser(req.user!), exchangeRateBrlPerUsd: currentBrlPerUsdRate });
  });

  app.post('/api/rules/accept', requireAuth, (req: AuthedRequest, res: Response) => {
    req.user!.rulesAcceptedAt = new Date().toISOString();
    persistStore(store);
    res.json({ user: toPublicUser(req.user!), acceptedAt: req.user!.rulesAcceptedAt });
  });

  app.patch('/api/auth/region', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as { countryCode?: unknown };
    const code = typeof body.countryCode === 'string' ? body.countryCode.trim().toUpperCase() : '';
    if (!code || (code !== 'BR' && code !== 'INTL' && !/^[A-Z]{2}$/.test(code))) {
      res.status(400).json({ error: 'Código de país inválido.' });
      return;
    }
    req.user!.countryCode = code;
    req.user!.currency = code === 'BR' ? 'BRL' : 'USD';
    persistStore(store);
    res.json({ user: toPublicUser(req.user!), exchangeRateBrlPerUsd: currentBrlPerUsdRate });
  });

  app.patch('/api/auth/language', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as { language?: unknown };
    const raw = typeof body.language === 'string' ? body.language.trim().toLowerCase() : '';
    if (!SUPPORTED_LANG_CODES.has(raw as LangCode)) {
      res.status(400).json({ error: 'Idioma inválido.' });
      return;
    }
    const lang = raw as LangCode;
    req.user!.preferredLanguage = lang;
    persistStore(store);
    res.json({ user: toPublicUser(req.user!), language: lang });
  });

  app.get('/api/push/vapid-public-key', (_req: Request, res: Response) => {
    res.json({ publicKey: store.vapidKeys?.publicKey || '' });
  });

  app.post('/api/push/subscribe', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as {
      subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    };
    const sub = body.subscription;
    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
    const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';
    if (!endpoint || !p256dh || !auth) {
      res.status(400).json({ error: 'Assinatura push inválida.' });
      return;
    }
    store.pushSubscriptions = store.pushSubscriptions.filter((s) => s.endpoint !== endpoint);
    store.pushSubscriptions.push({
      userId: req.user!.id,
      endpoint,
      keys: { p256dh, auth },
      updatedAt: new Date().toISOString(),
    });
    persistStore(store);
    res.status(201).json({ subscribed: true });
  });

  // Configuração pública do Supabase (URL + Anon Key pública — NUNCA expõe service_role)
  app.get('/api/supabase/public-config', (_req: Request, res: Response) => {
    res.json({
      url: getSupabaseUrl(),
      anonKey: getPublicSupabaseAnonKey(),
    });
  });

  // Wallet (BRL for BR, auto-converted USD for outside BR) — Pix (Edge Function criar-pix) & PayPal
  app.post('/api/wallet/deposit/create', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
    if (req.user!.role === 'admin' || req.user!.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(403).json({ error: 'Conta ADM não possui saldo de jogador. Acesse o Painel ADM.' });
      return;
    }
    const body = req.body as {
      amountCents?: unknown;
      paymentMethod?: unknown;
      currency?: unknown;
      currency_code?: unknown;
      pedido?: unknown;
    };
    const inputCents = Number(body.amountCents);
    const pedidoId =
      typeof body.pedido === 'number' && Number.isFinite(body.pedido) && body.pedido > 0
        ? Math.floor(body.pedido)
        : Date.now();
    const paymentMethod: PaymentMethod = body.paymentMethod === 'paypal' ? 'paypal' : 'pix';
    const reqCurrency: CurrencyCode =
      paymentMethod === 'paypal'
        ? normalizeServerCurrencyCode(body.currency_code ?? body.currency, 'USD')
        : 'BRL';
    const currencyRate = getBrlPerCurrencyRateServer(reqCurrency);

    const minDisplayCents =
      paymentMethod === 'paypal'
        ? reqCurrency === 'BRL'
          ? DEPOSIT_MIN_CENTS
          : reqCurrency === 'USD'
            ? 500
            : Math.max(100, Math.round(500 * (SERVER_DEFAULT_USD_RATES[reqCurrency] ?? 1)))
        : DEPOSIT_MIN_CENTS;
    // Allow 8% live-FX drift tolerance on non-BRL/non-USD currencies converted client-side via exchangerate-api
    const minValidationCents =
      paymentMethod === 'paypal' && reqCurrency !== 'BRL' && reqCurrency !== 'USD'
        ? Math.max(100, Math.floor(minDisplayCents * 0.92))
        : minDisplayCents;
    const maxDisplayCents =
      paymentMethod === 'paypal'
        ? reqCurrency === 'BRL'
          ? DEPOSIT_MAX_CENTS
          : Math.round(100_000 * (SERVER_DEFAULT_USD_RATES[reqCurrency] ?? 1))
        : DEPOSIT_MAX_CENTS;

    if (!Number.isInteger(inputCents) || inputCents < minValidationCents || inputCents > maxDisplayCents) {
      res.status(400).json({
        error:
          paymentMethod === 'paypal'
            ? inputCents < minValidationCents
              ? `Valor mínimo ${formatNativeCurrencyServer(minDisplayCents, reqCurrency)}`
              : `Valor máximo para PayPal é ${formatNativeCurrencyServer(maxDisplayCents, reqCurrency)}.`
            : inputCents < minDisplayCents
              ? 'Valor mínimo R$ 2,00.'
              : 'Valor de recarga inválido. O mínimo é R$ 2,00 e o máximo é R$ 5.000,00.',
      });
      return;
    }

    const brlCents =
      reqCurrency === 'BRL'
        ? inputCents
        : Math.max(DEPOSIT_MIN_CENTS, Math.min(DEPOSIT_MAX_CENTS, Math.round(inputCents * currencyRate)));

    const prefix = paymentMethod === 'paypal' ? 'PP' : 'PIX';
    const txId = `${prefix}${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();
    const displayLabel =
      paymentMethod === 'paypal'
        ? formatNativeCurrencyServer(inputCents, reqCurrency)
        : formatBrlServer(brlCents);

    if (paymentMethod === 'paypal') {
      const rawPublicOrigin = (process.env.PUBLIC_APP_URL || process.env.APP_URL || '')
        .trim()
        .replace(/\/+$/, '');
      const reqHostPp = (req.get('x-forwarded-host') || req.get('host') || '').trim();
      const reqProtoPp = (req.get('x-forwarded-proto') || req.protocol || 'https')
        .split(',')[0]
        .trim();
      const inferredOriginPp =
        rawPublicOrigin ||
        (reqHostPp && !/^(localhost|127\.0\.0\.1)(:|$)/i.test(reqHostPp)
          ? `${reqProtoPp}://${reqHostPp}`
          : undefined);

      const ppConfig = getPayPalConfigStatus();
      let paypalOrderCode = `PAYPAL-REIS-${txId}`;
      let checkoutUrl = `${ppConfig.checkoutBase}/checkoutnow?token=${encodeURIComponent(paypalOrderCode)}`;

      if (ppConfig.configured) {
        const createdOrder = await createPayPalCheckoutOrder({
          amountCents: inputCents,
          currency: reqCurrency,
          referenceId: txId,
          description: `Recarga Reis da Dama (${displayLabel})`,
          returnUrl: inferredOriginPp ? `${inferredOriginPp}/?paypal_return=1&tx=${encodeURIComponent(txId)}` : undefined,
          cancelUrl: inferredOriginPp ? `${inferredOriginPp}/?paypal_cancel=1&tx=${encodeURIComponent(txId)}` : undefined,
        });
        if (!createdOrder.ok || !createdOrder.orderId || !createdOrder.approveUrl) {
          const ppErr = createdOrder.error || 'Não foi possível criar a cobrança no PayPal. Tente novamente.';
          res.status(502).json({
            error: ppErr,
            message: ppErr,
            cause: null,
            provider: 'paypal',
          });
          return;
        }
        paypalOrderCode = createdOrder.orderId;
        checkoutUrl = createdOrder.approveUrl;
      }

      const qrDataUrl = await QRCode.toDataURL(checkoutUrl, {
        margin: 2,
        width: 260,
        color: { dark: '#050505', light: '#FFFFFF' },
      });
      const transaction: WalletTransaction = {
        id: txId,
        userId: req.user!.id,
        userName: req.user!.name,
        type: 'deposit',
        amountCents: brlCents,
        displayCurrency: reqCurrency,
        displayAmountCents: inputCents,
        status: 'pending',
        paymentMethod: 'paypal',
        description: `Recarga via PayPal (${displayLabel})`,
        mpPaymentId: paypalOrderCode,
        paypalOrderCode,
        checkoutUrl,
        createdAt: nowIso,
      };
      recordTransaction(transaction);
      persistStore(store);

      // Grava pedido pendente no Supabase (`pagamentos` e `pedidos`) para ativar Supabase Realtime no Checkout
      const [ppPagamentoSync, ppPedidoSync] = await Promise.all([
        syncPagamentoToSupabase({
          transactionId: txId,
          mpPaymentId: paypalOrderCode,
          userId: req.user!.id,
          userName: req.user!.name,
          userEmail: req.user!.email,
          amountCents: brlCents,
          status: 'pending',
          paymentMethod: 'paypal',
          createdAt: nowIso,
        }),
        syncPedidoToSupabase({
          transactionId: txId,
          mpPaymentId: paypalOrderCode,
          userId: req.user!.id,
          userName: req.user!.name,
          userEmail: req.user!.email,
          amountCents: brlCents,
          status: 'pending',
          paymentMethod: 'paypal',
          createdAt: nowIso,
        }),
      ]);

      if (!ppPagamentoSync.ok) {
        const sbCauses = [
          { table: ppPagamentoSync.table, error: ppPagamentoSync.error || 'Falha desconhecida ao gravar em pagamentos.' },
          ...(!ppPedidoSync.ok
            ? [{ table: ppPedidoSync.table, error: ppPedidoSync.error || 'Falha desconhecida ao gravar em pedidos.' }]
            : []),
        ];
        const sbMessage = ppPagamentoSync.error || 'Falha ao gravar pagamento no Supabase.';
        const sbErrorText = `Erro Supabase (pagamentos): ${sbMessage}`;
        res.status(502).json({
          error: sbErrorText,
          message: sbMessage,
          cause: sbCauses,
          provider: 'supabase',
        });
        return;
      }

      res.status(201).json({
        id: paypalOrderCode,
        paymentId: paypalOrderCode,
        transaction,
        qrDataUrl,
        checkoutUrl,
        paypalConfigured: ppConfig.configured,
        paypalMode: ppConfig.mode,
      });
      return;
    }

    const valorSelecionado = Number((brlCents / 100).toFixed(2));
    if (!Number.isFinite(valorSelecionado) || valorSelecionado < 2) {
      res.status(400).json({
        error: 'Valor mínimo para depósito via Pix é R$ 2,00.',
        message: 'valor deve ser no mínimo R$ 2,00 com até 2 casas decimais.',
        cause: [{ code: 'MIN_PIX_AMOUNT', description: `brlCents=${brlCents}` }],
      });
      return;
    }

    const CRIAR_PIX_URL = 'https://iprwsdaoioolygztjdzb.supabase.co/functions/v1/criar-pix';
    const response = await fetch(CRIAR_PIX_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: req.user?.email,
        valor: Number(valorSelecionado),
        fichas: Number(valorSelecionado),
      }),
      signal: AbortSignal.timeout(20000),
    });

    const rawText = await response.text();
    let parsedPix: Record<string, unknown> | null = null;
    try {
      parsedPix = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
    } catch {
      parsedPix = null;
    }

    if (!response.ok || !parsedPix) {
      console.error('[criar-pix] Erro na resposta:', response.status, response.url, rawText);
      const exactText = rawText.trim() || `HTTP ${response.status} (${response.url || CRIAR_PIX_URL})`;
      res.status(502).json({
        error: exactText,
        message: exactText,
        rawResponse: rawText,
        statusCode: response.status,
        url: response.url || CRIAR_PIX_URL,
      });
      return;
    }

    const poi = parsedPix.point_of_interaction as
      | { transaction_data?: { qr_code_base64?: unknown; qr_code?: unknown } }
      | undefined;
    const rawQrBase64 =
      (typeof parsedPix.qr_code_base64 === 'string' && parsedPix.qr_code_base64.trim()) ||
      (typeof poi?.transaction_data?.qr_code_base64 === 'string' &&
        poi.transaction_data.qr_code_base64.trim()) ||
      '';
    const pixCode =
      (typeof parsedPix.qr_code === 'string' && parsedPix.qr_code.trim()) ||
      (typeof parsedPix.copia_e_cola === 'string' && parsedPix.copia_e_cola.trim()) ||
      (typeof poi?.transaction_data?.qr_code === 'string' &&
        poi.transaction_data.qr_code.trim()) ||
      '';

    if (!rawQrBase64 && !pixCode) {
      console.error('[criar-pix] Resposta sem QR Code:', response.status, response.url, rawText);
      const exactText = rawText.trim() || 'Resposta sem qr_code_base64 nem qr_code.';
      res.status(502).json({
        error: exactText,
        message: exactText,
        rawResponse: rawText,
      });
      return;
    }

    const qrDataUrl = rawQrBase64
      ? rawQrBase64.startsWith('data:image/')
        ? rawQrBase64
        : `data:image/png;base64,${rawQrBase64}`
      : await QRCode.toDataURL(pixCode, {
          margin: 2,
          width: 240,
          color: { dark: '#050505', light: '#FFFFFF' },
        });
    const rawPayId = parsedPix.id ?? parsedPix.payment_id ?? parsedPix.paymentId ?? parsedPix.txid;
    const mpPaymentId =
      typeof rawPayId === 'string' || typeof rawPayId === 'number'
        ? String(rawPayId).trim()
        : undefined;
    const realPaymentId = mpPaymentId || String(pedidoId);

    const transaction: WalletTransaction = {
      id: realPaymentId,
      userId: req.user!.id,
      userName: req.user!.name,
      type: 'deposit',
      amountCents: brlCents,
      displayCurrency: reqCurrency,
      displayAmountCents: inputCents,
      status: 'pending',
      paymentMethod: 'pix',
      description: `Recarga via Pix (${displayLabel})`,
      pixCode,
      mpPaymentId,
      pixProvider: 'mercadopago',
      createdAt: nowIso,
    };

    recordTransaction(transaction);
    persistStore(store);

    res.status(201).json({
      id: realPaymentId,
      paymentId: mpPaymentId || realPaymentId,
      transaction,
      qrDataUrl,
      qr_code: pixCode,
      qr_code_base64: rawQrBase64 || qrDataUrl,
      copia_e_cola: pixCode,
      pixProvider: 'supabase_edge_criar_pix',
    });
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : String(err);
      const errCause =
        err instanceof Error && 'cause' in err && (err as { cause?: unknown }).cause
          ? String((err as { cause?: unknown }).cause)
          : null;
      res.status(500).json({
        error: `Erro interno ao gerar pagamento: ${errMessage}${errCause ? ` | cause: ${errCause}` : ''}`,
        message: errMessage,
        cause: errCause ? [{ code: 'INTERNAL_ERROR', description: errCause }] : null,
      });
    }
  });

  function isRemoteApprovedStatus(raw: string | null | undefined): boolean {
    const s = String(raw || '').trim().toLowerCase();
    return s === 'approved' || s === 'paid' || s === 'pago' || s === 'aprovado' || s === 'completed';
  }

  function isRemoteRejectedStatus(raw: string | null | undefined): boolean {
    const s = String(raw || '').trim().toLowerCase();
    return (
      s === 'rejected' ||
      s === 'cancelled' ||
      s === 'canceled' ||
      s === 'expired' ||
      s === 'reprovado' ||
      s === 'negado' ||
      s === 'recusado'
    );
  }

  async function checkAppsScriptPaymentStatus(
    paymentId: string,
  ): Promise<{ status: string | null; isHtmlMissingDoGet?: boolean }> {
    if (!APPS_SCRIPT_PIX_URL || !paymentId) return { status: null };
    try {
      const parsedGasUrl = new URL(APPS_SCRIPT_PIX_URL);
      const allowedGasHost =
        parsedGasUrl.protocol === 'https:' &&
        (parsedGasUrl.hostname === 'script.google.com' ||
          parsedGasUrl.hostname === 'script.googleusercontent.com');
      if (!allowedGasHost) return { status: null };
      parsedGasUrl.searchParams.set('id', paymentId);
      const gasRes = await fetch(parsedGasUrl.toString(), {
        method: 'GET',
        cache: 'no-store',
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });
      const rawText = await gasRes.text();
      try {
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        const rawStatus = parsed.status ?? parsed.payment_status ?? parsed.estado;
        if (typeof rawStatus === 'string' && rawStatus.trim()) {
          return { status: rawStatus.trim().toLowerCase() };
        }
        return { status: null };
      } catch {
        const missingDoGet = /Script function not found:\s*doGet/i.test(rawText);
        return { status: null, isHtmlMissingDoGet: missingDoGet || rawText.trim().startsWith('<') };
      }
    } catch {
      return { status: null };
    }
  }

  async function checkPixVerifyScriptStatus(paymentId: string): Promise<string | null> {
    if (!PIX_VERIFY_APPS_SCRIPT_URL || !paymentId) return null;
    try {
      const parsedUrl = new URL(PIX_VERIFY_APPS_SCRIPT_URL);
      const allowedHost =
        parsedUrl.protocol === 'https:' &&
        (parsedUrl.hostname === 'script.google.com' ||
          parsedUrl.hostname === 'script.googleusercontent.com');
      if (!allowedHost) return null;

      parsedUrl.searchParams.set('acao', 'verificar');
      parsedUrl.searchParams.set('action', 'verificar');
      parsedUrl.searchParams.set('payment_id', paymentId);

      const verifyRes = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          acao: 'verificar',
          action: 'verificar',
          payment_id: paymentId,
          id: paymentId,
        }),
        cache: 'no-store',
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });
      const rawText = (await verifyRes.text()).trim();
      if (!rawText || rawText.startsWith('<')) return null;

      try {
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        const rawStatus =
          parsed.status ?? parsed.payment_status ?? parsed.estado ?? parsed.result;
        if (typeof rawStatus === 'string' && rawStatus.trim()) {
          const normalized = rawStatus.trim().toLowerCase();
          if (normalized !== 'erro' && normalized !== 'error') {
            return normalized;
          }
        }
        return null;
      } catch {
        const plain = rawText.replace(/^["']|["']$/g, '').trim().toLowerCase();
        if (
          plain === 'approved' ||
          plain === 'pending' ||
          plain === 'in_process' ||
          plain === 'rejected' ||
          plain === 'cancelled' ||
          plain === 'canceled' ||
          plain === 'expired' ||
          plain === 'paid' ||
          plain === 'pago'
        ) {
          return plain;
        }
        return null;
      }
    } catch {
      return null;
    }
  }

  async function verifyRemotePixStatus(paymentId: string): Promise<string | null> {
    if (!paymentId) return null;
    const mpAccessToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();

    // 1. Primary verification via configured Apps Script ("verificar" + payment_id)
    if (PIX_VERIFY_APPS_SCRIPT_URL) {
      const verifyStatus = await checkPixVerifyScriptStatus(paymentId);
      if (verifyStatus) {
        return verifyStatus;
      }
    }

    // 2. Fallback: Mercado Pago API directly when token is configured
    if (mpAccessToken) {
      try {
        const checkRes = await fetch(
          `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`,
          {
            headers: { Authorization: `Bearer ${mpAccessToken}` },
            signal: AbortSignal.timeout(8000),
          },
        );
        if (checkRes.ok) {
          const mpPayment = (await checkRes.json()) as { status?: string };
          if (typeof mpPayment.status === 'string' && mpPayment.status.trim()) {
            return mpPayment.status.trim().toLowerCase();
          }
        }
      } catch {
        // fallback to legacy Apps Script
      }
    }

    // 3. Fallback: legacy Apps Script doGet?id=...
    if (APPS_SCRIPT_PIX_URL) {
      const gasStatus = await checkAppsScriptPaymentStatus(paymentId);
      if (gasStatus.status) {
        return gasStatus.status;
      }
    }

    return null;
  }

  const inFlightPaymentCredits = new Set<string>();

  function hasCreditedPaymentId(paymentId: string): boolean {
    const clean = paymentId.trim();
    if (!clean) return false;
    if (!Array.isArray(store.creditedPaymentIds)) store.creditedPaymentIds = [];
    return store.creditedPaymentIds.includes(clean);
  }

  function rememberCreditedPaymentId(paymentId: string): void {
    const clean = paymentId.trim();
    if (!clean) return;
    if (!Array.isArray(store.creditedPaymentIds)) store.creditedPaymentIds = [];
    if (!store.creditedPaymentIds.includes(clean)) {
      store.creditedPaymentIds.push(clean);
      if (store.creditedPaymentIds.length > 5000) {
        store.creditedPaymentIds = store.creditedPaymentIds.slice(-5000);
      }
    }
  }

  async function creditApprovedPixPayment(input: {
    paymentId: string;
    tx?: WalletTransaction | null;
    user?: UserRecord | null;
    userId?: string;
    email?: string;
    amountCents: number;
    createdAt?: string;
    fromSupabaseWebhook?: boolean;
  }): Promise<{ credited: boolean; alreadyApproved: boolean; newBalanceCents?: number }> {
    const nowIso = new Date().toISOString();
    const effectivePaymentId = (input.tx?.mpPaymentId || input.paymentId || input.tx?.id || '').trim();
    if (!effectivePaymentId || !Number.isFinite(input.amountCents) || input.amountCents <= 0) {
      return { credited: false, alreadyApproved: false };
    }

    // Strict 1x idempotency guard (prevents concurrent or repeated webhook double-credits)
    if (inFlightPaymentCredits.has(effectivePaymentId) || hasCreditedPaymentId(effectivePaymentId)) {
      return { credited: false, alreadyApproved: true };
    }
    inFlightPaymentCredits.add(effectivePaymentId);

    try {
      let targetUser =
        input.user ||
        (input.userId ? store.users.find((u) => u.id === input.userId) : undefined) ||
        (input.email
          ? store.users.find((u) => u.email.toLowerCase() === input.email!.trim().toLowerCase())
          : undefined) ||
        null;

      if (!targetUser && (input.userId || input.email)) {
        const sbProfile = await fetchSupabaseProfileByIdOrEmail(input.userId || '', input.email);
        if (sbProfile) {
          targetUser = hydrateUserFromSupabaseProfile(sbProfile);
        }
      }

      // Atomically update `pagamentos` + `pedidos` to 'approved' and increment ONLY `profiles.saldo_fichas` in Supabase
      const sbResult = await approveSupabasePaymentAndCreditFichas({
        paymentId: effectivePaymentId,
        userId: targetUser?.id || input.userId,
        email: targetUser?.email || input.email,
        amountCents: input.amountCents,
        createdAt: input.tx?.createdAt || input.createdAt,
        allowAlreadyApprovedRow: Boolean(input.fromSupabaseWebhook),
      });

      if (sbResult.alreadyApproved) {
        rememberCreditedPaymentId(effectivePaymentId);
        if (input.tx && input.tx.status === 'pending') {
          input.tx.status = 'paid';
          input.tx.processedAt = nowIso;
        }
        if (targetUser) {
          const liveCents = await getSupabaseSaldoFichasCents(targetUser.id, targetUser.email);
          if (liveCents !== null) {
            targetUser.balanceCents = liveCents;
          }
        }
        persistStore(store);
        return {
          credited: false,
          alreadyApproved: true,
          newBalanceCents: targetUser?.balanceCents,
        };
      }

      const freshDbCents =
        typeof sbResult.newBalanceCents === 'number'
          ? sbResult.newBalanceCents
          : targetUser
            ? await getSupabaseSaldoFichasCents(targetUser.id, targetUser.email)
            : null;
      const resolvedBalanceCents =
        typeof freshDbCents === 'number'
          ? freshDbCents
          : targetUser
            ? targetUser.balanceCents
            : undefined;

      if (input.tx && input.tx.status === 'pending') {
        input.tx.status = 'paid';
        input.tx.processedAt = nowIso;
      } else if (!input.tx && targetUser) {
        recordTransaction({
          id: `DEP${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          userId: targetUser.id,
          userName: targetUser.name,
          type: 'deposit',
          paymentMethod: 'pix',
          mpPaymentId: effectivePaymentId,
          amountCents: input.amountCents,
          status: 'paid',
          description: input.fromSupabaseWebhook
            ? `Recarga Pix confirmada via Webhook Supabase (${formatBrlServer(input.amountCents)})`
            : `Recarga Pix aprovada (${formatBrlServer(input.amountCents)})`,
          createdAt: input.createdAt || nowIso,
          processedAt: nowIso,
        });
      }

      rememberCreditedPaymentId(effectivePaymentId);

      if (targetUser && typeof resolvedBalanceCents === 'number') {
        targetUser.balanceCents = resolvedBalanceCents;
        persistStore(store);

        sendToUserSockets(targetUser.id, {
          type: 'wallet:credited',
          isDepositApproved: true,
          transactionId: input.tx?.id || effectivePaymentId,
          amountCents: input.amountCents,
          balanceCents: targetUser.balanceCents,
          withdrawBalanceCents: targetUser.withdrawBalanceCents || 0,
        });
      } else {
        persistStore(store);
      }

      return {
        credited: Boolean(sbResult.credited || targetUser),
        alreadyApproved: false,
        newBalanceCents: resolvedBalanceCents,
      };
    } finally {
      inFlightPaymentCredits.delete(effectivePaymentId);
    }
  }

  function extractWebhookPaymentId(req: Request): string {
    const body = (req.body || {}) as {
      id?: unknown;
      payment_id?: unknown;
      paymentId?: unknown;
      topic?: unknown;
      type?: unknown;
      resource?: unknown;
      data?: { id?: unknown };
    };
    const candidates: unknown[] = [
      body.data?.id,
      req.query['data.id'],
      req.query.id,
      body.payment_id,
      body.paymentId,
      body.id,
    ];
    for (const raw of candidates) {
      if (typeof raw === 'number' || typeof raw === 'string') {
        const s = String(raw).trim();
        if (/^[A-Za-z0-9_-]{3,64}$/.test(s)) return s;
      }
    }
    if (typeof body.resource === 'string') {
      const m = body.resource.match(/\/payments\/([A-Za-z0-9_-]{3,64})/);
      if (m?.[1]) return m[1];
      const trimmed = body.resource.trim();
      if (/^[A-Za-z0-9_-]{3,64}$/.test(trimmed)) return trimmed;
    }
    return '';
  }

  // Webhook automático do Mercado Pago: busca tanto no store local quanto no Supabase (pagamentos/pedidos),
  // verifica status real, atualiza para PAGO/APROVADO e credita saldo_fichas na hora.
  const handleMercadoPagoWebhookGet = (_req: Request, res: Response) => {
    res.json({ ok: true });
  };

  const handleMercadoPagoWebhookPost = async (req: Request, res: Response) => {
    const paymentId = extractWebhookPaymentId(req);
    if (!paymentId) {
      res.status(200).json({ received: true, ignored: true });
      return;
    }

    // 1. Try matching local in-memory transaction first
    const localTx =
      store.transactions.find(
        (t) => t.type === 'deposit' && (t.mpPaymentId === paymentId || t.id === paymentId),
      ) || null;

    // 2. Also look up in Supabase `pagamentos` / `pedidos` (handles container restarts & multi-instance Cloud Run)
    const sbPayment = await findSupabasePaymentByRef(paymentId);

    if (!localTx && !sbPayment) {
      res.status(200).json({ received: true, matched: false });
      return;
    }

    if (
      (localTx && localTx.status !== 'pending') ||
      (!localTx && sbPayment && sbPayment.statusCategory === 'approved')
    ) {
      res.status(200).json({ received: true, alreadyProcessed: true });
      return;
    }

    const remoteLookupId = localTx?.mpPaymentId || sbPayment?.paymentId || paymentId;
    const verifiedStatus = await verifyRemotePixStatus(remoteLookupId);

    if (isRemoteApprovedStatus(verifiedStatus)) {
      const targetUserId = localTx?.userId || sbPayment?.userId;
      const targetEmail =
        (targetUserId ? store.users.find((u) => u.id === targetUserId)?.email : undefined) ||
        sbPayment?.email;
      const amountCents = localTx?.amountCents || sbPayment?.amountCents || 0;
      const result = await creditApprovedPixPayment({
        paymentId: remoteLookupId,
        tx: localTx,
        userId: targetUserId,
        email: targetEmail,
        amountCents,
        createdAt: localTx?.createdAt || sbPayment?.createdAt,
      });
      res.status(200).json({
        received: true,
        credited: result.credited,
        alreadyProcessed: result.alreadyApproved,
        status: 'approved',
      });
      return;
    }

    if (isRemoteRejectedStatus(verifiedStatus)) {
      if (localTx && localTx.status === 'pending') {
        localTx.status = 'rejected';
        localTx.processedAt = new Date().toISOString();
        persistStore(store);
      }
      await markSupabasePaymentRejected(remoteLookupId);
      res.status(200).json({ received: true, credited: false, status: 'rejected' });
      return;
    }

    res.status(200).json({ received: true, credited: false, status: verifiedStatus || 'pending' });
  };

  for (const webhookPath of [
    '/api/webhooks/mercadopago',
    '/api/webhook/mercadopago',
    '/webhook/mercadopago',
    '/api/webhooks/pix',
  ]) {
    app.get(webhookPath, handleMercadoPagoWebhookGet);
    app.post(webhookPath, handleMercadoPagoWebhookPost);
  }

  // =========================================================================
  // WEBHOOK SUPABASE: recebe notificação de pagamento do Supabase
  // (Database Webhook em `pagamentos` / `pedidos` / `profiles` ou Edge Function),
  // verifica autenticidade + idempotência e credita o saldo automaticamente em tempo real.
  // =========================================================================
  function verifySupabaseWebhookSecret(req: Request): { configured: boolean; valid: boolean } {
    const configuredSecret = (process.env.SUPABASE_WEBHOOK_SECRET || '').trim();
    if (!configuredSecret) {
      return { configured: false, valid: false };
    }
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const headerSecret =
      (typeof req.headers['x-supabase-webhook-secret'] === 'string'
        ? req.headers['x-supabase-webhook-secret'].trim()
        : '') ||
      (typeof req.headers['x-webhook-secret'] === 'string'
        ? req.headers['x-webhook-secret'].trim()
        : '') ||
      bearer;
    if (!headerSecret) {
      return { configured: true, valid: false };
    }
    const expectedHash = crypto.createHash('sha256').update(configuredSecret).digest();
    const providedHash = crypto.createHash('sha256').update(headerSecret).digest();
    return { configured: true, valid: crypto.timingSafeEqual(expectedHash, providedHash) };
  }

  function extractSafeId(val: unknown): string {
    if (typeof val !== 'string' && typeof val !== 'number') return '';
    const s = String(val).trim();
    return /^[A-Za-z0-9_-]{3,64}$/.test(s) ? s : '';
  }

  function extractAmountCentsFromRecord(rec: Record<string, unknown>): number {
    const rawCents = rec.amountCents ?? rec.amount_cents ?? rec.valor_centavos;
    if (rawCents !== undefined && rawCents !== null) {
      const n = Number(rawCents);
      if (Number.isFinite(n) && n > 0 && n <= 10_000_000) return Math.round(n);
    }
    const rawReais = rec.valor ?? rec.amount ?? rec.value ?? rec.total ?? rec.valor_reais;
    if (rawReais !== undefined && rawReais !== null) {
      const n = Number(rawReais);
      if (Number.isFinite(n) && n > 0 && n <= 100_000) return Math.round(n * 100);
    }
    return 0;
  }

  const handleSupabaseWebhookGet = (_req: Request, res: Response) => {
    res.json({
      ok: true,
      webhook: 'supabase',
      secretConfigured: Boolean((process.env.SUPABASE_WEBHOOK_SECRET || '').trim()),
    });
  };

  const handleSupabaseWebhookPost = async (req: Request, res: Response) => {
    const secretCheck = verifySupabaseWebhookSecret(req);
    if (secretCheck.configured && !secretCheck.valid) {
      res.status(401).json({ ok: false, error: 'Assinatura/segredo do webhook Supabase inválido.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const tableName = typeof body.table === 'string' ? body.table.trim().toLowerCase() : '';
    const record =
      body.record && typeof body.record === 'object'
        ? (body.record as Record<string, unknown>)
        : body;
    const oldRecord =
      body.old_record && typeof body.old_record === 'object'
        ? (body.old_record as Record<string, unknown>)
        : null;

    // Caso 1: Supabase Database Webhook na tabela `profiles` — ressincroniza saldo real direto do Supabase e notifica jogador ao vivo
    if (tableName === 'profiles') {
      const recUserId = extractSafeId(record.id);
      const recEmail = typeof record.email === 'string' ? record.email.trim().toLowerCase() : '';
      if (!recUserId && !recEmail) {
        res.status(200).json({ received: true, ignored: true });
        return;
      }
      const freshProfile = await fetchSupabaseProfileByIdOrEmail(recUserId, recEmail);
      if (freshProfile) {
        const hydrated = hydrateUserFromSupabaseProfile(freshProfile);
        sendToUserSockets(hydrated.id, {
          type: 'wallet:credited',
          transactionId: `SB_PROF_${Date.now()}`,
          amountCents: 0,
          balanceCents: hydrated.balanceCents,
          withdrawBalanceCents: hydrated.withdrawBalanceCents || 0,
        });
        res.status(200).json({
          received: true,
          syncedProfile: true,
          userId: hydrated.id,
          balanceCents: hydrated.balanceCents,
        });
        return;
      }
      res.status(200).json({ received: true, syncedProfile: false });
      return;
    }

    // Caso 2: Notificação de pagamento do Supabase (`pagamentos` / `pedidos` / Edge Function)
    const paymentId =
      extractSafeId(record.payment_id) ||
      extractSafeId(record.paymentId) ||
      extractSafeId(record.mp_payment_id) ||
      extractSafeId(record.mpPaymentId) ||
      extractSafeId(record.external_reference) ||
      extractSafeId(record.transaction_id) ||
      extractSafeId(record.id);

    if (!paymentId) {
      res.status(200).json({ received: true, ignored: true, reason: 'missing_payment_id' });
      return;
    }

    const rawStatus = String(record.status ?? '').trim().toLowerCase();
    const oldRawStatus = oldRecord ? String(oldRecord.status ?? '').trim().toLowerCase() : '';

    if (rawStatus && !isRemoteApprovedStatus(rawStatus)) {
      if (isRemoteRejectedStatus(rawStatus)) {
        const localPending = store.transactions.find(
          (t) => t.type === 'deposit' && (t.mpPaymentId === paymentId || t.id === paymentId),
        );
        if (localPending && localPending.status === 'pending') {
          localPending.status = 'rejected';
          localPending.processedAt = new Date().toISOString();
          persistStore(store);
        }
      }
      res.status(200).json({ received: true, ignored: true, status: rawStatus });
      return;
    }

    if (oldRecord && isRemoteApprovedStatus(oldRawStatus)) {
      res.status(200).json({ received: true, alreadyProcessed: true });
      return;
    }

    if (hasCreditedPaymentId(paymentId) || inFlightPaymentCredits.has(paymentId)) {
      res.status(200).json({ received: true, alreadyProcessed: true });
      return;
    }

    // Re-verifica o registro real no Supabase (`pagamentos`/`pedidos`) e no store local (nunca confia cegamente no payload HTTP)
    const localTx =
      store.transactions.find(
        (t) => t.type === 'deposit' && (t.mpPaymentId === paymentId || t.id === paymentId),
      ) || null;
    const sbPayment = await findSupabasePaymentByRef(paymentId);

    if (localTx && localTx.status === 'paid') {
      rememberCreditedPaymentId(paymentId);
      persistStore(store);
      res.status(200).json({ received: true, alreadyProcessed: true });
      return;
    }

    // Validação de segurança:
    // - Se SUPABASE_WEBHOOK_SECRET estiver configurado e verificado: aceita aprovação confirmada pelo registro autoritativo do Supabase (ou transação local).
    // - Se SUPABASE_WEBHOOK_SECRET ainda não estiver configurado: exige confirmação real no Mercado Pago/Apps Script para impedir requisições forjadas.
    let paymentAuthorized = false;
    if (secretCheck.configured && secretCheck.valid) {
      const sbApproved = sbPayment ? sbPayment.statusCategory === 'approved' : false;
      if (sbApproved || isRemoteApprovedStatus(rawStatus)) {
        paymentAuthorized = true;
      }
    } else {
      const remoteLookupId = localTx?.mpPaymentId || sbPayment?.paymentId || paymentId;
      const remoteStatus = await verifyRemotePixStatus(remoteLookupId);
      if (isRemoteApprovedStatus(remoteStatus) && (localTx || sbPayment)) {
        paymentAuthorized = true;
      }
    }

    if (!paymentAuthorized) {
      res.status(200).json({
        received: true,
        credited: false,
        verified: false,
        reason: secretCheck.configured
          ? 'payment_not_approved'
          : 'requires_remote_verification_or_webhook_secret',
      });
      return;
    }

    const recordUserId = extractSafeId(record.user_id ?? record.userId);
    const recordEmail =
      typeof record.email === 'string' && record.email.trim()
        ? record.email.trim().toLowerCase()
        : '';
    const recordAmountCents = extractAmountCentsFromRecord(record);

    // Prioriza sempre os valores autoritativos do banco (Supabase/store local) sobre campos do corpo HTTP
    const targetUserId = sbPayment?.userId || localTx?.userId || recordUserId || undefined;
    const targetEmail =
      sbPayment?.email ||
      (targetUserId ? store.users.find((u) => u.id === targetUserId)?.email : undefined) ||
      recordEmail ||
      undefined;
    const amountCents =
      sbPayment?.amountCents ||
      localTx?.amountCents ||
      (secretCheck.configured && secretCheck.valid ? recordAmountCents : 0);

    if (amountCents <= 0) {
      res.status(200).json({ received: true, credited: false, reason: 'invalid_amount' });
      return;
    }

    const result = await creditApprovedPixPayment({
      paymentId: sbPayment?.paymentId || localTx?.mpPaymentId || paymentId,
      tx: localTx,
      userId: targetUserId,
      email: targetEmail,
      amountCents,
      createdAt: sbPayment?.createdAt || localTx?.createdAt,
      fromSupabaseWebhook: true,
    });

    res.status(200).json({
      received: true,
      source: 'supabase_webhook',
      credited: result.credited,
      alreadyProcessed: result.alreadyApproved,
      newBalanceCents: result.newBalanceCents,
      status: 'approved',
    });
  };

  for (const sbWebhookPath of [
    '/api/webhooks/supabase',
    '/api/webhook/supabase',
    '/webhook/supabase',
  ]) {
    app.get(sbWebhookPath, handleSupabaseWebhookGet);
    app.post(sbWebhookPath, handleSupabaseWebhookPost);
  }

  // =========================================================================
  // CARTEIRA ADM (ENTRADA DE PAGAMENTOS + PAYPAL WEBHOOK)
  // =========================================================================
  // ensureCarteiraAdmState e recordCarteiraAdmEntrada estão declaradas no escopo do módulo
  // para serem usadas tanto pelos webhooks PayPal quanto pela taxa automática da Corrida 3D.

  async function verifyAndSettlePayPalOrder(orderId: string, localTx: WalletTransaction | null): Promise<{
    approved: boolean;
    status: string;
    credited?: boolean;
    alreadyApproved?: boolean;
  }> {
    const ppConfig = getPayPalConfigStatus();
    if (!ppConfig.configured) {
      return { approved: false, status: 'pending' };
    }
    const details = await getPayPalOrderDetails(orderId);
    if (!details.ok || !details.status) {
      return { approved: false, status: 'pending' };
    }
    let finalStatus = details.status;
    if (finalStatus === 'APPROVED') {
      const cap = await capturePayPalOrder(orderId);
      if (cap.ok && cap.status) {
        finalStatus = cap.status;
      }
    }
    if (finalStatus !== 'COMPLETED') {
      return { approved: false, status: finalStatus.toLowerCase() };
    }

    const txMatch =
      localTx ||
      store.transactions.find(
        (t) =>
          t.type === 'deposit' &&
          (t.paypalOrderCode === orderId ||
            t.mpPaymentId === orderId ||
            (details.customId && t.id === details.customId)),
      ) ||
      null;
    const sbRow = await findSupabasePaymentByRef(orderId);
    const targetUserId = txMatch?.userId || sbRow?.userId;
    const targetEmail =
      (targetUserId ? store.users.find((u) => u.id === targetUserId)?.email : undefined) ||
      sbRow?.email;
    const brlAmountCents =
      txMatch?.amountCents ||
      sbRow?.amountCents ||
      (details.currency === 'USD' && details.amountCents
        ? usdCentsToBrlCents(details.amountCents)
        : details.amountCents || 0);

    if (brlAmountCents <= 0) {
      return { approved: false, status: 'invalid_amount' };
    }

    const creditResult = await creditApprovedPixPayment({
      paymentId: orderId,
      tx: txMatch,
      userId: targetUserId,
      email: targetEmail,
      amountCents: brlAmountCents,
      createdAt: txMatch?.createdAt || sbRow?.createdAt,
    });

    if (creditResult.credited) {
      await recordCarteiraAdmEntrada({
        amountCents: brlAmountCents,
        referencia: orderId,
        descricao: `Pagamento PayPal aprovado (${targetEmail || txMatch?.userName || 'Cliente'})`,
      });
    }

    return {
      approved: true,
      status: 'approved',
      credited: creditResult.credited,
      alreadyApproved: creditResult.alreadyApproved,
    };
  }

  // Webhook PayPal (`CHECKOUT.ORDER.APPROVED` / `PAYMENT.CAPTURE.COMPLETED`)
  const handlePayPalWebhookGet = (_req: Request, res: Response) => {
    const ppConfig = getPayPalConfigStatus();
    res.json({
      ok: true,
      webhook: 'paypal',
      configured: ppConfig.configured,
      mode: ppConfig.mode,
      hasWebhookId: ppConfig.hasWebhookId,
    });
  };

  const handlePayPalWebhookPost = async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const sigCheck = await verifyPayPalWebhookSignature(req.headers, body);
    if (sigCheck.configured && !sigCheck.valid) {
      res.status(401).json({ ok: false, error: 'Assinatura do webhook PayPal inválida.' });
      return;
    }

    const eventType = String(body.event_type ?? '').trim().toUpperCase();
    const resource = (body.resource && typeof body.resource === 'object'
      ? body.resource
      : {}) as Record<string, unknown>;
    const suppData = (resource.supplementary_data && typeof resource.supplementary_data === 'object'
      ? resource.supplementary_data
      : {}) as Record<string, unknown>;
    const relatedIds = (suppData.related_ids && typeof suppData.related_ids === 'object'
      ? suppData.related_ids
      : {}) as Record<string, unknown>;

    const orderId =
      extractSafeId(relatedIds.order_id) ||
      extractSafeId(resource.id) ||
      extractSafeId(body.order_id);

    if (!orderId) {
      res.status(200).json({ received: true, ignored: true });
      return;
    }

    if (
      eventType &&
      eventType !== 'CHECKOUT.ORDER.APPROVED' &&
      eventType !== 'PAYMENT.CAPTURE.COMPLETED' &&
      eventType !== 'CHECKOUT.ORDER.COMPLETED'
    ) {
      res.status(200).json({ received: true, ignored: true, eventType });
      return;
    }

    // Sempre re-verifica o pedido diretamente na API oficial do PayPal antes de liberar saldo
    const settled = await verifyAndSettlePayPalOrder(orderId, null);
    res.status(200).json({
      received: true,
      source: 'paypal_webhook',
      orderId,
      approved: settled.approved,
      credited: Boolean(settled.credited),
      alreadyProcessed: Boolean(settled.alreadyApproved),
      status: settled.status,
    });
  };

  for (const ppWebhookPath of [
    '/api/webhooks/paypal',
    '/api/webhook/paypal',
    '/webhook/paypal',
  ]) {
    app.get(ppWebhookPath, handlePayPalWebhookGet);
    app.post(ppWebhookPath, handlePayPalWebhookPost);
  }

  // Reconciliação automática em segundo plano (local + Supabase pagamentos/pedidos)
  let reconcilingPendingPix = false;
  async function reconcilePendingPixDeposits(): Promise<void> {
    if (reconcilingPendingPix) return;
    reconcilingPendingPix = true;
    try {
      const checkedPaymentIds = new Set<string>();
      const cutoff = Date.now() - 48 * 60 * 60 * 1000;

      // 1. Check local pending Pix deposits
      const pendingLocal = store.transactions.filter(
        (t) =>
          t.type === 'deposit' &&
          t.status === 'pending' &&
          t.paymentMethod === 'pix' &&
          Boolean(t.mpPaymentId) &&
          new Date(t.createdAt).getTime() >= cutoff,
      );
      for (const tx of pendingLocal) {
        if (!tx.mpPaymentId || checkedPaymentIds.has(tx.mpPaymentId)) continue;
        checkedPaymentIds.add(tx.mpPaymentId);
        const targetUser = store.users.find((u) => u.id === tx.userId) || null;
        const remoteStatus = await verifyRemotePixStatus(tx.mpPaymentId);
        if (isRemoteApprovedStatus(remoteStatus) && tx.status === 'pending') {
          await creditApprovedPixPayment({
            paymentId: tx.mpPaymentId,
            tx,
            user: targetUser,
            userId: tx.userId,
            email: targetUser?.email,
            amountCents: tx.amountCents,
            createdAt: tx.createdAt,
          });
        } else if (isRemoteRejectedStatus(remoteStatus) && tx.status === 'pending') {
          tx.status = 'rejected';
          tx.processedAt = new Date().toISOString();
          persistStore(store);
          await markSupabasePaymentRejected(tx.mpPaymentId);
        }
      }

      // 2. Also check pending payments persisted in Supabase (survives container restarts)
      const pendingSb = await fetchSupabaseRecentPendingPayments(48);
      for (const row of pendingSb) {
        if (!row.paymentId || checkedPaymentIds.has(row.paymentId)) continue;
        checkedPaymentIds.add(row.paymentId);
        const remoteStatus = await verifyRemotePixStatus(row.paymentId);
        if (isRemoteApprovedStatus(remoteStatus)) {
          const matchedLocal =
            store.transactions.find(
              (t) => t.type === 'deposit' && (t.mpPaymentId === row.paymentId || t.id === row.paymentId),
            ) || null;
          await creditApprovedPixPayment({
            paymentId: row.paymentId,
            tx: matchedLocal,
            userId: row.userId,
            email: row.email,
            amountCents: row.amountCents,
            createdAt: row.createdAt,
          });
        } else if (isRemoteRejectedStatus(remoteStatus)) {
          await markSupabasePaymentRejected(row.paymentId);
        }
      }
    } finally {
      reconcilingPendingPix = false;
    }
  }

  setTimeout(() => {
    void reconcilePendingPixDeposits();
  }, 5_000);
  setInterval(() => {
    void reconcilePendingPixDeposits();
  }, 15_000);

  app.get(
    '/api/wallet/deposit/status/:transactionId',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const transactionId = String(req.params.transactionId || '').trim();
      const localTx =
        store.transactions.find(
          (t) => t.type === 'deposit' && (t.id === transactionId || t.mpPaymentId === transactionId),
        ) || null;
      const sbRow = !localTx ? await findSupabasePaymentByRef(transactionId) : null;

      if (!localTx && !sbRow) {
        res.status(404).json({ error: 'Recarga não encontrada.' });
        return;
      }

      const ownerUserId = localTx?.userId || sbRow?.userId || '';
      const ownerEmail = (sbRow?.email || '').toLowerCase();
      const isOwner =
        (ownerUserId && ownerUserId === req.user!.id) ||
        (ownerEmail && ownerEmail === req.user!.email.toLowerCase()) ||
        req.user!.role === 'admin';
      if (!isOwner) {
        res.status(403).json({ error: 'Esta recarga não pertence ao usuário autenticado.' });
        return;
      }

      const targetUser = store.users.find((u) => u.id === (ownerUserId || req.user!.id)) || req.user!;
      const paymentRef = localTx?.mpPaymentId || sbRow?.paymentId || transactionId;
      const effectiveTx: WalletTransaction = localTx || {
        id: sbRow!.rowId,
        userId: targetUser.id,
        userName: targetUser.name,
        type: 'deposit',
        amountCents: sbRow!.amountCents,
        status:
          sbRow!.statusCategory === 'approved'
            ? 'paid'
            : sbRow!.statusCategory === 'rejected'
              ? 'rejected'
              : 'pending',
        paymentMethod: 'pix',
        description: `Recarga via Pix (R$ ${(sbRow!.amountCents / 100).toFixed(2).replace('.', ',')})`,
        mpPaymentId: sbRow!.paymentId,
        createdAt: sbRow!.createdAt,
      };

      const syncTargetUserFromDb = async () => {
        const liveCents = await getSupabaseSaldoFichasCents(targetUser.id, targetUser.email);
        if (liveCents !== null) {
          targetUser.balanceCents = liveCents;
        }
      };

      if (
        effectiveTx.status === 'paid' ||
        effectiveTx.status === 'approved' ||
        effectiveTx.status === 'completed'
      ) {
        await syncTargetUserFromDb();
        res.json({
          status: 'approved',
          paid: true,
          transaction: effectiveTx,
          user: toPublicUser(targetUser),
        });
        return;
      }

      if (effectiveTx.status === 'rejected') {
        res.json({ status: 'rejected', paid: false, transaction: effectiveTx });
        return;
      }

      // Also check if Supabase row was already marked approved by another container/webhook
      const latestSb = localTx?.mpPaymentId
        ? await findSupabasePaymentByRef(localTx.mpPaymentId)
        : sbRow;
      if (latestSb?.statusCategory === 'approved') {
        await creditApprovedPixPayment({
          paymentId: paymentRef,
          tx: localTx,
          user: targetUser,
          userId: targetUser.id,
          email: targetUser.email,
          amountCents: effectiveTx.amountCents,
          createdAt: effectiveTx.createdAt,
        });
        await syncTargetUserFromDb();
        effectiveTx.status = 'paid';
        res.json({
          status: 'approved',
          paid: true,
          transaction: effectiveTx,
          user: toPublicUser(targetUser),
        });
        return;
      }

      if (effectiveTx.paymentMethod === 'paypal') {
        const ppSettled = await verifyAndSettlePayPalOrder(paymentRef, localTx);
        if (ppSettled.approved) {
          await syncTargetUserFromDb();
          effectiveTx.status = 'paid';
          res.json({
            status: 'approved',
            paid: true,
            transaction: effectiveTx,
            user: toPublicUser(targetUser),
          });
          return;
        }
        res.json({
          status: ppSettled.status || 'pending',
          paid: false,
          message: 'Aguardando confirmação do pagamento PayPal...',
          hasPaymentId: Boolean(paymentRef),
          transaction: effectiveTx,
        });
        return;
      }

      const remoteStatus = paymentRef ? await verifyRemotePixStatus(paymentRef) : null;

      if (isRemoteApprovedStatus(remoteStatus)) {
        const pixRes = await creditApprovedPixPayment({
          paymentId: paymentRef,
          tx: localTx,
          user: targetUser,
          userId: targetUser.id,
          email: targetUser.email,
          amountCents: effectiveTx.amountCents,
          createdAt: effectiveTx.createdAt,
        });
        if (pixRes.credited) {
          await recordCarteiraAdmEntrada({
            amountCents: effectiveTx.amountCents,
            referencia: paymentRef,
            descricao: `Pagamento Pix aprovado (${targetUser.email})`,
          });
        }
        await syncTargetUserFromDb();
        effectiveTx.status = 'paid';
        res.json({
          status: 'approved',
          paid: true,
          transaction: effectiveTx,
          user: toPublicUser(targetUser),
        });
        return;
      }

      if (isRemoteRejectedStatus(remoteStatus)) {
        if (localTx) {
          localTx.status = 'rejected';
          localTx.processedAt = new Date().toISOString();
          persistStore(store);
        }
        effectiveTx.status = 'rejected';
        await markSupabasePaymentRejected(paymentRef);
        res.json({ status: 'rejected', paid: false, transaction: effectiveTx });
        return;
      }

      // If status is pending or unavailable: NEVER credit, keep waiting
      res.json({
        status: remoteStatus || 'pending',
        paid: false,
        message: 'Aguardando pagamento...',
        hasPaymentId: Boolean(paymentRef),
        transaction: effectiveTx,
      });
    },
  );

  app.post('/api/wallet/deposit/confirm', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.user && req.user.role !== 'admin') {
      recordViolation(
        req.user,
        'fraud',
        'Tentativa de confirmação manual de recarga (endpoint desativado)',
      );
    }
    res.status(403).json({
      error:
        'Confirmação manual desativada. O saldo é liberado automaticamente somente quando o pagamento Pix retornar aprovado.',
    });
  });

  function hasActiveMatchInProgress(userId: string): boolean {
    for (const room of rooms.values()) {
      if (
        room.status === 'playing' &&
        !room.settled &&
        (room.p1UserId === userId || room.p2UserId === userId)
      ) {
        return true;
      }
    }
    return false;
  }

  app.post('/api/wallet/withdraw/request', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (req.user!.role === 'admin' || req.user!.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(403).json({ error: 'Conta ADM deve sacar pelos ganhos do Painel ADM.' });
      return;
    }
    if (getActiveBan(req.user!)) {
      res.status(403).json({ error: 'Conta suspensa por violação das regras. Saques bloqueados.' });
      return;
    }
    if (hasActiveMatchInProgress(req.user!.id)) {
      res.status(409).json({
        error: 'Você não pode sacar enquanto tiver uma partida em andamento. Finalize a partida primeiro.',
      });
      return;
    }

    const body = req.body as {
      amountCents?: unknown;
      currency?: unknown;
      paymentMethod?: unknown;
      pixKey?: unknown;
      pixKeyType?: unknown;
      pixHolderName?: unknown;
      bankInfo?: unknown;
      paypalEmail?: unknown;
    };
    const inputCents = Number(body.amountCents);
    const reqCurrency: CurrencyCode = normalizeServerCurrencyCode(
      body.currency,
      req.user!.currency || 'BRL',
    );
    const paymentMethod: PaymentMethod = body.paymentMethod === 'paypal' ? 'paypal' : 'pix';
    const pixKey = typeof body.pixKey === 'string' ? body.pixKey.trim() : '';
    const pixKeyType = typeof body.pixKeyType === 'string' ? body.pixKeyType.trim() : 'CPF';
    const pixHolderName = typeof body.pixHolderName === 'string' ? body.pixHolderName.trim() : '';
    const bankInfo = typeof body.bankInfo === 'string' ? body.bankInfo.trim() : '';
    const paypalEmail = typeof body.paypalEmail === 'string' ? body.paypalEmail.trim().toLowerCase() : '';
    const currencyRate = getBrlPerCurrencyRateServer(reqCurrency);

    const minDisplayCents =
      reqCurrency === 'BRL'
        ? WITHDRAW_MIN_CENTS
        : reqCurrency === 'USD'
          ? WITHDRAW_MIN_USD_CENTS
          : Math.ceil(WITHDRAW_MIN_CENTS / currencyRate);
    const maxDisplayCents =
      reqCurrency === 'BRL' ? WITHDRAW_MAX_CENTS : Math.floor(WITHDRAW_MAX_CENTS / currencyRate);

    if (!Number.isInteger(inputCents) || inputCents < minDisplayCents || inputCents > maxDisplayCents) {
      if (Number.isFinite(inputCents) && inputCents <= 0) {
        recordViolation(req.user, 'fraud', `Tentativa de saque com valor adulterado (${inputCents})`);
      }
      const errMessage =
        Number.isInteger(inputCents) && inputCents < minDisplayCents
          ? reqCurrency === 'USD'
            ? 'O valor mínimo para saque em Dólar é de US$ 10,00.'
            : reqCurrency === 'BRL'
              ? 'O valor mínimo para saque é de R$ 10,00.'
              : `O valor mínimo para saque é de ${formatNativeCurrencyServer(minDisplayCents, reqCurrency)}.`
          : reqCurrency !== 'BRL'
            ? `Valor de saque inválido. O mínimo é ${formatNativeCurrencyServer(minDisplayCents, reqCurrency)} e o máximo é ${formatNativeCurrencyServer(maxDisplayCents, reqCurrency)}.`
            : 'Valor de saque inválido. O mínimo é R$ 10,00 e o máximo é R$ 5.000,00.';
      res.status(400).json({ error: errMessage });
      return;
    }

    if (paymentMethod === 'pix') {
      if (!pixKeyType || pixKeyType.length > 60) {
        res.status(400).json({ error: 'Selecione o tipo de chave Pix ou dados bancários.' });
        return;
      }
      if (pixKey.length < 5 || pixKey.length > 140) {
        res.status(400).json({ error: 'Informe uma chave Pix completa e válida (CPF, e-mail, telefone ou aleatória).' });
        return;
      }
      if (pixHolderName.length < 3 || pixHolderName.length > 120) {
        res.status(400).json({ error: 'Informe o nome completo do dono da chave Pix.' });
        return;
      }
      if (pixKeyType === 'Dados Bancários' && bankInfo.length < 5) {
        res.status(400).json({ error: 'Informe os dados bancários (Banco, Agência e Conta).' });
        return;
      }
    } else {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalEmail) || paypalEmail.length > 140) {
        res.status(400).json({ error: 'Informe um e-mail do PayPal válido para receber o saque.' });
        return;
      }
    }

    const availableBalanceCents =
      Math.max(0, req.user!.balanceCents || 0) + Math.max(0, req.user!.withdrawBalanceCents || 0);
    let brlCents = reqCurrency === 'BRL' ? inputCents : Math.round(inputCents * currencyRate);
    if (
      reqCurrency !== 'BRL' &&
      brlCents > availableBalanceCents &&
      brlCents - availableBalanceCents <= Math.ceil(currencyRate)
    ) {
      brlCents = availableBalanceCents;
    }

    if (availableBalanceCents < brlCents) {
      res.status(400).json({ error: 'Saldo insuficiente para solicitar este saque.' });
      return;
    }

    // Trava e desconta o valor do SALDO unificado na hora e cria pedido como PENDENTE (somente ADM aprova)
    req.user!.balanceCents = availableBalanceCents - brlCents;
    req.user!.withdrawBalanceCents = 0;
    const nowIso = new Date().toISOString();
    const displayLabel =
      reqCurrency === 'USD' ? formatUsdServer(inputCents) : formatBrlServer(brlCents);

    const destinoParts =
      paymentMethod === 'paypal'
        ? [
            `[Saque Jogador] Jogador: ${req.user!.name} (${req.user!.email})`,
            `Tipo: PayPal`,
            `PayPal: ${paypalEmail}`,
          ]
        : [
            `[Saque Jogador] Jogador: ${req.user!.name} (${req.user!.email})`,
            `Tipo: ${pixKeyType}`,
            `Chave Pix: ${pixKey}`,
            `Titular: ${pixHolderName}`,
            ...(bankInfo ? [`Dados Bancários: ${bankInfo}`] : []),
          ];

    const sbAdminSaque = await insertSupabaseAdminSaque({
      amountCents: brlCents,
      currency: reqCurrency,
      requestedAmountCents: inputCents,
      destino: destinoParts.join(' | '),
      status: 'pendente',
      pixKey: paymentMethod === 'pix' ? pixKey : paypalEmail,
      pixKeyType: paymentMethod === 'pix' ? pixKeyType : 'PayPal',
      pixHolderName: paymentMethod === 'pix' ? pixHolderName : req.user!.name,
      bankInfo: paymentMethod === 'pix' && bankInfo ? bankInfo : undefined,
      playerName: req.user!.name,
      playerEmail: req.user!.email,
      isPlayerWithdrawal: true,
    });

    const tx: WalletTransaction = {
      id: `SAQ${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
      userId: req.user!.id,
      userName: req.user!.name,
      type: 'withdraw',
      amountCents: brlCents,
      displayCurrency: reqCurrency,
      displayAmountCents: inputCents,
      status: 'pending',
      paymentMethod,
      description:
        paymentMethod === 'paypal'
          ? `Saque via PayPal (${paypalEmail}) · ${displayLabel}`
          : `Saque Pix (${pixKeyType}) · ${pixHolderName} (${pixKey})${bankInfo ? ` · ${bankInfo}` : ''} · ${displayLabel}`,
      pixKey: paymentMethod === 'pix' ? pixKey : undefined,
      pixKeyType: paymentMethod === 'pix' ? pixKeyType : undefined,
      pixHolderName: paymentMethod === 'pix' ? pixHolderName : undefined,
      bankInfo: paymentMethod === 'pix' && bankInfo ? bankInfo : undefined,
      supabaseAdminSaqueId: sbAdminSaque.ok ? sbAdminSaque.item?.id : undefined,
      paypalEmail: paymentMethod === 'paypal' ? paypalEmail : undefined,
      payoutQueueStatus: 'manual_review',
      createdAt: nowIso,
    };
    recordTransaction(tx);
    persistStore(store);
    void syncProfileToSupabase(req.user!);

    res.status(201).json({
      transaction: tx,
      user: toPublicUser(req.user!),
      autoApproved: false,
      supabaseAdminSaqueSynced: sbAdminSaque.ok,
    });
  });

  app.post('/api/wallet/match-entry', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const body = req.body as {
      gameId?: unknown;
      gameLabel?: unknown;
      amountCents?: unknown;
      displayCurrency?: unknown;
      displayAmountCents?: unknown;
      roomCode?: unknown;
      newBalanceCents?: unknown;
    };
    const amountCents = Math.round(Number(body.amountCents));
    if (!Number.isInteger(amountCents) || amountCents < GLOBAL_MIN_STAKE_BRL_CENTS || amountCents > GLOBAL_MAX_STAKE_BRL_CENTS * 10) {
      res.status(400).json({ error: 'Valor de entrada inválido.' });
      return;
    }
    const gameLabel =
      typeof body.gameLabel === 'string' && body.gameLabel.trim()
        ? body.gameLabel.trim().slice(0, 60)
        : 'Partida Online';
    const roomCode =
      typeof body.roomCode === 'string' && body.roomCode.trim()
        ? body.roomCode.trim().slice(0, 24)
        : '';
    const displayCurrency = normalizeServerCurrencyCode(body.displayCurrency, user.currency || 'BRL');
    const displayAmountCents =
      typeof body.displayAmountCents === 'number' &&
      Number.isFinite(body.displayAmountCents) &&
      body.displayAmountCents > 0
        ? Math.round(body.displayAmountCents)
        : amountCents;

    const liveCents = await getSupabaseSaldoFichasCents(user.id, user.email);
    if (liveCents !== null) {
      user.balanceCents = liveCents;
      user.withdrawBalanceCents = liveCents;
    } else if (
      typeof body.newBalanceCents === 'number' &&
      Number.isFinite(body.newBalanceCents) &&
      body.newBalanceCents >= 0
    ) {
      const safeNext = Math.round(body.newBalanceCents);
      user.balanceCents = safeNext;
      user.withdrawBalanceCents = safeNext;
    }

    const nowIso = new Date().toISOString();
    const tx: WalletTransaction = {
      id: `BET${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      userId: user.id,
      userName: user.name,
      type: 'bet',
      amountCents,
      displayCurrency,
      displayAmountCents,
      status: 'completed',
      description: roomCode
        ? `Entrada ${gameLabel} (Sala #${roomCode})`
        : `Entrada ${gameLabel}`,
      createdAt: nowIso,
      processedAt: nowIso,
    };
    store.transactions.unshift(tx);
    if (store.transactions.length > 5000) {
      store.transactions = store.transactions.slice(0, 5000);
    }
    persistStore(store);

    res.json({ ok: true, transaction: tx, user: toPublicUser(user) });
  });

  app.get('/api/wallet/transactions', requireAuth, async (req: AuthedRequest, res: Response) => {
    const localList = store.transactions.filter((t) => t.userId === req.user!.id).slice(0, 60);
    const sbPagamentos = await fetchSupabaseUserPagamentos({
      userId: req.user!.id,
      email: req.user!.email,
    });

    const merged: WalletTransaction[] = [...localList];
    const byPaymentRef = new Map<string, WalletTransaction>();
    for (const tx of merged) {
      if (tx.mpPaymentId) byPaymentRef.set(tx.mpPaymentId, tx);
      byPaymentRef.set(tx.id, tx);
    }

    for (const sb of sbPagamentos) {
      const existing = byPaymentRef.get(sb.paymentId) || byPaymentRef.get(sb.rowId);
      const mappedStatus: TransactionStatus =
        sb.statusCategory === 'approved'
          ? 'paid'
          : sb.statusCategory === 'rejected'
            ? 'rejected'
            : 'pending';
      if (existing) {
        if (existing.status === 'pending' && mappedStatus !== 'pending') {
          existing.status = mappedStatus;
        }
      } else {
        const synthetic: WalletTransaction = {
          id: sb.rowId,
          userId: req.user!.id,
          userName: req.user!.name,
          type: 'deposit',
          amountCents: sb.amountCents,
          status: mappedStatus,
          paymentMethod: 'pix',
          description: `Recarga via Pix (R$ ${(sb.amountCents / 100).toFixed(2).replace('.', ',')})`,
          mpPaymentId: sb.paymentId,
          createdAt: sb.createdAt,
        };
        merged.push(synthetic);
        byPaymentRef.set(sb.paymentId, synthetic);
      }
    }

    merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json({
      transactions: merged.slice(0, 80),
      hasActiveMatch: hasActiveMatchInProgress(req.user!.id),
    });
  });

  // Ranking automático por total de vitórias (1º = OURO, 2º = PRATA, demais = BRONZE; ADM oculto)
  app.get('/api/ranking', (_req: Request, res: Response) => {
    const ranking = getSortedPlayersForWinsRanking()
      .map(toPublicUser)
      .slice(0, 50);
    res.json({ ranking });
  });

  // Perfil do Jogador: Upload de Foto (galeria -> Supabase Storage)
  app.post('/api/profile/avatar', requireAuth, async (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as { imageDataUrl?: unknown };
    const imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';

    const match = imageDataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      res.status(400).json({
        error: 'Envie uma imagem válida (JPG, PNG, WEBP ou GIF).',
      });
      return;
    }

    const mimeRaw = match[1].toLowerCase();
    const contentType = mimeRaw === 'image/jpg' ? 'image/jpeg' : mimeRaw;
    const extension =
      contentType === 'image/png'
        ? 'png'
        : contentType === 'image/webp'
          ? 'webp'
          : contentType === 'image/gif'
            ? 'gif'
            : 'jpg';
    const base64Data = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Data, 'base64');

    if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'A foto deve ter no máximo 4 MB.' });
      return;
    }

    const uploadRes = await uploadAvatarToSupabaseStorage({
      userId: req.user!.id,
      email: req.user!.email,
      buffer,
      contentType,
      extension,
    });

    if (!uploadRes.ok || !uploadRes.publicUrl) {
      res.status(502).json({
        error: uploadRes.error || 'Não foi possível salvar a foto no Supabase Storage.',
      });
      return;
    }

    req.user!.avatarUrl = uploadRes.publicUrl;
    persistStore(store);
    broadcastPresenceGlobal();
    broadcastRoomList();

    res.json({
      ok: true,
      avatarUrl: uploadRes.publicUrl,
      bucket: uploadRes.bucket || 'avatars',
      user: toPublicUser(req.user!),
    });
  });

  // Histórico de Partidas do Jogador (Supabase `historico_partidas` + local store)
  app.get('/api/profile/history', requireAuth, async (req: AuthedRequest, res: Response) => {
    const u = req.user!;
    const sbHistory = await fetchSupabaseMatchHistory({
      userId: u.id,
      email: u.email,
      playerName: u.name,
    });

    const localItems = (store.matchHistory || []).filter((h) => h.userId === u.id);
    const merged: MatchHistoryRecord[] = [...localItems];
    const seen = new Set(
      localItems.map(
        (h) => `${h.adversario.toLowerCase()}|${h.resultado}|${h.premioCents}|${h.data.slice(0, 16)}`,
      ),
    );
    if (sbHistory.ok) {
      for (const row of sbHistory.items) {
        const key = `${row.adversario.toLowerCase()}|${row.resultado}|${row.premioCents}|${row.data.slice(0, 16)}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(row);
        }
      }
    }
    merged.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());

    const histWins = merged.filter((m) => m.resultado === 'vitoria').length;
    const histLosses = merged.filter((m) => m.resultado === 'derrota').length;
    const wins = Math.max(u.wins || 0, histWins);
    const losses = Math.max(u.losses || 0, histLosses);
    const decided = wins + losses;
    const winRatePct = decided > 0 ? Math.round((wins / decided) * 100) : 0;

    res.json({
      wins,
      losses,
      draws: u.draws || 0,
      winRatePct,
      items: merged.slice(0, 150),
      supabaseHistoryConnected: sbHistory.ok,
    });
  });

  // Group Chat
  app.get('/api/chat', (_req: Request, res: Response) => {
    res.json({ messages: store.chatMessages.slice(-80) });
  });

  app.post('/api/chat', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as { text?: unknown; lang?: unknown };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 400) {
      res.status(400).json({ error: 'Mensagem deve ter entre 1 e 400 caracteres.' });
      return;
    }
    if (containsProfanity(text)) {
      recordViolation(req.user, 'profanity', `Xingamento bloqueado no chat geral: "${text.slice(0, 80)}"`);
      res.status(400).json({ error: 'Mensagem bloqueada por violar as regras' });
      return;
    }
    const msgLang = SUPPORTED_LANG_CODES.has(
      (typeof body.lang === 'string' ? body.lang.trim().toLowerCase() : '') as LangCode,
    )
      ? (String(body.lang).trim().toLowerCase() as LangCode)
      : normalizeLangCode(req.user!.preferredLanguage);
    const message: ChatMessage = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      text,
      lang: msgLang,
      createdAt: new Date().toISOString(),
    };
    store.chatMessages.push(message);
    if (store.chatMessages.length > 200) {
      store.chatMessages = store.chatMessages.slice(-200);
    }
    persistStore(store);

    const payload = JSON.stringify({ type: 'chat:message', message });
    for (const ws of allSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
    res.status(201).json({ message });
  });

  // Referral ("MEUS CONVITES") Routes
  app.post('/api/referrals/share', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.user!.role === 'admin' || req.user!.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(403).json({ error: 'Conta ADM não envia convites de jogador.' });
      return;
    }
    req.user!.invitesSentCount = (req.user!.invitesSentCount || 0) + 1;
    store.totalInvitesSent = (store.totalInvitesSent || 0) + 1;
    persistStore(store);
    res.json({
      invitesSentCount: req.user!.invitesSentCount,
      totalInvitesSent: store.totalInvitesSent,
    });
  });

  app.get('/api/referrals/me', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.user!.role === 'admin' || req.user!.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(403).json({ error: 'Conta ADM consulta convites pelo Painel ADM.' });
      return;
    }
    const invitedFriends = store.users
      .filter((u) => u.role === 'player' && u.referredByUserId === req.user!.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((u) => ({
        id: u.id,
        name: u.name,
        joinedAt: u.createdAt,
        hasDeposited: Boolean(u.referralBonusPaid),
        hasPlayed: (u.matchesPlayed || 0) > 0 || u.wins + u.draws + u.losses > 0,
        bonusEarnedCents: u.referralBonusPaid ? REFERRAL_BONUS_CENTS : 0,
      }));

    const bonusEarnedCents = store.transactions
      .filter((t) => t.userId === req.user!.id && t.type === 'referral_bonus')
      .reduce((sum, t) => sum + t.amountCents, 0);

    res.json({
      referralCode: req.user!.referralCode,
      invitesSentCount: req.user!.invitesSentCount || 0,
      invitedCount: invitedFriends.length,
      playedCount: invitedFriends.filter((f) => f.hasPlayed).length,
      bonusEarnedCents,
      bonusPerInviteCents: REFERRAL_BONUS_CENTS,
      invitedFriends,
    });
  });

  // Free Direct Call-to-Play Invites (100% GRÁTIS, zero fees, real-time WS + Mobile Push)
  app.get('/api/players/available', requireAuth, (req: AuthedRequest, res: Response) => {
    const list = store.users
      .filter(
        (u) =>
          u.id !== req.user!.id &&
          u.role === 'player' &&
          u.email.toLowerCase() !== ADMIN_EMAIL &&
          !getActiveBan(u),
      )
      .map((u) => {
        const sockets = userSockets.get(u.id);
        const online = Boolean(
          sockets && Array.from(sockets).some((s) => s.readyState === WebSocket.OPEN),
        );
        return {
          id: u.id,
          name: u.name,
          online,
          wins: u.wins,
        };
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || b.wins - a.wins)
      .slice(0, 60);
    res.json({ players: list });
  });

  app.get('/api/rooms/open', (_req: Request, res: Response) => {
    res.json({ rooms: getOpenRoomsSummary() });
  });

  app.get('/api/play-invites/pending', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.json({ invites: [] });
  });

  app.post('/api/play-invites/send', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.status(403).json({
      error: 'Partidas grátis desativadas. Crie uma sala com valor real em R$ na tela Jogar.',
    });
  });

  app.post('/api/play-invites/:id/respond', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.status(403).json({
      error: 'Partidas grátis desativadas. Crie ou entre em uma sala com valor real em R$ na tela Jogar.',
    });
  });

  // ==========================================
  // PAINEL ADM RESTRITO (/admin) — LOGIN ÚNICO, BLOQUEIO 3 ERROS / 15 MIN, EXPIRAÇÃO 30 MIN
  // ==========================================
  app.post('/api/admin/auth/login', (req: Request, res: Response) => {
    const body = req.body as { email?: unknown; password?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    // Verificar bloqueio de 15 minutos após 3 erros
    const lockout = checkAdminLockout(req);
    if (lockout.locked) {
      res.status(429).json({
        error: 'Muitas tentativas, tente depois',
        lockedUntil: lockout.lockedUntil,
      });
      return;
    }

    // Só entra quem digitar o email e a senha exatos
    if (email !== ADMIN_EMAIL || !verifyAdminPassword(password)) {
      const fail = recordAdminPasswordFailure(req);
      if (fail.locked) {
        res.status(429).json({
          error: 'Muitas tentativas, tente depois',
          lockedUntil: fail.lockedUntil,
        });
        return;
      }
      res.status(401).json({
        error: 'Email ou senha incorretos',
        remainingAttempts: fail.remainingAttempts,
      });
      return;
    }

    resetAdminLockout(req);
    const { token, session } = createAdminSession();
    res.json({
      token,
      email: session.email,
      idleTimeoutMs: ADMIN_SESSION_IDLE_TIMEOUT_MS,
    });
  });

  app.post('/api/admin/auth/ping', requireAdminSession, (req: AuthedRequest, res: Response) => {
    res.json({
      ok: true,
      email: req.adminSession!.email,
      lastActivityAt: req.adminSession!.lastActivityAt,
      idleTimeoutMs: ADMIN_SESSION_IDLE_TIMEOUT_MS,
    });
  });

  app.post('/api/admin/auth/logout', requireAdminSession, (req: AuthedRequest, res: Response) => {
    if (req.adminSession) {
      adminSessions.delete(req.adminSession.id);
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/supabase/status', requireAdminSession, async (_req: AuthedRequest, res: Response) => {
    const status = await checkSupabaseTablesStatus();
    res.json({
      ...status,
      pixVerification: {
        hasMercadoPagoToken: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()),
        hasAppsScriptUrl: Boolean(APPS_SCRIPT_PIX_URL),
      },
    });
  });

  app.post('/api/admin/supabase/verify-write', requireAdminSession, async (_req: AuthedRequest, res: Response) => {
    const result = await verifySupabaseWriteAccess();
    res.json(result);
  });

  // Somente leitura: lista pagamentos da tabela `pagamentos` do Supabase (mais recentes primeiro)
  app.get('/api/admin/pagamentos', requireAdminSession, async (_req: AuthedRequest, res: Response) => {
    const result = await fetchSupabasePagamentos();
    res.json(result);
  });

  // Somente leitura: lucro da casa (10%) e histórico por partida na tabela `admin_earnings` do Supabase
  app.get('/api/admin/earnings', requireAdminSession, async (_req: AuthedRequest, res: Response) => {
    const result = await fetchSupabaseAdminEarnings(200);
    res.json(result);
  });

  // Comissão e Lucros da Plataforma (`platform_settings`, `admin_profit_summary`, `admin_ledger`)
  app.get('/api/admin/platform-profits', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const rawLimit = Number(req.query.limit ?? 50);
    const safeLimit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.floor(rawLimit))) : 50;
    const result = await fetchSupabasePlatformProfitsBundle(safeLimit);
    res.json(result);
  });

  // Atualiza a porcentagem de comissão e cotação base da plataforma (`platform_settings`, id = 1)
  app.put('/api/admin/platform-settings', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as {
      admin_fee_percentage?: unknown;
      usd_to_brl_rate?: unknown;
    };
    const parsed =
      typeof body.admin_fee_percentage === 'number'
        ? body.admin_fee_percentage
        : Number(String(body.admin_fee_percentage ?? '').replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      res.status(400).json({ ok: false, error: 'A taxa deve ser um número válido entre 0% e 100%.' });
      return;
    }

    let parsedRate: number | undefined;
    if (body.usd_to_brl_rate !== undefined && body.usd_to_brl_rate !== null && body.usd_to_brl_rate !== '') {
      const rateNum =
        typeof body.usd_to_brl_rate === 'number'
          ? body.usd_to_brl_rate
          : Number(String(body.usd_to_brl_rate).replace(',', '.'));
      if (!Number.isFinite(rateNum) || rateNum < 1 || rateNum > 50) {
        res.status(400).json({
          ok: false,
          error: 'A cotação base (1 US$ em R$) deve estar entre 1,00 e 50,00.',
        });
        return;
      }
      parsedRate = Math.round(rateNum * 10000) / 10000;
    }

    const result = await updateSupabasePlatformFeePercentage(parsed, parsedRate);
    if (!result.ok) {
      res.status(result.configured ? 500 : 503).json(result);
      return;
    }
    currentAdminFeeRate = Math.min(1, Math.max(0, parsed / 100));
    if (parsedRate !== undefined) {
      currentBrlPerUsdRate = parsedRate;
    }
    res.json(result);
  });

  // Sistema de Comissões 10%, Relatório de Usuários, Minhas Carteiras e Bancos e Gestão de Saques do ADM
  app.get('/api/admin/commissions/summary', requireAdminSession, async (_req: AuthedRequest, res: Response) => {
    const [sbComissoes, sbCarteiras, sbBancos, sbSaques] = await Promise.all([
      fetchSupabaseComissoes(),
      fetchSupabaseAdminCarteiras(),
      fetchSupabaseAdminBancos(),
      fetchSupabaseAdminSaques(),
    ]);

    const localList = Array.isArray(store.commissions) ? store.commissions : [];
    const merged: CommissionRecord[] = [...localList];
    const seenKeys = new Set(
      localList.map(
        (c) =>
          `${c.email.toLowerCase()}|${c.totalPrizeCents}|${c.commission10Cents}|${c.data.slice(0, 16)}`,
      ),
    );
    if (sbComissoes.ok && sbComissoes.items.length > 0) {
      for (const row of sbComissoes.items) {
        const totalCents = Math.round(row.valor_total_premio * 100);
        const commCents = Math.round(row.valor_comissao_10 * 100);
        const payCents = Math.round(row.valor_jogador_90 * 100);
        const key = `${row.email.toLowerCase()}|${totalCents}|${commCents}|${row.data.slice(0, 16)}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          merged.push({
            id: row.id,
            id_jogador: row.id_jogador,
            email: row.email,
            playerName: row.email ? row.email.split('@')[0] : 'Jogador',
            gameName: 'Partida',
            roomCode: '—',
            stakeCents: Math.round(totalCents / 2),
            totalPrizeCents: totalCents,
            commission10Cents: commCents,
            playerPayout90Cents: payCents,
            status: 'pago',
            data: row.data,
          });
        }
      }
    }
    merged.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());

    // Mescla carteiras do Supabase (`admin_carteiras`) com local store sem duplicar
    const localWallets = Array.isArray(store.adminSavedWallets) ? store.adminSavedWallets : [];
    const mergedWallets: AdminSavedWallet[] = [];
    const seenWalletKeys = new Set<string>();
    if (sbCarteiras.ok) {
      for (const w of sbCarteiras.items) {
        const key = `${w.nome.toLowerCase()}|${w.chavePix.toLowerCase()}`;
        seenWalletKeys.add(w.id);
        seenWalletKeys.add(key);
        mergedWallets.push(w);
      }
    }
    for (const w of localWallets) {
      const key = `${w.nome.toLowerCase()}|${w.chavePix.toLowerCase()}`;
      if (!seenWalletKeys.has(w.id) && !seenWalletKeys.has(key)) {
        seenWalletKeys.add(w.id);
        seenWalletKeys.add(key);
        mergedWallets.push(w);
      }
    }
    mergedWallets.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // Mescla bancos do Supabase (`admin_bancos`) com local store sem duplicar
    const localBanks = Array.isArray(store.adminSavedBanks) ? store.adminSavedBanks : [];
    const mergedBanks: AdminSavedBank[] = [];
    const seenBankKeys = new Set<string>();
    if (sbBancos.ok) {
      for (const b of sbBancos.items) {
        const key = `${b.banco.toLowerCase()}|${b.agencia.toLowerCase()}|${b.conta.toLowerCase()}|${b.chavePix.toLowerCase()}`;
        seenBankKeys.add(b.id);
        seenBankKeys.add(key);
        mergedBanks.push(b);
      }
    }
    for (const b of localBanks) {
      const key = `${b.banco.toLowerCase()}|${b.agencia.toLowerCase()}|${b.conta.toLowerCase()}|${b.chavePix.toLowerCase()}`;
      if (!seenBankKeys.has(b.id) && !seenBankKeys.has(key)) {
        seenBankKeys.add(b.id);
        seenBankKeys.add(key);
        mergedBanks.push(b);
      }
    }
    mergedBanks.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // Mescla saques do ADM e de jogadores (`admin_saques`) com local store sem duplicar
    const localWithdrawals = Array.isArray(store.adminCommissionWithdrawals)
      ? store.adminCommissionWithdrawals
      : [];
    const mergedWithdrawals: AdminCommissionWithdrawal[] = [];
    const seenWithdrawalKeys = new Set<string>();
    const seenSupabaseSaqueIds = new Set<string>();
    if (sbSaques.ok) {
      for (const w of sbSaques.items) {
        const localMatch = localWithdrawals.find((lw) => lw.id === w.id);
        const key = `${w.amountCents}|${w.destinationLabel.toLowerCase()}|${w.createdAt.slice(0, 16)}`;
        seenWithdrawalKeys.add(w.id);
        seenWithdrawalKeys.add(key);
        seenSupabaseSaqueIds.add(w.id);
        mergedWithdrawals.push({
          id: w.id,
          amountCents: w.amountCents,
          destinationType: localMatch?.destinationType || (w.destinationLabel.toLowerCase().startsWith('banco') ? 'banco' : 'carteira'),
          destinationId: localMatch?.destinationId || '',
          destinationLabel: w.destinationLabel,
          status: w.status,
          createdAt: w.createdAt,
          paidAt: localMatch?.paidAt,
          pixKey: w.pixKey,
          pixKeyType: w.pixKeyType,
          pixHolderName: w.pixHolderName,
          bankInfo: w.bankInfo,
          playerName: w.playerName,
          playerEmail: w.playerEmail,
          isPlayerWithdrawal: w.isPlayerWithdrawal,
        });
      }
    }
    for (const w of localWithdrawals) {
      const key = `${w.amountCents}|${w.destinationLabel.toLowerCase()}|${w.createdAt.slice(0, 16)}`;
      if (!seenWithdrawalKeys.has(w.id) && !seenWithdrawalKeys.has(key)) {
        seenWithdrawalKeys.add(w.id);
        seenWithdrawalKeys.add(key);
        mergedWithdrawals.push(w);
      }
    }
    // Também inclui saques de jogadores do store local que ainda não existam em `admin_saques`
    for (const tx of store.transactions) {
      if (tx.type !== 'withdraw' || tx.status === 'rejected') continue;
      if (tx.supabaseAdminSaqueId && seenSupabaseSaqueIds.has(tx.supabaseAdminSaqueId)) continue;
      if (seenWithdrawalKeys.has(tx.id)) continue;
      const u = store.users.find((x) => x.id === tx.userId);
      const destPix = tx.paymentMethod === 'paypal' ? tx.paypalEmail : tx.pixKey;
      const destinoLabel =
        tx.paymentMethod === 'paypal'
          ? `[Saque Jogador] Jogador: ${tx.userName}${u?.email ? ` (${u.email})` : ''} | Tipo: PayPal | PayPal: ${tx.paypalEmail || ''}`
          : `[Saque Jogador] Jogador: ${tx.userName}${u?.email ? ` (${u.email})` : ''} | Tipo: ${tx.pixKeyType || 'Pix'} | Chave Pix: ${tx.pixKey || ''} | Titular: ${tx.pixHolderName || tx.userName}${tx.bankInfo ? ` | Dados Bancários: ${tx.bankInfo}` : ''}`;
      seenWithdrawalKeys.add(tx.id);
      mergedWithdrawals.push({
        id: tx.supabaseAdminSaqueId || tx.id,
        amountCents: tx.amountCents,
        destinationType: 'carteira',
        destinationId: tx.userId,
        destinationLabel: destinoLabel,
        status: tx.status === 'approved' || tx.status === 'paid' || tx.status === 'completed' ? 'pago' : 'pendente',
        createdAt: tx.createdAt,
        paidAt: tx.processedAt,
        pixKey: destPix,
        pixKeyType: tx.paymentMethod === 'paypal' ? 'PayPal' : tx.pixKeyType || 'Pix',
        pixHolderName: tx.pixHolderName || tx.userName,
        bankInfo: tx.bankInfo,
        playerName: tx.userName,
        playerEmail: u?.email,
        isPlayerWithdrawal: true,
      });
    }
    mergedWithdrawals.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    const adminOwnWithdrawals = mergedWithdrawals.filter((w) => !w.isPlayerWithdrawal);
    const totalEarnedCents = merged.reduce((sum, c) => sum + c.commission10Cents, 0);
    const totalWithdrawnCents = adminOwnWithdrawals.reduce((sum, w) => sum + w.amountCents, 0);
    const pendingWithdrawalsCents = mergedWithdrawals
      .filter((w) => w.status === 'pendente')
      .reduce((sum, w) => sum + w.amountCents, 0);

    const commissionBalanceCents =
      merged.length > 0 || adminOwnWithdrawals.length > 0
        ? Math.max(0, totalEarnedCents - totalWithdrawnCents)
        : store.adminCommissionBalanceCents || 0;

    res.json({
      commissionBalanceCents,
      totalEarnedCents,
      totalWithdrawnCents,
      pendingWithdrawalsCents,
      commissions: merged,
      withdrawals: mergedWithdrawals,
      wallets: mergedWallets,
      banks: mergedBanks,
      supabaseComissoesConnected: sbComissoes.ok,
      supabaseTablesConnected: {
        comissoes: sbComissoes.ok,
        admin_carteiras: sbCarteiras.ok,
        admin_bancos: sbBancos.ok,
        admin_saques: sbSaques.ok,
      },
    });
  });

  // Sacar do Saldo de Comissões (diminui saldo e registra saque em `admin_saques` como Pendente)
  app.post('/api/admin/commissions/withdraw', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as {
      amountCents?: unknown;
      destinationType?: unknown;
      destinationId?: unknown;
    };
    const amountCents = Number(body.amountCents);
    const destinationType = body.destinationType === 'banco' ? 'banco' : 'carteira';
    const destinationId = typeof body.destinationId === 'string' ? body.destinationId.trim() : '';

    if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 100_000_000) {
      res.status(400).json({ error: 'Informe um valor válido para saque (mínimo R$ 1,00).' });
      return;
    }

    // Calcula saldo disponível considerando registros locais e do Supabase
    const [sbComissoes, sbSaques] = await Promise.all([
      fetchSupabaseComissoes(),
      fetchSupabaseAdminSaques(),
    ]);
    let effectiveBalance = store.adminCommissionBalanceCents || 0;
    if (sbComissoes.ok || sbSaques.ok) {
      const localEarned = (store.commissions || []).reduce((s, c) => s + c.commission10Cents, 0);
      const sbEarned = sbComissoes.ok
        ? sbComissoes.items.reduce((s, c) => s + Math.round(c.valor_comissao_10 * 100), 0)
        : 0;
      const localWithdrawn = (store.adminCommissionWithdrawals || []).reduce(
        (s, w) => s + w.amountCents,
        0,
      );
      const sbWithdrawn = sbSaques.ok
        ? sbSaques.items.reduce((s, w) => s + w.amountCents, 0)
        : 0;
      const earned = Math.max(localEarned, sbEarned);
      const withdrawn = Math.max(localWithdrawn, sbWithdrawn);
      if (earned > 0 || withdrawn > 0) {
        effectiveBalance = Math.max(0, earned - withdrawn);
      }
    }

    if (amountCents > effectiveBalance) {
      res.status(400).json({ error: 'Saldo de comissões insuficiente para este saque.' });
      return;
    }

    let destinationLabel = '';
    if (destinationType === 'carteira') {
      let wallet = (store.adminSavedWallets || []).find((w) => w.id === destinationId);
      if (!wallet) {
        const sbWallets = await fetchSupabaseAdminCarteiras();
        if (sbWallets.ok) {
          wallet = sbWallets.items.find((w) => w.id === destinationId);
        }
      }
      if (!wallet) {
        res.status(400).json({
          error: 'Selecione uma Carteira válida cadastrada em "Minhas Carteiras e Bancos".',
        });
        return;
      }
      destinationLabel = `Carteira: ${wallet.nome} (${wallet.tipo}) · PIX: ${wallet.chavePix}`;
    } else {
      let bank = (store.adminSavedBanks || []).find((b) => b.id === destinationId);
      if (!bank) {
        const sbBanks = await fetchSupabaseAdminBancos();
        if (sbBanks.ok) {
          bank = sbBanks.items.find((b) => b.id === destinationId);
        }
      }
      if (!bank) {
        res.status(400).json({
          error: 'Selecione um Banco válido cadastrado em "Minhas Carteiras e Bancos".',
        });
        return;
      }
      destinationLabel = `Banco: ${bank.banco} · Ag ${bank.agencia} · Conta ${bank.conta} · ${bank.nome} (CPF ${bank.cpf}) · PIX: ${bank.chavePix}`;
    }

    const sbInsert = await insertSupabaseAdminSaque({
      amountCents,
      destino: destinationLabel,
      status: 'pendente',
    });

    const newBalance = Math.max(0, effectiveBalance - amountCents);
    store.adminCommissionBalanceCents = newBalance;
    if (store.adminWalletBalanceCents >= amountCents) {
      store.adminWalletBalanceCents -= amountCents;
    }

    const withdrawal: AdminCommissionWithdrawal = {
      id: sbInsert.ok && sbInsert.item ? sbInsert.item.id : `CSA${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      amountCents,
      destinationType,
      destinationId,
      destinationLabel,
      status: 'pendente',
      createdAt: sbInsert.ok && sbInsert.item ? sbInsert.item.createdAt : new Date().toISOString(),
    };
    store.adminCommissionWithdrawals.unshift(withdrawal);
    if (store.adminCommissionWithdrawals.length > 500) {
      store.adminCommissionWithdrawals = store.adminCommissionWithdrawals.slice(0, 500);
    }
    persistStore(store);

    res.status(201).json({
      commissionBalanceCents: store.adminCommissionBalanceCents,
      withdrawal,
      withdrawals: store.adminCommissionWithdrawals,
      supabaseSynced: sbInsert.ok,
    });
  });

  // Gestão de Saques do ADM: marcar saque pendente como Pago (`admin_saques`)
  app.post(
    '/api/admin/commissions/withdrawals/:id/mark-paid',
    requireAdminSession,
    async (req: AuthedRequest, res: Response) => {
      const withdrawalId = req.params.id;
      const sbUpdate = await markSupabaseAdminSaquePaid(withdrawalId);
      const target = (store.adminCommissionWithdrawals || []).find((w) => w.id === withdrawalId);
      const playerTx = store.transactions.find(
        (t) =>
          t.type === 'withdraw' &&
          (t.id === withdrawalId || t.supabaseAdminSaqueId === withdrawalId),
      );

      if (!target && !playerTx && !sbUpdate.ok) {
        res.status(404).json({ error: 'Saque não encontrado.' });
        return;
      }

      const paidAt = new Date().toISOString();
      if (playerTx && (playerTx.status === 'pending' || playerTx.status === 'auto_approved')) {
        playerTx.status = 'approved';
        playerTx.payoutQueueStatus = 'paid';
        playerTx.processedAt = paidAt;
        if (playerTx.supabaseAdminSaqueId && playerTx.supabaseAdminSaqueId !== withdrawalId) {
          void markSupabaseAdminSaquePaid(playerTx.supabaseAdminSaqueId);
        }
        const targetUser = store.users.find((u) => u.id === playerTx.userId);
        if (targetUser) {
          sendToUserSockets(targetUser.id, {
            type: 'wallet:withdraw_updated',
            transactionId: playerTx.id,
            status: 'approved',
            balanceCents: targetUser.balanceCents,
          });
        }
        persistStore(store);
      }

      if (target) {
        if (target.status !== 'pago') {
          target.status = 'pago';
          target.paidAt = paidAt;
          persistStore(store);
        }
        res.json({
          withdrawal: target,
          withdrawals: store.adminCommissionWithdrawals,
          supabaseSynced: sbUpdate.ok,
        });
        return;
      }

      res.json({
        withdrawal: { id: withdrawalId, status: 'pago', paidAt },
        withdrawals: store.adminCommissionWithdrawals,
        supabaseSynced: sbUpdate.ok,
      });
    },
  );

  // Gestão de Conta do ADM: Minhas Carteiras (`admin_carteiras` — Adicionar / Excluir)
  app.post('/api/admin/accounts/wallets', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as { nome?: unknown; chavePix?: unknown; tipo?: unknown };
    const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
    const chavePix = typeof body.chavePix === 'string' ? body.chavePix.trim() : '';
    const tipo = typeof body.tipo === 'string' ? body.tipo.trim() : '';

    if (nome.length < 2 || nome.length > 80) {
      res.status(400).json({ error: 'Informe o nome da carteira (mínimo 2 caracteres).' });
      return;
    }
    if (chavePix.length < 4 || chavePix.length > 140) {
      res.status(400).json({ error: 'Informe uma Chave PIX válida.' });
      return;
    }
    if (tipo.length < 2 || tipo.length > 60) {
      res.status(400).json({ error: 'Informe o tipo da carteira/chave PIX.' });
      return;
    }

    const sbInsert = await insertSupabaseAdminCarteira({ nome, chavePix, tipo });
    const wallet: AdminSavedWallet =
      sbInsert.ok && sbInsert.item
        ? sbInsert.item
        : {
            id: `WAL${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            nome,
            chavePix,
            tipo,
            createdAt: new Date().toISOString(),
          };

    store.adminSavedWallets.unshift(wallet);
    persistStore(store);
    res.status(201).json({
      wallet,
      wallets: store.adminSavedWallets,
      supabaseSynced: sbInsert.ok,
    });
  });

  app.delete('/api/admin/accounts/wallets/:id', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const walletId = req.params.id;
    const sbDel = await deleteSupabaseAdminCarteira(walletId);
    const idx = (store.adminSavedWallets || []).findIndex((w) => w.id === walletId);
    if (idx === -1 && !sbDel.ok) {
      res.status(404).json({ error: 'Carteira não encontrada.' });
      return;
    }
    if (idx !== -1) {
      store.adminSavedWallets.splice(idx, 1);
      persistStore(store);
    }
    res.json({ ok: true, wallets: store.adminSavedWallets, supabaseSynced: sbDel.ok });
  });

  // Gestão de Conta do ADM: Meus Bancos (`admin_bancos` — Adicionar / Excluir)
  app.post('/api/admin/accounts/banks', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as {
      banco?: unknown;
      agencia?: unknown;
      conta?: unknown;
      nome?: unknown;
      cpf?: unknown;
      chavePix?: unknown;
    };
    const banco = typeof body.banco === 'string' ? body.banco.trim() : '';
    const agencia = typeof body.agencia === 'string' ? body.agencia.trim() : '';
    const conta = typeof body.conta === 'string' ? body.conta.trim() : '';
    const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
    const cpf = typeof body.cpf === 'string' ? body.cpf.trim() : '';
    const chavePix = typeof body.chavePix === 'string' ? body.chavePix.trim() : '';

    if (banco.length < 2 || banco.length > 80) {
      res.status(400).json({ error: 'Informe o nome do banco.' });
      return;
    }
    if (agencia.length < 1 || agencia.length > 20) {
      res.status(400).json({ error: 'Informe a agência.' });
      return;
    }
    if (conta.length < 2 || conta.length > 30) {
      res.status(400).json({ error: 'Informe o número da conta.' });
      return;
    }
    if (nome.length < 3 || nome.length > 120) {
      res.status(400).json({ error: 'Informe o nome do titular.' });
      return;
    }
    if (cpf.replace(/\D/g, '').length !== 11) {
      res.status(400).json({ error: 'Informe um CPF válido com 11 dígitos.' });
      return;
    }
    if (chavePix.length < 4 || chavePix.length > 140) {
      res.status(400).json({ error: 'Informe uma Chave PIX válida.' });
      return;
    }

    const sbInsert = await insertSupabaseAdminBanco({
      banco,
      agencia,
      conta,
      nome,
      cpf,
      chavePix,
    });
    const bank: AdminSavedBank =
      sbInsert.ok && sbInsert.item
        ? sbInsert.item
        : {
            id: `BNK${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            banco,
            agencia,
            conta,
            nome,
            cpf,
            chavePix,
            createdAt: new Date().toISOString(),
          };

    store.adminSavedBanks.unshift(bank);
    persistStore(store);
    res.status(201).json({
      bank,
      banks: store.adminSavedBanks,
      supabaseSynced: sbInsert.ok,
    });
  });

  app.delete('/api/admin/accounts/banks/:id', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const bankId = req.params.id;
    const sbDel = await deleteSupabaseAdminBanco(bankId);
    const idx = (store.adminSavedBanks || []).findIndex((b) => b.id === bankId);
    if (idx === -1 && !sbDel.ok) {
      res.status(404).json({ error: 'Banco não encontrado.' });
      return;
    }
    if (idx !== -1) {
      store.adminSavedBanks.splice(idx, 1);
      persistStore(store);
    }
    res.json({ ok: true, banks: store.adminSavedBanks, supabaseSynced: sbDel.ok });
  });

  // Confirmar senha ADM novamente para revelar Saldos Totais
  app.post('/api/admin/balances/reveal', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const body = req.body as { password?: unknown };
    if (!verifySensitiveAdminPassword(req, res, body.password)) {
      return;
    }
    const users = store.users
      .filter((u) => u.role !== 'admin' && u.email.toLowerCase() !== ADMIN_EMAIL)
      .map(toPublicUser);
    const totalBalanceCents = users.reduce((sum, u) => sum + u.balanceCents, 0);
    const totalDepositsCents = store.transactions
      .filter((t) => t.type === 'deposit' && t.status === 'paid')
      .reduce((sum, t) => sum + t.amountCents, 0);
    const adminTotalEarnedBrlCents = store.adminEarnings
      .filter((e) => e.currency !== 'USD')
      .reduce((sum, e) => sum + e.feeCents, 0);
    const adminTotalEarnedUsdCents = store.adminEarnings
      .filter((e) => e.currency === 'USD')
      .reduce((sum, e) => sum + e.feeCents, 0);

    res.json({
      ok: true,
      adminWalletBalanceCents: store.adminWalletBalanceCents,
      adminWalletUsdBalanceCents: store.adminWalletUsdBalanceCents,
      adminTotalEarnedBrlCents,
      adminTotalEarnedUsdCents,
      totalBalanceCents,
      totalDepositsCents,
    });
  });

  // Admin Panel Overview (saldos totais ocultos até confirmação de senha)
  app.get('/api/admin/overview', requireAdminSession, async (_req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const sbProfiles = await fetchAllSupabaseProfiles();
      if (Array.isArray(sbProfiles) && sbProfiles.length > 0) {
        for (const p of sbProfiles) {
          const emailLower = (p.email || '').trim().toLowerCase();
          if (!emailLower || emailLower === ADMIN_EMAIL || REMOVED_LEGACY_ADMIN_EMAILS.has(emailLower)) {
            continue;
          }
          hydrateUserFromSupabaseProfile(p);
        }
      }
    } catch {
      // fallback to local store if Supabase is temporarily unreachable
    }
    const users = store.users
      .filter((u) => u.role !== 'admin' && u.email.toLowerCase() !== ADMIN_EMAIL)
      .map(toPublicUser);
    const bannedUsersCount = users.filter((u) => Boolean(u.ban?.active)).length;
    const pendingWithdrawalsCount = store.transactions.filter(
      (t) => t.type === 'withdraw' && t.status === 'pending',
    ).length;
    const autoApprovedWithdrawalsCount = store.transactions.filter(
      (t) => t.type === 'withdraw' && t.status === 'auto_approved',
    ).length;

    const referredPlayers = store.users.filter(
      (u) => u.role === 'player' && u.email.toLowerCase() !== ADMIN_EMAIL && Boolean(u.referredByUserId),
    );
    const totalReferralBonusCents = store.transactions
      .filter((t) => t.type === 'referral_bonus')
      .reduce((sum, t) => sum + t.amountCents, 0);

    res.json({
      balancesLocked: true,
      autoWithdrawEnabled: store.autoWithdrawEnabled,
      exchangeRateBrlPerUsd: currentBrlPerUsdRate,
      adminWalletBalanceCents: null,
      adminWalletUsdBalanceCents: null,
      adminTotalEarnedBrlCents: null,
      adminTotalEarnedUsdCents: null,
      adminEarnings: store.adminEarnings.slice(0, 120),
      adminWithdrawals: store.adminWithdrawals.slice(0, 60),
      adminBank: store.adminBank,
      users,
      transactions: store.transactions.slice(0, 150),
      violations: store.violations.slice(0, 150),
      referralStats: {
        totalInvitesSent: store.totalInvitesSent || 0,
        totalReferredSignups: referredPlayers.length,
        totalReferredDeposited: referredPlayers.filter((u) => Boolean(u.referralBonusPaid)).length,
        totalReferredPlayed: referredPlayers.filter(
          (u) => (u.matchesPlayed || 0) > 0 || u.wins + u.draws + u.losses > 0,
        ).length,
        totalReferralBonusCents,
      },
      stats: {
        totalUsers: users.length,
        bannedUsersCount,
        totalBalanceCents: null,
        totalDepositsCents: null,
        pendingWithdrawalsCount,
        autoApprovedWithdrawalsCount,
        activeRooms: rooms.size,
        onlineConnections: allSockets.size,
      },
    });
  });

  app.get('/api/admin/bank', requireAdminSession, (_req: AuthedRequest, res: Response) => {
    res.json({ adminBank: store.adminBank });
  });

  app.put('/api/admin/bank/brl', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const body = req.body as Partial<AdminBankBrl>;
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const cpf = typeof body.cpf === 'string' ? body.cpf.trim() : '';
    const bankName = typeof body.bankName === 'string' ? body.bankName.trim() : '';
    const agency = typeof body.agency === 'string' ? body.agency.trim() : '';
    const accountNumber = typeof body.accountNumber === 'string' ? body.accountNumber.trim() : '';
    const pixKey = typeof body.pixKey === 'string' ? body.pixKey.trim() : '';

    const cpfDigits = cpf.replace(/\D/g, '');
    if (fullName.length < 3 || fullName.length > 120) {
      res.status(400).json({ error: 'Informe seu nome completo (mínimo 3 caracteres).' });
      return;
    }
    if (cpfDigits.length !== 11) {
      res.status(400).json({ error: 'Informe um CPF válido com 11 dígitos.' });
      return;
    }
    if (bankName.length < 2 || bankName.length > 80) {
      res.status(400).json({ error: 'Informe o nome do banco.' });
      return;
    }
    if (agency.length < 2 || agency.length > 20) {
      res.status(400).json({ error: 'Informe a agência bancária.' });
      return;
    }
    if (accountNumber.length < 3 || accountNumber.length > 30) {
      res.status(400).json({ error: 'Informe o número da conta.' });
      return;
    }
    if (pixKey.length < 5 || pixKey.length > 140) {
      res.status(400).json({ error: 'Informe uma Chave Pix válida.' });
      return;
    }

    store.adminBank.brl = {
      fullName,
      cpf,
      bankName,
      agency,
      accountNumber,
      pixKey,
      updatedAt: new Date().toISOString(),
    };
    persistStore(store);
    res.json({ adminBank: store.adminBank });
  });

  app.put('/api/admin/bank/usd', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const body = req.body as Partial<AdminBankUsd>;
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const paypalEmail = typeof body.paypalEmail === 'string' ? body.paypalEmail.trim().toLowerCase() : '';
    const usBankName = typeof body.usBankName === 'string' ? body.usBankName.trim() : '';
    const routingNumber = typeof body.routingNumber === 'string' ? body.routingNumber.trim() : '';
    const accountNumber = typeof body.accountNumber === 'string' ? body.accountNumber.trim() : '';

    if (fullName.length < 3 || fullName.length > 120) {
      res.status(400).json({ error: 'Informe seu nome completo (mínimo 3 caracteres).' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalEmail) || paypalEmail.length > 140) {
      res.status(400).json({ error: 'Informe um e-mail do PayPal válido.' });
      return;
    }
    if (usBankName.length < 2 || usBankName.length > 80) {
      res.status(400).json({ error: 'Informe o nome do banco nos EUA.' });
      return;
    }
    const routingDigits = routingNumber.replace(/\D/g, '');
    if (routingDigits.length < 6 || routingDigits.length > 15) {
      res.status(400).json({ error: 'Informe um Routing Number válido (9 dígitos nos EUA).' });
      return;
    }
    if (accountNumber.length < 4 || accountNumber.length > 34) {
      res.status(400).json({ error: 'Informe o Account Number da conta nos EUA.' });
      return;
    }

    store.adminBank.usd = {
      fullName,
      paypalEmail,
      usBankName,
      routingNumber,
      accountNumber,
      updatedAt: new Date().toISOString(),
    };
    persistStore(store);
    res.json({ adminBank: store.adminBank });
  });

  app.post('/api/admin/wallet/withdraw', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const body = req.body as {
      amountCents?: unknown;
      currency?: unknown;
      paymentMethod?: unknown;
      pixKey?: unknown;
      paypalEmail?: unknown;
    };
    const amountCents = Number(body.amountCents);
    const currency: CurrencyCode = body.currency === 'USD' ? 'USD' : 'BRL';
    // Carteira Reais -> saque exclusivo via Pix; Carteira Dólar -> saque exclusivo via PayPal
    const paymentMethod: PaymentMethod = currency === 'USD' ? 'paypal' : 'pix';

    const savedBrl = store.adminBank.brl;
    const savedUsd = store.adminBank.usd;

    const pixKeyInput = typeof body.pixKey === 'string' ? body.pixKey.trim() : '';
    const paypalInput = typeof body.paypalEmail === 'string' ? body.paypalEmail.trim().toLowerCase() : '';
    const pixKey = pixKeyInput || savedBrl?.pixKey || '';
    const paypalEmail = paypalInput || savedUsd?.paypalEmail || '';

    const minCents = currency === 'USD' ? WITHDRAW_MIN_USD_CENTS : WITHDRAW_MIN_CENTS;
    const maxCents =
      currency === 'USD' ? Math.floor(WITHDRAW_MAX_CENTS / currentBrlPerUsdRate) : WITHDRAW_MAX_CENTS;

    if (!Number.isInteger(amountCents) || amountCents < minCents || amountCents > maxCents) {
      res.status(400).json({
        error:
          currency === 'USD'
            ? `Valor de saque em Dólar inválido. O mínimo é ${formatUsdServer(minCents)} e o máximo é ${formatUsdServer(maxCents)}.`
            : 'Valor de saque em Reais inválido. O mínimo é R$ 10,00 e o máximo é R$ 5.000,00.',
      });
      return;
    }

    let destination = '';
    let bankSummary: string | undefined;
    if (paymentMethod === 'pix') {
      if (pixKey.length < 5 || pixKey.length > 140) {
        res.status(400).json({
          error: 'Cadastre seu banco em "Meu Banco / Receber" ou informe uma chave Pix válida.',
        });
        return;
      }
      destination = pixKey;
      if (savedBrl) {
        bankSummary = `${savedBrl.bankName} · Ag ${savedBrl.agency} · Conta ${savedBrl.accountNumber} · ${savedBrl.fullName}`;
      }
    } else {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalEmail) || paypalEmail.length > 140) {
        res.status(400).json({
          error: 'Cadastre seu banco/PayPal em "Meu Banco / Receber" ou informe um e-mail do PayPal válido.',
        });
        return;
      }
      destination = paypalEmail;
      if (savedUsd) {
        bankSummary = `${savedUsd.usBankName} · Routing ${savedUsd.routingNumber} · Acc ${savedUsd.accountNumber} · ${savedUsd.fullName}`;
      }
    }

    if (currency === 'USD') {
      if (store.adminWalletUsdBalanceCents < amountCents) {
        res.status(400).json({ error: 'Saldo em $ Dólar insuficiente na Carteira do ADM.' });
        return;
      }
      store.adminWalletUsdBalanceCents -= amountCents;
    } else {
      if (store.adminWalletBalanceCents < amountCents) {
        res.status(400).json({ error: 'Saldo em R$ insuficiente na Carteira do ADM.' });
        return;
      }
      store.adminWalletBalanceCents -= amountCents;
    }

    const withdrawal: AdminWithdrawalEntry = {
      id: `ADMSAQ${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      currency,
      amountCents,
      paymentMethod,
      destination,
      bankSummary,
      status: 'completed',
      createdAt: new Date().toISOString(),
    };
    store.adminWithdrawals.unshift(withdrawal);
    if (store.adminWithdrawals.length > 200) {
      store.adminWithdrawals = store.adminWithdrawals.slice(0, 200);
    }
    persistStore(store);

    res.status(201).json({
      adminWalletBalanceCents: store.adminWalletBalanceCents,
      adminWalletUsdBalanceCents: store.adminWalletUsdBalanceCents,
      withdrawal,
      adminWithdrawals: store.adminWithdrawals.slice(0, 60),
    });
  });

  app.post('/api/admin/settings/auto-withdraw', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const body = req.body as { enabled?: unknown };
    if (typeof body.enabled !== 'boolean') {
      res.status(400).json({ error: 'Informe enabled (true ou false).' });
      return;
    }
    store.autoWithdrawEnabled = body.enabled;
    persistStore(store);
    res.json({ autoWithdrawEnabled: store.autoWithdrawEnabled });
  });

  app.post('/api/admin/users/:id/balance', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const target = store.users.find((u) => u.id === req.params.id);
    if (!target || target.role === 'admin' || target.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(404).json({ error: 'Jogador não encontrado.' });
      return;
    }
    const body = req.body as {
      deltaCents?: unknown;
      balanceCents?: unknown;
      withdrawDeltaCents?: unknown;
      withdrawBalanceCents?: unknown;
    };
    let appliedDelta = 0;
    let updatedAny = false;
    if (typeof body.balanceCents === 'number' && Number.isInteger(body.balanceCents)) {
      if (body.balanceCents < 0 || body.balanceCents > 100_000_000) {
        res.status(400).json({ error: 'Saldo de Fichas inválido.' });
        return;
      }
      appliedDelta = body.balanceCents - target.balanceCents;
      target.balanceCents = body.balanceCents;
      updatedAny = true;
    } else if (typeof body.deltaCents === 'number' && Number.isInteger(body.deltaCents)) {
      const next = target.balanceCents + body.deltaCents;
      if (next < 0 || next > 100_000_000) {
        res.status(400).json({ error: 'Saldo de Fichas resultante inválido.' });
        return;
      }
      appliedDelta = body.deltaCents;
      target.balanceCents = next;
      updatedAny = true;
    }

    if (typeof body.withdrawBalanceCents === 'number' && Number.isInteger(body.withdrawBalanceCents)) {
      if (body.withdrawBalanceCents < 0 || body.withdrawBalanceCents > 100_000_000) {
        res.status(400).json({ error: 'Saldo pra saque inválido.' });
        return;
      }
      target.withdrawBalanceCents = body.withdrawBalanceCents;
      updatedAny = true;
    } else if (typeof body.withdrawDeltaCents === 'number' && Number.isInteger(body.withdrawDeltaCents)) {
      const nextWithdraw = (target.withdrawBalanceCents || 0) + body.withdrawDeltaCents;
      if (nextWithdraw < 0 || nextWithdraw > 100_000_000) {
        res.status(400).json({ error: 'Saldo pra saque resultante inválido.' });
        return;
      }
      target.withdrawBalanceCents = nextWithdraw;
      updatedAny = true;
    }

    if (!updatedAny) {
      res.status(400).json({ error: 'Informe deltaCents, balanceCents, withdrawDeltaCents ou withdrawBalanceCents válidos.' });
      return;
    }

    if (appliedDelta !== 0) {
      const nowIso = new Date().toISOString();
      recordTransaction({
        id: `ADM${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        userId: target.id,
        userName: target.name,
        type: 'admin_adjust',
        amountCents: Math.abs(appliedDelta),
        status: 'completed',
        description: `Ajuste administrativo (${appliedDelta > 0 ? '+' : '-'}${formatBrlServer(Math.abs(appliedDelta))})`,
        createdAt: nowIso,
        processedAt: nowIso,
      });
    }

    persistStore(store);
    const supabaseSync = await syncProfileToSupabase(target);
    const publicUser = toPublicUser(target);
    sendToUserSockets(target.id, {
      type: 'wallet:credited',
      transactionId: `ADM_${Date.now()}`,
      amountCents: appliedDelta,
      balanceCents: publicUser.balanceCents,
      withdrawBalanceCents: publicUser.withdrawBalanceCents,
    });
    res.json({ user: publicUser, supabaseSync });
  });

  // ADM: Adicionar novo jogador
  app.post('/api/admin/users', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as {
      name?: unknown;
      email?: unknown;
      password?: unknown;
      points?: unknown;
    };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const rawPoints = body.points === undefined || body.points === '' ? 0 : Number(body.points);

    if (name.length < 2 || name.length > 40) {
      res.status(400).json({ error: 'Nome do jogador deve ter entre 2 e 40 caracteres.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Informe um e-mail válido.' });
      return;
    }
    if (email === ADMIN_EMAIL || REMOVED_LEGACY_ADMIN_EMAILS.has(email)) {
      res.status(403).json({ error: 'Este e-mail é reservado e não pode ser cadastrado como jogador.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'A senha inicial deve ter entre 6 e 128 caracteres.' });
      return;
    }
    if (!Number.isInteger(rawPoints) || rawPoints < 0 || rawPoints > 1_000_000) {
      res.status(400).json({ error: 'Pontos iniciais inválidos (informe um número inteiro entre 0 e 1.000.000).' });
      return;
    }
    if (store.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'Já existe um jogador cadastrado com este e-mail.' });
      return;
    }

    const newUser: UserRecord = {
      id: `usr_${crypto.randomBytes(6).toString('hex')}`,
      name,
      email,
      passwordHash: hashPassword(password),
      role: 'player',
      countryCode: 'BR',
      currency: 'BRL',
      preferredLanguage: 'pt',
      balanceCents: 0,
      withdrawBalanceCents: 0,
      referralCode: generateUniqueReferralCode(name, store.users),
      invitesSentCount: 0,
      matchesPlayed: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      pointsOffset: rawPoints,
      rulesAcceptedAt: null,
      abandonmentCount: 0,
      ban: null,
      createdAt: new Date().toISOString(),
    };

    store.users.push(newUser);
    persistStore(store);
    void syncProfileToSupabase(newUser);
    res.status(201).json({ user: toPublicUser(newUser) });
  });

  // ADM: Editar pontos do jogador (somente ranking)
  app.patch('/api/admin/users/:id/points', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const target = store.users.find((u) => u.id === req.params.id);
    if (!target || target.role === 'admin' || target.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(404).json({ error: 'Jogador não encontrado.' });
      return;
    }
    const body = (req.body || {}) as { points?: unknown };
    const nextPoints = Number(body.points);
    if (!Number.isInteger(nextPoints) || nextPoints < 0 || nextPoints > 1_000_000) {
      res.status(400).json({ error: 'Informe um número inteiro válido de pontos (entre 0 e 1.000.000).' });
      return;
    }
    const basePoints = target.wins * 3 + target.draws;
    target.pointsOffset = nextPoints - basePoints;
    persistStore(store);
    const supabaseSync = await updateSupabaseProfilePointsAndBalance({
      id: target.id,
      email: target.email,
      name: target.name,
      points: nextPoints,
      wins: target.wins,
      draws: target.draws,
      losses: target.losses,
      matchesPlayed: target.matchesPlayed,
    });
    res.json({ user: toPublicUser(target), supabaseSync });
  });

  // ADM: Editar Pontos (ranking) e Saldo em R$ separadamente sem misturar os dois
  app.patch('/api/admin/users/:id/edit', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const target = store.users.find((u) => u.id === req.params.id);
    if (!target || target.role === 'admin' || target.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(404).json({ error: 'Jogador não encontrado.' });
      return;
    }
    const body = (req.body || {}) as { points?: unknown; balanceCents?: unknown };
    const hasPoints = body.points !== undefined && body.points !== null && body.points !== '';
    const hasBalance =
      body.balanceCents !== undefined && body.balanceCents !== null && body.balanceCents !== '';

    if (!hasPoints && !hasBalance) {
      res.status(400).json({ error: 'Informe Pontos ou Saldo em R$ para atualizar.' });
      return;
    }

    let nextPoints: number | undefined;
    if (hasPoints) {
      const parsedPoints = Number(body.points);
      if (!Number.isInteger(parsedPoints) || parsedPoints < 0 || parsedPoints > 1_000_000) {
        res.status(400).json({ error: 'Informe um número inteiro válido de pontos (entre 0 e 1.000.000).' });
        return;
      }
      nextPoints = parsedPoints;
    }

    let nextBalanceCents: number | undefined;
    if (hasBalance) {
      const parsedBalance = Number(body.balanceCents);
      if (!Number.isInteger(parsedBalance) || parsedBalance < 0 || parsedBalance > 100_000_000) {
        res.status(400).json({ error: 'Informe um valor válido de Saldo em R$ (entre R$ 0,00 e R$ 1.000.000,00).' });
        return;
      }
      nextBalanceCents = parsedBalance;
    }

    // 1. Atualiza Pontos (somente ranking — nunca altera saldo)
    if (nextPoints !== undefined) {
      const basePoints = target.wins * 3 + target.draws;
      target.pointsOffset = nextPoints - basePoints;
    }

    // 2. Atualiza Saldo em R$ (somente saldo — nunca altera pontos)
    let balanceDelta = 0;
    if (nextBalanceCents !== undefined) {
      const currentUnified =
        Math.max(0, target.balanceCents || 0) + Math.max(0, target.withdrawBalanceCents || 0);
      balanceDelta = nextBalanceCents - currentUnified;
      target.balanceCents = nextBalanceCents;
      target.withdrawBalanceCents = 0;

      if (balanceDelta !== 0) {
        const nowIso = new Date().toISOString();
        recordTransaction({
          id: `ADM${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          userId: target.id,
          userName: target.name,
          type: 'admin_adjust',
          amountCents: Math.abs(balanceDelta),
          status: 'completed',
          description: `Ajuste ADM de Saldo (${balanceDelta > 0 ? '+' : '-'}${formatBrlServer(Math.abs(balanceDelta))})`,
          createdAt: nowIso,
          processedAt: nowIso,
        });
      }
    }

    persistStore(store);

    // Atualiza Pontos e Saldo separadamente no Supabase
    const supabaseSync = await updateSupabaseProfilePointsAndBalance({
      id: target.id,
      email: target.email,
      name: target.name,
      points: nextPoints,
      balanceCents: nextBalanceCents,
      wins: target.wins,
      draws: target.draws,
      losses: target.losses,
      matchesPlayed: target.matchesPlayed,
    });

    if (nextBalanceCents !== undefined && balanceDelta !== 0) {
      sendToUserSockets(target.id, {
        type: 'wallet:credited',
        transactionId: `ADM_${Date.now()}`,
        amountCents: balanceDelta,
        balanceCents: target.balanceCents,
        withdrawBalanceCents: target.balanceCents,
      });
    }

    res.json({ user: toPublicUser(target), supabaseSync });
  });

  // ADM: Remover jogador
  app.delete('/api/admin/users/:id', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const targetIdx = store.users.findIndex((u) => u.id === req.params.id);
    if (targetIdx === -1) {
      res.status(404).json({ error: 'Jogador não encontrado.' });
      return;
    }
    const target = store.users[targetIdx];
    if (target.role === 'admin' || target.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(403).json({ error: 'Não é permitido remover a conta administradora.' });
      return;
    }
    if (hasActiveMatchInProgress(target.id)) {
      res.status(409).json({ error: 'Não é possível remover este jogador enquanto ele estiver em uma partida ativa.' });
      return;
    }

    const activeSockets = userSockets.get(target.id);
    if (activeSockets) {
      for (const sock of activeSockets) {
        if (sock.readyState === WebSocket.OPEN) {
          sock.close(1000, 'Conta removida pelo administrador');
        }
      }
      userSockets.delete(target.id);
    }

    store.users.splice(targetIdx, 1);
    store.pushSubscriptions = store.pushSubscriptions.filter((s) => s.userId !== target.id);
    persistStore(store);
    res.json({ ok: true, removedUserId: target.id });
  });

  // Painel ADM Completo — Tempo real (KPIs, Lista de TODOS os usuários + saques individuais + caixa e taxas 10%)
  app.get('/api/admin/dashboard-control', requireAdminSession, async (_req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const [sbProfiles, sbComissoes, sbSaques] = await Promise.all([
      fetchAllSupabaseProfiles(),
      fetchSupabaseComissoes(),
      fetchSupabaseAdminSaques(),
    ]);

    // Merge & hydrate local store users + Supabase profiles (excluding ADM)
    if (Array.isArray(sbProfiles) && sbProfiles.length > 0) {
      for (const p of sbProfiles) {
        const emailLower = (p.email || '').trim().toLowerCase();
        if (!emailLower || emailLower === ADMIN_EMAIL || REMOVED_LEGACY_ADMIN_EMAILS.has(emailLower)) {
          continue;
        }
        hydrateUserFromSupabaseProfile(p);
      }
    }
    const usersByKey = new Map<string, UserRecord>();
    for (const u of store.users) {
      if (u.role === 'admin' || u.email.toLowerCase() === ADMIN_EMAIL) continue;
      usersByKey.set(u.id, u);
    }

    // Merge 10% commissions (`admin/taxas`)
    const mergedTaxas: Array<{
      id: string;
      userId: string;
      nome: string;
      email: string;
      loserName?: string;
      loserEmail?: string;
      winnerPointsDelta?: number;
      loserPointsDelta?: number;
      valorPartidaCents: number;
      valorTaxaCents: number;
      valorJogadorCents: number;
      gameName: string;
      createdAt: string;
    }> = [];
    const seenTaxKeys = new Set<string>();
    const addTaxa = (t: (typeof mergedTaxas)[number]) => {
      const dedupKey = `${t.email}|${t.valorPartidaCents}|${t.valorTaxaCents}|${t.createdAt.slice(0, 16)}`;
      if (seenTaxKeys.has(t.id) || seenTaxKeys.has(dedupKey)) return;
      seenTaxKeys.add(t.id);
      seenTaxKeys.add(dedupKey);
      mergedTaxas.push(t);
    };
    for (const c of store.commissions || []) {
      addTaxa({
        id: c.id,
        userId: c.id_jogador,
        nome: c.playerName || c.email.split('@')[0] || 'Jogador',
        email: (c.email || '').toLowerCase(),
        loserName: c.loserName,
        loserEmail: c.loserEmail,
        winnerPointsDelta: c.winnerPointsDelta,
        loserPointsDelta: c.loserPointsDelta,
        valorPartidaCents: c.totalPrizeCents,
        valorTaxaCents: c.commission10Cents,
        valorJogadorCents: c.playerPayout90Cents,
        gameName: c.gameName || 'Partida',
        createdAt: c.data,
      });
    }
    if (sbComissoes.ok) {
      for (const c of sbComissoes.items) {
        const matchedUser =
          Array.from(usersByKey.values()).find(
            (u) => u.id === c.id_jogador || u.email.toLowerCase() === (c.email || '').toLowerCase(),
          ) || null;
        addTaxa({
          id: c.id,
          userId: c.id_jogador,
          nome: matchedUser?.name || c.email.split('@')[0] || 'Jogador',
          email: (c.email || '').toLowerCase(),
          valorPartidaCents: Math.round(c.valor_total_premio * 100),
          valorTaxaCents: Math.round(c.valor_comissao_10 * 100),
          valorJogadorCents: Math.round(c.valor_jogador_90 * 100),
          gameName: 'Partida',
          createdAt: c.data,
        });
      }
    }
    mergedTaxas.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // Merge admin withdrawals to compute available `saldo_taxas`
    const seenAdminWithdrawIds = new Set<string>();
    const allAdminWithdraws: Array<{ id: string; amountCents: number; status: string; createdAt: string }> = [];
    for (const w of store.adminCommissionWithdrawals || []) {
      seenAdminWithdrawIds.add(w.id);
      allAdminWithdraws.push({
        id: w.id,
        amountCents: w.amountCents,
        status: w.status,
        createdAt: w.createdAt,
      });
    }
    if (sbSaques.ok) {
      for (const w of sbSaques.items) {
        if (!seenAdminWithdrawIds.has(w.id)) {
          seenAdminWithdrawIds.add(w.id);
          allAdminWithdraws.push({
            id: w.id,
            amountCents: w.amountCents,
            status: w.status,
            createdAt: w.createdAt,
          });
        }
      }
    }

    const totalTaxasGeradasCents = mergedTaxas.reduce((sum, t) => sum + t.valorTaxaCents, 0);
    const totalAdminWithdrawnCents = allAdminWithdraws.reduce((sum, w) => sum + w.amountCents, 0);
    const saldoTaxasCents =
      mergedTaxas.length > 0 || allAdminWithdraws.length > 0
        ? Math.max(0, totalTaxasGeradasCents - totalAdminWithdrawnCents)
        : Math.max(0, store.adminCommissionBalanceCents || 0);

    // Sync store.adminCommissionBalanceCents if needed
    if (store.adminCommissionBalanceCents !== saldoTaxasCents && (mergedTaxas.length > 0 || allAdminWithdraws.length > 0)) {
      store.adminCommissionBalanceCents = saldoTaxasCents;
    }

    const allWithdrawals = store.transactions.filter((t) => t.type === 'withdraw');
    const pendingWithdrawals = allWithdrawals.filter(
      (t) => t.status === 'pending' || t.status === 'auto_approved',
    );

    const controlUsers = Array.from(usersByKey.values())
      .map((u) => {
        const emailLower = u.email.toLowerCase();
        const userTxs = store.transactions.filter((t) => t.userId === u.id);
        const userWithdraws = userTxs
          .filter((t) => t.type === 'withdraw')
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .map((w) => ({
            id: w.id,
            amountCents: w.amountCents,
            status:
              w.status === 'approved'
                ? ('approved' as const)
                : w.status === 'rejected'
                  ? ('rejected' as const)
                  : ('pending' as const),
            paymentMethod: w.paymentMethod || 'pix',
            pixKey: w.pixKey || '',
            pixKeyType: w.pixKeyType || '',
            pixHolderName: w.pixHolderName || '',
            bankInfo: w.bankInfo || '',
            paypalEmail: w.paypalEmail || '',
            description: w.description,
            createdAt: w.createdAt,
            processedAt: w.processedAt || null,
          }));

        const lockedWithdrawCents = userWithdraws
          .filter((w) => w.status === 'pending')
          .reduce((sum, w) => sum + w.amountCents, 0);

        const betsTxCount = userTxs.filter((t) => t.type === 'bet').length;
        const wins = u.wins || 0;
        const losses = u.losses || 0;
        const draws = u.draws || 0;
        const matchesPlayed = Math.max(u.matchesPlayed || 0, wins + losses + draws, betsTxCount);

        const userTaxas = mergedTaxas.filter(
          (t) => t.userId === u.id || (t.email && t.email === emailLower),
        );
        const totalFeesGeneratedCents = userTaxas.reduce((sum, t) => sum + t.valorTaxaCents, 0);

        const wonFromTaxasCents = userTaxas.reduce((sum, t) => sum + t.valorJogadorCents, 0);
        const wonFromTxsCents = userTxs
          .filter((t) => t.type === 'bet_win')
          .reduce((sum, t) => sum + t.amountCents, 0);
        const totalWonCents = Math.max(wonFromTaxasCents, wonFromTxsCents);

        const unifiedBalanceCents =
          Math.max(0, u.balanceCents || 0) + Math.max(0, u.withdrawBalanceCents || 0);
        const { badge } = getPlayerRankAndBadge(u.id);

        return {
          id: u.id,
          name: u.name,
          email: u.email,
          avatarUrl: u.avatarUrl || null,
          badge,
          points: getUserPoints(u),
          balanceCents: unifiedBalanceCents,
          lockedWithdrawCents,
          matchesPlayed,
          wins,
          losses,
          draws,
          totalWonCents,
          totalFeesGeneratedCents,
          pendingWithdrawalsCount: userWithdraws.filter((w) => w.status === 'pending').length,
          withdrawals: userWithdraws,
          createdAt: u.createdAt,
        };
      })
      .sort((a, b) => {
        if (b.pendingWithdrawalsCount !== a.pendingWithdrawalsCount) {
          return b.pendingWithdrawalsCount - a.pendingWithdrawalsCount;
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

    const adminPixKey =
      (store.adminCaixaPixKey || '').trim() ||
      (store.adminBank.brl?.pixKey || '').trim() ||
      (store.adminSavedWallets[0]?.chavePix || '').trim() ||
      '';

    res.json({
      ok: true,
      serverTime: new Date().toISOString(),
      kpis: {
        saldoTaxasCents,
        totalTaxasGeradasCents,
        totalUsers: controlUsers.length,
        pendingWithdrawalsCount: pendingWithdrawals.length,
        pendingWithdrawalsAmountCents: pendingWithdrawals.reduce((s, t) => s + t.amountCents, 0),
      },
      caixa: {
        saldoTaxasCents,
        pixKey: adminPixKey,
        hasMercadoPagoToken: Boolean((process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim()),
      },
      users: controlUsers,
      taxas: mergedTaxas.slice(0, 200),
    });
  });

  // Salvar chave Pix cadastrada do ADM para `admin/caixa`
  app.put('/api/admin/caixa/pix-key', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as { pixKey?: unknown };
    const pixKey = typeof body.pixKey === 'string' ? body.pixKey.trim() : '';
    if (pixKey.length < 4 || pixKey.length > 160) {
      res.status(400).json({ error: 'Informe uma chave Pix válida (mínimo 4 caracteres).' });
      return;
    }
    store.adminCaixaPixKey = pixKey;
    if (store.adminBank.brl) {
      store.adminBank.brl.pixKey = pixKey;
      store.adminBank.brl.updatedAt = new Date().toISOString();
    }
    persistStore(store);
    res.json({ ok: true, pixKey });
  });

  // Saque automático das taxas do ADM (`sacarTaxasADM`) usando MERCADOPAGO_ACCESS_TOKEN de env var,
  // com devolução automática para `saldo_taxas` caso ocorra qualquer erro no Mercado Pago.
  async function handleSacarTaxasAdmAutomatico(req: AuthedRequest, res: Response): Promise<void> {
    const body = (req.body || {}) as { amountCents?: unknown; pixKey?: unknown };
    const amountCents = Number(body.amountCents);
    const pixKey = (
      typeof body.pixKey === 'string' && body.pixKey.trim()
        ? body.pixKey.trim()
        : (store.adminCaixaPixKey || store.adminBank.brl?.pixKey || '').trim()
    ).slice(0, 160);

    if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 100_000_000) {
      res.status(400).json({ error: 'Informe um valor válido para saque (mínimo R$ 1,00).' });
      return;
    }
    if (!pixKey || pixKey.length < 4) {
      res.status(400).json({ error: 'Cadastre ou informe sua chave Pix antes de sacar.' });
      return;
    }

    const [sbComissoes, sbSaques] = await Promise.all([
      fetchSupabaseComissoes(),
      fetchSupabaseAdminSaques(),
    ]);
    let effectiveBalance = Math.max(0, store.adminCommissionBalanceCents || 0);
    if (sbComissoes.ok || sbSaques.ok) {
      const localEarned = (store.commissions || []).reduce((s, c) => s + c.commission10Cents, 0);
      const sbEarned = sbComissoes.ok
        ? sbComissoes.items.reduce((s, c) => s + Math.round(c.valor_comissao_10 * 100), 0)
        : 0;
      const localWithdrawn = (store.adminCommissionWithdrawals || []).reduce(
        (s, w) => s + w.amountCents,
        0,
      );
      const sbWithdrawn = sbSaques.ok
        ? sbSaques.items.reduce((s, w) => s + w.amountCents, 0)
        : 0;
      const earned = Math.max(localEarned, sbEarned);
      const withdrawn = Math.max(localWithdrawn, sbWithdrawn);
      if (earned > 0 || withdrawn > 0) {
        effectiveBalance = Math.max(0, earned - withdrawn);
      }
    }

    if (amountCents > effectiveBalance) {
      res.status(400).json({ error: 'Saldo de taxas ADM (saldo_taxas) insuficiente para este saque.' });
      return;
    }

    // 1) Deduz primeiro de saldo_taxas
    const balanceBefore = effectiveBalance;
    store.adminCommissionBalanceCents = Math.max(0, balanceBefore - amountCents);
    persistStore(store);

    const mpToken = (process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
    if (!mpToken) {
      // Rollback garantido: devolve o valor para saldo_taxas
      store.adminCommissionBalanceCents = balanceBefore;
      persistStore(store);
      res.status(400).json({
        ok: false,
        refunded: true,
        saldoTaxasCents: store.adminCommissionBalanceCents,
        error:
          'Variável de ambiente MERCADOPAGO_ACCESS_TOKEN não configurada no servidor. O valor foi devolvido automaticamente para saldo_taxas.',
      });
      return;
    }

    const withdrawalRef = `AUTOADM_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    try {
      const mpRes = await fetch('https://api.mercadopago.com/v1/transaction-intent/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${mpToken}`,
          'X-Idempotency-Key': withdrawalRef,
        },
        body: JSON.stringify({
          external_reference: withdrawalRef,
          transaction_amount: Number((amountCents / 100).toFixed(2)),
          description: 'Saque automático taxas ADM — Reis da Dama',
          payment_method_id: 'pix',
          receiver_pix_key: pixKey,
        }),
      });
      const mpRaw = await mpRes.text();
      if (!mpRes.ok) {
        // Rollback garantido: devolve o valor para saldo_taxas
        store.adminCommissionBalanceCents = balanceBefore;
        persistStore(store);
        res.status(502).json({
          ok: false,
          refunded: true,
          saldoTaxasCents: store.adminCommissionBalanceCents,
          error: `Mercado Pago recusou o saque automático (HTTP ${mpRes.status}). Valor devolvido automaticamente para saldo_taxas.`,
          details: mpRaw.slice(0, 220),
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const destinationLabel = `Saque Automático Mercado Pago · PIX: ${pixKey}`;
      const sbInsert = await insertSupabaseAdminSaque({
        amountCents,
        destino: destinationLabel,
        status: 'pago',
      });

      const withdrawal: AdminCommissionWithdrawal = {
        id: sbInsert.ok && sbInsert.item ? sbInsert.item.id : withdrawalRef,
        amountCents,
        destinationType: 'carteira',
        destinationId: 'mercadopago_auto',
        destinationLabel,
        status: 'pago',
        createdAt: nowIso,
        paidAt: nowIso,
      };
      store.adminCommissionWithdrawals.unshift(withdrawal);
      if (store.adminWalletBalanceCents >= amountCents) {
        store.adminWalletBalanceCents -= amountCents;
      }
      persistStore(store);

      res.status(200).json({
        ok: true,
        refunded: false,
        saldoTaxasCents: store.adminCommissionBalanceCents,
        withdrawal,
      });
    } catch (err) {
      // Rollback garantido em qualquer falha de rede/execução
      store.adminCommissionBalanceCents = balanceBefore;
      persistStore(store);
      res.status(502).json({
        ok: false,
        refunded: true,
        saldoTaxasCents: store.adminCommissionBalanceCents,
        error: `Falha ao conectar com o Mercado Pago (${err instanceof Error ? err.message : 'erro de rede'}). Valor devolvido automaticamente para saldo_taxas.`,
      });
    }
  }

  app.post('/api/admin/taxas/sacar-automatico', requireAdminSession, (req: AuthedRequest, res: Response) => {
    void handleSacarTaxasAdmAutomatico(req, res);
  });
  app.post('/api/admin/sacarTaxasADM', requireAdminSession, (req: AuthedRequest, res: Response) => {
    void handleSacarTaxasAdmAutomatico(req, res);
  });

  // =========================================================================
  // PAINEL ADM — CARTEIRA ADM (SALDO BRL, HISTÓRICO E SAQUE PAYPAL PARA CONTA DESTINO)
  // Protegido estritamente por `requireAdminSession`.
  // =========================================================================
  let adminCarteiraWithdrawInFlight = false;

  app.get('/api/admin/carteira-adm', requireAdminSession, async (_req: AuthedRequest, res: Response) => {
    const carteira = ensureCarteiraAdmState();
    const ppConfig = getPayPalConfigStatus();
    const sbSnap = await fetchSupabaseCarteiraAdm();

    if (sbSnap.available) {
      if (typeof sbSnap.saldoCents === 'number') {
        carteira.saldoCents = sbSnap.saldoCents;
      }
      if (sbSnap.destinoEmail) {
        carteira.destinoEmail = sbSnap.destinoEmail;
      }
      if (Array.isArray(sbSnap.movimentacoes) && sbSnap.movimentacoes.length > 0) {
        const merged = new Map<string, CarteiraAdmMovementRecord>();
        for (const m of sbSnap.movimentacoes) merged.set(m.id, m);
        for (const m of carteira.movimentacoes) {
          if (!merged.has(m.id)) merged.set(m.id, m);
        }
        carteira.movimentacoes = Array.from(merged.values())
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, 300);
      }
      persistStore(store);
    }

    const totalEntradasCents = carteira.movimentacoes
      .filter((m) => m.tipo === 'entrada' && m.status === 'concluido')
      .reduce((acc, m) => acc + m.valorCents, 0);
    const totalSaidasCents = carteira.movimentacoes
      .filter((m) => m.tipo === 'saida' && m.status !== 'erro')
      .reduce((acc, m) => acc + m.valorCents, 0);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      saldoCents: carteira.saldoCents,
      totalEntradasCents,
      totalSaidasCents,
      destinoEmail: carteira.destinoEmail || ppConfig.defaultDestinationEmail || ADMIN_EMAIL,
      paypalConfigured: ppConfig.configured,
      paypalMode: ppConfig.mode,
      hasWebhookId: ppConfig.hasWebhookId,
      supabaseSynced: sbSnap.available,
      movimentacoes: carteira.movimentacoes,
    });
  });

  app.put('/api/admin/carteira-adm/destino', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as { destinoEmail?: unknown };
    const email = typeof body.destinoEmail === 'string' ? body.destinoEmail.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ ok: false, error: 'Informe um e-mail PayPal de destino válido.' });
      return;
    }
    const carteira = ensureCarteiraAdmState();
    carteira.destinoEmail = email;
    persistStore(store);
    await syncCarteiraAdmToSupabase({
      saldoCents: carteira.saldoCents,
      destinoEmail: carteira.destinoEmail,
    });
    res.json({ ok: true, destinoEmail: carteira.destinoEmail });
  });

  app.post('/api/admin/carteira-adm/test-paypal', requireAdminSession, async (_req: AuthedRequest, res: Response) => {
    const diag = await testPayPalLiveConnection();
    res.setHeader('Cache-Control', 'no-store');
    res.status(diag.ok ? 200 : 502).json(diag);
  });

  app.post('/api/admin/carteira-adm/sacar', requireAdminSession, async (req: AuthedRequest, res: Response) => {
    if (adminCarteiraWithdrawInFlight) {
      res.status(409).json({ ok: false, error: 'Já existe um saque em processamento. Aguarde alguns segundos.' });
      return;
    }
    const body = (req.body || {}) as { amountCents?: unknown; destinoEmail?: unknown };
    const amountCents = Math.round(Number(body.amountCents));
    if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 50_000_000) {
      res.status(400).json({ ok: false, error: 'Informe um valor válido de no mínimo R$ 1,00.' });
      return;
    }

    const carteira = ensureCarteiraAdmState();
    const destinoEmail = (
      typeof body.destinoEmail === 'string' && body.destinoEmail.trim()
        ? body.destinoEmail.trim()
        : carteira.destinoEmail || process.env.PAYPAL_DESTINO_EMAIL || ''
    ).toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destinoEmail)) {
      res.status(400).json({ ok: false, error: 'Configure um e-mail PayPal de destino válido antes de sacar.' });
      return;
    }
    if (amountCents > carteira.saldoCents) {
      res.status(400).json({
        ok: false,
        error: `Saldo insuficiente na Carteira ADM. Disponível: ${formatBrlServer(carteira.saldoCents)}.`,
      });
      return;
    }

    adminCarteiraWithdrawInFlight = true;
    const senderBatchId = `REIS_ADM_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();

    // Debita atomicamente antes de chamar o PayPal para evitar saque duplo concorrente
    carteira.saldoCents -= amountCents;
    carteira.destinoEmail = destinoEmail;
    persistStore(store);

    try {
      const payoutRes = await sendPayPalPayout({
        recipientEmail: destinoEmail,
        amountCents,
        currency: 'BRL',
        senderBatchId,
        note: `Saque Carteira ADM Reis da Dama (${formatBrlServer(amountCents)})`,
      });

      if (!payoutRes.ok) {
        // Estorno automático em caso de erro no PayPal
        carteira.saldoCents += amountCents;
        const failedMov: CarteiraAdmMovementRecord = {
          id: `CADM_ERR_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          tipo: 'saida',
          valorCents: amountCents,
          status: 'erro',
          destino: destinoEmail,
          referencia: senderBatchId,
          descricao: `Saque PayPal estornado automaticamente (${payoutRes.error || 'erro PayPal'})`,
          createdAt: nowIso,
        };
        carteira.movimentacoes.unshift(failedMov);
        persistStore(store);
        await syncCarteiraAdmToSupabase({
          saldoCents: carteira.saldoCents,
          destinoEmail: carteira.destinoEmail,
          movement: failedMov,
        });
        res.status(502).json({
          ok: false,
          refunded: true,
          saldoCents: carteira.saldoCents,
          error: `${payoutRes.error || 'Falha no envio via PayPal.'} O valor foi mantido/devolvido na Carteira ADM.`,
        });
        return;
      }

      const successMov: CarteiraAdmMovementRecord = {
        id: `CADM_OUT_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        tipo: 'saida',
        valorCents: amountCents,
        status: 'concluido',
        destino: destinoEmail,
        referencia: payoutRes.payoutBatchId || senderBatchId,
        descricao: `Saque PayPal enviado para ${destinoEmail}`,
        createdAt: nowIso,
      };
      carteira.movimentacoes.unshift(successMov);
      if (carteira.movimentacoes.length > 300) {
        carteira.movimentacoes = carteira.movimentacoes.slice(0, 300);
      }
      persistStore(store);
      await syncCarteiraAdmToSupabase({
        saldoCents: carteira.saldoCents,
        destinoEmail: carteira.destinoEmail,
        movement: successMov,
      });

      res.json({
        ok: true,
        payoutBatchId: payoutRes.payoutBatchId,
        batchStatus: payoutRes.batchStatus,
        saldoCents: carteira.saldoCents,
        movement: successMov,
        message: `Saque de ${formatBrlServer(amountCents)} enviado via PayPal para ${destinoEmail}.`,
      });
    } finally {
      adminCarteiraWithdrawInFlight = false;
    }
  });

  // SOMENTE O ADM autenticado (`requireAdminSession`) pode aprovar ou reprovar saques de jogadores.
  app.post('/api/admin/withdrawals/:id/approve', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as { adminPassword?: unknown };
    if (typeof body.adminPassword === 'string' && body.adminPassword.length > 0) {
      if (!verifySensitiveAdminPassword(req, res, body.adminPassword)) {
        return;
      }
    }
    const tx = store.transactions.find((t) => t.id === req.params.id && t.type === 'withdraw');
    if (!tx) {
      res.status(404).json({ error: 'Solicitação de saque não encontrada.' });
      return;
    }
    if (tx.status !== 'pending' && tx.status !== 'auto_approved') {
      res.status(400).json({ error: 'Este saque já foi finalizado ou recusado.' });
      return;
    }
    tx.status = 'approved';
    tx.payoutQueueStatus = 'paid';
    tx.processedAt = new Date().toISOString();
    if (tx.supabaseAdminSaqueId) {
      void markSupabaseAdminSaquePaid(tx.supabaseAdminSaqueId);
    }
    persistStore(store);
    const targetUser = store.users.find((u) => u.id === tx.userId);
    if (targetUser) {
      sendToUserSockets(targetUser.id, {
        type: 'wallet:withdraw_updated',
        transactionId: tx.id,
        status: 'approved',
        balanceCents: targetUser.balanceCents,
      });
    }
    res.json({ transaction: tx, user: targetUser ? toPublicUser(targetUser) : null });
  });

  app.post('/api/admin/withdrawals/:id/reject', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const tx = store.transactions.find((t) => t.id === req.params.id && t.type === 'withdraw');
    if (!tx) {
      res.status(404).json({ error: 'Solicitação de saque não encontrada.' });
      return;
    }
    if (tx.status !== 'pending' && tx.status !== 'auto_approved') {
      res.status(400).json({ error: 'Este saque já foi finalizado ou recusado.' });
      return;
    }
    tx.status = 'rejected';
    tx.payoutQueueStatus = undefined;
    tx.processedAt = new Date().toISOString();
    const targetUser = store.users.find((u) => u.id === tx.userId);
    if (targetUser) {
      // Devolve o valor travado diretamente para o SALDO unificado do jogador
      targetUser.balanceCents = (targetUser.balanceCents || 0) + tx.amountCents;
      targetUser.withdrawBalanceCents = 0;
      void syncProfileToSupabase(targetUser);
      sendToUserSockets(targetUser.id, {
        type: 'wallet:credited',
        transactionId: tx.id,
        amountCents: tx.amountCents,
        balanceCents: targetUser.balanceCents,
        withdrawBalanceCents: targetUser.balanceCents,
      });
    }
    persistStore(store);
    res.json({ transaction: tx, user: targetUser ? toPublicUser(targetUser) : null });
  });

  app.post('/api/admin/users/:id/ban', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const body = (req.body || {}) as {
      reason?: unknown;
      duration?: unknown;
      adminPassword?: unknown;
    };
    if (!verifySensitiveAdminPassword(req, res, body.adminPassword)) {
      return;
    }
    const target = store.users.find((u) => u.id === req.params.id);
    if (!target || target.role === 'admin' || target.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(404).json({ error: 'Jogador não encontrado.' });
      return;
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const rawDuration = typeof body.duration === 'string' ? body.duration.trim() : '';
    const allowedDurations: BanDuration[] = ['1d', '7d', '30d', 'permanent'];
    if (!allowedDurations.includes(rawDuration as BanDuration)) {
      res.status(400).json({ error: 'Tempo de banimento inválido. Escolha 1d, 7d, 30d ou permanent.' });
      return;
    }
    if (reason.length < 3 || reason.length > 200) {
      res.status(400).json({ error: 'Informe um motivo de banimento entre 3 e 200 caracteres.' });
      return;
    }
    const banInfo = applyBanToUser(target, rawDuration as BanDuration, reason, 'Administrador');
    res.json({ user: toPublicUser(target), ban: banInfo });
  });

  app.post('/api/admin/users/:id/unban', requireAdminSession, (req: AuthedRequest, res: Response) => {
    const target = store.users.find((u) => u.id === req.params.id);
    if (!target || target.role === 'admin' || target.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(404).json({ error: 'Jogador não encontrado.' });
      return;
    }
    target.ban = null;
    target.abandonmentCount = 0;
    persistStore(store);
    res.json({ user: toPublicUser(target) });
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.resolve(distDir, 'index.html');
  const rootIndexPath = path.resolve(process.cwd(), 'index.html');
  const hasDistBuild = fs.existsSync(distIndexPath);
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && hasDistBuild);

  const isSpaFallbackCandidate = (req: Request): boolean => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const reqPath = req.path || '/';
    if (reqPath === '/api' || reqPath.startsWith('/api/') || reqPath === '/ws' || reqPath.startsWith('/ws/')) {
      return false;
    }
    // Let missing static asset files (.js, .css, .png, .glb, etc.) 404 normally instead of returning HTML
    if (/\.[a-zA-Z0-9]{1,8}$/.test(reqPath) && !reqPath.endsWith('.html')) {
      return false;
    }
    return true;
  };

  // Ensure unmatched /api/* routes return JSON 404 instead of falling through to SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Rota da API não encontrada.' });
  });

  const mountStaticDist = () => {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      }),
    );
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (!isSpaFallbackCandidate(req)) {
        next();
        return;
      }
      if (fs.existsSync(distIndexPath)) {
        res.status(200);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.sendFile(distIndexPath);
      } else {
        res.status(503).send('Build em andamento. Tente novamente em instantes.');
      }
    });
  };

  if (!isProduction) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
      // Explicit Express SPA fallback after Vite middlewares (handles direct /adm navigation regardless of Accept headers)
      app.use(async (req: Request, res: Response, next: NextFunction) => {
        if (!isSpaFallbackCandidate(req)) {
          next();
          return;
        }
        try {
          const template = fs.readFileSync(rootIndexPath, 'utf-8');
          const html = await vite.transformIndexHtml(req.originalUrl, template);
          res
            .status(200)
            .set({
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store, no-cache, must-revalidate',
            })
            .end(html);
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
          next(err);
        }
      });
    } catch (viteErr) {
      console.warn('Vite middleware indisponível; usando build estático dist/:', viteErr);
      mountStaticDist();
    }
  } else {
    mountStaticDist();
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    if (SITE_MAINTENANCE_MODE) {
      try {
        ws.close(1013, SITE_MAINTENANCE_MESSAGE.slice(0, 120));
      } catch {
        ws.terminate();
      }
      return;
    }
    allSockets.add(ws);
    let attachedRoomId: string | null = null;
    let attachedSlot: TrucoSlot | null = null;
    let socketUserId: string | null = null;

    const registerSocketUser = (userId: string) => {
      if (socketUserId && socketUserId !== userId) {
        userSockets.get(socketUserId)?.delete(ws);
      }
      socketUserId = userId;
      let set = userSockets.get(userId);
      if (!set) {
        set = new Set<WebSocket>();
        userSockets.set(userId, set);
      }
      set.add(ws);
    };

    const getRealOnlinePlayers = () => getRealOnlinePlayersList();

    const broadcastPresenceSync = () => {
      broadcastPresenceGlobal();
    };

    const sendOnlineRooms = () => {
      ws.send(JSON.stringify({ type: 'room:list', rooms: getOpenRoomsSummary() }));
    };

    sendOnlineRooms();
    ws.send(JSON.stringify({ type: 'presence:sync', players: getRealOnlinePlayers() }));

    const leaveCurrentRoom = () => {
      if (!attachedRoomId || !attachedSlot) return;
      const room = rooms.get(attachedRoomId);
      if (room) {
        if (room.gameType === 'truco') {
          room.trucoSockets?.delete(attachedSlot);
          if (room.status === 'waiting') {
            room.trucoSeats = (room.trucoSeats || []).filter((s) => s.slot !== attachedSlot);
            if (room.trucoSeats.length === 0) {
              rooms.delete(room.id);
            } else {
              const firstSeated = room.trucoSeats[0];
              if (firstSeated && room.p1UserId !== firstSeated.userId) {
                room.p1UserId = firstSeated.userId;
                room.p1Name = firstSeated.name;
              }
              sendTrucoRoomEvent(room, 'match:state');
            }
            broadcastRoomList();
          } else if (room.status === 'playing' && !room.settled) {
            const seat = room.trucoSeats?.find((s) => s.slot === attachedSlot);
            const leavingUser = seat ? store.users.find((x) => x.id === seat.userId) : undefined;
            const leavingName = seat?.name || `Jogador ${attachedSlot}`;
            if (leavingUser) {
              recordViolation(
                leavingUser,
                'abandonment',
                `Abandonou partida de Truco Mineiro (Sala ${room.code})`,
              );
            }
            settleTrucoAbandonment(room, attachedSlot, `${leavingName} abandonou a mesa de Truco.`);
            if (!room.trucoSockets || room.trucoSockets.size === 0) {
              rooms.delete(room.id);
            }
          } else if (!room.trucoSockets || room.trucoSockets.size === 0) {
            rooms.delete(room.id);
          }
          attachedRoomId = null;
          attachedSlot = null;
          return;
        }

        if (room.gameType === 'domino') {
          const dSlot = (attachedSlot <= 4 ? attachedSlot : 1) as DominoSlot;
          room.dominoSockets?.delete(dSlot);
          if (room.status === 'waiting') {
            room.dominoSeats = (room.dominoSeats || []).filter((s) => s.slot !== dSlot);
            if (room.dominoSeats.length === 0) {
              rooms.delete(room.id);
            } else {
              // Ensure host metadata reflects a seated player if seat 1 left
              const firstSeated = room.dominoSeats[0];
              if (firstSeated && room.p1UserId !== firstSeated.userId) {
                room.p1UserId = firstSeated.userId;
                room.p1Name = firstSeated.name;
              }
              sendDominoRoomEvent(room, 'match:state');
            }
            broadcastRoomList();
          } else if (room.status === 'playing' && !room.settled) {
            const seat = room.dominoSeats?.find((s) => s.slot === dSlot);
            const leavingUser = seat ? store.users.find((x) => x.id === seat.userId) : undefined;
            const leavingName = seat?.name || `Jogador ${dSlot}`;
            if (leavingUser) {
              recordViolation(
                leavingUser,
                'abandonment',
                `Abandonou partida de Dominó Online (Sala ${room.code})`,
              );
            }
            settleDominoAbandonment(room, dSlot, `${leavingName} abandonou a mesa de Dominó.`);
            if (!room.dominoSockets || room.dominoSockets.size === 0) {
              rooms.delete(room.id);
            }
          } else if (!room.dominoSockets || room.dominoSockets.size === 0) {
            rooms.delete(room.id);
          }
          attachedRoomId = null;
          attachedSlot = null;
          return;
        }

        const slot2p: 1 | 2 = attachedSlot === 1 ? 1 : 2;
        room.sockets.delete(slot2p);
        if (room.status === 'waiting') {
          if (room.gameType === 'dama' && room.p1RpcStakePaid && room.stakeCents > 0) {
            const hostUser = store.users.find((x) => x.id === room.p1UserId);
            if (hostUser) {
              creditMatchPrizeInSupabase(
                hostUser,
                room.stakeCents,
                'bet_refund',
                `Estorno sala de Dama cancelada (Sala #${room.code})`,
              );
            }
          }
          rooms.delete(room.id);
          broadcastRoomList();
        } else if (room.status === 'playing' && !room.settled) {
          const leavingUserId = slot2p === 1 ? room.p1UserId : room.p2UserId;
          const leavingUser = leavingUserId ? store.users.find((x) => x.id === leavingUserId) : undefined;
          const leavingName = slot2p === 1 ? room.p1Name : room.p2Name || 'Jogador 2';
          const winner: 1 | 2 = slot2p === 1 ? 2 : 1;
          const reason = `${leavingName} abandonou a partida.`;
          if (room.velha) {
            room.velha.winnerSlot = winner;
            room.velha.winReason = reason;
          } else if (room.xadrez) {
            room.xadrez.winnerSlot = winner;
            room.xadrez.winReason = reason;
          } else if (room.dama) {
            room.dama.winnerSlot = winner;
            room.dama.winReason = reason;
          } else if (room.corrida) {
            room.corrida.winnerSlot = winner;
            room.corrida.winReason = reason;
          }
          if (leavingUser) {
            recordViolation(
              leavingUser,
              'abandonment',
              `Abandonou partida de ${gameLabel(room.gameType)} (Sala ${room.code})`,
            );
          }
          settleRoom(room, winner);
          if (room.sockets.size === 0) {
            rooms.delete(room.id);
          }
        } else if (room.sockets.size === 0) {
          rooms.delete(room.id);
        }
      }
      attachedRoomId = null;
      attachedSlot = null;
    };

    ws.on('message', async (raw: Buffer) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'auth:identify') {
        const token = typeof msg.token === 'string' ? msg.token : undefined;
        const user = await resolveUserFromBearerToken(token);
        if (!user) return;
        const ban = getActiveBan(user);
        if (ban) {
          ws.send(JSON.stringify({ type: 'auth:banned', error: BAN_MESSAGE, ban }));
          return;
        }
        const wasOnline = Boolean(userSockets.get(user.id)?.size);
        registerSocketUser(user.id);
        ws.send(
          JSON.stringify({
            type: 'invites:sync',
            invites: getPendingPlayInvitesForUser(user.id),
          }),
        );
        // Broadcast real presence sync & join event
        const realOnline = getRealOnlinePlayers();
        const syncPayload = JSON.stringify({ type: 'presence:sync', players: realOnline });
        const { badge: joinBadge, rankPosition: joinRank } = getPlayerRankAndBadge(user.id);
        const joinPayload =
          !wasOnline && user.role === 'player'
            ? JSON.stringify({
                type: 'presence:joined',
                player: {
                  id: user.id,
                  name: user.name,
                  avatarUrl: user.avatarUrl || null,
                  badge: joinBadge,
                  rankPosition: joinRank,
                  countryCode: user.countryCode || 'BR',
                  lang: normalizeLangCode(user.preferredLanguage),
                  wins: user.wins,
                },
              })
            : null;
        for (const client of allSockets) {
          if (client.readyState === WebSocket.OPEN) {
            client.send(syncPayload);
            if (joinPayload && client !== ws) {
              client.send(joinPayload);
            }
          }
        }
        return;
      }

      if (type === 'invite:send') {
        const token = typeof msg.token === 'string' ? msg.token : undefined;
        const sender = await resolveUserFromBearerToken(token);
        if (!sender || getActiveBan(sender)) return;
        const targetUserId = typeof msg.targetUserId === 'string' ? msg.targetUserId.trim() : '';
        if (!targetUserId || targetUserId === sender.id) return;
        const targetInStore = store.users.find((u) => u.id === targetUserId && u.role === 'player');
        if (targetInStore && getActiveBan(targetInStore)) return;
        const targetName =
          targetInStore?.name ||
          (typeof msg.targetUserName === 'string' && msg.targetUserName.trim()
            ? msg.targetUserName.trim().slice(0, 80)
            : 'Jogador');
        const rawGame = typeof msg.gameType === 'string' ? msg.gameType : 'dama';
        const gameType: OnlineGameType =
          rawGame === 'velha' ||
          rawGame === 'xadrez' ||
          rawGame === 'corrida' ||
          rawGame === 'downhill' ||
          rawGame === 'domino' ||
          rawGame === 'truco'
            ? rawGame
            : 'dama';
        const rawRoomCode = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const safeRoomCode = /^INV-[A-Z0-9]{6,16}$/.test(rawRoomCode)
          ? rawRoomCode
          : `INV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const rawRoomId = typeof msg.roomId === 'string' && msg.roomId.trim() ? msg.roomId.trim() : '';
        const rawInviteId = typeof msg.id === 'string' && msg.id.trim() ? msg.id.trim() : '';
        const nowMs = Date.now();
        const createdAt = new Date(nowMs).toISOString();
        const parsedExpiresMs =
          typeof msg.expiresAt === 'string' ? Date.parse(msg.expiresAt) : Number.NaN;
        const expiresAt =
          Number.isFinite(parsedExpiresMs) && parsedExpiresMs > nowMs
            ? new Date(Math.min(parsedExpiresMs, nowMs + 60_000)).toISOString()
            : new Date(nowMs + 60_000).toISOString();

        const inviteRec: PlayInviteRecord = {
          id: rawInviteId || rawRoomId || `inv_${crypto.randomBytes(6).toString('hex')}`,
          roomId: rawRoomId || rawInviteId || safeRoomCode,
          roomCode: safeRoomCode,
          fromUserId: sender.id,
          fromUserName: sender.name,
          toUserId: targetUserId,
          toUserName: targetName,
          gameType,
          status: 'pending',
          createdAt,
          expiresAt,
        };
        store.playInvites.unshift(inviteRec);
        if (store.playInvites.length > 200) store.playInvites.length = 200;
        persistStore(store);

        const invitePayload = {
          ...inviteRec,
          fromLang: normalizeLangCode(sender.preferredLanguage),
          toLang: normalizeLangCode(targetInStore?.preferredLanguage || 'pt'),
        };
        sendToUserSockets(targetUserId, { type: 'invite:received', invite: invitePayload });
        ws.send(JSON.stringify({ type: 'invite:sent', invite: invitePayload }));
        return;
      }

      if (type === 'invite:respond') {
        const token = typeof msg.token === 'string' ? msg.token : undefined;
        const responder = await resolveUserFromBearerToken(token);
        if (!responder || getActiveBan(responder)) return;
        const inviteId = typeof msg.inviteId === 'string' ? msg.inviteId.trim() : '';
        const action = msg.action === 'accept' ? 'accepted' : 'declined';
        const rec = store.playInvites.find(
          (i) => (i.id === inviteId || i.roomId === inviteId) && i.toUserId === responder.id,
        );

        if (rec) {
          const isExpired =
            rec.expiresAt && Number.isFinite(Date.parse(rec.expiresAt)) && Date.now() >= Date.parse(rec.expiresAt);
          if (action === 'accepted' && isExpired) {
            rec.status = 'expired';
            persistStore(store);
            const expiredPayload = {
              type: 'invite:updated',
              inviteId: rec.id,
              roomId: rec.roomId,
              roomCode: rec.roomCode,
              gameType: rec.gameType,
              fromUserId: rec.fromUserId,
              toUserId: rec.toUserId,
              toUserName: responder.name,
              status: 'expired',
            };
            sendToUserSockets(rec.fromUserId, expiredPayload);
            sendToUserSockets(responder.id, expiredPayload);
            return;
          }

          rec.status = action;
          persistStore(store);
          const updatePayload = {
            type: 'invite:updated',
            inviteId: rec.id,
            roomId: rec.roomId || rec.id,
            roomCode: rec.roomCode,
            gameType: rec.gameType,
            fromUserId: rec.fromUserId,
            toUserId: rec.toUserId,
            toUserName: responder.name,
            status: action,
          };
          sendToUserSockets(rec.fromUserId, updatePayload);
          sendToUserSockets(responder.id, updatePayload);
          return;
        }

        // Fallback if invite was created via Supabase Realtime directly without hitting WS memory
        const fallbackFromUserId = typeof msg.fromUserId === 'string' ? msg.fromUserId.trim() : '';
        const fallbackRoomCode =
          typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const fallbackGameType = typeof msg.gameType === 'string' ? msg.gameType : undefined;
        if (fallbackFromUserId && fallbackRoomCode && /^INV-[A-Z0-9]{6,16}$/.test(fallbackRoomCode)) {
          const updatePayload = {
            type: 'invite:updated',
            inviteId: inviteId || fallbackRoomCode,
            roomId: typeof msg.roomId === 'string' ? msg.roomId : inviteId || fallbackRoomCode,
            roomCode: fallbackRoomCode,
            gameType: fallbackGameType,
            fromUserId: fallbackFromUserId,
            toUserId: responder.id,
            toUserName: responder.name,
            status: action,
          };
          sendToUserSockets(fallbackFromUserId, updatePayload);
          sendToUserSockets(responder.id, updatePayload);
        }
        return;
      }

      if (type === 'chat:typing') {
        const token = typeof msg.token === 'string' ? msg.token : undefined;
        const user = await resolveUserFromBearerToken(token);
        if (!user || getActiveBan(user)) return;
        const isTyping = Boolean(msg.isTyping);
        const out = JSON.stringify({
          type: 'chat:typing',
          userId: user.id,
          userName: user.name,
          isTyping,
        });
        for (const client of allSockets) {
          if (client.readyState === WebSocket.OPEN && client !== ws) {
            client.send(out);
          }
        }
        return;
      }

      if (type === 'chat:send') {
        const token = typeof msg.token === 'string' ? msg.token : undefined;
        const user = await resolveUserFromBearerToken(token);
        const text = typeof msg.text === 'string' ? msg.text.trim() : '';
        if (!user || !text || text.length > 400) return;
        const ban = getActiveBan(user);
        if (ban) {
          ws.send(JSON.stringify({ type: 'auth:banned', error: BAN_MESSAGE, ban }));
          return;
        }
        if (containsProfanity(text)) {
          recordViolation(user, 'profanity', `Xingamento bloqueado no chat geral: "${text.slice(0, 80)}"`);
          ws.send(
            JSON.stringify({
              type: 'chat:blocked',
              error: 'Mensagem bloqueada por violar as regras',
            }),
          );
          return;
        }

        const message: ChatMessage = {
          id: `msg_${crypto.randomBytes(6).toString('hex')}`,
          userId: user.id,
          userName: user.name,
          role: user.role,
          text,
          lang: normalizeLangCode(msg.lang || user.preferredLanguage),
          createdAt: new Date().toISOString(),
        };
        store.chatMessages.push(message);
        if (store.chatMessages.length > 200) {
          store.chatMessages = store.chatMessages.slice(-200);
        }
        persistStore(store);

        const out = JSON.stringify({ type: 'chat:message', message });
        for (const client of allSockets) {
          if (client.readyState === WebSocket.OPEN) {
            client.send(out);
          }
        }
        return;
      }

      if (type === 'room:list') {
        sendOnlineRooms();
        return;
      }

      if (type === 'room:create') {
        const token = typeof msg.token === 'string' ? msg.token : undefined;
        const user = await resolveUserFromBearerToken(token);
        if (!user) {
          ws.send(JSON.stringify({ type: 'room:error', error: 'Faça login e escolha sua aposta para jogar.' }));
          return;
        }
        const ban = getActiveBan(user);
        if (ban) {
          ws.send(JSON.stringify({ type: 'auth:banned', error: BAN_MESSAGE, ban }));
          return;
        }
        if (user.role === 'admin' || user.email.toLowerCase() === ADMIN_EMAIL) {
          ws.send(JSON.stringify({ type: 'room:error', error: 'Conta ADM não participa como jogador.' }));
          return;
        }
        if (!user.rulesAcceptedAt) {
          ws.send(
            JSON.stringify({
              type: 'room:error',
              code: 'RULES_REQUIRED',
              error: 'Aceite as Regras da Plataforma antes de jogar.',
            }),
          );
          return;
        }

        if (
          msg.gameType !== 'velha' &&
          msg.gameType !== 'xadrez' &&
          msg.gameType !== 'dama' &&
          msg.gameType !== 'corrida' &&
          msg.gameType !== 'downhill' &&
          msg.gameType !== 'domino' &&
          msg.gameType !== 'truco'
        ) {
          ws.send(
            JSON.stringify({
              type: 'room:error',
              error:
                'Jogo inválido. Jogos disponíveis: Jogo da Velha, Xadrez, Dama, Corrida 3D, Downhill 3D, Dominó e Truco.',
            }),
          );
          return;
        }
        const gameType: OnlineGameType = msg.gameType;
        const dominoMode: DominoMode =
          msg.dominoMode === '2v2' ? '2v2' : msg.dominoMode === '4p_free' ? '4p_free' : '1v1';
        const trucoMode: TrucoMode =
          msg.trucoMode === '3v3' ? '3v3' : msg.trucoMode === '2v2' ? '2v2' : '1v1';
        const maxPlayers: 2 | 4 | 6 =
          gameType === 'truco'
            ? getTrucoMaxPlayers(trucoMode)
            : gameType === 'domino'
              ? getDominoMaxPlayers(dominoMode)
              : 2;
        if (msg.mode && msg.mode !== 'online') {
          ws.send(
            JSON.stringify({
              type: 'room:error',
              error: 'Modo Arena/treino desativado. Jogue apenas contra jogadores reais online com valor real.',
            }),
          );
          return;
        }
        const stakeCents = Math.round(Number(msg.stakeCents));
        const creatorCurrency: 'BRL' | 'USD' =
          msg.stakeCurrency === 'USD'
            ? 'USD'
            : msg.stakeCurrency === 'BRL'
              ? 'BRL'
              : user.currency === 'BRL'
                ? 'BRL'
                : 'USD';

        // Matchmaking Global: valida o valor mínimo unificado pela moeda do criador
        // (R$ 2,00 para BRL ou US$ 5,00 para USD, convertido proporcionalmente para o saldo canônico em centavos BRL)
        const minRequiredBrlCents =
          creatorCurrency === 'USD'
            ? Math.max(
                GLOBAL_MIN_STAKE_BRL_CENTS,
                usdCentsToBrlCents(GLOBAL_MIN_STAKE_USD_CENTS) - 2,
              )
            : GLOBAL_MIN_STAKE_BRL_CENTS;
        const maxAllowedBrlCents =
          creatorCurrency === 'USD'
            ? Math.max(GLOBAL_MAX_STAKE_BRL_CENTS, usdCentsToBrlCents(GLOBAL_MAX_STAKE_USD_CENTS))
            : GLOBAL_MAX_STAKE_BRL_CENTS;

        if (
          !Number.isInteger(stakeCents) ||
          stakeCents < minRequiredBrlCents ||
          stakeCents > maxAllowedBrlCents
        ) {
          if (Number.isFinite(stakeCents) && stakeCents <= 0) {
            recordViolation(user, 'fraud', `Tentativa de criar sala com aposta adulterada (${stakeCents})`);
          }
          const minDisplay =
            creatorCurrency === 'USD'
              ? formatUsdServer(GLOBAL_MIN_STAKE_USD_CENTS)
              : formatBrlServer(GLOBAL_MIN_STAKE_BRL_CENTS);
          ws.send(
            JSON.stringify({
              type: 'room:error',
              error: `Entrada mínima obrigatória: ${minDisplay} (${formatBrlServer(GLOBAL_MIN_STAKE_BRL_CENTS)} em Real / ${formatUsdServer(GLOBAL_MIN_STAKE_USD_CENTS)} em Dólar).`,
            }),
          );
          return;
        }
        const p1PaidViaRpc = gameType === 'dama' && msg.rpcStakePaid === true;
        if (p1PaidViaRpc) {
          const liveAfterRpc = await getSupabaseSaldoFichasCents(user.id, user.email);
          const rpcCents =
            typeof msg.rpcNewBalanceCents === 'number' && Number.isFinite(msg.rpcNewBalanceCents)
              ? Math.max(0, Math.round(msg.rpcNewBalanceCents))
              : null;
          if (liveAfterRpc !== null) {
            user.balanceCents = liveAfterRpc;
            user.withdrawBalanceCents = liveAfterRpc;
          } else if (rpcCents !== null) {
            user.balanceCents = rpcCents;
            user.withdrawBalanceCents = rpcCents;
          }
          persistStore(store);
        } else {
          const stakeCheck = await syncAndVerifyStakeInSupabase(user, stakeCents);
          if (!stakeCheck.ok) {
            const gLabel = gameLabel(gameType);
            ws.send(
              JSON.stringify({
                type: 'room:error',
                code: 'INSUFFICIENT_BALANCE',
                error: `Saldo insuficiente para apostar ${formatMoneyServer(stakeCents, user.currency)}. Recarregue sua carteira para criar a sala de ${gLabel}.`,
              }),
            );
            return;
          }
        }
        if (typeof msg.lang === 'string') {
          user.preferredLanguage = normalizeLangCode(msg.lang);
        }
        registerSocketUser(user.id);
        leaveCurrentRoom();

        const roomId = `rm_${crypto.randomBytes(4).toString('hex')}`;
        const code = Math.floor(1000 + Math.random() * 9000).toString();
        const nowIso = new Date().toISOString();

        if (p1PaidViaRpc && stakeCents > 0) {
          store.transactions.unshift({
            id: `BET${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            userId: user.id,
            userName: user.name,
            type: 'bet',
            amountCents: stakeCents,
            status: 'completed',
            description: `Aposta Dama (Sala #${code})`,
            createdAt: nowIso,
            processedAt: nowIso,
          });
          persistStore(store);
        }

        const room: GameRoom = {
          id: roomId,
          code,
          gameType,
          mode: 'online',
          stakeCents,
          payoutCents: computePayoutCents(
            stakeCents,
            gameType === 'domino' || gameType === 'truco' ? maxPlayers : 2,
          ),
          status: 'waiting',
          winnerSlot: null,
          settled: false,
          createdAt: nowIso,
          p1UserId: user.id,
          p1Name: user.name,
          p2UserId: null,
          p2Name: null,
          sockets: new Map([[1, ws]]),
          decisionSecondsLeft: gameType === 'domino' || gameType === 'truco' ? 25 : 15,
          timeoutsP1: 0,
          timeoutsP2: 0,
          lastTurnTickAt: Date.now(),
          goodMoveEvent: null,
          timeoutNotice: null,
          drawOfferFromSlot: null,
          p1RpcStakePaid: p1PaidViaRpc,
          rpcBetHandled: p1PaidViaRpc,
          dama:
            gameType === 'dama'
              ? {
                  board: createInitialDamaBoard(),
                  turn: 1,
                  mustContinueFrom: null,
                  redCount: 12,
                  blackCount: 12,
                  winnerSlot: null,
                  winReason: null,
                }
              : undefined,
          velha: gameType === 'velha' ? createInitialVelhaState(user.id, null, false) : undefined,
          xadrez: gameType === 'xadrez' ? createInitialChessState() : undefined,
          corrida:
            gameType === 'corrida' || gameType === 'downhill'
              ? {
                  totalLaps: gameType === 'downhill' ? 1 : 3,
                  countdownStartAt: null,
                  raceStartAt: null,
                  p1Lap: 1,
                  p2Lap: 1,
                  p1Progress: 0,
                  p2Progress: 0,
                  p1FinishMs: null,
                  p2FinishMs: null,
                  winnerSlot: null,
                  winReason: null,
                }
              : undefined,
          ...(gameType === 'domino'
            ? {
                dominoMode,
                maxPlayers,
                dominoSeats: [{ slot: 1 as DominoSlot, userId: user.id, name: user.name }],
                dominoSockets: new Map<DominoSlot, WebSocket>([[1, ws]]),
                dominoTimeouts: {},
              }
            : {}),
          ...(gameType === 'truco'
            ? {
                trucoMode,
                maxPlayers,
                trucoSeats: [{ slot: 1 as TrucoSlot, userId: user.id, name: user.name }],
                trucoSockets: new Map<TrucoSlot, WebSocket>([[1, ws]]),
                trucoTimeouts: {},
              }
            : {}),
        };

        rooms.set(roomId, room);
        attachedRoomId = roomId;
        attachedSlot = 1;

        ws.send(
          JSON.stringify({
            type: 'room:joined',
            slot: 1,
            room: serializeRoom(room, 1),
            serverNow: Date.now(),
            userBalanceCents: user.balanceCents,
          }),
        );
        broadcastRoomList();
        return;
      }

      if (type === 'room:join') {
        const token = typeof msg.token === 'string' ? msg.token : undefined;
        const user = await resolveUserFromBearerToken(token);
        if (!user) {
          ws.send(JSON.stringify({ type: 'room:error', error: 'Faça login para entrar em uma partida apostada.' }));
          return;
        }
        const ban = getActiveBan(user);
        if (ban) {
          ws.send(JSON.stringify({ type: 'auth:banned', error: BAN_MESSAGE, ban }));
          return;
        }
        if (user.role === 'admin' || user.email.toLowerCase() === ADMIN_EMAIL) {
          ws.send(JSON.stringify({ type: 'room:error', error: 'Conta ADM não participa como jogador.' }));
          return;
        }
        if (!user.rulesAcceptedAt) {
          ws.send(
            JSON.stringify({
              type: 'room:error',
              code: 'RULES_REQUIRED',
              error: 'Aceite as Regras da Plataforma antes de jogar.',
            }),
          );
          return;
        }

        const code = typeof msg.code === 'string' ? msg.code.trim() : '';
        const upperCode = code.toUpperCase();
        const gameType = typeof msg.gameType === 'string' ? msg.gameType : undefined;
        const room = Array.from(rooms.values()).find(
          (r) =>
            (r.code.toUpperCase() === upperCode || r.id.toUpperCase() === upperCode) &&
            r.mode === 'online' &&
            r.status === 'waiting' &&
            (!gameType || r.gameType === gameType),
        );
        if (!room) {
          // Check if user is re-entering an already active invited room
          const activeInvitedRoom = /^INV-[A-Z0-9]{6,16}$/.test(upperCode)
            ? Array.from(rooms.values()).find(
                (r) =>
                  (r.code.toUpperCase() === upperCode || r.id.toUpperCase() === upperCode) &&
                  r.status === 'playing' &&
                  (r.p1UserId === user.id || r.p2UserId === user.id),
              )
            : undefined;
          if (activeInvitedRoom) {
            const slot: 1 | 2 = activeInvitedRoom.p1UserId === user.id ? 1 : 2;
            registerSocketUser(user.id);
            activeInvitedRoom.sockets.set(slot, ws);
            attachedRoomId = activeInvitedRoom.id;
            attachedSlot = slot;
            ws.send(
              JSON.stringify({
                type: 'room:joined',
                slot,
                room: serializeRoom(activeInvitedRoom, slot),
                serverNow: Date.now(),
                userBalanceCents: user.balanceCents,
              }),
            );
            return;
          }

          // Auto-bootstrap shared invited room (`INV-...`) for the first arriving player
          // so the second player redirected moments later joins slot 2 on the exact same board!
          const validInvitedGameType =
            gameType === 'velha' ||
            gameType === 'xadrez' ||
            gameType === 'dama' ||
            gameType === 'corrida' ||
            gameType === 'downhill' ||
            gameType === 'domino' ||
            gameType === 'truco'
              ? gameType
              : null;

          if (/^INV-[A-Z0-9]{6,16}$/.test(upperCode) && validInvitedGameType) {
            const p1PaidViaRpc = validInvitedGameType === 'dama' && msg.rpcStakePaid === true;
            const requestedRpcStake = Number(msg.rpcStakeCents);
            const defaultInvitedStake =
              user.currency === 'USD'
                ? Math.max(GLOBAL_MIN_STAKE_BRL_CENTS, usdCentsToBrlCents(GLOBAL_MIN_STAKE_USD_CENTS))
                : GLOBAL_MIN_STAKE_BRL_CENTS;
            const invitedStakeCents =
              p1PaidViaRpc && Number.isInteger(requestedRpcStake) && requestedRpcStake >= GLOBAL_MIN_STAKE_BRL_CENTS
                ? requestedRpcStake
                : defaultInvitedStake;

            if (p1PaidViaRpc) {
              const liveAfterRpc = await getSupabaseSaldoFichasCents(user.id, user.email);
              const rpcCents =
                typeof msg.rpcNewBalanceCents === 'number' && Number.isFinite(msg.rpcNewBalanceCents)
                  ? Math.max(0, Math.round(msg.rpcNewBalanceCents))
                  : null;
              if (liveAfterRpc !== null) {
                user.balanceCents = liveAfterRpc;
                user.withdrawBalanceCents = liveAfterRpc;
              } else if (rpcCents !== null) {
                user.balanceCents = rpcCents;
                user.withdrawBalanceCents = rpcCents;
              }
              persistStore(store);
            } else {
              const stakeCheck = await syncAndVerifyStakeInSupabase(user, invitedStakeCents);
              if (!stakeCheck.ok) {
                const gLabel = gameLabel(validInvitedGameType);
                ws.send(
                  JSON.stringify({
                    type: 'room:error',
                    code: 'INSUFFICIENT_BALANCE',
                    error: `Saldo insuficiente para entrar na sala convidada de ${gLabel} (${formatMoneyServer(invitedStakeCents, user.currency)}). Recarregue sua carteira.`,
                  }),
                );
                return;
              }
            }

            if (typeof msg.lang === 'string') {
              user.preferredLanguage = normalizeLangCode(msg.lang);
            }
            registerSocketUser(user.id);
            leaveCurrentRoom();

            const nowIso = new Date().toISOString();
            const invitedRoom: GameRoom = {
              id: upperCode,
              code: upperCode,
              gameType: validInvitedGameType,
              mode: 'online',
              stakeCents: invitedStakeCents,
              payoutCents: computePayoutCents(invitedStakeCents, 2),
              status: 'waiting',
              winnerSlot: null,
              settled: false,
              createdAt: nowIso,
              p1UserId: user.id,
              p1Name: user.name,
              p2UserId: null,
              p2Name: null,
              sockets: new Map([[1, ws]]),
              decisionSecondsLeft:
                validInvitedGameType === 'domino' || validInvitedGameType === 'truco' ? 25 : 15,
              timeoutsP1: 0,
              timeoutsP2: 0,
              lastTurnTickAt: Date.now(),
              goodMoveEvent: null,
              timeoutNotice: null,
              drawOfferFromSlot: null,
              p1RpcStakePaid: p1PaidViaRpc,
              rpcBetHandled: p1PaidViaRpc,
              dama:
                validInvitedGameType === 'dama'
                  ? {
                      board: createInitialDamaBoard(),
                      turn: 1,
                      mustContinueFrom: null,
                      redCount: 12,
                      blackCount: 12,
                      winnerSlot: null,
                      winReason: null,
                    }
                  : undefined,
              velha:
                validInvitedGameType === 'velha'
                  ? createInitialVelhaState(user.id, null, false)
                  : undefined,
              xadrez: validInvitedGameType === 'xadrez' ? createInitialChessState() : undefined,
              corrida:
                validInvitedGameType === 'corrida' || validInvitedGameType === 'downhill'
                  ? {
                      totalLaps: validInvitedGameType === 'downhill' ? 1 : 3,
                      countdownStartAt: null,
                      raceStartAt: null,
                      p1Lap: 1,
                      p2Lap: 1,
                      p1Progress: 0,
                      p2Progress: 0,
                      p1FinishMs: null,
                      p2FinishMs: null,
                      winnerSlot: null,
                      winReason: null,
                    }
                  : undefined,
              ...(validInvitedGameType === 'domino'
                ? {
                    dominoMode: '1v1' as DominoMode,
                    maxPlayers: 2 as const,
                    dominoSeats: [{ slot: 1 as DominoSlot, userId: user.id, name: user.name }],
                    dominoSockets: new Map<DominoSlot, WebSocket>([[1, ws]]),
                    dominoTimeouts: {},
                  }
                : {}),
              ...(validInvitedGameType === 'truco'
                ? {
                    trucoMode: '1v1' as TrucoMode,
                    maxPlayers: 2 as const,
                    trucoSeats: [{ slot: 1 as TrucoSlot, userId: user.id, name: user.name }],
                    trucoSockets: new Map<TrucoSlot, WebSocket>([[1, ws]]),
                    trucoTimeouts: {},
                  }
                : {}),
            };

            rooms.set(invitedRoom.id, invitedRoom);
            attachedRoomId = invitedRoom.id;
            attachedSlot = 1;

            ws.send(
              JSON.stringify({
                type: 'room:joined',
                slot: 1,
                room: serializeRoom(invitedRoom, 1),
                serverNow: Date.now(),
                userBalanceCents: user.balanceCents,
              }),
            );
            broadcastRoomList();
            return;
          }

          if (gameType === 'dama' && msg.rpcStakePaid === true) {
            const refundCents = Number(msg.rpcStakeCents);
            if (Number.isInteger(refundCents) && refundCents > 0) {
              creditMatchPrizeInSupabase(
                user,
                refundCents,
                'bet_refund',
                `Estorno sala de Dama indisponível (${code})`,
              );
            }
          }
          ws.send(JSON.stringify({ type: 'room:error', error: 'Sala não encontrada ou já iniciada.' }));
          return;
        }
        if (room.gameType === 'truco') {
          const seats = room.trucoSeats || [];
          const maxPlayers = room.maxPlayers || 2;
          if (seats.some((s) => s.userId === user.id)) {
            ws.send(JSON.stringify({ type: 'room:error', error: 'Você já está sentado nesta mesa de Truco.' }));
            return;
          }
          const trucoJoinCheck = await syncAndVerifyStakeInSupabase(user, room.stakeCents);
          if (!trucoJoinCheck.ok) {
            ws.send(
              JSON.stringify({
                type: 'room:error',
                code: 'INSUFFICIENT_BALANCE',
                error: `Saldo insuficiente para apostar ${formatMoneyServer(room.stakeCents, user.currency)}. Recarregue sua carteira para entrar no Truco.`,
              }),
            );
            return;
          }
          let openSlot: TrucoSlot | null = null;
          for (let s = 1; s <= maxPlayers; s++) {
            const candidate = s as TrucoSlot;
            if (!seats.some((x) => x.slot === candidate)) {
              openSlot = candidate;
              break;
            }
          }
          if (!openSlot) {
            ws.send(JSON.stringify({ type: 'room:error', error: 'A mesa de Truco já está completa.' }));
            return;
          }

          if (typeof msg.lang === 'string') {
            user.preferredLanguage = normalizeLangCode(msg.lang);
          }
          registerSocketUser(user.id);
          leaveCurrentRoom();

          seats.push({ slot: openSlot, userId: user.id, name: user.name });
          room.trucoSeats = seats;
          if (!room.trucoSockets) room.trucoSockets = new Map();
          room.trucoSockets.set(openSlot, ws);
          if (openSlot === 2) {
            room.p2UserId = user.id;
            room.p2Name = user.name;
          }
          attachedRoomId = room.id;
          attachedSlot = openSlot;

          const nowServerMs = Date.now();
          if (seats.length < maxPlayers) {
            ws.send(
              JSON.stringify({
                type: 'room:joined',
                slot: openSlot,
                room: serializeRoom(room, openSlot),
                serverNow: nowServerMs,
                userBalanceCents: user.balanceCents,
              }),
            );
            sendTrucoRoomEvent(room, 'match:state');
            broadcastRoomList();
            return;
          }

          // All seats filled — verify every seated player in Supabase `profiles.saldo_fichas` and deduct atomically
          const seatedUsers: UserRecord[] = [];
          for (const s of seats) {
            const u = store.users.find((x) => x.id === s.userId);
            if (!u) {
              room.trucoSeats = seats.filter((x) => x.slot !== openSlot);
              room.trucoSockets.delete(openSlot);
              attachedRoomId = null;
              attachedSlot = null;
              ws.send(
                JSON.stringify({
                  type: 'room:error',
                  error: `${s.name} não está mais disponível para iniciar a partida de Truco.`,
                }),
              );
              sendTrucoRoomEvent(room, 'match:state');
              broadcastRoomList();
              return;
            }
            seatedUsers.push(u);
          }

          const trucoDebit = await debitMatchStakeForUsers(
            seatedUsers,
            room.stakeCents,
            `Aposta Truco Mineiro (Sala #${room.code})`,
          );
          if (!trucoDebit.ok) {
            room.trucoSeats = seats.filter((x) => x.slot !== openSlot);
            room.trucoSockets.delete(openSlot);
            attachedRoomId = null;
            attachedSlot = null;
            ws.send(
              JSON.stringify({
                type: 'room:error',
                code: 'INSUFFICIENT_BALANCE',
                error:
                  trucoDebit.error ||
                  'Saldo insuficiente na tabela profiles para iniciar a partida de Truco.',
              }),
            );
            sendTrucoRoomEvent(room, 'match:state');
            broadcastRoomList();
            return;
          }

          const seatNames = getTrucoSeatNames(room);
          room.truco = createInitialTrucoState(room.trucoMode || '1v1', seatNames);
          room.status = 'playing';
          room.decisionSecondsLeft = 25;
          room.trucoTimeouts = {};
          room.timeoutNotice = null;

          ws.send(
            JSON.stringify({
              type: 'room:joined',
              slot: openSlot,
              room: serializeRoom(room, openSlot),
              serverNow: nowServerMs,
              userBalanceCents: user.balanceCents,
            }),
          );
          sendTrucoRoomEvent(room, 'match:started', { serverNow: nowServerMs });
          broadcastRoomList();
          return;
        }

        if (room.gameType === 'domino') {
          const seats = room.dominoSeats || [];
          const maxPlayers = room.maxPlayers || 2;
          if (seats.some((s) => s.userId === user.id)) {
            ws.send(JSON.stringify({ type: 'room:error', error: 'Você já está sentado nesta mesa de Dominó.' }));
            return;
          }
          const dominoJoinCheck = await syncAndVerifyStakeInSupabase(user, room.stakeCents);
          if (!dominoJoinCheck.ok) {
            ws.send(
              JSON.stringify({
                type: 'room:error',
                code: 'INSUFFICIENT_BALANCE',
                error: `Saldo insuficiente para apostar ${formatMoneyServer(room.stakeCents, user.currency)}. Recarregue sua carteira para entrar no Dominó.`,
              }),
            );
            return;
          }
          let openSlot: DominoSlot | null = null;
          for (let s = 1; s <= maxPlayers; s++) {
            const candidate = s as DominoSlot;
            if (!seats.some((x) => x.slot === candidate)) {
              openSlot = candidate;
              break;
            }
          }
          if (!openSlot) {
            ws.send(JSON.stringify({ type: 'room:error', error: 'A mesa de Dominó já está completa.' }));
            return;
          }

          if (typeof msg.lang === 'string') {
            user.preferredLanguage = normalizeLangCode(msg.lang);
          }
          registerSocketUser(user.id);
          leaveCurrentRoom();

          seats.push({ slot: openSlot, userId: user.id, name: user.name });
          room.dominoSeats = seats;
          if (!room.dominoSockets) room.dominoSockets = new Map();
          room.dominoSockets.set(openSlot, ws);
          if (openSlot === 2) {
            room.p2UserId = user.id;
            room.p2Name = user.name;
          }
          attachedRoomId = room.id;
          attachedSlot = openSlot;

          const nowServerMs = Date.now();
          if (seats.length < maxPlayers) {
            ws.send(
              JSON.stringify({
                type: 'room:joined',
                slot: openSlot,
                room: serializeRoom(room, openSlot),
                serverNow: nowServerMs,
                userBalanceCents: user.balanceCents,
              }),
            );
            sendDominoRoomEvent(room, 'match:state');
            broadcastRoomList();
            return;
          }

          // All seats filled — verify every seated player in Supabase `profiles.saldo_fichas` and deduct atomically
          const seatedUsers: UserRecord[] = [];
          for (const s of seats) {
            const u = store.users.find((x) => x.id === s.userId);
            if (!u) {
              room.dominoSeats = seats.filter((x) => x.slot !== openSlot);
              room.dominoSockets.delete(openSlot);
              attachedRoomId = null;
              attachedSlot = null;
              ws.send(
                JSON.stringify({
                  type: 'room:error',
                  error: `${s.name} não está mais disponível para iniciar a partida de Dominó.`,
                }),
              );
              sendDominoRoomEvent(room, 'match:state');
              broadcastRoomList();
              return;
            }
            seatedUsers.push(u);
          }

          const dominoDebit = await debitMatchStakeForUsers(
            seatedUsers,
            room.stakeCents,
            `Aposta Dominó Online (Sala #${room.code})`,
          );
          if (!dominoDebit.ok) {
            room.dominoSeats = seats.filter((x) => x.slot !== openSlot);
            room.dominoSockets.delete(openSlot);
            attachedRoomId = null;
            attachedSlot = null;
            ws.send(
              JSON.stringify({
                type: 'room:error',
                code: 'INSUFFICIENT_BALANCE',
                error:
                  dominoDebit.error ||
                  'Saldo insuficiente na tabela profiles para iniciar a partida de Dominó.',
              }),
            );
            sendDominoRoomEvent(room, 'match:state');
            broadcastRoomList();
            return;
          }

          const seatNames = getDominoSeatNames(room);
          room.domino = createInitialDominoState(room.dominoMode || '1v1', seatNames);
          room.status = 'playing';
          room.decisionSecondsLeft = 25;
          room.dominoTimeouts = {};
          room.timeoutNotice = null;

          ws.send(
            JSON.stringify({
              type: 'room:joined',
              slot: openSlot,
              room: serializeRoom(room, openSlot),
              serverNow: nowServerMs,
              userBalanceCents: user.balanceCents,
            }),
          );
          sendDominoRoomEvent(room, 'match:started', { serverNow: nowServerMs });
          broadcastRoomList();
          return;
        }

        if (room.p1UserId === user.id) {
          if (room.gameType === 'dama' && msg.rpcStakePaid === true && room.stakeCents > 0) {
            creditMatchPrizeInSupabase(
              user,
              room.stakeCents,
              'bet_refund',
              `Estorno tentativa na própria sala de Dama (Sala #${room.code})`,
            );
          }
          recordViolation(user, 'fraud', `Tentativa de entrar na própria sala apostada (Sala ${room.code})`);
          ws.send(JSON.stringify({ type: 'room:error', error: 'Você já é o criador desta sala.' }));
          return;
        }
        // Para TODAS as partidas pagas 1v1 (Dama, Xadrez, Velha, Corrida 3D, Downhill 3D):
        // verifica `profiles.saldo_fichas >= valor da entrada` no Supabase e desconta de ambos antes de iniciar
        // Na Dama, jogadores que já debitaram via supabase.rpc('apostar_partida') não são cobrados novamente.
        if (room.stakeCents > 0) {
          const matchTitle = gameLabel(room.gameType);
          const p1User = store.users.find((u) => u.id === room.p1UserId);
          if (!p1User) {
            if (room.gameType === 'dama' && msg.rpcStakePaid === true) {
              creditMatchPrizeInSupabase(
                user,
                room.stakeCents,
                'bet_refund',
                `Estorno sala de Dama indisponível (Sala #${room.code})`,
              );
            }
            ws.send(
              JSON.stringify({
                type: 'room:error',
                error: 'O criador da sala não está mais disponível para iniciar esta partida.',
              }),
            );
            return;
          }

          const p1AlreadyPaidViaRpc = room.gameType === 'dama' && Boolean(room.p1RpcStakePaid);
          const p2AlreadyPaidViaRpc = room.gameType === 'dama' && msg.rpcStakePaid === true;

          if (p2AlreadyPaidViaRpc) {
            const liveAfterRpc = await getSupabaseSaldoFichasCents(user.id, user.email);
            const rpcCents =
              typeof msg.rpcNewBalanceCents === 'number' && Number.isFinite(msg.rpcNewBalanceCents)
                ? Math.max(0, Math.round(msg.rpcNewBalanceCents))
                : null;
            if (liveAfterRpc !== null) {
              user.balanceCents = liveAfterRpc;
              user.withdrawBalanceCents = liveAfterRpc;
            } else if (rpcCents !== null) {
              user.balanceCents = rpcCents;
              user.withdrawBalanceCents = rpcCents;
            }
            const betIso = new Date().toISOString();
            store.transactions.unshift({
              id: `BET${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
              userId: user.id,
              userName: user.name,
              type: 'bet',
              amountCents: room.stakeCents,
              status: 'completed',
              description: `Aposta ${matchTitle} (Sala #${room.code})`,
              createdAt: betIso,
              processedAt: betIso,
            });
            persistStore(store);
          }

          if (p1AlreadyPaidViaRpc || p2AlreadyPaidViaRpc) {
            room.rpcBetHandled = true;
          }

          const usersStillToDebit: UserRecord[] = [];
          if (!p1AlreadyPaidViaRpc) usersStillToDebit.push(p1User);
          if (!p2AlreadyPaidViaRpc) usersStillToDebit.push(user);

          if (usersStillToDebit.length > 0) {
            const matchDebit = await debitMatchStakeForUsers(
              usersStillToDebit,
              room.stakeCents,
              `Aposta ${matchTitle} (Sala #${room.code})`,
            );
            if (!matchDebit.ok) {
              if (p2AlreadyPaidViaRpc) {
                creditMatchPrizeInSupabase(
                  user,
                  room.stakeCents,
                  'bet_refund',
                  `Estorno aposta Dama não iniciada (Sala #${room.code})`,
                );
              }
              ws.send(
                JSON.stringify({
                  type: 'room:error',
                  code: 'INSUFFICIENT_BALANCE',
                  error:
                    matchDebit.error ||
                    `Saldo insuficiente para apostar ${formatMoneyServer(room.stakeCents, user.currency)} em ${matchTitle}.`,
                }),
              );
              return;
            }
          }
        }

        registerSocketUser(user.id);
        leaveCurrentRoom();

        room.p2UserId = user.id;
        room.p2Name = user.name;
        room.sockets.set(2, ws);
        room.status = 'playing';
        room.decisionSecondsLeft = 15;
        room.timeoutsP1 = 0;
        room.timeoutsP2 = 0;
        room.lastTurnTickAt = Date.now();
        room.goodMoveEvent = null;
        room.timeoutNotice = null;
        room.drawOfferFromSlot = null;
        if (room.gameType === 'velha') {
          room.velha = createInitialVelhaState(room.p1UserId, user.id, true);
        }
        const nowServerMs = Date.now();
        if ((room.gameType === 'corrida' || room.gameType === 'downhill') && room.corrida) {
          room.corrida.countdownStartAt = nowServerMs;
          room.corrida.raceStartAt = nowServerMs + 3600;
          room.corrida.p1Lap = 1;
          room.corrida.p2Lap = 1;
          room.corrida.p1Progress = 0;
          room.corrida.p2Progress = 0;
        }
        attachedRoomId = room.id;
        attachedSlot = 2;

        ws.send(
          JSON.stringify({
            type: 'room:joined',
            slot: 2,
            room: serializeRoom(room),
            serverNow: nowServerMs,
            userBalanceCents: user.balanceCents,
          }),
        );
        sendToRoom(room, {
          type: 'match:started',
          room: serializeRoom(room),
          serverNow: nowServerMs,
        });
        broadcastRoomList();
        return;
      }

      if (type === 'room:attach_invited') {
        ws.send(
          JSON.stringify({
            type: 'room:error',
            error: 'Partidas grátis desativadas. Entre em uma sala apostada com valor real.',
          }),
        );
        return;
      }

      if (type === 'room:leave') {
        leaveCurrentRoom();
        return;
      }

      if (type === 'room:resign') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.status !== 'playing' || room.settled) return;
        if (room.gameType === 'truco' && room.truco) {
          const seat = room.trucoSeats?.find((s) => s.slot === attachedSlot);
          const resigningName = seat?.name || `Jogador ${attachedSlot}`;
          settleTrucoAbandonment(room, attachedSlot, `${resigningName} desistiu da partida de Truco.`);
          return;
        }
        if (room.gameType === 'domino' && room.domino) {
          const dSlot = (attachedSlot <= 4 ? attachedSlot : 1) as DominoSlot;
          const seat = room.dominoSeats?.find((s) => s.slot === dSlot);
          const resigningName = seat?.name || `Jogador ${dSlot}`;
          settleDominoAbandonment(room, dSlot, `${resigningName} desistiu da partida de Dominó.`);
          return;
        }
        const slot2p: 1 | 2 = attachedSlot === 1 ? 1 : 2;
        const oppSlot: 1 | 2 = slot2p === 1 ? 2 : 1;
        const resigningName = slot2p === 1 ? room.p1Name : room.p2Name || 'Jogador 2';
        const reason = `${resigningName} desistiu da partida.`;
        if (room.velha) {
          room.velha.winnerSlot = oppSlot;
          room.velha.winReason = reason;
        } else if (room.xadrez) {
          room.xadrez.winnerSlot = oppSlot;
          room.xadrez.winReason = reason;
        } else if (room.dama) {
          room.dama.winnerSlot = oppSlot;
          room.dama.winReason = reason;
        } else if (room.corrida) {
          room.corrida.winnerSlot = oppSlot;
          room.corrida.winReason = reason;
        }
        settleRoom(room, oppSlot);
        return;
      }

      if (type === 'room:draw_offer') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'xadrez' || room.status !== 'playing' || !room.xadrez || room.settled) {
          return;
        }
        const slot2p: 1 | 2 = attachedSlot === 1 ? 1 : 2;
        if (room.drawOfferFromSlot === slot2p) return;
        room.drawOfferFromSlot = slot2p;
        sendToRoom(room, { type: 'match:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'room:draw_response') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'xadrez' || room.status !== 'playing' || !room.xadrez || room.settled) {
          return;
        }
        const slot2p: 1 | 2 = attachedSlot === 1 ? 1 : 2;
        if (!room.drawOfferFromSlot || room.drawOfferFromSlot === slot2p) return;
        const accept = msg.accept === true;
        if (accept) {
          room.xadrez.winnerSlot = 0;
          room.xadrez.winReason = 'Empate aceito por comum acordo! Apostas devolvidas aos 2 jogadores.';
          settleRoom(room, 0);
        } else {
          const declinerName = slot2p === 1 ? room.p1Name : room.p2Name || 'Jogador 2';
          room.drawOfferFromSlot = null;
          room.timeoutNotice = {
            slot: slot2p,
            reason: `${declinerName} recusou o pedido de empate.`,
            seq: (room.timeoutNotice?.seq ?? 0) + 1,
          };
          sendToRoom(room, { type: 'match:state', room: serializeRoom(room) });
        }
        return;
      }

      if (type === 'room:chat') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room) return;
        const dominoSeat =
          room.gameType === 'domino' ? room.dominoSeats?.find((s) => s.slot === attachedSlot) : undefined;
        const senderUserId = dominoSeat
          ? dominoSeat.userId
          : attachedSlot === 1
            ? room.p1UserId
            : room.p2UserId;
        const senderUser = senderUserId ? store.users.find((u) => u.id === senderUserId) : undefined;
        const ban = getActiveBan(senderUser);
        if (ban) {
          ws.send(JSON.stringify({ type: 'auth:banned', error: BAN_MESSAGE, ban }));
          return;
        }
        const rawText = typeof msg.text === 'string' ? msg.text.trim() : '';
        if (!rawText || rawText.length > 140) return;
        if (containsProfanity(rawText)) {
          recordViolation(
            senderUser,
            'profanity',
            `Xingamento bloqueado no chat da partida ${gameLabel(room.gameType)} (Sala ${room.code}): "${rawText.slice(0, 60)}"`,
          );
          ws.send(
            JSON.stringify({
              type: 'room:chat_blocked',
              error: 'Mensagem bloqueada por violar as regras',
            }),
          );
          return;
        }
        const senderName = dominoSeat
          ? dominoSeat.name
          : attachedSlot === 1
            ? room.p1Name
            : room.p2Name || 'Jogador 2';
        sendToRoom(room, {
          type: 'room:chat',
          message: {
            id: `rchat_${crypto.randomBytes(5).toString('hex')}`,
            senderName,
            senderSlot: attachedSlot,
            text: rawText,
            createdAt: new Date().toISOString(),
          },
        });
        return;
      }

      if (type === 'dama:move') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'dama' || room.status !== 'playing' || !room.dama) return;
        const slot2p: 1 | 2 = attachedSlot === 1 ? 1 : 2;
        const fromR = Number(msg.fromR);
        const fromC = Number(msg.fromC);
        const toR = Number(msg.toR);
        const toC = Number(msg.toC);
        const res = applyDamaMove(room.dama, slot2p, fromR, fromC, toR, toC);
        if (!res.valid) {
          ws.send(JSON.stringify({ type: 'room:error', error: 'Jogada inválida. Lembre-se: diagonal e captura obrigatória.' }));
          return;
        }
        if (res.isGoodMove) {
          triggerGoodMove(room, slot2p);
        }
        if (room.dama.winnerSlot) {
          settleRoom(room, room.dama.winnerSlot);
          return;
        }
        room.decisionSecondsLeft = 15;
        room.timeoutNotice = null;
        sendToRoom(room, { type: 'match:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'velha:move') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'velha' || room.status !== 'playing' || !room.velha) return;
        const slot2p: 1 | 2 = attachedSlot === 1 ? 1 : 2;
        const cellIndex = Number(msg.cellIndex);
        const res = applyVelhaMove(room.velha, slot2p, cellIndex);
        if (!res.valid) {
          ws.send(JSON.stringify({ type: 'room:error', error: 'Jogada inválida no Jogo da Velha.' }));
          return;
        }
        if (res.isGoodMove) {
          triggerGoodMove(room, slot2p);
        }
        if (room.velha.winnerSlot !== null) {
          settleRoom(room, room.velha.winnerSlot);
          return;
        }
        room.decisionSecondsLeft = 15;
        room.timeoutNotice = null;
        sendToRoom(room, { type: 'match:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'xadrez:move') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'xadrez' || room.status !== 'playing' || !room.xadrez) return;
        const slot2p: 1 | 2 = attachedSlot === 1 ? 1 : 2;
        const fromR = Number(msg.fromR);
        const fromC = Number(msg.fromC);
        const toR = Number(msg.toR);
        const toC = Number(msg.toC);
        const rawPromo = typeof msg.promotion === 'string' ? msg.promotion.toUpperCase() : '';
        const promotion: ChessPromotionPiece | undefined =
          rawPromo === 'Q' || rawPromo === 'R' || rawPromo === 'B' || rawPromo === 'N'
            ? rawPromo
            : undefined;
        const res = applyChessMove(room.xadrez, slot2p, fromR, fromC, toR, toC, promotion);
        if (!res.valid) {
          ws.send(JSON.stringify({ type: 'room:error', error: 'Lance ilegal no Xadrez.' }));
          return;
        }
        room.drawOfferFromSlot = null;
        if (res.isGoodMove) {
          triggerGoodMove(room, slot2p);
        }
        if (room.xadrez.winnerSlot !== null) {
          settleRoom(room, room.xadrez.winnerSlot);
          return;
        }
        room.decisionSecondsLeft = 15;
        room.timeoutNotice = null;
        sendToRoom(room, { type: 'match:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'corrida:telemetry') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (
          !room ||
          (room.gameType !== 'corrida' && room.gameType !== 'downhill') ||
          room.status !== 'playing' ||
          !room.corrida
        ) {
          return;
        }
        const src =
          msg.packet && typeof msg.packet === 'object'
            ? (msg.packet as Record<string, unknown>)
            : (msg as Record<string, unknown>);
        const x = Number(src.x);
        const y = src.y !== undefined ? Number(src.y) : undefined;
        const z = Number(src.z);
        const heading = Number(src.heading);
        const vx = src.vx !== undefined ? Number(src.vx) : undefined;
        const vz = src.vz !== undefined ? Number(src.vz) : undefined;
        const speed = Number(src.speed);
        const steer = Number(src.steer);
        const lap = Math.max(1, Math.min(room.corrida.totalLaps + 1, Math.floor(Number(src.lap) || 1)));
        const progress = Math.max(0, Math.min(room.corrida.totalLaps, Number(src.progress) || 0));
        if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(heading)) return;

        if (attachedSlot === 1) {
          room.corrida.p1Lap = lap;
          room.corrida.p1Progress = progress;
        } else {
          room.corrida.p2Lap = lap;
          room.corrida.p2Progress = progress;
        }

        const oppSlot: 1 | 2 = attachedSlot === 1 ? 2 : 1;
        const oppWs = room.sockets.get(oppSlot);
        if (oppWs && oppWs.readyState === WebSocket.OPEN) {
          oppWs.send(
            JSON.stringify({
              type: 'corrida:telemetry',
              packet: {
                slot: attachedSlot,
                x,
                ...(Number.isFinite(y) ? { y } : {}),
                z,
                heading,
                ...(Number.isFinite(vx) ? { vx } : {}),
                ...(Number.isFinite(vz) ? { vz } : {}),
                speed: Number.isFinite(speed) ? speed : 0,
                steer: Number.isFinite(steer) ? steer : 0,
                braking: Boolean(src.braking),
                nitro: Boolean(src.nitro),
                lap,
                progress,
                ts: Date.now(),
              },
            }),
          );
        }
        return;
      }

      if (type === 'corrida:finish') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (
          !room ||
          (room.gameType !== 'corrida' && room.gameType !== 'downhill') ||
          room.status !== 'playing' ||
          !room.corrida ||
          room.settled
        ) {
          return;
        }
        const nowMs = Date.now();
        const raceStart = room.corrida.raceStartAt || nowMs;
        // Sanity check: completing full race takes >= 14 seconds minimum
        if (nowMs < raceStart + 14_000) {
          return;
        }
        const elapsedMs = Math.max(0, nowMs - raceStart);
        if (attachedSlot === 1) {
          room.corrida.p1Lap = room.corrida.totalLaps;
          room.corrida.p1Progress = room.corrida.totalLaps;
          room.corrida.p1FinishMs = elapsedMs;
        } else {
          room.corrida.p2Lap = room.corrida.totalLaps;
          room.corrida.p2Progress = room.corrida.totalLaps;
          room.corrida.p2FinishMs = elapsedMs;
        }
        const slot2p: 1 | 2 = attachedSlot === 1 ? 1 : 2;
        const winnerName = slot2p === 1 ? room.p1Name : room.p2Name || 'Jogador 2';
        const secs = (elapsedMs / 1000).toFixed(2);
        room.corrida.winnerSlot = slot2p;
        room.corrida.winReason =
          room.gameType === 'downhill'
            ? `${winnerName} cruzou a linha de chegada do Downhill 3D em 1º lugar (${secs}s)!`
            : `${winnerName} completou as ${room.corrida.totalLaps} voltas em 1º lugar (${secs}s)!`;
        settleRoom(room, slot2p);
        return;
      }

      if (type === 'domino:play') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'domino' || room.status !== 'playing' || !room.domino || room.settled) {
          return;
        }
        const dSlot = (attachedSlot <= 4 ? attachedSlot : 1) as DominoSlot;
        const tileId = typeof msg.tileId === 'string' ? msg.tileId.trim() : '';
        const end: DominoEnd = msg.end === 'right' ? 'right' : 'left';
        const seatNames = getDominoSeatNames(room);
        const res = applyDominoMove(room.domino, dSlot, tileId, end, seatNames);
        if (!res.ok) {
          ws.send(JSON.stringify({ type: 'room:error', error: res.error || 'Jogada inválida no Dominó.' }));
          return;
        }
        room.decisionSecondsLeft = 25;
        room.timeoutNotice = null;
        if (res.finished) {
          settleDominoRoom(room);
        } else {
          sendDominoRoomEvent(room, 'match:state');
        }
        return;
      }

      if (type === 'domino:draw') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'domino' || room.status !== 'playing' || !room.domino || room.settled) {
          return;
        }
        const dSlot = (attachedSlot <= 4 ? attachedSlot : 1) as DominoSlot;
        const seatNames = getDominoSeatNames(room);
        const res = applyDominoDraw(room.domino, dSlot, seatNames);
        if (!res.ok) {
          ws.send(JSON.stringify({ type: 'room:error', error: res.error || 'Não foi possível comprar do monte.' }));
          return;
        }
        room.decisionSecondsLeft = 25;
        room.timeoutNotice = null;
        if (res.finished) {
          settleDominoRoom(room);
        } else {
          sendDominoRoomEvent(room, 'match:state');
        }
        return;
      }

      if (type === 'domino:bubble') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'domino') return;
        const dSlot = (attachedSlot <= 4 ? attachedSlot : 1) as DominoSlot;
        const seat = room.dominoSeats?.find((s) => s.slot === dSlot);
        const senderUser = seat ? store.users.find((u) => u.id === seat.userId) : undefined;
        const ban = getActiveBan(senderUser);
        if (ban) {
          ws.send(JSON.stringify({ type: 'auth:banned', error: BAN_MESSAGE, ban }));
          return;
        }
        const kind: 'emoji' | 'phrase' | 'text' =
          msg.kind === 'emoji' ? 'emoji' : msg.kind === 'phrase' ? 'phrase' : 'text';
        const rawText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 64) : '';
        if (!rawText) return;
        if (kind === 'text' && containsProfanity(rawText)) {
          recordViolation(
            senderUser,
            'profanity',
            `Xingamento bloqueado no balão de fala do Dominó (Sala ${room.code}): "${rawText.slice(0, 60)}"`,
          );
          ws.send(
            JSON.stringify({
              type: 'room:chat_blocked',
              error: 'Mensagem bloqueada por violar as regras',
            }),
          );
          return;
        }
        sendToRoom(room, {
          type: 'domino:bubble',
          bubble: {
            id: `bub_${crypto.randomBytes(5).toString('hex')}`,
            slot: dSlot,
            senderName: seat?.name || `Jogador ${dSlot}`,
            kind,
            text: rawText,
            ts: Date.now(),
          },
        });
        return;
      }

      if (type === 'domino:lang') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'domino') return;
        const dSlot = (attachedSlot <= 4 ? attachedSlot : 1) as DominoSlot;
        const seat = room.dominoSeats?.find((s) => s.slot === dSlot);
        const u = seat ? store.users.find((x) => x.id === seat.userId) : undefined;
        if (u && typeof msg.lang === 'string') {
          u.preferredLanguage = normalizeLangCode(msg.lang);
          persistStore(store);
          sendDominoRoomEvent(room, 'match:state');
        }
        return;
      }

      // ---- TRUCO MINEIRO REAL-TIME HANDLERS ----
      if (type === 'truco:play_card') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'truco' || room.status !== 'playing' || !room.truco || room.settled) {
          return;
        }
        let cardId = typeof msg.cardId === 'string' ? msg.cardId.trim() : '';
        if ((!cardId || cardId === '__blind__') && typeof msg.cardIndex === 'number' && Number.isInteger(msg.cardIndex)) {
          const blindHand = room.truco.hands[attachedSlot] || [];
          cardId = blindHand[msg.cardIndex]?.id || '';
        }
        const faceDown = msg.faceDown === true;
        const seatNames = getTrucoSeatNames(room);
        const res = applyTrucoPlayCard(room.truco, attachedSlot, cardId, faceDown, seatNames);
        if (!res.ok) {
          ws.send(JSON.stringify({ type: 'room:error', error: res.error || 'Jogada inválida no Truco.' }));
          return;
        }
        room.decisionSecondsLeft = 25;
        room.timeoutNotice = null;
        if (res.matchFinished) {
          settleTrucoRoom(room);
        } else {
          sendTrucoRoomEvent(room, 'match:state');
        }
        return;
      }

      if (type === 'truco:call_raise') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'truco' || room.status !== 'playing' || !room.truco || room.settled) {
          return;
        }
        const seatNames = getTrucoSeatNames(room);
        const res = applyTrucoCallRaise(room.truco, attachedSlot, seatNames);
        if (!res.ok) {
          ws.send(JSON.stringify({ type: 'room:error', error: res.error || 'Não foi possível pedir Truco.' }));
          return;
        }
        room.decisionSecondsLeft = 25;
        room.timeoutNotice = null;
        sendTrucoRoomEvent(room, 'match:state');
        sendToRoom(room, {
          type: 'truco:bubble',
          bubble: {
            id: `tbub_${crypto.randomBytes(5).toString('hex')}`,
            slot: attachedSlot,
            senderName: seatNames[attachedSlot] || `Jogador ${attachedSlot}`,
            kind: 'phrase',
            text: res.toValue === 4 ? 'TRUCOOO! 🗣️🔥' : `${res.raiseLabel || 'SEIS!'} 💥`,
            ts: Date.now(),
          },
        });
        return;
      }

      if (type === 'truco:respond_raise') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'truco' || room.status !== 'playing' || !room.truco || room.settled) {
          return;
        }
        const action: 'accept' | 'run' | 'raise' =
          msg.action === 'run' ? 'run' : msg.action === 'raise' ? 'raise' : 'accept';
        const seatNames = getTrucoSeatNames(room);
        const res = applyTrucoRespondRaise(room.truco, attachedSlot, action, seatNames);
        if (!res.ok) {
          ws.send(JSON.stringify({ type: 'room:error', error: res.error || 'Não foi possível responder ao Truco.' }));
          return;
        }
        room.decisionSecondsLeft = 25;
        room.timeoutNotice = null;
        if (res.shoutText) {
          sendToRoom(room, {
            type: 'truco:bubble',
            bubble: {
              id: `tbub_${crypto.randomBytes(5).toString('hex')}`,
              slot: attachedSlot,
              senderName: seatNames[attachedSlot] || `Jogador ${attachedSlot}`,
              kind: 'phrase',
              text: res.shoutText,
              ts: Date.now(),
            },
          });
        }
        if (res.matchFinished) {
          settleTrucoRoom(room);
        } else {
          sendTrucoRoomEvent(room, 'match:state');
        }
        return;
      }

      if (type === 'truco:mao10_decision') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'truco' || room.status !== 'playing' || !room.truco || room.settled) {
          return;
        }
        const action: 'play' | 'run' = msg.action === 'run' ? 'run' : 'play';
        const seatNames = getTrucoSeatNames(room);
        const res = applyTrucoMaoDe10Decision(room.truco, attachedSlot, action, seatNames);
        if (!res.ok) {
          ws.send(JSON.stringify({ type: 'room:error', error: res.error || 'Não foi possível decidir a Mão de 10.' }));
          return;
        }
        room.decisionSecondsLeft = 25;
        room.timeoutNotice = null;
        sendToRoom(room, {
          type: 'truco:bubble',
          bubble: {
            id: `tbub_${crypto.randomBytes(5).toString('hex')}`,
            slot: attachedSlot,
            senderName: seatNames[attachedSlot] || `Jogador ${attachedSlot}`,
            kind: 'phrase',
            text: action === 'play' ? 'VAMOS JOGAR! (4 pts) 🔥' : 'CORREMOS! (+2 pts)',
            ts: Date.now(),
          },
        });
        if (res.matchFinished) {
          settleTrucoRoom(room);
        } else {
          sendTrucoRoomEvent(room, 'match:state');
        }
        return;
      }

      if (type === 'truco:bubble') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'truco') return;
        const seat = room.trucoSeats?.find((s) => s.slot === attachedSlot);
        const senderUser = seat ? store.users.find((u) => u.id === seat.userId) : undefined;
        const ban = getActiveBan(senderUser);
        if (ban) {
          ws.send(JSON.stringify({ type: 'auth:banned', error: BAN_MESSAGE, ban }));
          return;
        }
        const kind: 'emoji' | 'phrase' | 'text' =
          msg.kind === 'emoji' ? 'emoji' : msg.kind === 'phrase' ? 'phrase' : 'text';
        const rawText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 64) : '';
        if (!rawText) return;
        if (kind === 'text' && containsProfanity(rawText)) {
          recordViolation(
            senderUser,
            'profanity',
            `Xingamento bloqueado no balão de fala do Truco (Sala ${room.code}): "${rawText.slice(0, 60)}"`,
          );
          ws.send(
            JSON.stringify({
              type: 'room:chat_blocked',
              error: 'Mensagem bloqueada por violar as regras',
            }),
          );
          return;
        }
        sendToRoom(room, {
          type: 'truco:bubble',
          bubble: {
            id: `tbub_${crypto.randomBytes(5).toString('hex')}`,
            slot: attachedSlot,
            senderName: seat?.name || `Jogador ${attachedSlot}`,
            kind,
            text: rawText,
            ts: Date.now(),
          },
        });
        return;
      }

      if (type === 'truco:lang') {
        if (!attachedRoomId || !attachedSlot) return;
        const room = rooms.get(attachedRoomId);
        if (!room || room.gameType !== 'truco') return;
        const seat = room.trucoSeats?.find((s) => s.slot === attachedSlot);
        const u = seat ? store.users.find((x) => x.id === seat.userId) : undefined;
        if (u && typeof msg.lang === 'string') {
          u.preferredLanguage = normalizeLangCode(msg.lang);
          persistStore(store);
          sendTrucoRoomEvent(room, 'match:state');
        }
        return;
      }
    });

    ws.on('close', () => {
      allSockets.delete(ws);
      let presenceChanged = false;
      if (socketUserId) {
        const set = userSockets.get(socketUserId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            userSockets.delete(socketUserId);
            presenceChanged = true;
          }
        }
      }
      leaveCurrentRoom();
      if (presenceChanged) {
        broadcastPresenceSync();
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`REIS DA DAMA server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
