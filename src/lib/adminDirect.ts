import { collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  signInFirebaseWithGoogle,
  signOutFirebase,
} from './firebase';
import {
  fetchCarteiraAdmFromSupabase,
  formatSupabaseAuthError,
  getSupabaseConfigError,
  isSupabaseConfigured,
  supabase,
} from './supabase';
import { DEFAULT_BRL_PER_USD } from './format';
import type {
  AdminEarningEntry,
  AdminWithdrawalEntry,
  BadgeTier,
  CarteiraAdmData,
  CarteiraAdmMovement,
  CurrencyCode,
  User,
  WalletTransaction,
} from '../types';
import type { AdminCommissionsSummary } from '../components/AdminCommissionsPanel';
import type { AdminControlDashboardData, AdminControlUserRow, AdminTaxaRow } from '../components/AdminControlDashboard';

export const AUTHORIZED_ADMIN_EMAIL = 'manoelbernado144@gmail.com';

export type AdminAuthSource = 'api' | 'supabase' | 'firebase';

export interface SafeJsonResult<T> {
  ok: boolean;
  status: number;
  isJson: boolean;
  data: T | null;
  rawText: string;
}

/**
 * Reads a fetch Response safely without throwing `Unexpected token ... is not valid JSON`
 * when static hosts (e.g. Vercel / Netlify) return a 404 plain-text or HTML page for `/api/*`.
 */
export async function safeReadJson<T>(res: Response): Promise<SafeJsonResult<T>> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();
  const looksJson =
    contentType.includes('application/json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (!looksJson || !trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      isJson: false,
      data: null,
      rawText,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: res.ok,
      status: res.status,
      isJson: true,
      data: parsed,
      rawText,
    };
  } catch {
    return {
      ok: res.ok,
      status: res.status,
      isJson: false,
      data: null,
      rawText,
    };
  }
}

export function isStaticHostApiMissing(parsed: SafeJsonResult<unknown>): boolean {
  if (!parsed.isJson) return true;
  if (parsed.status === 404 || parsed.status === 405) {
    const rec = parsed.data as { error?: unknown } | null;
    // Express returns `{ error: 'Rota da API não encontrada.' }` for real 404s,
    // while static hosts return non-JSON or generic 404 payloads.
    if (!rec || typeof rec.error !== 'string') return true;
  }
  return false;
}

export interface AdminLoginResult {
  ok: boolean;
  token?: string;
  email?: string;
  source?: AdminAuthSource;
  error?: string;
  lockedUntil?: number;
}

function readNum(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function readStr(row: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const v = row[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function normalizePagamentoCategory(rawStatus: string): 'pending' | 'approved' | 'rejected' {
  const s = rawStatus.trim().toLowerCase();
  if (
    s === 'approved' ||
    s === 'paid' ||
    s === 'aprovado' ||
    s === 'pago' ||
    s === 'completed' ||
    s === 'concluido'
  ) {
    return 'approved';
  }
  if (
    s === 'rejected' ||
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'refused' ||
    s === 'failed' ||
    s === 'negado' ||
    s === 'recusado' ||
    s === 'reprovado'
  ) {
    return 'rejected';
  }
  return 'pending';
}

function badgeFromPoints(points: number): BadgeTier {
  if (points >= 100) return 'ouro';
  if (points >= 40) return 'prata';
  return 'bronze';
}

/**
 * Authenticates an administrator using Email + Password:
 * 1. Tries the Express backend `/api/admin/auth/login` when present (AI Studio / full-stack Node).
 * 2. When `/api` is unavailable on published static hosting (404 / non-JSON), authenticates
 *    directly via Supabase Auth (`supabase.auth.signInWithPassword`) and verifies admin RBAC.
 */
export async function authenticateAdminWithEmailPassword(
  rawEmail: string,
  password: string,
): Promise<AdminLoginResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!email || !password) {
    return { ok: false, error: 'Informe e-mail e senha do administrador.' };
  }

  // Step 1: Try Express backend if reachable and returning JSON
  try {
    const res = await fetch('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const parsed = await safeReadJson<{
      token?: string;
      email?: string;
      error?: string;
      lockedUntil?: number;
    }>(res);

    if (parsed.isJson && parsed.data && res.status !== 404 && res.status !== 405) {
      if (!res.ok || !parsed.data.token) {
        return {
          ok: false,
          error: parsed.data.error || 'Email ou senha incorretos',
          lockedUntil: parsed.data.lockedUntil,
        };
      }
      return {
        ok: true,
        token: parsed.data.token,
        email: parsed.data.email || email,
        source: 'api',
      };
    }
  } catch {
    // Express backend unreachable; continue to direct Supabase Auth fallback
  }

  // Step 2: Direct Supabase Auth (works on static domains like Vercel/Netlify)
  if (!isSupabaseConfigured) {
    return {
      ok: false,
      error:
        getSupabaseConfigError() ||
        'Servidor /api indisponível e Supabase não configurado no front-end.',
    };
  }

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user || !data.session?.access_token) {
      return {
        ok: false,
        error: formatSupabaseAuthError(error || 'Email ou senha incorretos.'),
      };
    }

    const signedEmail = (data.user.email || email).trim().toLowerCase();
    const appMetaRole =
      typeof data.user.app_metadata?.role === 'string'
        ? data.user.app_metadata.role.trim().toLowerCase()
        : '';

    let profileRole = '';
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, cargo')
        .eq('id', data.user.id)
        .maybeSingle();
      if (profile && typeof profile === 'object') {
        const rec = profile as Record<string, unknown>;
        profileRole = readStr(rec, ['role', 'cargo']).toLowerCase();
      }
    } catch {
      // Ignore profile RLS lookup failure; authorized admin email still verified by Supabase Auth
    }

    const isAuthorizedAdmin =
      signedEmail === AUTHORIZED_ADMIN_EMAIL ||
      profileRole === 'admin' ||
      appMetaRole === 'admin';

    if (!isAuthorizedAdmin) {
      await supabase.auth.signOut().catch(() => {});
      return {
        ok: false,
        error: 'Acesso restrito: esta conta não possui permissão de administrador.',
      };
    }

    return {
      ok: true,
      token: data.session.access_token,
      email: signedEmail,
      source: 'supabase',
    };
  } catch (err) {
    return {
      ok: false,
      error: formatSupabaseAuthError(err),
    };
  }
}

/**
 * Authenticates the administrator via Firebase Auth (Google Sign-In popup),
 * matching `isAdmin()` in `firestore.rules`.
 */
export async function authenticateAdminWithFirebaseGoogle(): Promise<AdminLoginResult> {
  try {
    await signInFirebaseWithGoogle();
    const fbUser = auth.currentUser;
    const fbEmail = (fbUser?.email || '').trim().toLowerCase();

    if (!fbUser || !fbEmail || !fbUser.emailVerified || fbEmail !== AUTHORIZED_ADMIN_EMAIL) {
      await signOutFirebase();
      return {
        ok: false,
        error:
          'Acesso restrito: faça login com a conta Google verificada do administrador.',
      };
    }

    const idToken = await fbUser.getIdToken();
    return {
      ok: true,
      token: idToken,
      email: fbEmail,
      source: 'firebase',
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Falha ao autenticar com o Google (Firebase).';
    return { ok: false, error: msg };
  }
}

export async function verifyDirectAdminStepUpPassword(
  email: string,
  password: string,
  source: AdminAuthSource,
): Promise<{ ok: boolean; error?: string }> {
  if (source === 'firebase') {
    const fbUser = auth.currentUser;
    if (
      fbUser &&
      fbUser.emailVerified &&
      (fbUser.email || '').trim().toLowerCase() === AUTHORIZED_ADMIN_EMAIL
    ) {
      return { ok: true };
    }
    return { ok: false, error: 'Sessão Google ADM expirada. Faça login novamente.' };
  }

  if (!isSupabaseConfigured) {
    return { ok: false, error: 'Supabase não configurado para confirmar a senha.' };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error || !data.session) {
    return { ok: false, error: formatSupabaseAuthError(error || 'Senha ADM incorreta.') };
  }
  return { ok: true };
}

function mapSupabaseProfileToUser(row: Record<string, unknown>, idx: number): User {
  const email = readStr(row, ['email']).toLowerCase();
  const id = readStr(row, ['id', 'user_id']) || `sb-user-${idx}`;
  const name =
    readStr(row, ['nome', 'name', 'full_name']) ||
    (email ? email.split('@')[0] : `Jogador ${idx + 1}`);
  const saldoFichas = Math.max(0, readNum(row.saldo_fichas ?? row.saldo ?? 0));
  const saldoDolar = Math.max(0, readNum(row.saldo_dolar ?? 0));
  const countryCode = readStr(row, ['country_code', 'pais']) || 'BR';
  const currency = (readStr(row, ['currency', 'moeda']) || (countryCode === 'BR' ? 'BRL' : 'USD')) as CurrencyCode;
  const rawRole = readStr(row, ['role', 'cargo']).toLowerCase();
  const wins = Math.max(0, Math.trunc(readNum(row.wins ?? row.vitorias ?? 0)));
  const draws = Math.max(0, Math.trunc(readNum(row.draws ?? row.empates ?? 0)));
  const losses = Math.max(0, Math.trunc(readNum(row.losses ?? row.derrotas ?? 0)));
  const points = Math.max(0, Math.trunc(readNum(row.pontos ?? row.points ?? wins * 3 + draws)));

  return {
    id,
    name,
    email,
    role: rawRole === 'admin' || email === AUTHORIZED_ADMIN_EMAIL ? 'admin' : 'player',
    avatarUrl: readStr(row, ['avatar_url', 'foto_url', 'photo_url', 'foto']) || null,
    countryCode,
    currency,
    balanceCents: Math.round(saldoFichas * 100),
    withdrawBalanceCents: Math.round(saldoDolar * 100),
    saldoFichas,
    saldoDolar: Number(saldoDolar.toFixed(2)),
    referralCode: readStr(row, ['referral_code', 'codigo_convite']) || id.slice(0, 8).toUpperCase(),
    wins,
    draws,
    losses,
    points,
    rulesAcceptedAt: readStr(row, ['rules_accepted_at']) || null,
    createdAt: readStr(row, ['created_at']) || new Date().toISOString(),
  };
}

async function querySupabaseRows(
  table: string,
  orderColumn?: string,
  maxRows = 200,
): Promise<Array<Record<string, unknown>>> {
  if (!isSupabaseConfigured) return [];
  try {
    if (orderColumn) {
      const ordered = await supabase
        .from(table)
        .select('*')
        .order(orderColumn, { ascending: false })
        .limit(maxRows);
      if (!ordered.error && Array.isArray(ordered.data)) {
        return ordered.data as Array<Record<string, unknown>>;
      }
    }
    const fallback = await supabase.from(table).select('*').limit(maxRows);
    if (!fallback.error && Array.isArray(fallback.data)) {
      return fallback.data as Array<Record<string, unknown>>;
    }
  } catch {
    // Table may not exist or RLS may restrict access
  }
  return [];
}

async function readFirestoreAdminCaixa(): Promise<{ saldoTaxasCents: number; pixKey: string } | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || (fbUser.email || '').toLowerCase() !== AUTHORIZED_ADMIN_EMAIL) {
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'admin', 'caixa'));
    if (!snap.exists()) return null;
    const data = snap.data() as { saldo_taxas?: unknown; chavePix?: unknown };
    return {
      saldoTaxasCents: Math.max(0, Math.round(readNum(data.saldo_taxas) * 100)),
      pixKey: typeof data.chavePix === 'string' ? data.chavePix.trim() : '',
    };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.GET, 'admin/caixa');
    } catch {
      // Logged by handleFirestoreError
    }
    return null;
  }
}

export async function saveFirestoreAdminCaixaPixKey(
  pixKey: string,
  currentSaldoTaxasCents: number,
): Promise<{ ok: boolean; error?: string }> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || (fbUser.email || '').toLowerCase() !== AUTHORIZED_ADMIN_EMAIL) {
    return {
      ok: false,
      error: 'Entre com Google (Firebase ADM) para salvar a chave Pix diretamente no Firestore.',
    };
  }
  const cleanKey = pixKey.trim().slice(0, 140);
  const saldoReais = Math.max(0, Math.min(10_000_000, Number((currentSaldoTaxasCents / 100).toFixed(2))));
  try {
    await setDoc(
      doc(db, 'admin', 'caixa'),
      {
        saldo_taxas: saldoReais,
        chavePix: cleanKey,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    return { ok: true };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, 'admin/caixa');
    } catch {
      // logged
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao salvar chave Pix no Firestore.',
    };
  }
}

export async function fetchDirectAdminPagamentos() {
  const rows = await querySupabaseRows('pagamentos', 'created_at', 200);
  const items = rows.map((row, idx) => {
    const amountReais = Math.max(0, readNum(row.valor ?? row.amount ?? 0));
    const amountCents = Math.round(amountReais * 100);
    const rawStatus = readStr(row, ['status']) || 'pending';
    return {
      id: readStr(row, ['id', 'payment_id']) || `pag-${idx}`,
      createdAt: readStr(row, ['created_at']) || null,
      playerEmail: readStr(row, ['email', 'player_email', 'user_email']) || '—',
      playerId: readStr(row, ['user_id', 'player_id']) || '—',
      amountCents,
      amount: amountReais,
      statusCategory: normalizePagamentoCategory(rawStatus),
      rawStatus,
    };
  });

  const totals = {
    pendingCount: 0,
    pendingAmountCents: 0,
    approvedCount: 0,
    approvedAmountCents: 0,
    rejectedCount: 0,
    rejectedAmountCents: 0,
    totalCount: items.length,
  };

  for (const item of items) {
    if (item.statusCategory === 'approved') {
      totals.approvedCount += 1;
      totals.approvedAmountCents += item.amountCents;
    } else if (item.statusCategory === 'rejected') {
      totals.rejectedCount += 1;
      totals.rejectedAmountCents += item.amountCents;
    } else {
      totals.pendingCount += 1;
      totals.pendingAmountCents += item.amountCents;
    }
  }

  return { ok: true, items, totals };
}

export async function fetchDirectAdminCommissionsSummary(): Promise<AdminCommissionsSummary> {
  const [sbCarteira, comissoesRows, saquesRows, carteirasRows, bancosRows] = await Promise.all([
    fetchCarteiraAdmFromSupabase(),
    querySupabaseRows('comissoes', 'created_at', 200),
    querySupabaseRows('admin_saques', 'created_at', 100),
    querySupabaseRows('admin_carteiras', 'created_at', 50),
    querySupabaseRows('admin_bancos', 'created_at', 50),
  ]);

  const commissions = comissoesRows.map((row, idx) => {
    const valorComissao = Math.max(0, readNum(row.valor_comissao ?? row.valor ?? row.commission ?? 0));
    const commission10Cents = Math.round(valorComissao * 100);
    const totalPrizeReais = Math.max(0, readNum(row.valor_partida ?? row.valor_total ?? valorComissao * 10));
    const totalPrizeCents = Math.round(totalPrizeReais * 100);
    return {
      id: readStr(row, ['id']) || `com-${idx}`,
      id_jogador: readStr(row, ['id_jogador', 'user_id', 'player_id']) || '—',
      email: readStr(row, ['email', 'player_email']) || '—',
      playerName: readStr(row, ['nome_jogador', 'player_name', 'nome']) || 'Jogador',
      gameName: readStr(row, ['jogo', 'game_name']) || 'Partida',
      roomCode: readStr(row, ['sala', 'room_code']) || '—',
      stakeCents: Math.round(totalPrizeCents / 2),
      totalPrizeCents,
      commission10Cents,
      playerPayout90Cents: Math.max(0, totalPrizeCents - commission10Cents),
      status: 'pago' as const,
      data: readStr(row, ['data', 'created_at']) || new Date().toISOString(),
    };
  });

  const withdrawals = saquesRows.map((row, idx) => {
    const amountCents = Math.round(Math.max(0, readNum(row.valor ?? row.amount ?? 0)) * 100);
    const rawStatus = readStr(row, ['status']).toLowerCase();
    return {
      id: readStr(row, ['id']) || `saq-${idx}`,
      amountCents,
      destinationType: (readStr(row, ['tipo_destino', 'destination_type']) === 'banco' ? 'banco' : 'carteira') as 'carteira' | 'banco',
      destinationId: readStr(row, ['destino_id', 'destination_id']) || '—',
      destinationLabel: readStr(row, ['destino', 'destination_label', 'chave_pix']) || 'Destino ADM',
      status: (rawStatus === 'pago' || rawStatus === 'approved' || rawStatus === 'concluido' ? 'pago' : 'pendente') as 'pendente' | 'pago',
      createdAt: readStr(row, ['created_at']) || new Date().toISOString(),
      paidAt: readStr(row, ['paid_at', 'pago_em']) || undefined,
      pixKey: readStr(row, ['chave_pix', 'pix_key']) || undefined,
    };
  });

  const wallets = carteirasRows.map((row, idx) => ({
    id: readStr(row, ['id']) || `wal-${idx}`,
    nome: readStr(row, ['nome', 'name']) || 'Carteira Pix',
    chavePix: readStr(row, ['chave_pix', 'pix_key']) || '',
    tipo: readStr(row, ['tipo', 'type']) || 'E-mail',
    createdAt: readStr(row, ['created_at']) || new Date().toISOString(),
  }));

  const banks = bancosRows.map((row, idx) => ({
    id: readStr(row, ['id']) || `bnk-${idx}`,
    banco: readStr(row, ['banco', 'bank_name']) || 'Banco',
    agencia: readStr(row, ['agencia', 'agency']) || '',
    conta: readStr(row, ['conta', 'account']) || '',
    nome: readStr(row, ['nome', 'holder_name']) || '',
    cpf: readStr(row, ['cpf']) || '',
    chavePix: readStr(row, ['chave_pix', 'pix_key']) || '',
    createdAt: readStr(row, ['created_at']) || new Date().toISOString(),
  }));

  const totalEarnedCents = commissions.reduce((acc, c) => acc + c.commission10Cents, 0);
  const totalWithdrawnCents = withdrawals
    .filter((w) => w.status === 'pago')
    .reduce((acc, w) => acc + w.amountCents, 0);
  const pendingWithdrawalsCents = withdrawals
    .filter((w) => w.status === 'pendente')
    .reduce((acc, w) => acc + w.amountCents, 0);

  const commissionBalanceCents =
    sbCarteira.ok && sbCarteira.saldoCents !== null
      ? sbCarteira.saldoCents
      : Math.max(0, totalEarnedCents - totalWithdrawnCents);

  return {
    commissionBalanceCents,
    totalEarnedCents,
    totalWithdrawnCents,
    pendingWithdrawalsCents,
    commissions,
    withdrawals,
    wallets,
    banks,
    supabaseComissoesConnected: isSupabaseConfigured,
  };
}

export async function fetchDirectAdminCarteiraAdm(): Promise<CarteiraAdmData> {
  const [sbCarteira, movRows] = await Promise.all([
    fetchCarteiraAdmFromSupabase(),
    querySupabaseRows('carteira_adm_movimentacoes', 'created_at', 150),
  ]);

  const movimentacoes: CarteiraAdmMovement[] = movRows.map((row, idx) => {
    const tipo = readStr(row, ['tipo']).toLowerCase() === 'saida' ? 'saida' : 'entrada';
    const rawStatus = readStr(row, ['status']).toLowerCase();
    const status: CarteiraAdmMovement['status'] =
      rawStatus === 'erro'
        ? 'erro'
        : rawStatus === 'pendente'
          ? 'pendente'
          : 'concluido';
    return {
      id: readStr(row, ['id']) || `mov-${idx}`,
      tipo,
      valorCents: Math.round(Math.max(0, readNum(row.valor ?? row.amount ?? 0)) * 100),
      status,
      destino: readStr(row, ['destino']) || undefined,
      referencia: readStr(row, ['referencia']) || undefined,
      descricao: readStr(row, ['descricao', 'description']) || (tipo === 'entrada' ? 'Comissão 10%' : 'Saque ADM'),
      createdAt: readStr(row, ['created_at']) || new Date().toISOString(),
    };
  });

  const totalEntradasCents = movimentacoes
    .filter((m) => m.tipo === 'entrada')
    .reduce((acc, m) => acc + m.valorCents, 0);
  const totalSaidasCents = movimentacoes
    .filter((m) => m.tipo === 'saida' && m.status === 'concluido')
    .reduce((acc, m) => acc + m.valorCents, 0);

  return {
    ok: true,
    saldoCents: sbCarteira.saldoCents ?? Math.max(0, totalEntradasCents - totalSaidasCents),
    destinoEmail: sbCarteira.destinoEmail || AUTHORIZED_ADMIN_EMAIL,
    totalEntradasCents,
    totalSaidasCents,
    movimentacoes,
    paypalConfigured: false,
    paypalMode: 'live',
    hasWebhookId: false,
    supabaseSynced: sbCarteira.ok,
  };
}

export async function fetchDirectAdminOverview() {
  const [profileRows, pagData, commSummary, sbCarteira, fsCaixa] = await Promise.all([
    querySupabaseRows('profiles', 'created_at', 200),
    fetchDirectAdminPagamentos(),
    fetchDirectAdminCommissionsSummary(),
    fetchCarteiraAdmFromSupabase(),
    readFirestoreAdminCaixa(),
  ]);

  const users: User[] = profileRows
    .map(mapSupabaseProfileToUser)
    .filter((u) => u.role !== 'admin' && u.email !== AUTHORIZED_ADMIN_EMAIL);

  const transactions: WalletTransaction[] = pagData.items.map((p) => ({
    id: p.id,
    userId: p.playerId,
    userName: p.playerEmail.split('@')[0] || 'Jogador',
    type: 'deposit',
    amountCents: p.amountCents,
    status: p.statusCategory === 'approved' ? 'approved' : p.statusCategory === 'rejected' ? 'rejected' : 'pending',
    description: `Depósito Pix (${p.rawStatus}) · ${p.playerEmail}`,
    paymentMethod: 'pix',
    createdAt: p.createdAt || new Date().toISOString(),
  }));

  const adminEarnings: AdminEarningEntry[] = commSummary.commissions.map((c) => ({
    id: c.id,
    gameName: c.gameName,
    roomOrMatchId: c.roomCode,
    currency: 'BRL',
    stakeCents: c.stakeCents,
    potCents: c.totalPrizeCents,
    feeCents: c.commission10Cents,
    brlFeeCents: c.commission10Cents,
    createdAt: c.data,
  }));

  const adminWithdrawals: AdminWithdrawalEntry[] = commSummary.withdrawals.map((w) => ({
    id: w.id,
    currency: 'BRL',
    paymentMethod: 'pix',
    amountCents: w.amountCents,
    destination: w.pixKey || w.destinationLabel,
    status: 'completed',
    createdAt: w.createdAt,
  }));

  const totalBalanceCents = users.reduce((acc, u) => acc + u.balanceCents, 0);
  const totalDepositsCents = pagData.totals.approvedAmountCents;
  const adminWalletBalanceCents =
    sbCarteira.ok && sbCarteira.saldoCents !== null
      ? sbCarteira.saldoCents
      : fsCaixa?.saldoTaxasCents ?? commSummary.commissionBalanceCents;

  return {
    overview: {
      balancesLocked: false,
      autoWithdrawEnabled: false,
      exchangeRateBrlPerUsd: DEFAULT_BRL_PER_USD,
      adminWalletBalanceCents,
      adminWalletUsdBalanceCents: 0,
      adminTotalEarnedBrlCents: commSummary.totalEarnedCents,
      adminTotalEarnedUsdCents: 0,
      adminEarnings,
      adminWithdrawals,
      adminBank: {
        brl: {
          fullName: 'Administrador',
          cpf: '',
          bankName: '',
          agency: '',
          accountNumber: '',
          pixKey: fsCaixa?.pixKey || sbCarteira.destinoEmail || AUTHORIZED_ADMIN_EMAIL,
          updatedAt: sbCarteira.updatedAt || new Date().toISOString(),
        },
        usd: {
          fullName: 'Administrador',
          paypalEmail: sbCarteira.destinoEmail || AUTHORIZED_ADMIN_EMAIL,
          usBankName: '',
          routingNumber: '',
          accountNumber: '',
          updatedAt: sbCarteira.updatedAt || new Date().toISOString(),
        },
      },
      users,
      transactions,
      violations: [],
      stats: {
        totalUsers: users.length,
        totalBalanceCents,
        totalDepositsCents,
        pendingWithdrawalsCount: commSummary.withdrawals.filter((w) => w.status === 'pendente').length,
        autoApprovedWithdrawalsCount: 0,
        activeRooms: 0,
        onlineConnections: 1,
        bannedUsersCount: 0,
      },
    },
    revealedBalances: {
      adminWalletBalanceCents,
      adminWalletUsdBalanceCents: 0,
      adminTotalEarnedBrlCents: commSummary.totalEarnedCents,
      adminTotalEarnedUsdCents: 0,
      totalBalanceCents,
      totalDepositsCents,
    },
  };
}

export async function fetchDirectAdminControlDashboard(): Promise<AdminControlDashboardData> {
  const [profileRows, commSummary, sbCarteira, fsCaixa] = await Promise.all([
    querySupabaseRows('profiles', 'created_at', 200),
    fetchDirectAdminCommissionsSummary(),
    fetchCarteiraAdmFromSupabase(),
    readFirestoreAdminCaixa(),
  ]);

  let fsTaxas: AdminTaxaRow[] = [];
  const fbUser = auth.currentUser;
  if (fbUser && fbUser.emailVerified && (fbUser.email || '').toLowerCase() === AUTHORIZED_ADMIN_EMAIL) {
    try {
      const q = query(
        collection(db, 'admin', 'taxas', 'registros'),
        orderBy('createdAt', 'desc'),
        limit(100),
      );
      const snap = await getDocs(q);
      fsTaxas = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          userId: readStr(data, ['userId']) || d.id,
          nome: readStr(data, ['nome']) || 'Jogador',
          email: readStr(data, ['email']) || '—',
          valorPartidaCents: Math.round(readNum(data.valorPartida) * 100),
          valorTaxaCents: Math.round(readNum(data.valorTaxa) * 100),
          valorJogadorCents: Math.round(readNum(data.valorJogador) * 100),
          gameName: 'Partida',
          createdAt: new Date().toISOString(),
        };
      });
    } catch {
      // Ignore optional Firestore taxa history failure
    }
  }

  const users: AdminControlUserRow[] = profileRows
    .map(mapSupabaseProfileToUser)
    .filter((u) => u.role !== 'admin' && u.email !== AUTHORIZED_ADMIN_EMAIL)
    .map((u) => {
      const pts = typeof u.points === 'number' ? u.points : u.wins * 3 + u.draws;
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        avatarUrl: u.avatarUrl ?? null,
        badge: badgeFromPoints(pts),
        points: pts,
        balanceCents: u.balanceCents,
        lockedWithdrawCents: 0,
        matchesPlayed: u.wins + u.draws + u.losses,
        wins: u.wins,
        losses: u.losses,
        draws: u.draws,
        totalWonCents: 0,
        totalFeesGeneratedCents: 0,
        pendingWithdrawalsCount: 0,
        withdrawals: [],
        createdAt: u.createdAt,
      };
    });

  const sbTaxas: AdminTaxaRow[] = commSummary.commissions.map((c) => ({
    id: c.id,
    userId: c.id_jogador,
    nome: c.playerName,
    email: c.email,
    valorPartidaCents: c.totalPrizeCents,
    valorTaxaCents: c.commission10Cents,
    valorJogadorCents: c.playerPayout90Cents,
    gameName: c.gameName,
    createdAt: c.data,
  }));

  const taxas = sbTaxas.length > 0 ? sbTaxas : fsTaxas;
  const saldoTaxasCents =
    sbCarteira.ok && sbCarteira.saldoCents !== null
      ? sbCarteira.saldoCents
      : fsCaixa?.saldoTaxasCents ?? commSummary.commissionBalanceCents;
  const totalTaxasGeradasCents = taxas.reduce((acc, t) => acc + t.valorTaxaCents, 0);

  return {
    ok: true,
    serverTime: new Date().toISOString(),
    kpis: {
      saldoTaxasCents,
      totalTaxasGeradasCents: Math.max(totalTaxasGeradasCents, saldoTaxasCents),
      totalUsers: users.length,
      pendingWithdrawalsCount: 0,
      pendingWithdrawalsAmountCents: 0,
    },
    caixa: {
      saldoTaxasCents,
      pixKey: fsCaixa?.pixKey || sbCarteira.destinoEmail || '',
      hasMercadoPagoToken: false,
    },
    users,
    taxas,
  };
}
