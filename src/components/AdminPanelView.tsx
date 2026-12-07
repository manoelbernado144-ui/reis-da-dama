import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  Gavel,
  Lock,
  LogOut,
  QrCode,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  AdminCommissionsPanel,
  type AdminCommissionsSummary,
} from './AdminCommissionsPanel';
import { AdminCarteiraAdmPanel } from './AdminCarteiraAdmPanel';
import { AdminControlDashboard } from './AdminControlDashboard';
import {
  HeaderBellGlobeControls,
  type HeaderAlertItem,
} from './HeaderBellGlobeControls';
import { useCurrency } from '../lib/currency';
import {
  DEFAULT_BRL_PER_USD,
  brlCentsToUsdCents,
  formatBrl,
  formatUsd,
  parseMoneyInputToCents,
} from '../lib/format';
import {
  type AdminAuthSource,
  authenticateAdminWithEmailPassword,
  authenticateAdminWithFirebaseGoogle,
  fetchDirectAdminCommissionsSummary,
  fetchDirectAdminOverview,
  fetchDirectAdminPagamentos,
  isStaticHostApiMissing,
  safeReadJson,
  verifyDirectAdminStepUpPassword,
} from '../lib/adminDirect';
import { signOutFirebase } from '../lib/firebase';
import { supabase } from '../lib/supabase';
import type {
  AdminBankBrl,
  AdminBankDetails,
  AdminBankUsd,
  AdminEarningEntry,
  AdminReferralStats,
  AdminWithdrawalEntry,
  BanDuration,
  CurrencyCode,
  PaymentMethod,
  User,
  ViolationRecord,
  WalletTransaction,
} from '../types';

const ADMIN_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutos sem mexer

const BAN_DURATION_OPTIONS: Array<{ value: BanDuration; label: string }> = [
  { value: '1d', label: '1 dia' },
  { value: '7d', label: '7 dias' },
  { value: '30d', label: '30 dias' },
  { value: 'permanent', label: 'Permanente' },
];

const BAN_REASON_PRESETS = [
  'Abandono de partida',
  'Xingamento no chat',
  'Tentativa de fraude',
  'Violação das regras da plataforma',
];

interface RevealedBalances {
  adminWalletBalanceCents: number;
  adminWalletUsdBalanceCents: number;
  adminTotalEarnedBrlCents: number;
  adminTotalEarnedUsdCents: number;
  totalBalanceCents: number;
  totalDepositsCents: number;
}

interface AdminOverview {
  balancesLocked?: boolean;
  autoWithdrawEnabled: boolean;
  exchangeRateBrlPerUsd: number;
  adminWalletBalanceCents: number | null;
  adminWalletUsdBalanceCents: number | null;
  adminTotalEarnedBrlCents: number | null;
  adminTotalEarnedUsdCents: number | null;
  adminEarnings: AdminEarningEntry[];
  adminWithdrawals: AdminWithdrawalEntry[];
  adminBank: AdminBankDetails;
  users: User[];
  transactions: WalletTransaction[];
  violations?: ViolationRecord[];
  referralStats?: AdminReferralStats;
  stats: {
    totalUsers: number;
    totalBalanceCents: number | null;
    totalDepositsCents: number | null;
    pendingWithdrawalsCount: number;
    autoApprovedWithdrawalsCount: number;
    activeRooms: number;
    onlineConnections: number;
    bannedUsersCount?: number;
  };
}

interface AdminPanelViewProps {
  playerUser: User | null;
  onBackHome: () => void;
}

type PagamentoStatusCategory = 'pending' | 'approved' | 'rejected';

interface PagamentoRecord {
  id: string;
  createdAt: string | null;
  playerEmail: string;
  playerId: string;
  amountCents: number;
  amount: number;
  statusCategory: PagamentoStatusCategory;
  rawStatus: string;
}

interface PagamentosTotals {
  pendingCount: number;
  pendingAmountCents: number;
  approvedCount: number;
  approvedAmountCents: number;
  rejectedCount: number;
  rejectedAmountCents: number;
  totalCount: number;
}

interface PagamentosResponse {
  ok: boolean;
  items: PagamentoRecord[];
  totals: PagamentosTotals;
  error?: string;
}

function pagamentoStatusBadge(status: PagamentoStatusCategory): { text: string; cls: string } {
  switch (status) {
    case 'approved':
      return {
        text: 'Aprovado',
        cls: 'inline-flex items-center rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-400 uppercase',
      };
    case 'rejected':
      return {
        text: 'Negado / Recusado',
        cls: 'inline-flex items-center rounded border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-red-400 uppercase',
      };
    default:
      return {
        text: 'Pendente',
        cls: 'inline-flex items-center rounded border border-[#FACC15]/40 bg-[#FACC15]/15 px-2.5 py-0.5 text-[11px] font-extrabold text-[#FACC15] uppercase',
      };
  }
}

function withdrawBadge(status: WalletTransaction['status']): { text: string; cls: string } {
  switch (status) {
    case 'approved':
    case 'auto_approved':
      return {
        text: 'APROVADO/PAGO',
        cls: 'rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-extrabold text-emerald-400',
      };
    case 'rejected':
      return {
        text: 'REPROVADO',
        cls: 'rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[11px] font-extrabold text-red-400',
      };
    default:
      return {
        text: 'PENDENTE',
        cls: 'rounded border border-[#FACC15]/40 bg-[#FACC15]/15 px-2 py-0.5 text-[11px] font-extrabold text-[#FACC15]',
      };
  }
}

type PasswordConfirmTask =
  | { type: 'reveal_balances' }
  | { type: 'approve_withdrawal'; tx: WalletTransaction };

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  playerUser,
  onBackHome,
}) => {
  // Dedicated in-memory admin session (never persisted to localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [adminAuthSource, setAdminAuthSource] = useState<AdminAuthSource>('api');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [googleLoginLoading, setGoogleLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [lockedUntilMs, setLockedUntilMs] = useState<number>(0);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [minutesLeft, setMinutesLeft] = useState<number>(30);
  const [seenAdmAlertIds, setSeenAdmAlertIds] = useState<Record<string, boolean>>({});
  const { currencySymbol, formatMoney } = useCurrency();

  const [adminTab, setAdminTab] = useState<
    'control' | 'carteira_adm' | 'players' | 'payments' | 'commissions' | 'wallets_banks' | 'admin_saques' | 'overview' | 'bank' | 'moderation'
  >('control');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [revealedBalances, setRevealedBalances] = useState<RevealedBalances | null>(null);
  const [loading, setLoading] = useState(false);
  const [withdrawFilter, setWithdrawFilter] = useState<
    'pending' | 'approved' | 'rejected' | 'all'
  >('pending');
  const [withdrawFeedback, setWithdrawFeedback] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Read-only Pagamentos tab state (dados da tabela `pagamentos` no Supabase)
  const [pagamentosData, setPagamentosData] = useState<PagamentosResponse | null>(null);
  const [pagamentosLoading, setPagamentosLoading] = useState(false);
  const [pagamentosFilter, setPagamentosFilter] = useState<
    'all' | 'pending' | 'approved' | 'rejected'
  >('all');
  const [pagamentosSearch, setPagamentosSearch] = useState('');

  // Comissões 10%, Relatório de Usuários, Minhas Carteiras e Bancos e Saques do ADM
  const [commissionsSummary, setCommissionsSummary] = useState<AdminCommissionsSummary | null>(null);
  const [commissionsLoading, setCommissionsLoading] = useState(false);

  // Players & Ranking tab state (Adicionar, Remover, Editar pontos, Ver ranking)
  const [playerSearch, setPlayerSearch] = useState('');
  const [playersSubView, setPlayersSubView] = useState<'list' | 'ranking'>('list');
  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerEmail, setNewPlayerEmail] = useState('');
  const [newPlayerPassword, setNewPlayerPassword] = useState('');
  const [newPlayerPoints, setNewPlayerPoints] = useState('0');
  const [addingPlayer, setAddingPlayer] = useState(false);
  const [playerFeedback, setPlayerFeedback] = useState<string | null>(null);
  const [editModalUser, setEditModalUser] = useState<User | null>(null);
  const [editModalPoints, setEditModalPoints] = useState('');
  const [editModalBalanceReais, setEditModalBalanceReais] = useState('');
  const [editModalError, setEditModalError] = useState<string | null>(null);
  const [savingEditModal, setSavingEditModal] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);

  // Step-up password confirmation modal (Ver saldo total / Aprovar saque)
  const [copiedWithdrawKeyId, setCopiedWithdrawKeyId] = useState<string | null>(null);

  async function handleCopyAdminWithdrawKey(withdrawId: string, keyValue: string) {
    const clean = keyValue.trim();
    if (!clean) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(clean);
      } else {
        throw new Error('Clipboard unavailable');
      }
      setCopiedWithdrawKeyId(withdrawId);
      window.setTimeout(
        () => setCopiedWithdrawKeyId((prev) => (prev === withdrawId ? null : prev)),
        2200,
      );
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = clean;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedWithdrawKeyId(withdrawId);
        window.setTimeout(
          () => setCopiedWithdrawKeyId((prev) => (prev === withdrawId ? null : prev)),
          2200,
        );
      } catch {
        // ignore
      }
    }
  }
  const [confirmTask, setConfirmTask] = useState<PasswordConfirmTask | null>(null);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);

  // Moderation & Ban state (Banir usuário requires password re-confirmation)
  const [banTargetUser, setBanTargetUser] = useState<User | null>(null);
  const [banDuration, setBanDuration] = useState<BanDuration>('1d');
  const [banReason, setBanReason] = useState('Violação das regras da plataforma');
  const [banAdminPassword, setBanAdminPassword] = useState('');
  const [banModalError, setBanModalError] = useState<string | null>(null);
  const [banSubmitting, setBanSubmitting] = useState(false);
  const [unbanningUserId, setUnbanningUserId] = useState<string | null>(null);
  const [moderationFeedback, setModerationFeedback] = useState<string | null>(null);

  // Carteira 1 (Reais - Pix) independent withdraw state
  const [showBrlWithdraw, setShowBrlWithdraw] = useState(false);
  const [brlWithdrawAmount, setBrlWithdrawAmount] = useState('10,00');
  const [brlPixFallback, setBrlPixFallback] = useState('');
  const [brlWithdrawing, setBrlWithdrawing] = useState(false);
  const [brlFeedback, setBrlFeedback] = useState<string | null>(null);

  // Carteira 2 (Dólar - PayPal) independent withdraw state
  const [showUsdWithdraw, setShowUsdWithdraw] = useState(false);
  const [usdWithdrawAmount, setUsdWithdrawAmount] = useState('10.00');
  const [usdPaypalFallback, setUsdPaypalFallback] = useState('');
  const [usdWithdrawing, setUsdWithdrawing] = useState(false);
  const [usdFeedback, setUsdFeedback] = useState<string | null>(null);

  // "Meu Banco / Receber" forms (editable anytime)
  const [brlBankForm, setBrlBankForm] = useState<Omit<AdminBankBrl, 'updatedAt'>>({
    fullName: '',
    cpf: '',
    bankName: '',
    agency: '',
    accountNumber: '',
    pixKey: '',
  });
  const [usdBankForm, setUsdBankForm] = useState<Omit<AdminBankUsd, 'updatedAt'>>({
    fullName: '',
    paypalEmail: '',
    usBankName: '',
    routingNumber: '',
    accountNumber: '',
  });
  const [savingBrlBank, setSavingBrlBank] = useState(false);
  const [savingUsdBank, setSavingUsdBank] = useState(false);
  const [bankFeedback, setBankFeedback] = useState<string | null>(null);

  const lastActivityRef = useRef<number>(Date.now());
  const lastPingRef = useRef<number>(0);

  const clearAdminSession = useCallback((notice?: string) => {
    setAdminToken(null);
    setAdminEmail(null);
    setAdminAuthSource('api');
    setOverview(null);
    setRevealedBalances(null);
    setConfirmTask(null);
    setConfirmPassword('');
    setConfirmError(null);
    setBanTargetUser(null);
    setBanAdminPassword('');
    setBanModalError(null);
    setError(null);
    if (notice) {
      setSessionExpiredNotice(notice);
    }
  }, []);

  const handleAdminLogout = useCallback(
    async (notice?: string) => {
      const currentTok = adminToken;
      const currentSource = adminAuthSource;
      clearAdminSession(notice);
      if (currentSource === 'firebase') {
        await signOutFirebase();
      } else if (currentSource === 'supabase') {
        await supabase.auth.signOut().catch(() => {});
      } else if (currentTok) {
        try {
          await fetch('/api/admin/auth/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${currentTok}` },
          });
        } catch {
          // ignore network error during logout
        }
      }
    },
    [adminToken, adminAuthSource, clearAdminSession],
  );

  // 30-minute inactivity expiration (client + server synced)
  useEffect(() => {
    if (!adminToken) return;
    lastActivityRef.current = Date.now();
    lastPingRef.current = Date.now();
    setMinutesLeft(30);

    const recordActivity = () => {
      const now = Date.now();
      lastActivityRef.current = now;
      if (adminAuthSource === 'api' && now - lastPingRef.current >= 120_000) {
        lastPingRef.current = now;
        void fetch('/api/admin/auth/ping', {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        })
          .then((res) => {
            if (res.status === 401) {
              clearAdminSession(
                'Sessão ADM expirada após 30 minutos sem atividade. Faça login novamente.',
              );
            }
          })
          .catch(() => {
            // ignore transient network error
          });
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
    ];
    for (const evt of events) {
      window.addEventListener(evt, recordActivity, { passive: true });
    }

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = Math.max(0, ADMIN_IDLE_TIMEOUT_MS - elapsed);
      setMinutesLeft(Math.ceil(remaining / 60_000));
      if (elapsed >= ADMIN_IDLE_TIMEOUT_MS) {
        void handleAdminLogout(
          'Sessão ADM expirada após 30 minutos sem atividade. Faça login novamente.',
        );
      }
    }, 10_000);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, recordActivity);
      }
      window.clearInterval(timer);
    };
  }, [adminToken, adminAuthSource, clearAdminSession, handleAdminLogout]);

  function syncBankForms(bank?: AdminBankDetails) {
    if (!bank) return;
    if (bank.brl) {
      setBrlBankForm({
        fullName: bank.brl.fullName,
        cpf: bank.brl.cpf,
        bankName: bank.brl.bankName,
        agency: bank.brl.agency,
        accountNumber: bank.brl.accountNumber,
        pixKey: bank.brl.pixKey,
      });
    }
    if (bank.usd) {
      setUsdBankForm({
        fullName: bank.usd.fullName,
        paypalEmail: bank.usd.paypalEmail,
        usBankName: bank.usd.usBankName,
        routingNumber: bank.usd.routingNumber,
        accountNumber: bank.usd.accountNumber,
      });
    }
  }

  const fetchOverview = useCallback(
    async (authToken: string) => {
      setLoading(true);
      setError(null);
      try {
        if (adminAuthSource !== 'api') {
          const direct = await fetchDirectAdminOverview();
          setOverview(direct.overview);
          setRevealedBalances(direct.revealedBalances);
          syncBankForms(direct.overview.adminBank);
          return;
        }
        const res = await fetch('/api/admin/overview', {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const parsed = await safeReadJson<AdminOverview & { error?: string; code?: string }>(res);
        if (isStaticHostApiMissing(parsed)) {
          const direct = await fetchDirectAdminOverview();
          setOverview(direct.overview);
          setRevealedBalances(direct.revealedBalances);
          syncBankForms(direct.overview.adminBank);
          return;
        }
        const data = parsed.data || ({} as AdminOverview & { error?: string });
        if (res.status === 401) {
          clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
          return;
        }
        if (!res.ok) {
          setError(data.error || 'Acesso negado.');
          return;
        }
        setOverview(data);
        syncBankForms(data.adminBank);
      } catch {
        try {
          const direct = await fetchDirectAdminOverview();
          setOverview(direct.overview);
          setRevealedBalances(direct.revealedBalances);
          syncBankForms(direct.overview.adminBank);
        } catch {
          setError('Erro de rede ao consultar o servidor.');
        }
      } finally {
        setLoading(false);
      }
    },
    [adminAuthSource, clearAdminSession],
  );

  const fetchPagamentos = useCallback(
    async (authToken: string) => {
      setPagamentosLoading(true);
      try {
        if (adminAuthSource !== 'api') {
          const direct = await fetchDirectAdminPagamentos();
          setPagamentosData(direct);
          return;
        }
        const res = await fetch('/api/admin/pagamentos', {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const parsed = await safeReadJson<PagamentosResponse & { error?: string }>(res);
        if (isStaticHostApiMissing(parsed)) {
          const direct = await fetchDirectAdminPagamentos();
          setPagamentosData(direct);
          return;
        }
        const data = parsed.data;
        if (res.status === 401) {
          clearAdminSession(data?.error || 'Sessão expirada. Faça login novamente.');
          return;
        }
        if (data) {
          setPagamentosData(data);
        }
      } catch {
        try {
          const direct = await fetchDirectAdminPagamentos();
          setPagamentosData(direct);
        } catch {
          setPagamentosData({
            ok: false,
            items: [],
            totals: {
              pendingCount: 0,
              pendingAmountCents: 0,
              approvedCount: 0,
              approvedAmountCents: 0,
              rejectedCount: 0,
              rejectedAmountCents: 0,
              totalCount: 0,
            },
            error: 'Erro de rede ao consultar a tabela pagamentos.',
          });
        }
      } finally {
        setPagamentosLoading(false);
      }
    },
    [adminAuthSource, clearAdminSession],
  );

  const fetchCommissionsSummary = useCallback(
    async (authToken: string) => {
      setCommissionsLoading(true);
      try {
        if (adminAuthSource !== 'api') {
          const direct = await fetchDirectAdminCommissionsSummary();
          setCommissionsSummary(direct);
          return;
        }
        const res = await fetch('/api/admin/commissions/summary', {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const parsed = await safeReadJson<AdminCommissionsSummary & { error?: string }>(res);
        if (isStaticHostApiMissing(parsed)) {
          const direct = await fetchDirectAdminCommissionsSummary();
          setCommissionsSummary(direct);
          return;
        }
        const data = parsed.data;
        if (res.status === 401) {
          clearAdminSession(data?.error || 'Sessão expirada. Faça login novamente.');
          return;
        }
        if (res.ok && data) {
          setCommissionsSummary(data);
        }
      } catch {
        try {
          const direct = await fetchDirectAdminCommissionsSummary();
          setCommissionsSummary(direct);
        } catch {
          // ignore transient network error
        }
      } finally {
        setCommissionsLoading(false);
      }
    },
    [adminAuthSource, clearAdminSession],
  );

  useEffect(() => {
    if (adminToken) {
      void fetchOverview(adminToken);
      void fetchPagamentos(adminToken);
      void fetchCommissionsSummary(adminToken);
    }
  }, [adminToken, fetchOverview, fetchPagamentos, fetchCommissionsSummary]);

  // Auto-refresh TODOS OS JOGADORES so automatic match points updates reflect live in ADM
  useEffect(() => {
    if (!adminToken || adminTab !== 'players') return;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchOverview(adminToken);
      }
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [adminToken, adminTab, fetchOverview]);

  async function handleAdminLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loginLoading || googleLoginLoading) return;
    setLoginError(null);
    setSessionExpiredNotice(null);
    setLoginLoading(true);
    try {
      const result = await authenticateAdminWithEmailPassword(loginEmail, loginPassword);
      if (!result.ok || !result.token) {
        if (result.lockedUntil) {
          setLockedUntilMs(result.lockedUntil);
        }
        setLoginError(result.error || 'Email ou senha incorretos');
        return;
      }
      setLockedUntilMs(0);
      setLoginPassword('');
      setAdminAuthSource(result.source || 'api');
      setAdminToken(result.token);
      setAdminEmail(result.email || loginEmail.trim().toLowerCase());
      setRevealedBalances(null);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Falha ao autenticar no painel ADM.');
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleAdminGoogleLogin() {
    if (loginLoading || googleLoginLoading) return;
    setLoginError(null);
    setSessionExpiredNotice(null);
    setGoogleLoginLoading(true);
    try {
      const result = await authenticateAdminWithFirebaseGoogle();
      if (!result.ok || !result.token) {
        setLoginError(result.error || 'Falha ao autenticar com a conta Google do administrador.');
        return;
      }
      setLockedUntilMs(0);
      setLoginPassword('');
      setAdminAuthSource('firebase');
      setAdminToken(result.token);
      setAdminEmail(result.email || '');
      setRevealedBalances(null);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Falha ao entrar com Google (Firebase).');
    } finally {
      setGoogleLoginLoading(false);
    }
  }

  async function handlePasswordConfirmSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adminToken || !confirmTask || confirmSubmitting) return;
    setConfirmError(null);
    setConfirmSubmitting(true);
    try {
      if (confirmTask.type === 'reveal_balances') {
        if (adminAuthSource !== 'api') {
          const check = await verifyDirectAdminStepUpPassword(
            adminEmail || '',
            confirmPassword,
            adminAuthSource,
          );
          if (!check.ok) {
            setConfirmError(check.error || 'Senha ADM incorreta.');
            return;
          }
          setRevealedBalances({
            adminWalletBalanceCents: overview?.adminWalletBalanceCents ?? 0,
            adminWalletUsdBalanceCents: overview?.adminWalletUsdBalanceCents ?? 0,
            adminTotalEarnedBrlCents: overview?.adminTotalEarnedBrlCents ?? 0,
            adminTotalEarnedUsdCents: overview?.adminTotalEarnedUsdCents ?? 0,
            totalBalanceCents: overview?.stats.totalBalanceCents ?? 0,
            totalDepositsCents: overview?.stats.totalDepositsCents ?? 0,
          });
          setConfirmTask(null);
          setConfirmPassword('');
          return;
        }
        const res = await fetch('/api/admin/balances/reveal', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ password: confirmPassword }),
        });
        const parsed = await safeReadJson<
          Partial<RevealedBalances> & {
            ok?: boolean;
            error?: string;
            lockedOut?: boolean;
            lockedUntil?: number;
          }
        >(res);
        const data = parsed.data || {};
        if (data.lockedOut) {
          if (data.lockedUntil) setLockedUntilMs(data.lockedUntil);
          clearAdminSession('Muitas tentativas, tente depois');
          return;
        }
        if (res.status === 401 && !data.error?.includes('Senha')) {
          clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
          return;
        }
        if (!res.ok || !data.ok) {
          setConfirmError(data.error || 'Senha ADM incorreta.');
          return;
        }
        setRevealedBalances({
          adminWalletBalanceCents: data.adminWalletBalanceCents ?? 0,
          adminWalletUsdBalanceCents: data.adminWalletUsdBalanceCents ?? 0,
          adminTotalEarnedBrlCents: data.adminTotalEarnedBrlCents ?? 0,
          adminTotalEarnedUsdCents: data.adminTotalEarnedUsdCents ?? 0,
          totalBalanceCents: data.totalBalanceCents ?? 0,
          totalDepositsCents: data.totalDepositsCents ?? 0,
        });
        setConfirmTask(null);
        setConfirmPassword('');
        return;
      }

      if (confirmTask.type === 'approve_withdrawal') {
        const res = await fetch(`/api/admin/withdrawals/${confirmTask.tx.id}/approve`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ adminPassword: confirmPassword }),
        });
        const data = (await res.json()) as {
          error?: string;
          lockedOut?: boolean;
          lockedUntil?: number;
        };
        if (data.lockedOut) {
          if (data.lockedUntil) setLockedUntilMs(data.lockedUntil);
          clearAdminSession('Muitas tentativas, tente depois');
          return;
        }
        if (res.status === 401 && !data.error?.includes('Senha')) {
          clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
          return;
        }
        if (!res.ok) {
          setConfirmError(data.error || 'Erro ao aprovar saque.');
          return;
        }
        const approvedLabel =
          confirmTask.tx.displayCurrency === 'USD' && confirmTask.tx.displayAmountCents
            ? formatUsd(confirmTask.tx.displayAmountCents)
            : formatBrl(confirmTask.tx.amountCents);
        setWithdrawFeedback(
          `Saque de ${confirmTask.tx.userName} (${approvedLabel}) marcado como APROVADO / PAGO!`,
        );
        setConfirmTask(null);
        setConfirmPassword('');
        setRevealedBalances(null);
        void fetchOverview(adminToken);
      }
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : 'Falha ao confirmar senha ADM.');
    } finally {
      setConfirmSubmitting(false);
    }
  }

  async function handleAdjustBalance(targetUserId: string, deltaCents: number) {
    if (!adminToken) return;
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${targetUserId}/balance`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ deltaCents }),
      });
      const data = (await res.json()) as { user?: User; error?: string };
      if (res.status === 401) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok || !data.user) {
        setError(data.error || 'Erro ao ajustar saldo.');
        return;
      }
      setRevealedBalances(null);
      void fetchOverview(adminToken);
    } catch {
      setError('Erro de conexão.');
    }
  }

  async function handleAddPlayer(e: React.FormEvent) {
    e.preventDefault();
    if (!adminToken || addingPlayer) return;
    setError(null);
    setPlayerFeedback(null);
    const parsedPoints = Number.parseInt(newPlayerPoints.trim() || '0', 10);
    if (!Number.isInteger(parsedPoints) || parsedPoints < 0) {
      setError('Informe um valor válido de pontos iniciais (0 ou maior).');
      return;
    }
    setAddingPlayer(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: newPlayerName.trim(),
          email: newPlayerEmail.trim(),
          password: newPlayerPassword,
          points: parsedPoints,
        }),
      });
      const data = (await res.json()) as { user?: User; error?: string };
      if (res.status === 401) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok || !data.user) {
        setError(data.error || 'Erro ao adicionar jogador.');
        return;
      }
      setNewPlayerName('');
      setNewPlayerEmail('');
      setNewPlayerPassword('');
      setNewPlayerPoints('0');
      setPlayerFeedback(
        `Jogador "${data.user.name}" adicionado com sucesso (${data.user.points ?? parsedPoints} pts)!`,
      );
      void fetchOverview(adminToken);
    } catch {
      setError('Erro de conexão ao adicionar jogador.');
    } finally {
      setAddingPlayer(false);
    }
  }

  function openEditPlayerModal(targetUser: User) {
    const pts =
      typeof targetUser.points === 'number'
        ? targetUser.points
        : targetUser.wins * 3 + targetUser.draws;
    const balanceReais = ((Math.max(0, targetUser.balanceCents || 0)) / 100)
      .toFixed(2)
      .replace('.', ',');
    setEditModalUser(targetUser);
    setEditModalPoints(String(pts));
    setEditModalBalanceReais(balanceReais);
    setEditModalError(null);
    setConfirmDeleteId(null);
  }

  async function handleSavePlayerEditModal(e: React.FormEvent) {
    e.preventDefault();
    if (!adminToken || !editModalUser || savingEditModal) return;

    const trimmedPoints = editModalPoints.trim();
    const parsedPoints = Number.parseInt(trimmedPoints, 10);
    if (
      !/^\d+$/.test(trimmedPoints) ||
      !Number.isInteger(parsedPoints) ||
      parsedPoints < 0 ||
      parsedPoints > 1_000_000
    ) {
      setEditModalError('Informe um número inteiro válido de Pontos (entre 0 e 1.000.000).');
      return;
    }

    const trimmedBalance = editModalBalanceReais.trim();
    const parsedBalanceCents =
      trimmedBalance === '' || trimmedBalance === '0' || trimmedBalance === '0,00' || trimmedBalance === '0.00'
        ? 0
        : parseMoneyInputToCents(trimmedBalance);
    if (
      !Number.isInteger(parsedBalanceCents) ||
      parsedBalanceCents < 0 ||
      parsedBalanceCents > 100_000_000 ||
      (trimmedBalance !== '0' &&
        trimmedBalance !== '0,00' &&
        trimmedBalance !== '0.00' &&
        parsedBalanceCents === 0 &&
        !/^0+([.,]0+)?$/.test(trimmedBalance.replace(/^R\$\s*/i, '')))
    ) {
      setEditModalError('Informe um valor válido de Saldo em R$ (ex: 25,00).');
      return;
    }

    setSavingEditModal(true);
    setEditModalError(null);
    setError(null);
    setPlayerFeedback(null);
    try {
      const res = await fetch(`/api/admin/users/${editModalUser.id}/edit`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          points: parsedPoints,
          balanceCents: parsedBalanceCents,
        }),
      });
      const data = (await res.json()) as {
        user?: User;
        error?: string;
      };
      if (res.status === 401) {
        setEditModalUser(null);
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok || !data.user) {
        setEditModalError(data.error || 'Erro ao salvar Pontos e Saldo do jogador.');
        return;
      }
      setEditModalUser(null);
      setPlayerFeedback(
        `${data.user.name} atualizado separadamente: Pontos = ${data.user.points ?? parsedPoints} pts · Saldo = ${formatBrl(data.user.balanceCents)}`,
      );
      void fetchOverview(adminToken);
    } catch {
      setEditModalError('Erro de conexão ao salvar alterações do jogador.');
    } finally {
      setSavingEditModal(false);
    }
  }

  async function handleRemovePlayer(targetUser: User) {
    if (!adminToken || deletingUserId) return;
    setDeletingUserId(targetUser.id);
    setError(null);
    setPlayerFeedback(null);
    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (res.status === 401) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setError(data.error || 'Erro ao remover jogador.');
        return;
      }
      setConfirmDeleteId(null);
      setPlayerFeedback(`Jogador "${targetUser.name}" removido do sistema.`);
      void fetchOverview(adminToken);
    } catch {
      setError('Erro de conexão ao remover jogador.');
    } finally {
      setDeletingUserId(null);
    }
  }

  async function handleConfirmBan(e: React.FormEvent) {
    e.preventDefault();
    if (!adminToken || !banTargetUser) return;
    setBanSubmitting(true);
    setBanModalError(null);
    setError(null);
    setModerationFeedback(null);
    try {
      const res = await fetch(`/api/admin/users/${banTargetUser.id}/ban`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          duration: banDuration,
          reason: banReason.trim() || 'Violação das regras da plataforma',
          adminPassword: banAdminPassword,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        lockedOut?: boolean;
        lockedUntil?: number;
      };
      if (data.lockedOut) {
        if (data.lockedUntil) setLockedUntilMs(data.lockedUntil);
        clearAdminSession('Muitas tentativas, tente depois');
        return;
      }
      if (res.status === 401 && !data.error?.includes('Senha')) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setBanModalError(data.error || 'Erro ao banir usuário.');
        return;
      }
      setModerationFeedback(
        `Usuário ${banTargetUser.name} banido (${BAN_DURATION_OPTIONS.find((o) => o.value === banDuration)?.label || banDuration}).`,
      );
      setBanTargetUser(null);
      setBanAdminPassword('');
      setBanModalError(null);
      void fetchOverview(adminToken);
    } catch {
      setBanModalError('Erro de conexão ao banir usuário.');
    } finally {
      setBanSubmitting(false);
    }
  }

  async function handleUnbanUser(targetUser: User) {
    if (!adminToken) return;
    setUnbanningUserId(targetUser.id);
    setError(null);
    setModerationFeedback(null);
    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}/unban`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await res.json()) as { error?: string };
      if (res.status === 401) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setError(data.error || 'Erro ao desbanir usuário.');
        return;
      }
      setModerationFeedback(`Usuário ${targetUser.name} desbanido com sucesso.`);
      void fetchOverview(adminToken);
    } catch {
      setError('Erro de conexão ao desbanir usuário.');
    } finally {
      setUnbanningUserId(null);
    }
  }

  async function handleRejectWithdrawal(tx: WalletTransaction) {
    if (!adminToken) return;
    setError(null);
    setWithdrawFeedback(null);
    setRejectingId(tx.id);
    try {
      const res = await fetch(`/api/admin/withdrawals/${tx.id}/reject`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await res.json()) as { error?: string };
      if (res.status === 401) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setError(data.error || 'Erro ao reprovar saque.');
        return;
      }
      const valLabel =
        tx.displayCurrency === 'USD' && tx.displayAmountCents
          ? formatUsd(tx.displayAmountCents)
          : formatBrl(tx.amountCents);
      setWithdrawFeedback(
        `Saque de ${tx.userName} (${valLabel}) reprovado! O valor foi devolvido automaticamente ao saldo do jogador.`,
      );
      setRevealedBalances(null);
      void fetchOverview(adminToken);
    } catch {
      setError('Erro ao conectar com o servidor.');
    } finally {
      setRejectingId(null);
    }
  }

  const rate = overview?.exchangeRateBrlPerUsd || DEFAULT_BRL_PER_USD;
  const usdMinCents = Math.ceil(1000 / rate);
  const usdMaxCents = Math.floor(500_000 / rate);

  async function handleWithdrawBrlWallet(e: React.FormEvent) {
    e.preventDefault();
    if (!adminToken || !overview) return;
    if (!revealedBalances) {
      setConfirmTask({ type: 'reveal_balances' });
      setConfirmPassword('');
      setConfirmError(null);
      return;
    }
    const cents = parseMoneyInputToCents(brlWithdrawAmount);
    if (!cents || cents < 1000 || cents > 500_000) {
      setError('Saque em Reais inválido. Mínimo R$ 10,00 e máximo R$ 5.000,00.');
      return;
    }
    if (cents > revealedBalances.adminWalletBalanceCents) {
      setError('Saldo insuficiente em Meus Ganhos em Reais.');
      return;
    }
    const pixKeyToUse = overview.adminBank.brl?.pixKey || brlPixFallback.trim();
    if (pixKeyToUse.length < 5) {
      setError('Cadastre seu banco em "Meu Banco / Receber" ou informe sua Chave Pix.');
      return;
    }

    setBrlWithdrawing(true);
    setError(null);
    setBrlFeedback(null);
    try {
      const res = await fetch('/api/admin/wallet/withdraw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          amountCents: cents,
          currency: 'BRL' satisfies CurrencyCode,
          paymentMethod: 'pix' satisfies PaymentMethod,
          pixKey: pixKeyToUse,
        }),
      });
      const data = (await res.json()) as {
        adminWalletBalanceCents?: number;
        adminWithdrawals?: AdminWithdrawalEntry[];
        error?: string;
      };
      if (res.status === 401) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok || typeof data.adminWalletBalanceCents !== 'number') {
        setError(data.error || 'Erro ao sacar ganhos em Reais.');
        return;
      }
      setRevealedBalances((prev) =>
        prev ? { ...prev, adminWalletBalanceCents: data.adminWalletBalanceCents! } : prev,
      );
      setOverview((prev) =>
        prev
          ? { ...prev, adminWithdrawals: data.adminWithdrawals ?? prev.adminWithdrawals }
          : prev,
      );
      setBrlFeedback(`Saque de ${formatBrl(cents)} via Pix (${pixKeyToUse}) realizado com sucesso!`);
      setShowBrlWithdraw(false);
    } catch {
      setError('Erro de conexão ao processar saque em Reais.');
    } finally {
      setBrlWithdrawing(false);
    }
  }

  async function handleWithdrawUsdWallet(e: React.FormEvent) {
    e.preventDefault();
    if (!adminToken || !overview) return;
    if (!revealedBalances) {
      setConfirmTask({ type: 'reveal_balances' });
      setConfirmPassword('');
      setConfirmError(null);
      return;
    }
    const cents = parseMoneyInputToCents(usdWithdrawAmount);
    if (!cents || cents < usdMinCents || cents > usdMaxCents) {
      setError(
        `Saque em Dólar inválido. Mínimo ${formatUsd(usdMinCents)} e máximo ${formatUsd(usdMaxCents)}.`,
      );
      return;
    }
    if (cents > revealedBalances.adminWalletUsdBalanceCents) {
      setError('Saldo insuficiente em Meus Ganhos em Dólar.');
      return;
    }
    const paypalToUse = overview.adminBank.usd?.paypalEmail || usdPaypalFallback.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalToUse)) {
      setError('Cadastre seu banco/PayPal em "Meu Banco / Receber" ou informe um e-mail do PayPal válido.');
      return;
    }

    setUsdWithdrawing(true);
    setError(null);
    setUsdFeedback(null);
    try {
      const res = await fetch('/api/admin/wallet/withdraw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          amountCents: cents,
          currency: 'USD' satisfies CurrencyCode,
          paymentMethod: 'paypal' satisfies PaymentMethod,
          paypalEmail: paypalToUse,
        }),
      });
      const data = (await res.json()) as {
        adminWalletUsdBalanceCents?: number;
        adminWithdrawals?: AdminWithdrawalEntry[];
        error?: string;
      };
      if (res.status === 401) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok || typeof data.adminWalletUsdBalanceCents !== 'number') {
        setError(data.error || 'Erro ao sacar ganhos em Dólar.');
        return;
      }
      setRevealedBalances((prev) =>
        prev ? { ...prev, adminWalletUsdBalanceCents: data.adminWalletUsdBalanceCents! } : prev,
      );
      setOverview((prev) =>
        prev
          ? { ...prev, adminWithdrawals: data.adminWithdrawals ?? prev.adminWithdrawals }
          : prev,
      );
      setUsdFeedback(
        `Saque de ${formatUsd(cents)} via PayPal (${paypalToUse}) realizado com sucesso!`,
      );
      setShowUsdWithdraw(false);
    } catch {
      setError('Erro de conexão ao processar saque em Dólar.');
    } finally {
      setUsdWithdrawing(false);
    }
  }

  async function handleSaveBrlBank(e: React.FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setError(null);
    setBankFeedback(null);
    setSavingBrlBank(true);
    try {
      const res = await fetch('/api/admin/bank/brl', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(brlBankForm),
      });
      const data = (await res.json()) as { adminBank?: AdminBankDetails; error?: string };
      if (res.status === 401) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok || !data.adminBank) {
        setError(data.error || 'Erro ao salvar dados bancários em Reais.');
        return;
      }
      setOverview((prev) => (prev ? { ...prev, adminBank: data.adminBank! } : prev));
      setBankFeedback('Banco para receber em Reais (Pix) salvo com sucesso!');
    } catch {
      setError('Erro de conexão ao salvar banco em Reais.');
    } finally {
      setSavingBrlBank(false);
    }
  }

  async function handleSaveUsdBank(e: React.FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setError(null);
    setBankFeedback(null);
    setSavingUsdBank(true);
    try {
      const res = await fetch('/api/admin/bank/usd', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(usdBankForm),
      });
      const data = (await res.json()) as { adminBank?: AdminBankDetails; error?: string };
      if (res.status === 401) {
        clearAdminSession(data.error || 'Sessão expirada. Faça login novamente.');
        return;
      }
      if (!res.ok || !data.adminBank) {
        setError(data.error || 'Erro ao salvar dados bancários em Dólar.');
        return;
      }
      setOverview((prev) => (prev ? { ...prev, adminBank: data.adminBank! } : prev));
      setBankFeedback('Banco nos EUA / PayPal para receber em Dólar salvo com sucesso!');
    } catch {
      setError('Erro de conexão ao salvar banco em Dólar.');
    } finally {
      setSavingUsdBank(false);
    }
  }

  // Jogador normal logado que colar /admin na barra vê "Acesso restrito"
  if (!adminToken && playerUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050505] px-4 py-14 text-white">
        <div className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#0D0D0F] p-7 text-center shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/15 text-red-400">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h1 className="font-display mt-4 text-3xl font-extrabold tracking-wide text-red-400 uppercase">
            Acesso restrito
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Esta área não está disponível para contas de jogadores.
          </p>
          <button
            type="button"
            onClick={onBackHome}
            className="mt-6 min-h-[46px] w-full rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-extrabold text-black uppercase hover:bg-[#EAB308]"
          >
            Voltar para o site
          </button>
        </div>
      </div>
    );
  }

  // Rota /admin escondida — tela de Acesso Restrito + Login exclusivo
  if (!adminToken) {
    const isCurrentlyLocked = lockedUntilMs > Date.now();
    return (
      <div className="relative flex min-h-screen items-center justify-center bg-[#050505] px-4 py-14 text-white">
        <div className="fixed top-3 right-3 z-40 sm:top-4 sm:right-6">
          <HeaderBellGlobeControls
            alertCount={0}
            alerts={[]}
            alertsTitle="Alertas ADM"
            emptyAlertsText="Faça login no Painel ADM para ver alertas de saques e pagamentos."
          />
        </div>
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-7 shadow-2xl">
          <div className="text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#FACC15]/30 bg-[#FACC15]/10 text-[#FACC15]">
              <Lock className="h-7 w-7" />
            </div>
            <h1 className="font-display mt-4 text-3xl font-extrabold tracking-wide text-white uppercase">
              Painel ADM
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              REIS DA DAMA FUTEBOL — Acesso restrito ao administrador.
            </p>
          </div>

          {sessionExpiredNotice && (
            <div className="mt-5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-300">
              {sessionExpiredNotice}
            </div>
          )}

          {loginError && (
            <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2.5 text-xs font-bold text-red-300">
              {loginError}
            </div>
          )}

          <form onSubmit={handleAdminLoginSubmit} className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">E-mail</label>
              <input
                type="email"
                required
                autoComplete="username"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="seuemail@exemplo.com"
                className="min-h-[44px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">Senha</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-[44px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loginLoading || googleLoginLoading || isCurrentlyLocked}
              className="min-h-[46px] w-full rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] disabled:opacity-50"
            >
              {loginLoading ? 'Verificando...' : 'Entrar'}
            </button>
          </form>

          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-zinc-800" />
            <span className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
              ou
            </span>
            <div className="h-px flex-1 bg-zinc-800" />
          </div>

          <button
            type="button"
            disabled={loginLoading || googleLoginLoading || isCurrentlyLocked}
            onClick={() => void handleAdminGoogleLogin()}
            className="min-h-[44px] w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:border-[#FACC15]/50 hover:bg-zinc-800 disabled:opacity-50"
          >
            {googleLoginLoading ? 'Conectando com Google...' : 'Entrar com Google (Firebase ADM)'}
          </button>

          <button
            type="button"
            onClick={onBackHome}
            className="mt-3 min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2 text-xs font-semibold text-zinc-400 hover:bg-zinc-900 hover:text-white"
          >
            Voltar para o site
          </button>
        </div>
      </div>
    );
  }

  const brlEarnings = overview?.adminEarnings.filter((e) => e.currency !== 'USD') ?? [];
  const usdEarnings = overview?.adminEarnings.filter((e) => e.currency === 'USD') ?? [];
  const brlAdminWithdrawals =
    overview?.adminWithdrawals.filter((w) => w.currency !== 'USD') ?? [];
  const usdAdminWithdrawals =
    overview?.adminWithdrawals.filter((w) => w.currency === 'USD') ?? [];

  const allWithdrawals = overview?.transactions.filter((t) => t.type === 'withdraw') ?? [];
  const filteredWithdrawals = allWithdrawals.filter((w) => {
    if (withdrawFilter === 'all') return true;
    if (withdrawFilter === 'approved') return w.status === 'approved' || w.status === 'auto_approved';
    return w.status === withdrawFilter;
  });
  const approvedWithdrawalsCount = allWithdrawals.filter(
    (w) => w.status === 'approved' || w.status === 'auto_approved',
  ).length;
  const deposits = overview?.transactions.filter((t) => t.type === 'deposit') ?? [];

  const pendingWithdrawalsList = allWithdrawals.filter((w) => w.status === 'pending');
  const pendingPagamentosList =
    pagamentosData?.items.filter((p) => p.statusCategory === 'pending') ?? [];
  const recentApprovedPagamentos =
    pagamentosData?.items.filter((p) => p.statusCategory === 'approved').slice(0, 4) ?? [];

  const admAlerts: HeaderAlertItem[] = [
    ...pendingWithdrawalsList.slice(0, 5).map((w): HeaderAlertItem => {
      const id = `adm-w-${w.id}`;
      return {
        id,
        title: `Saque pendente · ${w.userName}`,
        subtitle: `${formatMoney(w.amountCents)} aguardando aprovação do ADM`,
        timeLabel: new Date(w.createdAt).toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        unread: !seenAdmAlertIds[id],
        tone: 'gold',
        onClick: () => {
          setSeenAdmAlertIds((prev) => ({ ...prev, [id]: true }));
          setAdminTab('control');
        },
      };
    }),
    ...pendingPagamentosList.slice(0, 5).map((p): HeaderAlertItem => {
      const id = `adm-p-pend-${p.id}`;
      return {
        id,
        title: `Pagamento pendente · ${formatMoney(p.amountCents)}`,
        subtitle: p.playerEmail || p.playerId || 'Aguardando confirmação',
        timeLabel: p.createdAt
          ? new Date(p.createdAt).toLocaleTimeString('pt-BR', {
              hour: '2-digit',
              minute: '2-digit',
            })
          : undefined,
        unread: !seenAdmAlertIds[id],
        tone: 'gold',
        onClick: () => {
          setSeenAdmAlertIds((prev) => ({ ...prev, [id]: true }));
          setAdminTab('payments');
        },
      };
    }),
    ...recentApprovedPagamentos.map((p): HeaderAlertItem => {
      const id = `adm-p-ok-${p.id}`;
      return {
        id,
        title: `Pagamento aprovado · ${formatMoney(p.amountCents)}`,
        subtitle: p.playerEmail || p.playerId || 'Creditado na Carteira ADM',
        timeLabel: p.createdAt
          ? new Date(p.createdAt).toLocaleTimeString('pt-BR', {
              hour: '2-digit',
              minute: '2-digit',
            })
          : undefined,
        unread: !seenAdmAlertIds[id],
        tone: 'emerald',
        onClick: () => {
          setSeenAdmAlertIds((prev) => ({ ...prev, [id]: true }));
          setAdminTab('carteira_adm');
        },
      };
    }),
  ];

  const admUnreadAlertsCount = admAlerts.filter((a) => a.unread).length;

  return (
    <div className="min-h-screen bg-[#050505] pb-16 text-white">
      <section className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackHome}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900 hover:text-white"
              aria-label="Voltar ao site"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h1 className="font-display text-3xl font-extrabold tracking-wide text-white uppercase sm:text-4xl">
                Painel Administrativo — Acesso Restrito
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                <span>Sessão autenticada: {adminEmail}</span>
                <span className="inline-flex items-center gap-1 text-[#FACC15]">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Expira em {minutesLeft} min sem atividade</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Notification Bell + Language Globe always side-by-side in ADM top bar */}
            <HeaderBellGlobeControls
              alertCount={admUnreadAlertsCount}
              alerts={admAlerts}
              alertsTitle="Alertas ADM"
              emptyAlertsText="Nenhum alerta pendente no momento."
              onMarkAllRead={() => {
                const next: Record<string, boolean> = {};
                for (const a of admAlerts) next[a.id] = true;
                setSeenAdmAlertIds((prev) => ({ ...prev, ...next }));
              }}
              footerActionLabel="Abrir Carteira ADM (PayPal)"
              onFooterAction={() => setAdminTab('carteira_adm')}
            />

            {revealedBalances ? (
              <button
                type="button"
                onClick={() => setRevealedBalances(null)}
                className="flex min-h-[40px] items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-bold text-zinc-200 hover:bg-zinc-800"
              >
                <EyeOff className="h-3.5 w-3.5 text-[#FACC15]" />
                <span>Ocultar Saldo Total</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setConfirmTask({ type: 'reveal_balances' });
                  setConfirmPassword('');
                  setConfirmError(null);
                }}
                className="flex min-h-[40px] items-center gap-2 rounded-lg bg-[#FACC15] px-4 py-2 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Ver Saldo Total</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (adminToken) {
                  void fetchOverview(adminToken);
                  void fetchPagamentos(adminToken);
                  void fetchCommissionsSummary(adminToken);
                }
              }}
              className="flex min-h-[40px] items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-900"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#FACC15] ${loading || pagamentosLoading || commissionsLoading ? 'animate-spin' : ''}`}
              />
              <span>Atualizar</span>
            </button>

            <button
              type="button"
              onClick={() => void handleAdminLogout()}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs font-bold text-red-300 hover:bg-red-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>

      {/* Sub-navigation tabs inside /adm */}
      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setAdminTab('control');
            setError(null);
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'control'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <ShieldAlert className="h-4 w-4" />
          <span>Painel Principal</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAdminTab('carteira_adm');
            setError(null);
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'carteira_adm'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <Wallet className="h-4 w-4" />
          <span>Carteira ADM (PayPal)</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAdminTab('players');
            setError(null);
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'players'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>Jogadores &amp; Ranking ({overview?.users.filter((u) => u.role !== 'admin').length ?? 0})</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAdminTab('commissions');
            setError(null);
            if (adminToken) {
              void fetchCommissionsSummary(adminToken);
            }
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'commissions'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <Coins className="h-4 w-4" />
          <span>Comissões (10%)</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAdminTab('wallets_banks');
            setError(null);
            if (adminToken) {
              void fetchCommissionsSummary(adminToken);
            }
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'wallets_banks'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <Building2 className="h-4 w-4" />
          <span>Carteiras e Bancos</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAdminTab('admin_saques');
            setError(null);
            if (adminToken) {
              void fetchCommissionsSummary(adminToken);
            }
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'admin_saques'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>
            Saques
            {(commissionsSummary?.withdrawals.filter((w) => w.status === 'pendente').length ?? 0) > 0
              ? ` (${commissionsSummary?.withdrawals.filter((w) => w.status === 'pendente').length})`
              : ''}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAdminTab('payments');
            setError(null);
            if (adminToken) {
              void fetchPagamentos(adminToken);
            }
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'payments'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <CreditCard className="h-4 w-4" />
          <span>
            Pagamentos
            {pagamentosData?.ok ? ` (${pagamentosData.totals.totalCount})` : ''}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAdminTab('overview');
            setError(null);
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'overview'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <Wallet className="h-4 w-4" />
          <span>Carteiras &amp; Saques</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAdminTab('bank');
            setError(null);
            setBankFeedback(null);
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'bank'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <Building2 className="h-4 w-4" />
          <span>Meu Banco / Receber</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAdminTab('moderation');
            setError(null);
            setModerationFeedback(null);
          }}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-xs font-extrabold uppercase transition-colors ${
            adminTab === 'moderation'
              ? 'bg-[#FACC15] text-black'
              : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
          }`}
        >
          <Gavel className="h-4 w-4" />
          <span>
            Moderação &amp; Banimentos
            {(overview?.stats.bannedUsersCount ?? 0) > 0
              ? ` (${overview?.stats.bannedUsersCount})`
              : ''}
          </span>
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {playerFeedback && (
        <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
          {playerFeedback}
        </div>
      )}

      {moderationFeedback && (
        <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
          {moderationFeedback}
        </div>
      )}

      {adminTab === 'control' && adminToken && (
        <AdminControlDashboard
          adminToken={adminToken}
          authSource={adminAuthSource}
          onSessionExpired={clearAdminSession}
          onDataChanged={() => {
            void fetchOverview(adminToken);
            void fetchCommissionsSummary(adminToken);
          }}
        />
      )}

      {adminTab === 'carteira_adm' && adminToken && (
        <AdminCarteiraAdmPanel
          adminToken={adminToken}
          authSource={adminAuthSource}
          onSessionExpired={clearAdminSession}
        />
      )}

      {overview && adminTab === 'players' && (() => {
        const allPlayers = overview.users.filter((u) => u.role !== 'admin');
        const q = playerSearch.trim().toLowerCase();
        const filteredPlayers = q
          ? allPlayers.filter(
              (u) =>
                u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
            )
          : allPlayers;
        const rankedPlayers = [...allPlayers].sort((a, b) => {
          const ptsA = typeof a.points === 'number' ? a.points : a.wins * 3 + a.draws;
          const ptsB = typeof b.points === 'number' ? b.points : b.wins * 3 + b.draws;
          if (ptsB !== ptsA) return ptsB - ptsA;
          if (b.wins !== a.wins) return b.wins - a.wins;
          return b.balanceCents - a.balanceCents;
        });

        return (
          <div className="mt-6 space-y-6">
            {/* Adicionar Jogador */}
            <div className="rounded-xl border border-[#FACC15]/30 bg-[#0D0D0F] p-5">
              <div className="flex items-center gap-2 text-lg font-extrabold text-[#FACC15] uppercase">
                <UserPlus className="h-5 w-5" />
                <h2 className="font-display tracking-wide">Adicionar Jogador</h2>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Cadastre um novo jogador diretamente no sistema com pontos iniciais.
              </p>
              <form
                onSubmit={handleAddPlayer}
                className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
              >
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-zinc-300">
                    Nome do Jogador
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={40}
                    value={newPlayerName}
                    onChange={(e) => setNewPlayerName(e.target.value)}
                    placeholder="Ex: Carlos Silva"
                    className="min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-zinc-300">
                    E-mail
                  </label>
                  <input
                    type="email"
                    required
                    value={newPlayerEmail}
                    onChange={(e) => setNewPlayerEmail(e.target.value)}
                    placeholder="jogador@email.com"
                    className="min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-zinc-300">
                    Senha inicial
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    maxLength={128}
                    value={newPlayerPassword}
                    onChange={(e) => setNewPlayerPassword(e.target.value)}
                    placeholder="Mín. 6 caracteres"
                    className="min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-zinc-300">
                    Pontos iniciais
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step={1}
                    value={newPlayerPoints}
                    onChange={(e) => setNewPlayerPoints(e.target.value)}
                    className="font-mono-num min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs text-white focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={addingPlayer}
                    className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] disabled:opacity-50"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>{addingPlayer ? 'Salvando...' : 'Adicionar Jogador'}</span>
                  </button>
                </div>
              </form>
            </div>

            {/* Alternar entre Lista de Jogadores e Ver Ranking */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPlayersSubView('list')}
                  className={`flex min-h-[40px] items-center gap-2 rounded-lg px-4 text-xs font-extrabold uppercase transition-colors ${
                    playersSubView === 'list'
                      ? 'bg-white text-black'
                      : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
                  }`}
                >
                  <Users className="h-4 w-4" />
                  <span>Lista de Todos os Jogadores ({allPlayers.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPlayersSubView('ranking')}
                  className={`flex min-h-[40px] items-center gap-2 rounded-lg px-4 text-xs font-extrabold uppercase transition-colors ${
                    playersSubView === 'ranking'
                      ? 'bg-[#FACC15] text-black'
                      : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
                  }`}
                >
                  <Trophy className="h-4 w-4" />
                  <span>Ver Ranking</span>
                </button>
              </div>

              {playersSubView === 'list' && (
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={playerSearch}
                    onChange={(e) => setPlayerSearch(e.target.value)}
                    placeholder="Buscar por nome ou e-mail..."
                    className="min-h-[38px] w-full rounded-lg border border-zinc-800 bg-zinc-950 pr-3 pl-9 text-xs text-white placeholder-zinc-500 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Lista de Todos os Jogadores (com Pontos, Saldo e Modal de Edição separado) */}
            {playersSubView === 'list' && (
              <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
                <h2 className="font-display text-xl font-bold tracking-wide text-white uppercase">
                  Todos os Jogadores ({filteredPlayers.length})
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Clique no lápis para editar Pontos (ranking) e Saldo em R$ separadamente, ou remova contas cadastradas.
                </p>

                {filteredPlayers.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-6 text-center text-xs text-zinc-400">
                    Nenhum jogador encontrado. Use o formulário acima para adicionar um jogador.
                  </div>
                ) : (
                  <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950">
                    <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-zinc-800 text-xs font-semibold text-zinc-400">
                          <th className="px-4 py-3">Jogador</th>
                          <th className="px-4 py-3">E-mail</th>
                          <th className="px-4 py-3 text-right">Pontos / Saldo Fictício</th>
                          <th className="px-4 py-3 text-right">Saldo em R$</th>
                          <th className="px-4 py-3 text-right">V / E / D</th>
                          <th className="px-4 py-3 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70">
                        {filteredPlayers.map((u) => {
                          const pts = typeof u.points === 'number' ? u.points : u.wins * 3 + u.draws;
                          const isConfirmDelete = confirmDeleteId === u.id;
                          return (
                            <tr key={u.id} className="hover:bg-zinc-900/50">
                              <td className="px-4 py-3 font-semibold text-white">
                                <div>{u.name}</div>
                                {u.ban && (
                                  <span className="mt-0.5 inline-block rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-400">
                                    BANIDO
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-xs text-zinc-300">{u.email}</td>
                              <td className="font-mono-num px-4 py-3 text-right">
                                <span className="font-extrabold text-[#FACC15]">{pts} pts</span>
                              </td>
                              <td className="font-mono-num px-4 py-3 text-right text-xs font-extrabold text-emerald-300">
                                {formatMoney(u.balanceCents)}
                              </td>
                              <td className="font-mono-num px-4 py-3 text-right text-xs text-zinc-300">
                                {u.wins} / {u.draws} / {u.losses}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openEditPlayerModal(u)}
                                    title="Editar Pontos e Saldo"
                                    aria-label={`Editar ${u.name}`}
                                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#FACC15]/40 bg-[#FACC15]/10 px-3 text-xs font-bold text-[#FACC15] hover:bg-[#FACC15]/20"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                    <span>Editar</span>
                                  </button>

                                  {isConfirmDelete ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={deletingUserId === u.id}
                                        onClick={() => void handleRemovePlayer(u)}
                                        className="min-h-[34px] rounded-lg bg-red-600 px-3 text-xs font-extrabold text-white hover:bg-red-500 disabled:opacity-50"
                                      >
                                        {deletingUserId === u.id ? 'Removendo...' : 'Confirmar'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="min-h-[34px] rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
                                      >
                                        Cancelar
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(u.id)}
                                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 text-xs font-bold text-red-300 hover:bg-red-500/20"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      <span>Remover</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Ver Ranking dentro do Painel ADM */}
            {playersSubView === 'ranking' && (
              <div className="rounded-xl border border-[#FACC15]/30 bg-[#0D0D0F] p-5">
                <div className="flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-[#FACC15]" />
                  <h2 className="font-display text-xl font-bold tracking-wide text-white uppercase">
                    Ranking Oficial de Jogadores ({rankedPlayers.length})
                  </h2>
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  Classificação ordenada por pontos, vitórias e saldo em tempo real.
                </p>

                {rankedPlayers.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-6 text-center text-xs text-zinc-400">
                    Nenhum jogador cadastrado para exibir no ranking ainda.
                  </div>
                ) : (
                  <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950">
                    <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-zinc-800 text-xs font-semibold text-zinc-400">
                          <th className="px-4 py-3">Posição</th>
                          <th className="px-4 py-3">Jogador</th>
                          <th className="px-4 py-3">E-mail</th>
                          <th className="px-4 py-3 text-right">Pontos</th>
                          <th className="px-4 py-3 text-right">V / E / D</th>
                          <th className="px-4 py-3 text-right">Jogos</th>
                          <th className="px-4 py-3 text-right">Saldo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70">
                        {rankedPlayers.map((u, idx) => {
                          const pts = typeof u.points === 'number' ? u.points : u.wins * 3 + u.draws;
                          const totalMatches = u.matchesPlayed ?? u.wins + u.draws + u.losses;
                          return (
                            <tr
                              key={u.id}
                              className={idx < 3 ? 'bg-[#FACC15]/5 hover:bg-[#FACC15]/10' : 'hover:bg-zinc-900/50'}
                            >
                              <td className="font-mono-num px-4 py-3 font-extrabold">
                                <span className={idx < 3 ? 'text-[#FACC15]' : 'text-zinc-400'}>
                                  {idx + 1}º
                                </span>
                              </td>
                              <td className="px-4 py-3 font-semibold text-white">{u.name}</td>
                              <td className="px-4 py-3 text-xs text-zinc-400">{u.email}</td>
                              <td className="font-mono-num px-4 py-3 text-right font-extrabold text-[#FACC15]">
                                {pts}
                              </td>
                              <td className="font-mono-num px-4 py-3 text-right text-xs text-zinc-300">
                                {u.wins} / {u.draws} / {u.losses}
                              </td>
                              <td className="font-mono-num px-4 py-3 text-right text-xs text-zinc-300">
                                {totalMatches}
                              </td>
                              <td className="font-mono-num px-4 py-3 text-right text-xs font-bold text-white">
                                {formatMoney(u.balanceCents)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {overview && adminTab === 'moderation' && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-red-500/30 bg-[#0D0D0F] p-4">
              <div className="text-xs text-zinc-400">Usuários Banidos</div>
              <div className="font-mono-num mt-1 text-2xl font-extrabold text-red-400">
                {overview.stats.bannedUsersCount ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4">
              <div className="text-xs text-zinc-400">Infrações Registradas</div>
              <div className="font-mono-num mt-1 text-2xl font-extrabold text-white">
                {overview.violations?.length ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4">
              <div className="text-xs text-zinc-400">Abandonos</div>
              <div className="font-mono-num mt-1 text-2xl font-extrabold text-[#FACC15]">
                {(overview.violations ?? []).filter((v) => v.type === 'abandonment').length}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4">
              <div className="text-xs text-zinc-400">Xingamentos / Fraudes</div>
              <div className="font-mono-num mt-1 text-2xl font-extrabold text-orange-400">
                {(overview.violations ?? []).filter((v) => v.type !== 'abandonment').length}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <h2 className="font-display text-xl font-bold tracking-wide text-white uppercase">
              Banir e Desbanir Usuários
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Escolha o usuário para aplicar banimento (1 dia, 7 dias, 30 dias ou Permanente) com motivo. 3 abandonos geram banimento automático de 1 dia.
            </p>
            <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-xs font-semibold text-zinc-400">
                    <th className="px-4 py-3">Jogador</th>
                    <th className="px-4 py-3">E-mail</th>
                    <th className="px-4 py-3 text-center">Abandonos</th>
                    <th className="px-4 py-3">Status da Conta</th>
                    <th className="px-4 py-3 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {overview.users
                    .filter((u) => u.role !== 'admin')
                    .map((u) => {
                      const isBanned = Boolean(u.ban);
                      return (
                        <tr key={u.id} className="hover:bg-zinc-900/50">
                          <td className="px-4 py-3 font-semibold text-white">{u.name}</td>
                          <td className="px-4 py-3 text-xs text-zinc-300">{u.email}</td>
                          <td className="font-mono-num px-4 py-3 text-center text-xs font-bold text-[#FACC15]">
                            {u.abandonmentCount ?? 0}/3
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {isBanned && u.ban ? (
                              <div>
                                <span className="inline-flex items-center gap-1 rounded bg-red-500/20 px-2 py-0.5 font-extrabold text-red-400 uppercase">
                                  <Ban className="h-3 w-3" />
                                  {u.ban.duration === 'permanent'
                                    ? 'Banido Permanente'
                                    : u.ban.bannedUntil
                                      ? `Banido até ${new Date(u.ban.bannedUntil).toLocaleString('pt-BR')}`
                                      : 'Banido'}
                                </span>
                                <div className="mt-1 text-[11px] text-zinc-400">
                                  Motivo: {u.ban.reason}
                                </div>
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-400">
                                <CheckCircle2 className="h-3 w-3" />
                                Ativo
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {isBanned ? (
                              <button
                                type="button"
                                disabled={unbanningUserId === u.id}
                                onClick={() => void handleUnbanUser(u)}
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-extrabold text-black uppercase hover:bg-emerald-400 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Desbanir</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setBanTargetUser(u);
                                  setBanDuration('1d');
                                  setBanReason('Violação das regras da plataforma');
                                  setBanAdminPassword('');
                                  setBanModalError(null);
                                }}
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-500/50 bg-red-500/15 px-3 text-xs font-extrabold text-red-300 uppercase hover:bg-red-500/25"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>Banir Usuário</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <h2 className="font-display text-xl font-bold tracking-wide text-[#FACC15] uppercase">
              Registro Automático de Infrações
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Abandonos de partida, xingamentos bloqueados no chat e tentativas de fraude detectadas pelo servidor.
            </p>
            {(overview.violations ?? []).length === 0 ? (
              <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-400">
                Nenhuma infração registrada até o momento.
              </div>
            ) : (
              <div className="mt-4 max-h-96 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400">
                      <th className="px-4 py-3">Tipo</th>
                      <th className="px-4 py-3">Jogador</th>
                      <th className="px-4 py-3">Detalhes</th>
                      <th className="px-4 py-3 text-right">Data / Hora</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {(overview.violations ?? []).map((v) => (
                      <tr key={v.id}>
                        <td className="px-4 py-3 font-extrabold uppercase">
                          {v.type === 'abandonment' && (
                            <span className="rounded bg-[#FACC15]/15 px-2 py-0.5 text-[#FACC15]">
                              Abandono
                            </span>
                          )}
                          {v.type === 'profanity' && (
                            <span className="rounded bg-orange-500/15 px-2 py-0.5 text-orange-400">
                              Xingamento
                            </span>
                          )}
                          {v.type === 'fraud' && (
                            <span className="rounded bg-red-500/20 px-2 py-0.5 text-red-400">
                              Tentativa de Fraude
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-white">{v.userName}</td>
                        <td className="px-4 py-3 text-zinc-300">{v.details}</td>
                        <td className="font-mono-num px-4 py-3 text-right text-zinc-400">
                          {new Date(v.createdAt).toLocaleString('pt-BR')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {overview && adminTab === 'bank' && (
        <div className="mt-6 space-y-6">
          <div className="rounded-xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5">
            <h2 className="font-display text-2xl font-bold tracking-wide text-white uppercase">
              Meu Banco / Receber (Visível Apenas para o ADM)
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Cadastre suas contas de recebimento em Reais e em Dólar. Ao clicar em &ldquo;Sacar Meus Ganhos&rdquo;, seus dados já aparecem preenchidos automaticamente. Você pode editar a qualquer hora.
            </p>
          </div>

          {bankFeedback && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
              {bankFeedback}
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* 1. Banco para receber em Reais (Pix) */}
            <form
              onSubmit={handleSaveBrlBank}
              className="rounded-xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <QrCode className="h-5 w-5 text-[#FACC15]" />
                  <h3 className="font-display text-xl font-bold tracking-wide text-[#FACC15] uppercase">
                    1. Para Receber em Reais (R$)
                  </h3>
                </div>
                {overview.adminBank.brl && (
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-400">
                    Cadastrado
                  </span>
                )}
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-300">
                    Nome completo
                  </label>
                  <input
                    type="text"
                    required
                    value={brlBankForm.fullName}
                    onChange={(e) => setBrlBankForm((f) => ({ ...f, fullName: e.target.value }))}
                    placeholder="Nome completo do titular"
                    className="min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-300">CPF</label>
                    <input
                      type="text"
                      required
                      value={brlBankForm.cpf}
                      onChange={(e) => setBrlBankForm((f) => ({ ...f, cpf: e.target.value }))}
                      placeholder="000.000.000-00"
                      className="font-mono-num min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-300">Banco</label>
                    <input
                      type="text"
                      required
                      value={brlBankForm.bankName}
                      onChange={(e) => setBrlBankForm((f) => ({ ...f, bankName: e.target.value }))}
                      placeholder="Ex: Nubank, Itaú, Bradesco"
                      className="min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-300">Agência</label>
                    <input
                      type="text"
                      required
                      value={brlBankForm.agency}
                      onChange={(e) => setBrlBankForm((f) => ({ ...f, agency: e.target.value }))}
                      placeholder="Ex: 0001"
                      className="font-mono-num min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-300">Conta</label>
                    <input
                      type="text"
                      required
                      value={brlBankForm.accountNumber}
                      onChange={(e) =>
                        setBrlBankForm((f) => ({ ...f, accountNumber: e.target.value }))
                      }
                      placeholder="Ex: 123456-7"
                      className="font-mono-num min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-300">
                    Chave Pix (para saque automático em Reais)
                  </label>
                  <input
                    type="text"
                    required
                    value={brlBankForm.pixKey}
                    onChange={(e) => setBrlBankForm((f) => ({ ...f, pixKey: e.target.value }))}
                    placeholder="CPF, E-mail, Telefone ou Chave Aleatória"
                    className="font-mono-num min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingBrlBank}
                className="mt-5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308] disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                <span>
                  {savingBrlBank
                    ? 'Salvando...'
                    : overview.adminBank.brl
                      ? 'Atualizar Banco em Reais'
                      : 'Salvar Banco em Reais'}
                </span>
              </button>
            </form>

            {/* 2. Banco para receber em Dólar (PayPal + Banco nos EUA) */}
            <form
              onSubmit={handleSaveUsdBank}
              className="rounded-xl border border-emerald-500/40 bg-[#0D0D0F] p-5"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-emerald-400" />
                  <h3 className="font-display text-xl font-bold tracking-wide text-emerald-400 uppercase">
                    2. Para Receber em Dólar ($ USD)
                  </h3>
                </div>
                {overview.adminBank.usd && (
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-400">
                    Cadastrado
                  </span>
                )}
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-300">
                    Nome completo
                  </label>
                  <input
                    type="text"
                    required
                    value={usdBankForm.fullName}
                    onChange={(e) => setUsdBankForm((f) => ({ ...f, fullName: e.target.value }))}
                    placeholder="Full name on account"
                    className="min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-300">
                    Email do PayPal (para saque em Dólar)
                  </label>
                  <input
                    type="email"
                    required
                    value={usdBankForm.paypalEmail}
                    onChange={(e) => setUsdBankForm((f) => ({ ...f, paypalEmail: e.target.value }))}
                    placeholder="seuemail@paypal.com"
                    className="min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-300">
                    Banco nos EUA
                  </label>
                  <input
                    type="text"
                    required
                    value={usdBankForm.usBankName}
                    onChange={(e) => setUsdBankForm((f) => ({ ...f, usBankName: e.target.value }))}
                    placeholder="Ex: Mercury, Wise US, Bank of America, Chase"
                    className="min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-300">
                      Routing Number
                    </label>
                    <input
                      type="text"
                      required
                      value={usdBankForm.routingNumber}
                      onChange={(e) =>
                        setUsdBankForm((f) => ({ ...f, routingNumber: e.target.value }))
                      }
                      placeholder="Ex: 021000021"
                      className="font-mono-num min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-300">
                      Account Number
                    </label>
                    <input
                      type="text"
                      required
                      value={usdBankForm.accountNumber}
                      onChange={(e) =>
                        setUsdBankForm((f) => ({ ...f, accountNumber: e.target.value }))
                      }
                      placeholder="Ex: 9876543210"
                      className="font-mono-num min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingUsdBank}
                className="mt-5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-extrabold text-black uppercase hover:bg-emerald-400 disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                <span>
                  {savingUsdBank
                    ? 'Salvando...'
                    : overview.adminBank.usd
                      ? 'Atualizar Banco em Dólar'
                      : 'Salvar Banco em Dólar'}
                </span>
              </button>
            </form>
          </div>
        </div>
      )}

      {overview && adminTab === 'overview' && (
        <>
          {/* RESUMO DE SALDO TOTAL (PROTEGIDO POR CONFIRMAÇÃO DE SENHA) */}
          <div className="mt-6 rounded-xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold tracking-wide text-[#FACC15] uppercase">
                  Saldo Total da Plataforma
                </h2>
                <p className="text-xs text-zinc-400">
                  Por segurança, confirme sua senha novamente para visualizar os saldos totais.
                </p>
              </div>
              {revealedBalances ? (
                <button
                  type="button"
                  onClick={() => setRevealedBalances(null)}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 text-xs font-bold text-zinc-200 hover:bg-zinc-800"
                >
                  <EyeOff className="h-4 w-4 text-[#FACC15]" />
                  <span>Ocultar Saldo Total</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmTask({ type: 'reveal_balances' });
                    setConfirmPassword('');
                    setConfirmError(null);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Ver Saldo Total</span>
                </button>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4">
                <div className="text-xs text-zinc-400">Saldo Total nas Carteiras dos Jogadores</div>
                <div className="font-mono-num mt-1 text-2xl font-extrabold text-white">
                  {revealedBalances
                    ? formatMoney(revealedBalances.totalBalanceCents)
                    : `${currencySymbol} ••••••`}
                </div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4">
                <div className="text-xs text-zinc-400">Total em Recargas Pix Pagas</div>
                <div className="font-mono-num mt-1 text-2xl font-extrabold text-emerald-400">
                  {revealedBalances
                    ? formatMoney(revealedBalances.totalDepositsCents)
                    : `${currencySymbol} ••••••`}
                </div>
              </div>
            </div>
          </div>

          {/* 2 CARTEIRAS DO ADM COMPLETAMENTE SEPARADAS (NUNCA MISTURAR NEM CONVERTER) */}
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* CARTEIRA 1: MEUS GANHOS EM REAIS (BRASIL · PIX) */}
            <div className="flex flex-col rounded-xl border border-[#FACC15]/50 bg-[#0D0D0F] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-zinc-400 uppercase">
                    <QrCode className="h-4 w-4 text-[#FACC15]" />
                    <span>Carteira ADM 1 · Só Jogadores do Brasil</span>
                  </div>
                  <div className="font-mono-num mt-1.5 text-3xl font-extrabold text-[#FACC15]">
                    Meus Ganhos em Reais:{' '}
                    {revealedBalances
                      ? formatBrl(revealedBalances.adminWalletBalanceCents)
                      : 'R$ ••••••'}
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Saque exclusivo via <strong className="text-white">Pix</strong> · Total acumulado:{' '}
                    <span className="font-mono-num font-semibold text-white">
                      {revealedBalances
                        ? formatBrl(revealedBalances.adminTotalEarnedBrlCents)
                        : 'R$ ••••••'}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!revealedBalances) {
                      setConfirmTask({ type: 'reveal_balances' });
                      setConfirmPassword('');
                      setConfirmError(null);
                      return;
                    }
                    setError(null);
                    setBrlFeedback(null);
                    setShowBrlWithdraw((v) => !v);
                  }}
                  className="flex min-h-[44px] items-center gap-2 rounded-lg bg-[#FACC15] px-4 py-2 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
                >
                  <Wallet className="h-4 w-4" />
                  <span>Sacar Meus Ganhos</span>
                </button>
              </div>

              {brlFeedback && (
                <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-300">
                  {brlFeedback}
                </div>
              )}

              {showBrlWithdraw && (
                <form
                  onSubmit={handleWithdrawBrlWallet}
                  className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold tracking-wide text-white uppercase">
                      Sacar em Reais via Pix (R$ 10,00 a R$ 5.000,00)
                    </h3>
                    <button
                      type="button"
                      onClick={() => setAdminTab('bank')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#FACC15] hover:underline"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{overview.adminBank.brl ? 'Editar Banco' : 'Cadastrar Banco'}</span>
                    </button>
                  </div>

                  {overview.adminBank.brl ? (
                    <div className="mt-3 rounded-lg border border-[#FACC15]/30 bg-[#FACC15]/5 p-3 text-xs text-zinc-200">
                      <div className="font-bold text-[#FACC15]">Banco Cadastrado (Recebimento Pix)</div>
                      <div className="mt-1">
                        {overview.adminBank.brl.fullName} · CPF {overview.adminBank.brl.cpf}
                      </div>
                      <div className="text-zinc-400">
                        {overview.adminBank.brl.bankName} · Ag {overview.adminBank.brl.agency} · Conta{' '}
                        {overview.adminBank.brl.accountNumber}
                      </div>
                      <div className="font-mono-num mt-1 text-white">
                        Chave Pix: {overview.adminBank.brl.pixKey}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      <div className="rounded-lg border border-zinc-800 bg-black/50 p-2.5 text-[11px] text-zinc-400">
                        Nenhum banco salvo ainda. Cadastre em{' '}
                        <button
                          type="button"
                          onClick={() => setAdminTab('bank')}
                          className="font-bold text-[#FACC15] underline"
                        >
                          Meu Banco / Receber
                        </button>{' '}
                        para não digitar toda vez, ou informe uma Chave Pix abaixo:
                      </div>
                      <input
                        type="text"
                        value={brlPixFallback}
                        onChange={(e) => setBrlPixFallback(e.target.value)}
                        placeholder="Chave Pix de destino"
                        className="min-h-[40px] w-full rounded-lg border border-zinc-800 bg-[#0D0D0F] px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <div className="min-w-[160px] flex-1">
                      <label className="mb-1 block text-xs font-semibold text-zinc-400">
                        Valor do Saque (R$)
                      </label>
                      <input
                        type="text"
                        value={brlWithdrawAmount}
                        onChange={(e) => setBrlWithdrawAmount(e.target.value)}
                        placeholder="Ex: 50,00"
                        className="font-mono-num min-h-[40px] w-full rounded-lg border border-zinc-800 bg-[#0D0D0F] px-3 text-sm text-white focus:border-[#FACC15] focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowBrlWithdraw(false)}
                      className="min-h-[40px] rounded-lg border border-zinc-800 px-3 text-xs font-semibold text-zinc-300 hover:text-white"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={brlWithdrawing}
                      className="min-h-[40px] rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308] disabled:opacity-60"
                    >
                      {brlWithdrawing ? 'Processando...' : 'Sacar via Pix'}
                    </button>
                  </div>
                </form>
              )}

              {/* Histórico próprio da Carteira em Reais */}
              <div className="mt-5 border-t border-zinc-800 pt-4">
                <h3 className="font-display text-sm font-bold tracking-wider text-white uppercase">
                  Histórico de Ganhos em Reais ({brlEarnings.length})
                </h3>
                {brlEarnings.length === 0 ? (
                  <p className="mt-2 text-xs text-zinc-500">
                    Nenhum ganho de jogadores do Brasil registrado ainda.
                  </p>
                ) : (
                  <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-800 text-zinc-400">
                          <th className="px-3 py-2">Jogo</th>
                          <th className="px-3 py-2 text-right">Ganho (R$)</th>
                          <th className="px-3 py-2 text-right">Data</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70">
                        {brlEarnings.map((entry) => (
                          <tr key={entry.id}>
                            <td className="px-3 py-2 font-medium text-white">{entry.gameName}</td>
                            <td className="font-mono-num px-3 py-2 text-right font-bold text-[#FACC15]">
                              +{formatBrl(entry.feeCents)}
                            </td>
                            <td className="font-mono-num px-3 py-2 text-right text-zinc-400">
                              {new Date(entry.createdAt).toLocaleString('pt-BR')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {brlAdminWithdrawals.length > 0 && (
                  <div className="mt-4">
                    <h4 className="text-xs font-bold tracking-wider text-zinc-400 uppercase">
                      Saques Realizados em Reais (Pix)
                    </h4>
                    <div className="mt-1.5 max-h-40 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950">
                      <table className="w-full border-collapse text-left text-xs">
                        <tbody className="divide-y divide-zinc-800/70">
                          {brlAdminWithdrawals.map((w) => (
                            <tr key={w.id}>
                              <td className="px-3 py-2 text-zinc-300">
                                <div className="font-mono-num text-white">{w.destination}</div>
                                {w.bankSummary && (
                                  <div className="text-[10px] text-zinc-500">{w.bankSummary}</div>
                                )}
                              </td>
                              <td className="font-mono-num px-3 py-2 text-right font-bold text-emerald-400">
                                {formatBrl(w.amountCents)}
                              </td>
                              <td className="font-mono-num px-3 py-2 text-right text-[11px] text-zinc-400">
                                {new Date(w.createdAt).toLocaleDateString('pt-BR')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* CARTEIRA 2: MEUS GANHOS EM DÓLAR (EXTERIOR · PAYPAL) */}
            <div className="flex flex-col rounded-xl border border-emerald-500/50 bg-[#0D0D0F] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-zinc-400 uppercase">
                    <CreditCard className="h-4 w-4 text-emerald-400" />
                    <span>Carteira ADM 2 · Só Jogadores de Fora</span>
                  </div>
                  <div className="font-mono-num mt-1.5 text-3xl font-extrabold text-emerald-400">
                    Meus Ganhos em Dólar:{' '}
                    {revealedBalances
                      ? formatUsd(revealedBalances.adminWalletUsdBalanceCents)
                      : '$ ••••••'}
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Saque exclusivo via <strong className="text-white">PayPal</strong> · Total acumulado:{' '}
                    <span className="font-mono-num font-semibold text-white">
                      {revealedBalances
                        ? formatUsd(revealedBalances.adminTotalEarnedUsdCents)
                        : '$ ••••••'}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!revealedBalances) {
                      setConfirmTask({ type: 'reveal_balances' });
                      setConfirmPassword('');
                      setConfirmError(null);
                      return;
                    }
                    setError(null);
                    setUsdFeedback(null);
                    setShowUsdWithdraw((v) => !v);
                  }}
                  className="flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-extrabold text-black uppercase hover:bg-emerald-400"
                >
                  <Wallet className="h-4 w-4" />
                  <span>Sacar Meus Ganhos</span>
                </button>
              </div>

              {usdFeedback && (
                <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-300">
                  {usdFeedback}
                </div>
              )}

              {showUsdWithdraw && (
                <form
                  onSubmit={handleWithdrawUsdWallet}
                  className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold tracking-wide text-white uppercase">
                      Sacar em Dólar via PayPal ({formatUsd(usdMinCents)} a {formatUsd(usdMaxCents)})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setAdminTab('bank')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:underline"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{overview.adminBank.usd ? 'Editar Banco' : 'Cadastrar Banco'}</span>
                    </button>
                  </div>

                  {overview.adminBank.usd ? (
                    <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-zinc-200">
                      <div className="font-bold text-emerald-400">
                        Banco EUA / PayPal Cadastrado
                      </div>
                      <div className="mt-1">
                        {overview.adminBank.usd.fullName} · PayPal:{' '}
                        <span className="font-mono-num text-white">
                          {overview.adminBank.usd.paypalEmail}
                        </span>
                      </div>
                      <div className="text-zinc-400">
                        {overview.adminBank.usd.usBankName} · Routing{' '}
                        <span className="font-mono-num">{overview.adminBank.usd.routingNumber}</span> ·
                        Account{' '}
                        <span className="font-mono-num">{overview.adminBank.usd.accountNumber}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      <div className="rounded-lg border border-zinc-800 bg-black/50 p-2.5 text-[11px] text-zinc-400">
                        Nenhum banco/PayPal salvo ainda. Cadastre em{' '}
                        <button
                          type="button"
                          onClick={() => setAdminTab('bank')}
                          className="font-bold text-emerald-400 underline"
                        >
                          Meu Banco / Receber
                        </button>{' '}
                        para não digitar toda vez, ou informe seu PayPal abaixo:
                      </div>
                      <input
                        type="email"
                        value={usdPaypalFallback}
                        onChange={(e) => setUsdPaypalFallback(e.target.value)}
                        placeholder="seuemail@paypal.com"
                        className="min-h-[40px] w-full rounded-lg border border-zinc-800 bg-[#0D0D0F] px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <div className="min-w-[160px] flex-1">
                      <label className="mb-1 block text-xs font-semibold text-zinc-400">
                        Valor do Saque ($ USD)
                      </label>
                      <input
                        type="text"
                        value={usdWithdrawAmount}
                        onChange={(e) => setUsdWithdrawAmount(e.target.value)}
                        placeholder="Ex: 10.00"
                        className="font-mono-num min-h-[40px] w-full rounded-lg border border-zinc-800 bg-[#0D0D0F] px-3 text-sm text-white focus:border-emerald-400 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowUsdWithdraw(false)}
                      className="min-h-[40px] rounded-lg border border-zinc-800 px-3 text-xs font-semibold text-zinc-300 hover:text-white"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={usdWithdrawing}
                      className="min-h-[40px] rounded-lg bg-emerald-500 px-4 text-xs font-extrabold text-black uppercase hover:bg-emerald-400 disabled:opacity-60"
                    >
                      {usdWithdrawing ? 'Processando...' : 'Sacar via PayPal'}
                    </button>
                  </div>
                </form>
              )}

              {/* Histórico próprio da Carteira em Dólar */}
              <div className="mt-5 border-t border-zinc-800 pt-4">
                <h3 className="font-display text-sm font-bold tracking-wider text-white uppercase">
                  Histórico de Ganhos em Dólar ({usdEarnings.length})
                </h3>
                {usdEarnings.length === 0 ? (
                  <p className="mt-2 text-xs text-zinc-500">
                    Nenhum ganho de jogadores de fora do Brasil registrado ainda.
                  </p>
                ) : (
                  <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-800 text-zinc-400">
                          <th className="px-3 py-2">Jogo</th>
                          <th className="px-3 py-2 text-right">Ganho ($)</th>
                          <th className="px-3 py-2 text-right">Data</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70">
                        {usdEarnings.map((entry) => (
                          <tr key={entry.id}>
                            <td className="px-3 py-2 font-medium text-white">{entry.gameName}</td>
                            <td className="font-mono-num px-3 py-2 text-right font-bold text-emerald-400">
                              +{formatUsd(entry.feeCents)}
                            </td>
                            <td className="font-mono-num px-3 py-2 text-right text-zinc-400">
                              {new Date(entry.createdAt).toLocaleString('pt-BR')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {usdAdminWithdrawals.length > 0 && (
                  <div className="mt-4">
                    <h4 className="text-xs font-bold tracking-wider text-zinc-400 uppercase">
                      Saques Realizados em Dólar (PayPal)
                    </h4>
                    <div className="mt-1.5 max-h-40 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950">
                      <table className="w-full border-collapse text-left text-xs">
                        <tbody className="divide-y divide-zinc-800/70">
                          {usdAdminWithdrawals.map((w) => (
                            <tr key={w.id}>
                              <td className="px-3 py-2 text-zinc-300">
                                <div className="font-mono-num text-white">{w.destination}</div>
                                {w.bankSummary && (
                                  <div className="text-[10px] text-zinc-500">{w.bankSummary}</div>
                                )}
                              </td>
                              <td className="font-mono-num px-3 py-2 text-right font-bold text-emerald-400">
                                {formatUsd(w.amountCents)}
                              </td>
                              <td className="font-mono-num px-3 py-2 text-right text-[11px] text-zinc-400">
                                {new Date(w.createdAt).toLocaleDateString('pt-BR')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4">
              <div className="text-xs text-zinc-400">Usuários Cadastrados</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-white">
                {overview.stats.totalUsers}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4">
              <div className="text-xs text-zinc-400">Saques Pendentes</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-[#FACC15]">
                {overview.stats.pendingWithdrawalsCount}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4">
              <div className="text-xs text-zinc-400">Saques Aprovados / Pagos</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-emerald-400">
                {approvedWithdrawalsCount}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4">
              <div className="text-xs text-zinc-400">Salas Online</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-white">
                {overview.stats.activeRooms}
              </div>
            </div>
          </div>

          {/* Convites & Novos Jogadores */}
          <div className="mt-6 rounded-xl border border-[#FACC15]/35 bg-[#0D0D0F] p-5">
            <h2 className="font-display text-lg font-bold tracking-wide text-[#FACC15] uppercase">
              Sistema de Convites (Visão Geral do ADM)
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                <div className="text-xs text-zinc-400">Convites Enviados</div>
                <div className="font-mono-num mt-1 text-2xl font-extrabold text-white">
                  {overview.referralStats?.totalInvitesSent ?? 0}
                </div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                <div className="text-xs text-zinc-400">Viraram Jogador Novo</div>
                <div className="font-mono-num mt-1 text-2xl font-extrabold text-emerald-400">
                  {overview.referralStats?.totalReferredSignups ?? 0}
                </div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                <div className="text-xs text-zinc-400">Fizeram 1ª Recarga / Jogaram</div>
                <div className="font-mono-num mt-1 text-2xl font-extrabold text-[#FACC15]">
                  {overview.referralStats?.totalReferredDeposited ?? 0} /{' '}
                  {overview.referralStats?.totalReferredPlayed ?? 0}
                </div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                <div className="text-xs text-zinc-400">Total Bônus Pagos</div>
                <div className="font-mono-num mt-1 text-2xl font-extrabold text-white">
                  {formatBrl(overview.referralStats?.totalReferralBonusCents ?? 0)}
                </div>
              </div>
            </div>
          </div>

          {/* Saques Pendentes & Gestão de Saques */}
          <div className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-xl font-bold tracking-wide text-[#FACC15] uppercase">
                  Saques Pendentes &amp; Gestão de Saques
                </h2>
                {overview.stats.pendingWithdrawalsCount > 0 && (
                  <span className="rounded-md bg-[#FACC15] px-2 py-0.5 text-xs font-extrabold text-black">
                    {overview.stats.pendingWithdrawalsCount} pendente(s)
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['pending', 'Pendentes'],
                    ['approved', 'Aprovados / Pagos'],
                    ['rejected', 'Reprovados'],
                    ['all', 'Todos'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setWithdrawFilter(key)}
                    className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors ${
                      withdrawFilter === key
                        ? 'bg-[#FACC15] text-black'
                        : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {withdrawFeedback && (
              <div className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-300">
                {withdrawFeedback}
              </div>
            )}

            {filteredWithdrawals.length === 0 ? (
              <div className="mt-3 rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5 text-xs text-zinc-400">
                Nenhum saque encontrado para este filtro.
              </div>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-800 bg-[#0D0D0F]">
                <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-zinc-800 text-xs font-semibold text-zinc-400">
                      <th className="px-4 py-3">Nome / Titular Pix</th>
                      <th className="px-4 py-3 text-right">Valor</th>
                      <th className="px-4 py-3">Chave Pix</th>
                      <th className="px-4 py-3">Data</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {filteredWithdrawals.map((w) => {
                      const badge = withdrawBadge(w.status);
                      const canAct = w.status === 'pending' || w.status === 'auto_approved';
                      const dest = w.paymentMethod === 'paypal' ? w.paypalEmail : w.pixKey;
                      return (
                        <tr key={w.id}>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-white">{w.userName}</div>
                            {w.pixHolderName && (
                              <div className="mt-0.5 text-xs text-[#FACC15]">
                                Dono da chave: {w.pixHolderName}
                              </div>
                            )}
                            <div className="font-mono-num text-[10px] text-zinc-500">{w.id}</div>
                          </td>
                          <td className="font-mono-num px-4 py-3 text-right font-bold text-[#FACC15]">
                            {w.displayCurrency === 'USD' && w.displayAmountCents
                              ? formatUsd(w.displayAmountCents)
                              : formatBrl(w.amountCents)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15] uppercase">
                                {w.paymentMethod === 'paypal' ? 'PayPal' : w.pixKeyType || 'Pix'}
                              </span>
                              <span className="font-mono text-xs font-bold break-all select-all text-white">
                                {dest || '-'}
                              </span>
                            </div>
                            {w.bankInfo && (
                              <div className="mt-0.5 text-[11px] text-zinc-400">
                                Dados bancários: {w.bankInfo}
                              </div>
                            )}
                            {canAct && dest && (
                              <button
                                type="button"
                                onClick={() => void handleCopyAdminWithdrawKey(w.id, dest)}
                                className="mt-1.5 inline-flex min-h-[28px] items-center gap-1.5 rounded-md border border-[#FACC15]/50 bg-[#FACC15]/15 px-2.5 py-1 text-[11px] font-extrabold text-[#FACC15] transition-colors hover:bg-[#FACC15] hover:text-black"
                              >
                                {copiedWithdrawKeyId === w.id ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Chave Copiada!</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" />
                                    <span>Copiar Chave</span>
                                  </>
                                )}
                              </button>
                            )}
                          </td>
                          <td className="font-mono-num px-4 py-3 text-xs text-zinc-400">
                            {new Date(w.createdAt).toLocaleString('pt-BR', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold">
                            <span className={badge.cls}>{badge.text}</span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {canAct ? (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWithdrawFeedback(null);
                                    setConfirmTask({ type: 'approve_withdrawal', tx: w });
                                    setConfirmPassword('');
                                    setConfirmError(null);
                                  }}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-emerald-500 px-3 text-xs font-bold text-black hover:bg-emerald-400"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Aprovar / Pago</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={rejectingId === w.id}
                                  onClick={() => void handleRejectWithdrawal(w)}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-red-500/40 bg-red-500/15 px-3 text-xs font-semibold text-red-300 hover:bg-red-500/25 disabled:opacity-50"
                                >
                                  <X className="h-3.5 w-3.5" />
                                  <span>{rejectingId === w.id ? 'Reprovando...' : 'Reprovar'}</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-zinc-500">Finalizado</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="mt-8">
            <h2 className="font-display text-xl font-bold tracking-wide text-white uppercase">
              Usuários, Região e Saldos
            </h2>
            <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-800 bg-[#0D0D0F]">
              <table className="w-full min-w-[920px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-xs font-semibold text-zinc-400">
                    <th className="px-4 py-3">Nome</th>
                    <th className="px-4 py-3">E-mail</th>
                    <th className="px-4 py-3">Região / Moeda</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">V / E / D</th>
                    <th className="px-4 py-3 text-right">Saldo do Jogador</th>
                    <th className="px-4 py-3 text-right">Ajustar Saldo &amp; Moderação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {overview.users.map((u) => {
                    const isUsdUser = u.currency === 'USD';
                    const isBanned = Boolean(u.ban);
                    return (
                      <tr key={u.id} className="hover:bg-zinc-900/50">
                        <td className="px-4 py-3 font-semibold text-white">{u.name}</td>
                        <td className="px-4 py-3 text-zinc-300">{u.email}</td>
                        <td className="px-4 py-3 text-xs">
                          <span
                            className={`rounded px-2 py-0.5 font-bold ${
                              isUsdUser
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-[#FACC15]/15 text-[#FACC15]'
                            }`}
                          >
                            {isUsdUser ? `${u.countryCode || 'INTL'} · $ Dólar` : 'BR · R$ Reais'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {u.role === 'admin' ? (
                            <span className="font-bold text-[#FACC15]">Administrador</span>
                          ) : isBanned ? (
                            <span className="rounded bg-red-500/20 px-2 py-0.5 font-extrabold text-red-400 uppercase">
                              Banido
                            </span>
                          ) : (
                            <span className="text-emerald-400">
                              Ativo ({u.abandonmentCount ?? 0}/3)
                            </span>
                          )}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-zinc-300">
                          {u.wins} / {u.draws} / {u.losses}
                        </td>
                        <td
                          className={`font-mono-num px-4 py-3 text-right font-bold ${
                            isUsdUser ? 'text-emerald-400' : 'text-[#FACC15]'
                          }`}
                        >
                          {isUsdUser
                            ? formatUsd(brlCentsToUsdCents(u.balanceCents, rate))
                            : formatBrl(u.balanceCents)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAdjustBalance(u.id, -1000)}
                              className="min-h-[34px] rounded-md border border-zinc-700 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
                            >
                              -R$ 10
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdjustBalance(u.id, 1000)}
                              className="min-h-[34px] rounded-md border border-zinc-700 bg-zinc-900 px-2.5 text-xs font-semibold text-white hover:bg-zinc-800"
                            >
                              +R$ 10
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdjustBalance(u.id, 5000)}
                              className="min-h-[34px] rounded-md bg-[#FACC15] px-2.5 text-xs font-bold text-black hover:bg-[#EAB308]"
                            >
                              +R$ 50
                            </button>
                            {u.role !== 'admin' &&
                              (isBanned ? (
                                <button
                                  type="button"
                                  disabled={unbanningUserId === u.id}
                                  onClick={() => void handleUnbanUser(u)}
                                  className="min-h-[34px] rounded-md bg-emerald-500 px-2.5 text-xs font-extrabold text-black hover:bg-emerald-400 disabled:opacity-50"
                                >
                                  Desbanir
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBanTargetUser(u);
                                    setBanDuration('1d');
                                    setBanReason('Violação das regras da plataforma');
                                    setBanAdminPassword('');
                                    setBanModalError(null);
                                  }}
                                  className="min-h-[34px] rounded-md border border-red-500/40 bg-red-500/15 px-2.5 text-xs font-extrabold text-red-300 hover:bg-red-500/25"
                                >
                                  Banir Usuário
                                </button>
                              ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {deposits.length > 0 && (
            <div className="mt-8">
              <h2 className="font-display text-xl font-bold tracking-wide text-white uppercase">
                Recargas Recentes dos Jogadores
              </h2>
              <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-800 bg-[#0D0D0F]">
                <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-zinc-800 text-xs font-semibold text-zinc-400">
                      <th className="px-4 py-3">ID</th>
                      <th className="px-4 py-3">Jogador</th>
                      <th className="px-4 py-3">Método</th>
                      <th className="px-4 py-3 text-right">Valor</th>
                      <th className="px-4 py-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {deposits.slice(0, 20).map((d) => (
                      <tr key={d.id}>
                        <td className="font-mono-num px-4 py-3 text-xs text-zinc-300">{d.id}</td>
                        <td className="px-4 py-3 text-white">{d.userName}</td>
                        <td className="px-4 py-3 text-xs font-bold text-zinc-300 uppercase">
                          {d.paymentMethod === 'paypal' ? 'PayPal' : 'Pix'}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right font-bold text-[#FACC15]">
                          {d.displayCurrency === 'USD' && d.displayAmountCents
                            ? formatUsd(d.displayAmountCents)
                            : formatBrl(d.amountCents)}
                        </td>
                        <td className="px-4 py-3 text-right text-xs font-semibold">
                          <span className={d.status === 'paid' ? 'text-emerald-400' : 'text-[#FACC15]'}>
                            {d.status === 'paid' ? 'Pago' : 'Pendente'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB: PAGAMENTOS (Somente visualização — tabela `pagamentos` do Supabase) */}
      {adminTab === 'payments' && (() => {
        const totals = pagamentosData?.totals ?? {
          pendingCount: 0,
          pendingAmountCents: 0,
          approvedCount: 0,
          approvedAmountCents: 0,
          rejectedCount: 0,
          rejectedAmountCents: 0,
          totalCount: 0,
        };
        const allPayments = pagamentosData?.items ?? [];
        const query = pagamentosSearch.trim().toLowerCase();
        const filteredPayments = allPayments.filter((item) => {
          if (pagamentosFilter !== 'all' && item.statusCategory !== pagamentosFilter) {
            return false;
          }
          if (!query) return true;
          return (
            item.playerEmail.toLowerCase().includes(query) ||
            item.playerId.toLowerCase().includes(query) ||
            item.id.toLowerCase().includes(query)
          );
        });

        return (
          <div className="mt-6 space-y-5">
            {/* Resumo no topo: Total Pendente, Total Aprovado, Total Negado */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-[#FACC15]/35 bg-[#0D0D0F] p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold tracking-wider text-[#FACC15] uppercase">
                    Total Pendente
                  </span>
                  <span className="rounded bg-[#FACC15]/15 px-2 py-0.5 font-mono text-xs font-bold text-[#FACC15]">
                    {totals.pendingCount}
                  </span>
                </div>
                <div className="font-mono-num mt-2 text-2xl font-extrabold text-[#FACC15]">
                  {formatMoney(totals.pendingAmountCents)}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/35 bg-[#0D0D0F] p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold tracking-wider text-emerald-400 uppercase">
                    Total Aprovado
                  </span>
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-bold text-emerald-400">
                    {totals.approvedCount}
                  </span>
                </div>
                <div className="font-mono-num mt-2 text-2xl font-extrabold text-emerald-400">
                  {formatMoney(totals.approvedAmountCents)}
                </div>
              </div>

              <div className="rounded-xl border border-red-500/35 bg-[#0D0D0F] p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold tracking-wider text-red-400 uppercase">
                    Total Negado
                  </span>
                  <span className="rounded bg-red-500/15 px-2 py-0.5 font-mono text-xs font-bold text-red-400">
                    {totals.rejectedCount}
                  </span>
                </div>
                <div className="font-mono-num mt-2 text-2xl font-extrabold text-red-400">
                  {formatMoney(totals.rejectedAmountCents)}
                </div>
              </div>
            </div>

            {/* Filtros + Busca por Email ou ID */}
            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-white uppercase">
                    Pagamentos
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Somente visualização · Ordenado do mais recente para o mais antigo
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: 'all', label: `Todos (${totals.totalCount})` },
                      { key: 'pending', label: `Pendentes (${totals.pendingCount})` },
                      { key: 'approved', label: `Aprovados (${totals.approvedCount})` },
                      { key: 'rejected', label: `Negados (${totals.rejectedCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setPagamentosFilter(f.key)}
                      className={`min-h-[38px] rounded-lg px-3.5 text-xs font-bold uppercase transition-colors ${
                        pagamentosFilter === f.key
                          ? f.key === 'approved'
                            ? 'bg-emerald-500 text-black'
                            : f.key === 'rejected'
                              ? 'bg-red-500 text-white'
                              : 'bg-[#FACC15] text-black'
                          : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative mt-4">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={pagamentosSearch}
                  onChange={(e) => setPagamentosSearch(e.target.value)}
                  placeholder="Buscar por Email ou ID do jogador..."
                  className="min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pr-4 pl-10 text-sm text-white placeholder-zinc-500 focus:border-[#FACC15] focus:outline-none"
                />
              </div>

              {pagamentosData && !pagamentosData.ok && pagamentosData.error && (
                <div className="mt-4 rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-300">
                  {pagamentosData.error}
                </div>
              )}

              {/* Tabela de Pagamentos (somente leitura) */}
              <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-800">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-zinc-800 bg-zinc-950 text-xs font-bold tracking-wider text-zinc-400 uppercase">
                      <th className="px-4 py-3">Data do pagamento</th>
                      <th className="px-4 py-3">Email do jogador</th>
                      <th className="px-4 py-3">ID do jogador</th>
                      <th className="px-4 py-3 text-right">Valor</th>
                      <th className="px-4 py-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/80">
                    {pagamentosLoading && !pagamentosData ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-xs text-zinc-400">
                          Carregando pagamentos...
                        </td>
                      </tr>
                    ) : filteredPayments.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-xs text-zinc-400">
                          Nenhum pagamento encontrado para o filtro atual.
                        </td>
                      </tr>
                    ) : (
                      filteredPayments.map((item) => {
                        const badge = pagamentoStatusBadge(item.statusCategory);
                        const formattedDate = item.createdAt
                          ? new Date(item.createdAt).toLocaleString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '—';
                        return (
                          <tr
                            key={`${item.id}-${item.createdAt || ''}`}
                            className="transition-colors hover:bg-zinc-900/50"
                          >
                            <td className="font-mono-num px-4 py-3 text-xs whitespace-nowrap text-zinc-300">
                              {formattedDate}
                            </td>
                            <td className="px-4 py-3 text-xs font-medium text-white">
                              {item.playerEmail || '—'}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-zinc-400">
                              {item.playerId || '—'}
                            </td>
                            <td className="font-mono-num px-4 py-3 text-right text-sm font-bold whitespace-nowrap text-[#FACC15]">
                              {formatMoney(item.amountCents)}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <span className={badge.cls}>{badge.text}</span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {(adminTab === 'commissions' || adminTab === 'wallets_banks' || adminTab === 'admin_saques') && adminToken && (
        <AdminCommissionsPanel
          mode={adminTab}
          adminToken={adminToken}
          authSource={adminAuthSource}
          summary={commissionsSummary}
          loading={commissionsLoading}
          onRefresh={() => fetchCommissionsSummary(adminToken)}
          onSessionExpired={(msg) => clearAdminSession(msg)}
          onGoToWalletsBanks={() => {
            setAdminTab('wallets_banks');
            void fetchCommissionsSummary(adminToken);
          }}
          onGoToSaques={() => {
            setAdminTab('admin_saques');
            void fetchCommissionsSummary(adminToken);
          }}
        />
      )}

      {/* Ban User Modal */}
      {banTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handleConfirmBan}
            className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#0D0D0F] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/15 text-red-400">
                  <Ban className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-extrabold text-white uppercase">
                    Banir Usuário
                  </h3>
                  <p className="text-xs text-zinc-400">
                    {banTargetUser.name} ({banTargetUser.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBanTargetUser(null)}
                aria-label="Fechar"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-zinc-300 uppercase">
                  Tempo de Banimento
                </label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {BAN_DURATION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setBanDuration(opt.value)}
                      className={`min-h-[40px] rounded-lg px-3 text-xs font-extrabold uppercase transition-colors ${
                        banDuration === opt.value
                          ? 'bg-red-500 text-white'
                          : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-300 uppercase">
                  Motivo do Banimento
                </label>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {BAN_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBanReason(preset)}
                      className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:border-[#FACC15] hover:text-[#FACC15]"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="Descreva o motivo..."
                  className="mt-2 min-h-[42px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-red-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#FACC15] uppercase">
                  Confirme sua Senha ADM (Obrigatório)
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={banAdminPassword}
                  onChange={(e) => setBanAdminPassword(e.target.value)}
                  placeholder="Digite sua senha ADM novamente"
                  className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#FACC15]/40 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                />
              </div>

              {banModalError && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-300">
                  {banModalError}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setBanTargetUser(null);
                    setBanAdminPassword('');
                    setBanModalError(null);
                  }}
                  className="min-h-[44px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-300 hover:bg-zinc-900"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={banSubmitting}
                  className="min-h-[44px] flex-1 rounded-lg bg-red-600 text-xs font-extrabold text-white uppercase hover:bg-red-500 disabled:opacity-50"
                >
                  {banSubmitting ? 'Banindo...' : 'Confirmar Banimento'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Password Re-Confirmation Modal (Ver saldo total / Aprovar saque) */}
      {confirmTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handlePasswordConfirmSubmit}
            className="w-full max-w-md rounded-2xl border border-[#FACC15]/40 bg-[#0D0D0F] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FACC15]/15 text-[#FACC15]">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-extrabold text-white uppercase">
                    Confirmar Senha ADM
                  </h3>
                  <p className="text-xs text-zinc-400">
                    {confirmTask.type === 'reveal_balances'
                      ? 'Digite sua senha novamente para ver o saldo total.'
                      : `Aprovar / Marcar Pago o saque de ${confirmTask.tx.userName}${
                          confirmTask.tx.pixHolderName
                            ? ` (Titular: ${confirmTask.tx.pixHolderName})`
                            : ''
                        } — ${
                          confirmTask.tx.displayCurrency === 'USD' &&
                          confirmTask.tx.displayAmountCents
                            ? formatUsd(confirmTask.tx.displayAmountCents)
                            : formatBrl(confirmTask.tx.amountCents)
                        }${confirmTask.tx.pixKey ? ` · Chave Pix: ${confirmTask.tx.pixKey}` : ''}.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmTask(null);
                  setConfirmPassword('');
                  setConfirmError(null);
                }}
                aria-label="Fechar"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-zinc-300 uppercase">
                  Senha ADM
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  autoComplete="current-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Digite sua senha ADM novamente"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                />
              </div>

              {confirmError && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-300">
                  {confirmError}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmTask(null);
                    setConfirmPassword('');
                    setConfirmError(null);
                  }}
                  className="min-h-[44px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-300 hover:bg-zinc-900"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={confirmSubmitting}
                  className="min-h-[44px] flex-1 rounded-lg bg-[#FACC15] text-xs font-extrabold text-black uppercase hover:bg-[#EAB308] disabled:opacity-50"
                >
                  {confirmSubmitting ? 'Confirmando...' : 'Confirmar'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Edição Separada: 1. Pontos (ranking) e 2. Saldo em R$ */}
      {editModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handleSavePlayerEditModal}
            className="w-full max-w-md rounded-2xl border border-[#FACC15]/40 bg-[#0D0D0F] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-4">
              <div>
                <h3 className="font-display flex items-center gap-2 text-xl font-extrabold text-white uppercase">
                  <Edit3 className="h-5 w-5 text-[#FACC15]" />
                  <span>Editar Jogador</span>
                </h3>
                <p className="mt-1 text-xs text-zinc-400">
                  <strong className="text-white">{editModalUser.name}</strong> · {editModalUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditModalUser(null);
                  setEditModalError(null);
                }}
                aria-label="Fechar modal"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {/* Campo 1: Pontos (só para ranking) */}
              <div className="rounded-xl border border-[#FACC15]/30 bg-zinc-950 p-4">
                <label
                  htmlFor="adm-edit-player-points"
                  className="block text-xs font-extrabold tracking-wide text-[#FACC15] uppercase"
                >
                  1. Pontos (só para ranking)
                </label>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Altera somente a pontuação do jogador no ranking. Não mexe no saldo em reais.
                </p>
                <input
                  id="adm-edit-player-points"
                  type="number"
                  min={0}
                  max={1000000}
                  step={1}
                  required
                  value={editModalPoints}
                  onChange={(e) => setEditModalPoints(e.target.value)}
                  placeholder="0"
                  className="font-mono-num mt-2 min-h-[44px] w-full rounded-lg border border-zinc-800 bg-black px-3.5 text-base font-extrabold text-[#FACC15] focus:border-[#FACC15] focus:outline-none"
                />
              </div>

              {/* Campo 2: Saldo em R$ (só para saldo) */}
              <div className="rounded-xl border border-emerald-500/30 bg-zinc-950 p-4">
                <label
                  htmlFor="adm-edit-player-balance"
                  className="block text-xs font-extrabold tracking-wide text-emerald-400 uppercase"
                >
                  2. Saldo em R$ (só para saldo)
                </label>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Define o valor em reais na carteira do jogador. Não mexe nos pontos do ranking.
                </p>
                <div className="relative mt-2">
                  <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm font-extrabold text-emerald-400">
                    R$
                  </span>
                  <input
                    id="adm-edit-player-balance"
                    type="text"
                    inputMode="decimal"
                    required
                    value={editModalBalanceReais}
                    onChange={(e) => setEditModalBalanceReais(e.target.value)}
                    placeholder="0,00"
                    className="font-mono-num min-h-[44px] w-full rounded-lg border border-zinc-800 bg-black py-2.5 pr-3.5 pl-11 text-base font-extrabold text-emerald-300 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              </div>

              {editModalError && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-300">
                  {editModalError}
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditModalUser(null);
                    setEditModalError(null);
                  }}
                  className="min-h-[44px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-300 hover:bg-zinc-900"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEditModal}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#FACC15] text-xs font-extrabold text-black uppercase hover:bg-[#EAB308] disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  <span>{savingEditModal ? 'Salvando...' : 'Salvar'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      </section>
    </div>
  );
};
