import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Check,
  Coins,
  Copy,
  CreditCard,
  ExternalLink,
  History,
  QrCode,
  Wallet,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { playPaymentApprovedSound } from '../lib/audio';
import { useCurrency } from '../lib/currency';
import { creditPixInFirestoreOnce } from '../lib/firebase';
import {
  SUPPORTED_CURRENCIES,
  formatNativeCurrency,
  getCurrencyFlag,
  getCurrencyMeta,
  getCurrencySymbol,
  parseMoneyInputToCents,
  usdCentsToCurrencyCents,
} from '../lib/format';
import { getDateLocaleForLang, useI18n } from '../lib/i18n';
import {
  confirmDepositInSupabaseForCurrentUser,
  reloadAuthenticatedUserProfileFromSupabase,
  supabase,
  useSupabaseClient,
} from '../lib/supabase';
import { getCountryForCurrency, getLangForCurrency } from '../lib/translator';
import type { CurrencyCode, PaymentMethod, User, WalletTransaction } from '../types';
import { WHATSAPP_SUPPORT_URL, WhatsAppIcon } from './WhatsAppSupport';

function isSafePayPalCheckoutUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'www.paypal.com' ||
      host === 'paypal.com' ||
      host === 'www.sandbox.paypal.com' ||
      host === 'sandbox.paypal.com'
    );
  } catch {
    return false;
  }
}

function extractProfileBalanceCents(row: Record<string, unknown> | null | undefined): number | null {
  if (!row || typeof row !== 'object') return null;
  const candidates = [row.saldo_fichas, row.saldo, row.saldo_brl, row.balance];
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined || candidate === '') continue;
    const num =
      typeof candidate === 'number'
        ? candidate
        : typeof candidate === 'string'
          ? Number(candidate.replace(',', '.'))
          : NaN;
    if (Number.isFinite(num) && num >= 0) {
      return Math.round(num * 100);
    }
  }
  return null;
}

interface WalletPixModalProps {
  open: boolean;
  initialTab?: 'deposit' | 'withdraw' | 'history';
  token: string | null;
  refreshToken?: string | null;
  user: User | null;
  onClose: () => void;
  onRequireLogin: () => void;
  onUserUpdated: (user: User) => void;
  onPixCredited?: (message: string, updatedUser: User) => void;
}

const PIX_QUICK_DEPOSITS_CENTS = [200, 1000, 2500, 5000, 10000];
const PAYPAL_BASE_USD_QUICK_DEPOSITS_CENTS = [500, 1000, 2500, 5000, 10000];
const PIX_MIN_CENTS = 200; // R$ 2,00
const PIX_MAX_CENTS = 500_000; // R$ 5.000,00
const PAYPAL_MIN_USD_CENTS = 500; // US$ 5.00 equivalent
const PAYPAL_MAX_USD_CENTS = 100_000; // US$ 1,000.00 equivalent

function formatDepositMethodAmount(
  cents: number,
  method: PaymentMethod,
  depositCurrency: CurrencyCode = method === 'paypal' ? 'USD' : 'BRL',
): string {
  const safe = Math.max(0, Math.round(cents));
  if (method === 'pix') {
    return formatNativeCurrency(safe, 'BRL');
  }
  return formatNativeCurrency(safe, depositCurrency);
}

function formatQuickDepositButtonLabel(
  cents: number,
  method: PaymentMethod,
  depositCurrency: CurrencyCode = method === 'paypal' ? 'USD' : 'BRL',
): string {
  if (method === 'pix') {
    const reais = cents / 100;
    return Number.isInteger(reais) ? `R$ ${reais}` : formatNativeCurrency(cents, 'BRL');
  }
  return formatNativeCurrency(cents, depositCurrency);
}

function statusLabel(
  status: WalletTransaction['status'],
  t: (key: string, vars?: Record<string, string | number>) => string,
): { text: string; color: string; badgeCls: string } {
  switch (status) {
    case 'paid':
    case 'approved':
    case 'auto_approved':
      return {
        text: t('wallet.statusApproved'),
        color: 'text-emerald-400',
        badgeCls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400',
      };
    case 'completed':
      return {
        text: t('wallet.statusCompleted'),
        color: 'text-emerald-400',
        badgeCls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400',
      };
    case 'rejected':
      return {
        text: t('wallet.statusRejected'),
        color: 'text-red-400',
        badgeCls: 'border-red-500/40 bg-red-500/15 text-red-400',
      };
    default:
      return {
        text: t('wallet.statusPending'),
        color: 'text-[#FACC15]',
        badgeCls: 'border-[#FACC15]/40 bg-[#FACC15]/15 text-[#FACC15]',
      };
  }
}

function typeLabel(
  tx: WalletTransaction,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const methodSuffix = tx.paymentMethod === 'paypal' ? ' PayPal' : tx.paymentMethod === 'pix' ? ' Pix' : '';
  switch (tx.type) {
    case 'deposit':
      return `${t('wallet.typeDeposit')}${methodSuffix || ' Pix'}`;
    case 'withdraw':
      return `${t('wallet.typeWithdraw')}${methodSuffix || ' Pix'}`;
    case 'bet':
      return t('wallet.typeBet');
    case 'bet_win':
      return t('wallet.typePrize');
    case 'bet_refund':
      return t('wallet.typeRefund');
    case 'admin_adjust':
      return 'Admin';
    case 'referral_bonus':
      return 'Bonus';
  }
}

function centsToInputStr(cents: number, currency: CurrencyCode): string {
  const meta = getCurrencyMeta(currency);
  if (meta.zeroDecimal) {
    return String(Math.round(cents / 100));
  }
  const str = (cents / 100).toFixed(2);
  return currency === 'BRL' || currency === 'EUR' || currency === 'ARS' ? str.replace('.', ',') : str;
}

export const WalletPixModal: React.FC<WalletPixModalProps> = ({
  open,
  initialTab = 'deposit',
  token,
  refreshToken = null,
  user,
  onClose,
  onRequireLogin,
  onUserUpdated,
  onPixCredited,
}) => {
  const {
    countryCode,
    currency,
    currencyRate,
    usdRates,
    isBrazil,
    currencyFlag,
    currencySymbol,
    currencyLabel,
    formatMoney,
    formatNative,
    toBrlCents,
    setLocaleCurrency,
  } = useCurrency();
  const { lang, setLanguage, t } = useI18n();
  const dateLocale = getDateLocaleForLang(lang);
  const sbClient = useSupabaseClient();

  const withdrawMinCents = useMemo(() => {
    if (currency === 'BRL') return 1000;
    if (currency === 'USD') return 1000;
    return usdCentsToCurrencyCents(1000, currency, usdRates);
  }, [currency, usdRates]);
  const withdrawMaxCents = useMemo(
    () => (isBrazil ? 500_000 : Math.floor(500_000 / currencyRate)),
    [isBrazil, currencyRate],
  );

  const [tab, setTab] = useState<'deposit' | 'withdraw' | 'history'>(initialTab);
  const [depositMethod, setDepositMethod] = useState<PaymentMethod>(isBrazil ? 'pix' : 'paypal');
  const [depositInput, setDepositInput] = useState(isBrazil ? '10,00' : '5.00');
  const [activeDeposit, setActiveDeposit] = useState<WalletTransaction | null>(null);
  const [savedPaymentId, setSavedPaymentId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrGenerationNonce, setQrGenerationNonce] = useState(0);

  // PayPal uses the player's dynamically selected currency_code (EUR, GBP, ARS, MXN, USD, BRL, etc.)
  const isBrlCurrency = currency === 'BRL';
  const effectiveDepositMethod: PaymentMethod = isBrlCurrency ? depositMethod : 'paypal';
  const depositCurrency: CurrencyCode = effectiveDepositMethod === 'paypal' ? currency : 'BRL';
  const depositSymbol = effectiveDepositMethod === 'paypal' ? getCurrencySymbol(depositCurrency) : 'R$';
  const paypalMinCents = useMemo(
    () =>
      currency === 'BRL'
        ? PIX_MIN_CENTS
        : usdCentsToCurrencyCents(PAYPAL_MIN_USD_CENTS, currency, usdRates),
    [currency, usdRates],
  );
  const paypalMaxCents = useMemo(
    () =>
      currency === 'BRL'
        ? PIX_MAX_CENTS
        : usdCentsToCurrencyCents(PAYPAL_MAX_USD_CENTS, currency, usdRates),
    [currency, usdRates],
  );
  const paypalQuickDeposits = useMemo(() => {
    if (currency === 'BRL') return PIX_QUICK_DEPOSITS_CENTS;
    return PAYPAL_BASE_USD_QUICK_DEPOSITS_CENTS.map((usdCents) =>
      usdCentsToCurrencyCents(usdCents, currency, usdRates),
    );
  }, [currency, usdRates]);

  const depositMinCents = effectiveDepositMethod === 'paypal' ? paypalMinCents : PIX_MIN_CENTS;
  const depositMaxCents = effectiveDepositMethod === 'paypal' ? paypalMaxCents : PIX_MAX_CENTS;
  const quickDeposits =
    effectiveDepositMethod === 'paypal' ? paypalQuickDeposits : PIX_QUICK_DEPOSITS_CENTS;
  const parsedDepositCents = parseMoneyInputToCents(depositInput);
  const isDepositBelowMin = depositInput.trim().length > 0 && parsedDepositCents < depositMinCents;
  const isDepositAboveMax = parsedDepositCents > depositMaxCents;

  const [withdrawMethod, setWithdrawMethod] = useState<PaymentMethod>(isBrazil ? 'pix' : 'paypal');
  const effectiveWithdrawMethod: PaymentMethod = isBrlCurrency ? withdrawMethod : 'paypal';
  const [withdrawInput, setWithdrawInput] = useState(centsToInputStr(withdrawMinCents, currency));
  const parsedWithdrawCents = parseMoneyInputToCents(withdrawInput);
  const isWithdrawBelowMin =
    withdrawInput.trim().length > 0 && parsedWithdrawCents < withdrawMinCents;
  const isWithdrawAboveMax = parsedWithdrawCents > withdrawMaxCents;
  const isWithdrawAmountInvalid =
    withdrawInput.trim().length === 0 || isWithdrawBelowMin || isWithdrawAboveMax;
  const [pixKeyType, setPixKeyType] = useState<string>('CPF');
  const [pixKey, setPixKey] = useState('');
  const [pixHolderName, setPixHolderName] = useState('');
  const [bankInfo, setBankInfo] = useState('');
  const [paypalEmail, setPaypalEmail] = useState('');
  const [hasActiveMatch, setHasActiveMatch] = useState(false);

  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'deposit' | 'bet' | 'withdraw'>('all');

  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadTransactions = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/wallet/transactions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const d = (await res.json()) as {
          transactions?: WalletTransaction[];
          hasActiveMatch?: boolean;
        };
        if (d.transactions) setTransactions(d.transactions);
        if (typeof d.hasActiveMatch === 'boolean') setHasActiveMatch(d.hasActiveMatch);
      }
    } catch {
      // ignore
    }
  }, [token]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setError(null);
    setSuccessMsg(null);
    setLoading(false);
    setCopied(false);
    loadTransactions();
  }, [open, initialTab, loadTransactions]);

  useEffect(() => {
    const nextDefaultMethod: PaymentMethod = isBrazil ? 'pix' : 'paypal';
    setDepositMethod(nextDefaultMethod);
    setWithdrawMethod(nextDefaultMethod);
    const defaultPayPalCents = usdCentsToCurrencyCents(500, currency, usdRates);
    setDepositInput(
      nextDefaultMethod === 'paypal'
        ? centsToInputStr(defaultPayPalCents, currency)
        : '10,00',
    );
    setWithdrawInput(centsToInputStr(withdrawMinCents, currency));
    setActiveDeposit(null);
    setSavedPaymentId(null);
    setQrDataUrl(null);
  }, [isBrazil, currency, withdrawMinCents, usdRates]);

  const creditedPaymentKeysRef = useRef<Set<string>>(new Set());
  const baselineBalanceAtDepositRef = useRef<number | null>(null);

  useEffect(() => {
    if (activeDeposit && activeDeposit.status === 'pending') {
      baselineBalanceAtDepositRef.current = user?.balanceCents ?? 0;
    } else {
      baselineBalanceAtDepositRef.current = null;
    }
    // Capture starting balance only when a new pending deposit opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDeposit?.id, activeDeposit?.status]);

  // If Supabase/PayPal/Mercado Pago webhook credits balance live via WebSocket while QR is open,
  // auto-close the modal and show "Créditos adicionados!" immediately without waiting for poll.
  useEffect(() => {
    if (
      !open ||
      tab !== 'deposit' ||
      !user ||
      !activeDeposit ||
      (activeDeposit.paymentMethod !== 'pix' && activeDeposit.paymentMethod !== 'paypal') ||
      activeDeposit.status !== 'pending' ||
      baselineBalanceAtDepositRef.current === null
    ) {
      return;
    }
    if (user.balanceCents >= baselineBalanceAtDepositRef.current + activeDeposit.amountCents) {
      const txId = activeDeposit.id;
      const paymentKey = String(
        savedPaymentId || activeDeposit.mpPaymentId || activeDeposit.paypalOrderCode || txId,
      );
      creditedPaymentKeysRef.current.add(paymentKey);
      creditedPaymentKeysRef.current.add(txId);
      setActiveDeposit(null);
      setSavedPaymentId(null);
      setQrDataUrl(null);
      loadTransactions();
      if (onPixCredited) {
        onPixCredited('Pagamento Aprovado! Saldo carregado.', user);
      } else {
        playPaymentApprovedSound();
        setSuccessMsg('Pagamento Aprovado! Saldo carregado.');
      }
      onClose();
    }
  }, [
    open,
    tab,
    user,
    activeDeposit,
    savedPaymentId,
    loadTransactions,
    onPixCredited,
    onClose,
  ]);

  useEffect(() => {
    if (
      !open ||
      tab !== 'deposit' ||
      !token ||
      !activeDeposit ||
      (activeDeposit.paymentMethod !== 'pix' && activeDeposit.paymentMethod !== 'paypal') ||
      activeDeposit.status !== 'pending'
    ) {
      return;
    }

    let cancelled = false;
    let inFlight = false;
    const txId = activeDeposit.id;
    const paymentKey = String(savedPaymentId || activeDeposit.mpPaymentId || txId);
    const paidValueCredits = Number((activeDeposit.amountCents / 100).toFixed(2));
    let intervalId: number | null = null;

    const stopPolling = () => {
      cancelled = true;
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const finalizeConfirmedDepositFromDb = async (opts?: {
      depositAmountCents?: number;
      ensurePersistInDb?: boolean;
    }) => {
      if (cancelled || !user) return;
      if (
        creditedPaymentKeysRef.current.has(paymentKey) ||
        creditedPaymentKeysRef.current.has(txId)
      ) {
        return;
      }
      stopPolling();
      creditedPaymentKeysRef.current.add(paymentKey);
      creditedPaymentKeysRef.current.add(txId);

      const amountToConfirm =
        typeof opts?.depositAmountCents === 'number' && opts.depositAmountCents > 0
          ? opts.depositAmountCents
          : activeDeposit.amountCents;

      // 1) Resolve current authenticated user via supabase.auth.getUser()
      // 2) Update balance strictly on profiles.eq('id', authUser.id) if not yet persisted
      // 3) Reload authoritative balance directly from Supabase DB
      const syncResult = opts?.ensurePersistInDb
        ? await confirmDepositInSupabaseForCurrentUser({
            depositAmountCents: amountToConfirm,
            baselineBalanceCents: baselineBalanceAtDepositRef.current,
            paymentId: paymentKey,
          })
        : await reloadAuthenticatedUserProfileFromSupabase();

      const freshUser = syncResult.user || user;

      setActiveDeposit(null);
      setSavedPaymentId(null);
      setQrDataUrl(null);
      onUserUpdated(freshUser);
      loadTransactions();

      const approvedMessage =
        activeDeposit.paymentMethod === 'paypal'
          ? 'Pagamento PayPal confirmado! Saldo atualizado.'
          : 'Pagamento Aprovado! Saldo carregado.';
      if (onPixCredited) {
        onPixCredited(approvedMessage, freshUser);
      } else {
        playPaymentApprovedSound();
        setSuccessMsg(approvedMessage);
      }
      onClose();
    };

    const checkSupabaseProfileBalance = async () => {
      if (cancelled || !sbClient || !user) return;
      try {
        const {
          data: { user: authUser },
        } = await sbClient.auth.getUser();
        const authUserId = authUser?.id || user.id;
        if (!authUserId || cancelled) return;

        const { data: profileRow, error: profileErr } = await sbClient
          .from('profiles')
          .select('*')
          .eq('id', authUserId)
          .maybeSingle();
        if (profileErr || !profileRow || cancelled) return;
        const nextCents = extractProfileBalanceCents(profileRow as Record<string, unknown>);
        const baselineCents = baselineBalanceAtDepositRef.current ?? user.balanceCents;
        if (nextCents !== null && nextCents > baselineCents) {
          await finalizeConfirmedDepositFromDb({ ensurePersistInDb: false });
        }
      } catch {
        // ignore transient Supabase read failure
      }
    };

    const checkPaymentStatus = async () => {
      if (cancelled || inFlight) return;
      if (creditedPaymentKeysRef.current.has(paymentKey) || creditedPaymentKeysRef.current.has(txId)) {
        stopPolling();
        return;
      }
      inFlight = true;
      try {
        await checkSupabaseProfileBalance();
        if (cancelled) return;

        const res = await fetch(`/api/wallet/deposit/status/${encodeURIComponent(txId)}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          status?: string;
          paid?: boolean;
          transaction?: WalletTransaction;
          user?: User;
        };
        if (cancelled) return;
        if (data.status === 'approved' && data.paid && data.transaction) {
          const confirmedAmountCents =
            data.transaction.amountCents > 0
              ? data.transaction.amountCents
              : activeDeposit.amountCents;

          // Increment `creditos` once in Firebase Firestore (`users/{uid}`)
          const valorCreditos =
            confirmedAmountCents > 0
              ? Number((confirmedAmountCents / 100).toFixed(2))
              : paidValueCredits;
          await creditPixInFirestoreOnce({
            paymentId: paymentKey,
            valorCreditos,
          });

          // Persist strictly to authenticated user.id row in Supabase and reload from DB
          await finalizeConfirmedDepositFromDb({
            depositAmountCents: confirmedAmountCents,
            ensurePersistInDb: true,
          });
        }
      } catch {
        // ignore transient polling failure
      } finally {
        inFlight = false;
      }
    };

    intervalId = window.setInterval(() => {
      void checkPaymentStatus();
    }, 4000);

    const handleReturnFocus = () => {
      if (document.visibilityState === 'hidden') return;
      void checkPaymentStatus();
    };
    window.addEventListener('focus', handleReturnFocus);
    document.addEventListener('visibilitychange', handleReturnFocus);

    // Escuta em tempo real via Supabase Realtime:
    // 1) tabela `profiles` filtrada exatamente pelo `id` (user.id) do usuário autenticado
    // 2) tabela `pagamentos` (complementar)
    let realtimeChannel: ReturnType<typeof sbClient.channel> | null = null;
    if (sbClient && user?.id) {
      const ch = sbClient.channel(`checkout-pay-${txId}`);
      ch.on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` },
        (payload) => {
          if (cancelled || !user) return;
          const row = (payload.new || {}) as Record<string, unknown>;
          const nextCents = extractProfileBalanceCents(row);
          const baselineCents = baselineBalanceAtDepositRef.current ?? user.balanceCents;
          if (nextCents !== null && nextCents > baselineCents) {
            void finalizeConfirmedDepositFromDb({ ensurePersistInDb: false });
          }
        },
      );
      ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pagamentos' },
        (payload) => {
          if (cancelled) return;
          const row = (payload.new || {}) as Record<string, unknown>;
          const rowPayId = String(row.payment_id ?? row.external_reference ?? row.id ?? '').trim();
          const rowStatus = String(row.status ?? '').trim().toLowerCase();
          const matchesOrder =
            rowPayId === paymentKey ||
            rowPayId === txId ||
            (activeDeposit.paypalOrderCode && rowPayId === activeDeposit.paypalOrderCode);
          if (
            matchesOrder &&
            (rowStatus === 'approved' || rowStatus === 'paid' || rowStatus === 'completed' || rowStatus === 'pago')
          ) {
            void checkPaymentStatus();
          }
        },
      );
      realtimeChannel = ch.subscribe();
    }

    return () => {
      stopPolling();
      window.removeEventListener('focus', handleReturnFocus);
      document.removeEventListener('visibilitychange', handleReturnFocus);
      if (realtimeChannel && sbClient) {
        void sbClient.removeChannel(realtimeChannel);
      }
    };
  }, [
    open,
    tab,
    token,
    user,
    sbClient,
    activeDeposit,
    savedPaymentId,
    onUserUpdated,
    onPixCredited,
    onClose,
    loadTransactions,
  ]);

  // Also automatically check recent pending Pix deposits when viewing the wallet/history
  useEffect(() => {
    if (!open || !token || transactions.length === 0) return;
    const activeId = activeDeposit?.id;
    const activeMpId = activeDeposit?.mpPaymentId || savedPaymentId;
    const pendingPix = transactions
      .filter(
        (tx) =>
          tx.type === 'deposit' &&
          tx.status === 'pending' &&
          tx.paymentMethod === 'pix' &&
          tx.id !== activeId &&
          (!activeMpId || tx.mpPaymentId !== activeMpId),
      )
      .slice(0, 3);
    if (pendingPix.length === 0) return;

    let cancelled = false;
    void (async () => {
      let anyUpdated = false;
      for (const tx of pendingPix) {
        if (cancelled) return;
        const ref = String(tx.mpPaymentId || tx.id);
        if (creditedPaymentKeysRef.current.has(ref) || creditedPaymentKeysRef.current.has(tx.id)) {
          continue;
        }
        try {
          const res = await fetch(`/api/wallet/deposit/status/${encodeURIComponent(ref)}`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          });
          if (!res.ok || cancelled) continue;
          const data = (await res.json()) as {
            status?: string;
            paid?: boolean;
            user?: User;
          };
          if (data.status === 'approved' && data.paid) {
            if (
              !creditedPaymentKeysRef.current.has(ref) &&
              !creditedPaymentKeysRef.current.has(tx.id)
            ) {
              creditedPaymentKeysRef.current.add(ref);
              creditedPaymentKeysRef.current.add(tx.id);
              await creditPixInFirestoreOnce({
                paymentId: ref,
                valorCreditos: Number((tx.amountCents / 100).toFixed(2)),
              });
            }
            const dbSync = await confirmDepositInSupabaseForCurrentUser({
              depositAmountCents: tx.amountCents,
              baselineBalanceCents: user?.balanceCents ?? null,
              paymentId: ref,
            });
            if (dbSync.user) {
              onUserUpdated(dbSync.user);
            } else if (data.user) {
              onUserUpdated(data.user);
            }
            anyUpdated = true;
          } else if (data.status === 'rejected') {
            anyUpdated = true;
          }
        } catch {
          // ignore
        }
      }
      if (anyUpdated && !cancelled) {
        void loadTransactions();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, tab, token, transactions, activeDeposit, savedPaymentId, onUserUpdated, loadTransactions]);

  if (!open) return null;

  async function handleGeneratePixClick() {
    if (loading) return;
    if (!token || !user) {
      onClose();
      onRequireLogin();
      return;
    }
    const amountCents = parseMoneyInputToCents(depositInput);
    if (!Number.isFinite(amountCents) || amountCents < PIX_MIN_CENTS) {
      setError('Valor mínimo para depósito via Pix é R$ 2,00.');
      return;
    }
    if (amountCents > PIX_MAX_CENTS) {
      setError(
        `A recarga via Pix deve ser entre ${formatDepositMethodAmount(PIX_MIN_CENTS, 'pix')} e ${formatDepositMethodAmount(PIX_MAX_CENTS, 'pix')}.`,
      );
      return;
    }

    setError(null);
    setSuccessMsg(null);
    setActiveDeposit(null);
    setSavedPaymentId(null);
    setQrDataUrl(null);
    setCopied(false);
    setLoading(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 25000);
    try {
      const brlCents = amountCents;
      const valor = Number((brlCents / 100).toFixed(2));
      const CRIAR_PIX_URL = 'https://iprwsdaoioolygztjdzb.supabase.co/functions/v1/criar-pix';

      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();
      const {
        data: { session: authSession },
      } = await supabase.auth.getSession();
      const activeUserId = authUser?.id || user.id;
      const activeEmail = authUser?.email || user.email;
      const bearerToken = authSession?.access_token || token;

      const response = await fetch(CRIAR_PIX_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
        },
        body: JSON.stringify({
          user_id: activeUserId,
          email: activeEmail,
          valor: Number(valor),
          fichas: Number(valor),
        }),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsedFn: Record<string, unknown> | null = null;
      try {
        parsedFn = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        parsedFn = null;
      }

      if (!response.ok || !parsedFn) {
        console.error('[criar-pix] Erro na resposta:', response.status, response.url, rawText);
        const exactErrorText = rawText.trim()
          ? `Edge Function criar-pix (HTTP ${response.status}): ${rawText.trim()}`
          : `Edge Function criar-pix (HTTP ${response.status})`;
        throw new Error(exactErrorText);
      }

      const poi = parsedFn.point_of_interaction as
        | { transaction_data?: { qr_code_base64?: unknown; qr_code?: unknown } }
        | undefined;

      const rawQrBase64 =
        (typeof parsedFn.qr_code_base64 === 'string' && parsedFn.qr_code_base64.trim()) ||
        (typeof poi?.transaction_data?.qr_code_base64 === 'string' &&
          poi.transaction_data.qr_code_base64.trim()) ||
        '';
      const rawCopyCode =
        (typeof parsedFn.qr_code === 'string' && parsedFn.qr_code.trim()) ||
        (typeof parsedFn.copia_e_cola === 'string' && parsedFn.copia_e_cola.trim()) ||
        (typeof poi?.transaction_data?.qr_code === 'string' &&
          poi.transaction_data.qr_code.trim()) ||
        '';

      if (!rawQrBase64 && !rawCopyCode) {
        console.error('[criar-pix] Resposta sem QR Code:', response.status, response.url, rawText);
        throw new Error(rawText.trim() || 'Resposta sem qr_code_base64 nem qr_code.');
      }

      const resolvedQrImg = rawQrBase64
        ? rawQrBase64.startsWith('data:image/')
          ? rawQrBase64
          : `data:image/png;base64,${rawQrBase64}`
        : '';
      const rawPayId =
        parsedFn.id ?? parsedFn.payment_id ?? parsedFn.paymentId ?? parsedFn.txid;
      const paymentIdStr =
        typeof rawPayId === 'string' || typeof rawPayId === 'number'
          ? String(rawPayId).trim()
          : String(Date.now());

      const nextTx: WalletTransaction = {
        id: paymentIdStr,
        userId: user.id,
        userName: user.name,
        type: 'deposit',
        amountCents: brlCents,
        displayCurrency: 'BRL',
        displayAmountCents: brlCents,
        status: 'pending',
        paymentMethod: 'pix',
        description: `Recarga via Pix (${formatDepositMethodAmount(brlCents, 'pix')})`,
        pixCode: rawCopyCode,
        mpPaymentId: paymentIdStr,
        createdAt: new Date().toISOString(),
      };

      setSavedPaymentId(paymentIdStr);
      setQrGenerationNonce((prev) => prev + 1);
      setActiveDeposit(nextTx);
      setQrDataUrl(resolvedQrImg);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Tempo esgotado ao gerar o QR Code Pix. Tente novamente.');
      } else {
        const techMsg = err instanceof Error ? err.message : String(err);
        setError(techMsg || 'Falha de conexão ao gerar o Pix.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
    }
  }

  async function handleGeneratePayPalClick() {
    if (loading) return;
    if (!token || !user) {
      onClose();
      onRequireLogin();
      return;
    }
    const selectedCurrency: CurrencyCode = currency;
    const amountCents = parseMoneyInputToCents(depositInput);
    if (amountCents < paypalMinCents) {
      setError(
        `Valor mínimo ${formatDepositMethodAmount(paypalMinCents, 'paypal', selectedCurrency)}`,
      );
      return;
    }
    if (amountCents > paypalMaxCents) {
      setError(
        `A recarga via PayPal deve ser entre ${formatDepositMethodAmount(paypalMinCents, 'paypal', selectedCurrency)} e ${formatDepositMethodAmount(paypalMaxCents, 'paypal', selectedCurrency)}.`,
      );
      return;
    }

    setError(null);
    setSuccessMsg(null);
    setActiveDeposit(null);
    setSavedPaymentId(null);
    setQrDataUrl(null);
    setCopied(false);
    setLoading(true);

    try {
      const localCents = amountCents;
      const brlCents = Math.max(200, toBrlCents(localCents));
      const meta = getCurrencyMeta(selectedCurrency);
      const valor = meta.zeroDecimal
        ? Math.round(localCents / 100)
        : Number((localCents / 100).toFixed(2));

      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();
      const activeUserId = authUser?.id || user.id;
      const activeEmail = authUser?.email || user.email;

      const payloadBody = {
        user_id: activeUserId,
        valor,
        moeda: selectedCurrency,
        currency_code: selectedCurrency,
        valor_brl: Number((brlCents / 100).toFixed(2)),
        return_url: window.location.origin,
        email: activeEmail,
      };

      const extractEdgeErrorDetail = async (errObj: { message?: string; context?: unknown }): Promise<string> => {
        let rawDetail = errObj.message || 'Erro ao criar pagamento no PayPal.';
        const ctx = errObj.context;
        if (ctx && typeof ctx === 'object' && 'text' in ctx && typeof (ctx as Response).text === 'function') {
          try {
            const bodyText = await (ctx as Response).text();
            if (bodyText.trim()) {
              rawDetail = bodyText.trim();
            }
          } catch {
            // keep default error message
          }
        }
        try {
          const parsedErr = JSON.parse(rawDetail) as { error?: unknown; message?: unknown };
          if (typeof parsedErr?.error === 'string' && parsedErr.error.trim()) {
            return parsedErr.error.trim();
          }
          if (typeof parsedErr?.message === 'string' && parsedErr.message.trim()) {
            return parsedErr.message.trim();
          }
        } catch {
          // plain text error
        }
        return rawDetail;
      };

      const resolveBearerToken = async (forceRefresh = false): Promise<string | null> => {
        if (!forceRefresh) {
          try {
            const { data } = await supabase.auth.getSession();
            if (data.session?.access_token) {
              return data.session.access_token;
            }
          } catch {
            // fallback to prop token
          }
          if (token && token.trim()) {
            return token.trim();
          }
        }

        // Refresh directly via Supabase Auth client (never calls /api/auth/refresh)
        try {
          const { data } =
            refreshToken && refreshToken.trim()
              ? await supabase.auth.refreshSession({ refresh_token: refreshToken.trim() })
              : await supabase.auth.refreshSession();
          if (data.session?.access_token) {
            return data.session.access_token;
          }
        } catch {
          // ignore
        }
        return null;
      };

      let activeAccessToken = await resolveBearerToken(false);
      if (!activeAccessToken) {
        onClose();
        onRequireLogin();
        return;
      }

      const invokeCriarPayPal = (accessToken: string) =>
        supabase.functions.invoke('criar-paypal-', {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          body: payloadBody,
        });

      let { data: fnData, error: fnError } = await invokeCriarPayPal(activeAccessToken);

      if (fnError) {
        let detail = await extractEdgeErrorDetail(fnError as { message?: string; context?: unknown });
        const lowerDetail = detail.toLowerCase();
        const isAuthRejection =
          lowerDetail.includes('não autenticado') ||
          lowerDetail.includes('nao autenticado') ||
          lowerDetail.includes('unauthorized') ||
          lowerDetail.includes('jwt') ||
          lowerDetail.includes('token');

        if (isAuthRejection) {
          const refreshedToken = await resolveBearerToken(true);
          if (refreshedToken && refreshedToken !== activeAccessToken) {
            activeAccessToken = refreshedToken;
            const retryRes = await invokeCriarPayPal(activeAccessToken);
            fnData = retryRes.data;
            fnError = retryRes.error;
            if (fnError) {
              detail = await extractEdgeErrorDetail(
                fnError as { message?: string; context?: unknown },
              );
            }
          }
        }

        if (fnError) {
          const isMalformedPayPalHost =
            detail.includes('.api-m.paypal.com') || detail.toLowerCase().includes('empty label found in fqdn');
          if (isMalformedPayPalHost) {
            console.warn('[criar-paypal-] Host PayPal inválido na Edge Function:', detail);
            throw new Error(
              "Erro de configuração na Edge Function 'criar-paypal-' no Supabase: a URL base está gerando '.api-m.paypal.com' (com ponto no início). Ajuste a URL na função do Supabase para 'https://api-m.paypal.com' e publique novamente.",
            );
          }
          console.error('[criar-paypal-] Erro na Edge Function:', fnError, detail);
          throw new Error(`PayPal: ${detail}`);
        }
      }

      const parsedFn = (
        typeof fnData === 'string'
          ? (() => {
              try {
                return JSON.parse(fnData) as Record<string, unknown>;
              } catch {
                return null;
              }
            })()
          : fnData && typeof fnData === 'object'
            ? (fnData as Record<string, unknown>)
            : null
      );

      if (!parsedFn) {
        throw new Error('Resposta vazia ou inválida da função criar-paypal-.');
      }

      if (typeof parsedFn.error === 'string' && parsedFn.error.trim()) {
        throw new Error(`PayPal: ${parsedFn.error.trim()}`);
      }

      let approveUrl =
        (typeof parsedFn.approve_url === 'string' && parsedFn.approve_url.trim()) ||
        (typeof parsedFn.approveUrl === 'string' && parsedFn.approveUrl.trim()) ||
        (typeof parsedFn.checkoutUrl === 'string' && parsedFn.checkoutUrl.trim()) ||
        (typeof parsedFn.checkout_url === 'string' && parsedFn.checkout_url.trim()) ||
        (typeof parsedFn.url === 'string' && parsedFn.url.trim()) ||
        '';

      if (!approveUrl && Array.isArray(parsedFn.links)) {
        const approveLink = (parsedFn.links as Array<Record<string, unknown>>).find(
          (l) =>
            l &&
            typeof l.href === 'string' &&
            (l.rel === 'approve' || l.rel === 'payer-action'),
        );
        if (approveLink && typeof approveLink.href === 'string') {
          approveUrl = approveLink.href.trim();
        }
      }

      if (!approveUrl || !isSafePayPalCheckoutUrl(approveUrl)) {
        console.error('[criar-paypal-] approve_url inválido ou ausente:', parsedFn);
        throw new Error(
          'A função criar-paypal- não retornou um link approve_url válido do PayPal.',
        );
      }

      const rawQr =
        (typeof parsedFn.qr_code_base64 === 'string' && parsedFn.qr_code_base64.trim()) ||
        (typeof parsedFn.qrDataUrl === 'string' && parsedFn.qrDataUrl.trim()) ||
        '';

      let resolvedQr = rawQr
        ? rawQr.startsWith('data:image/')
          ? rawQr
          : `data:image/png;base64,${rawQr}`
        : '';

      if (!resolvedQr) {
        resolvedQr = await QRCode.toDataURL(approveUrl, {
          width: 240,
          margin: 2,
          errorCorrectionLevel: 'M',
        });
      }

      const rawOrderId =
        parsedFn.id ?? parsedFn.order_id ?? parsedFn.orderId ?? parsedFn.paypal_order_id;
      const orderIdStr =
        typeof rawOrderId === 'string' || typeof rawOrderId === 'number'
          ? String(rawOrderId).trim()
          : `PP-${Date.now()}`;

      const nextTx: WalletTransaction = {
        id: orderIdStr,
        userId: user.id,
        userName: user.name,
        type: 'deposit',
        amountCents: brlCents,
        displayCurrency: selectedCurrency,
        displayAmountCents: localCents,
        status: 'pending',
        paymentMethod: 'paypal',
        description: `Recarga via PayPal (${formatDepositMethodAmount(localCents, 'paypal', selectedCurrency)})`,
        checkoutUrl: approveUrl,
        paypalOrderCode: orderIdStr,
        createdAt: new Date().toISOString(),
      };

      setSavedPaymentId(orderIdStr);
      setQrGenerationNonce((prev) => prev + 1);
      setActiveDeposit(nextTx);
      setQrDataUrl(resolvedQr);
    } catch (err) {
      const techMsg = err instanceof Error ? err.message : String(err);
      setError(techMsg || 'Falha de conexão ao gerar pagamento PayPal.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateDeposit(e: React.FormEvent) {
    e.preventDefault();
    if (effectiveDepositMethod === 'pix') {
      await handleGeneratePixClick();
      return;
    }
    await handleGeneratePayPalClick();
  }

  async function handleWithdrawSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !user) {
      onClose();
      onRequireLogin();
      return;
    }
    if (user.ban?.active) {
      setError('Conta suspensa por violação das regras. Saques bloqueados.');
      return;
    }
    if (hasActiveMatch) {
      setError('Você não pode sacar enquanto tiver uma partida em andamento. Finalize a partida primeiro.');
      return;
    }
    const amountCents = parseMoneyInputToCents(withdrawInput);
    if (amountCents < withdrawMinCents) {
      setError(t('wallet.withdrawMinError', { min: formatNative(withdrawMinCents) }));
      return;
    }
    if (amountCents > withdrawMaxCents) {
      setError(t('wallet.withdrawMaxError', { max: formatNative(withdrawMaxCents) }));
      return;
    }
    if (effectiveWithdrawMethod === 'pix') {
      if (!pixKeyType.trim()) {
        setError('Selecione o tipo da chave Pix ou dados bancários.');
        return;
      }
      if (pixKey.trim().length < 5) {
        setError('Informe sua chave Pix completa e válida.');
        return;
      }
      if (pixHolderName.trim().length < 3) {
        setError('Informe o nome completo do dono da chave Pix.');
        return;
      }
      if (pixKeyType === 'Dados Bancários' && bankInfo.trim().length < 5) {
        setError('Informe os dados bancários (Banco, Agência e Conta).');
        return;
      }
    }
    if (effectiveWithdrawMethod === 'paypal' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalEmail.trim())) {
      setError('Informe um e-mail do PayPal válido.');
      return;
    }

    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/wallet/withdraw/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amountCents,
          currency,
          paymentMethod: effectiveWithdrawMethod,
          pixKeyType: effectiveWithdrawMethod === 'pix' ? pixKeyType.trim() : undefined,
          pixKey: effectiveWithdrawMethod === 'pix' ? pixKey.trim() : undefined,
          pixHolderName: effectiveWithdrawMethod === 'pix' ? pixHolderName.trim() : undefined,
          bankInfo: effectiveWithdrawMethod === 'pix' && bankInfo.trim() ? bankInfo.trim() : undefined,
          paypalEmail: effectiveWithdrawMethod === 'paypal' ? paypalEmail.trim() : undefined,
        }),
      });
      const data = (await res.json()) as {
        transaction?: WalletTransaction;
        user?: User;
        autoApproved?: boolean;
        error?: string;
      };
      if (!res.ok || !data.transaction || !data.user) {
        setError(data.error || 'Erro ao solicitar saque.');
        return;
      }
      onUserUpdated(data.user);
      setPixKey('');
      setPixHolderName('');
      setBankInfo('');
      setPaypalEmail('');
      const reqLabel =
        data.transaction.displayCurrency && data.transaction.displayAmountCents
          ? formatNativeCurrency(data.transaction.displayAmountCents, data.transaction.displayCurrency)
          : formatMoney(data.transaction.amountCents);
      setSuccessMsg(
        `Saque de ${reqLabel} solicitado! Valor descontado do saldo e enviado com status PENDENTE para aprovação.`,
      );
      loadTransactions();
    } catch {
      setError('Falha ao enviar solicitação de saque.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyCode() {
    const copyVal =
      activeDeposit?.pixCode || activeDeposit?.checkoutUrl || activeDeposit?.paypalOrderCode;
    if (!copyVal) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(copyVal);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = copyVal;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(ok);
        if (ok) setTimeout(() => setCopied(false), 2000);
      } catch {
        setCopied(false);
      }
    }
  }

  const filteredTx = transactions.filter((t) => {
    if (historyFilter === 'all') return true;
    if (historyFilter === 'deposit') return t.type === 'deposit';
    if (historyFilter === 'withdraw') return t.type === 'withdraw';
    return t.type === 'bet' || t.type === 'bet_win' || t.type === 'bet_refund';
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-x-hidden bg-black/85 p-2 sm:p-4">
      <div className="box-border max-h-[92vh] w-full max-w-[100vw] overflow-x-hidden overflow-y-auto rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4 shadow-2xl sm:max-w-2xl sm:p-6">
        <div className="flex min-w-0 items-start justify-between gap-2 border-b border-zinc-800 pb-3.5 sm:pb-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg leading-tight font-bold tracking-wide break-words text-white uppercase sm:text-2xl">
              {t('wallet.title', { currency: currencyLabel })}
            </h2>
            <p className="mt-1 text-[11px] leading-snug break-words text-zinc-400 sm:text-xs">
              {isBrlCurrency ? (
                <>
                  Pix (R$ 2,00+) · PayPal (R$ 2,00+) ·{' '}
                  {t('wallet.tabWithdraw')} ({formatNative(withdrawMinCents)} - {formatNative(withdrawMaxCents)})
                </>
              ) : (
                <>
                  PayPal ({formatDepositMethodAmount(paypalMinCents, 'paypal', currency)}+) ·{' '}
                  {t('wallet.tabWithdraw')} ({formatNative(withdrawMinCents)} - {formatNative(withdrawMaxCents)})
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1">
              <span className="text-sm leading-none" aria-hidden="true">
                {currencyFlag}
              </span>
              <select
                aria-label={t('settings.currencySection')}
                value={currency}
                onChange={(e) => {
                  const nextCurr = e.target.value as CurrencyCode;
                  const nextLang = getLangForCurrency(nextCurr, lang);
                  const nextCountry = getCountryForCurrency(nextCurr);
                  setLocaleCurrency(nextCountry, nextCurr);
                  void setLanguage(nextLang, token, nextCurr, nextCountry);
                }}
                className="bg-transparent text-xs font-bold text-white focus:outline-none"
              >
                {SUPPORTED_CURRENCIES.map((opt) => (
                  <option key={opt.code} value={opt.code} className="bg-zinc-950 text-white">
                    {getCurrencyFlag(opt.code)} {opt.code}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('settings.close')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white sm:h-10 sm:w-10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Unified SALDO Banner */}
        <div className="mt-4 flex min-w-0 flex-col gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 sm:py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FACC15]/15 text-[#FACC15]">
              <Wallet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold tracking-wider break-words text-[#FACC15] uppercase sm:text-[11px]">
                {t('wallet.balanceShort')}
              </div>
              <div className="font-mono-num text-xl font-extrabold break-words text-white sm:text-2xl">
                {user ? formatMoney(Math.max(0, user.balanceCents || 0)) : formatNative(0)}
              </div>
            </div>
          </div>

          <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            {user && (
              <button
                type="button"
                onClick={() => {
                  setTab('withdraw');
                  setError(null);
                  setSuccessMsg(null);
                  loadTransactions();
                }}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#FACC15] px-4 py-2 text-xs font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] sm:w-auto"
              >
                <ArrowUpCircle className="h-4 w-4 shrink-0" />
                <span>{t('wallet.tabWithdraw')}</span>
              </button>
            )}

            <a
              href={WHATSAPP_SUPPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#20BD5A] sm:w-auto"
            >
              <WhatsAppIcon className="h-4 w-4 shrink-0" />
              <span className="break-words">{t('nav.support')}</span>
            </a>

            {!user && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireLogin();
                }}
                className="min-h-[40px] w-full rounded-lg bg-[#FACC15] px-4 py-2 text-xs font-bold text-black hover:bg-[#EAB308] sm:w-auto"
              >
                {t('invite.loginCta')}
              </button>
            )}
          </div>
        </div>

        {/* Wallet Navigation Tabs (internal horizontal scroll if needed, never overflows modal) */}
        <div className="mt-4 flex w-full max-w-full gap-1 overflow-x-auto rounded-lg bg-zinc-900 p-1">
          <button
            type="button"
            onClick={() => {
              setTab('deposit');
              setError(null);
              setSuccessMsg(null);
            }}
            className={`flex min-h-[40px] min-w-fit flex-1 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-3 ${
              tab === 'deposit' ? 'bg-[#FACC15] text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <ArrowDownCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{t('wallet.tabDeposit')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('withdraw');
              setError(null);
              setSuccessMsg(null);
            }}
            className={`flex min-h-[40px] min-w-fit flex-1 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-3 ${
              tab === 'withdraw' ? 'bg-[#FACC15] text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{t('wallet.tabWithdraw')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('history');
              setError(null);
              setSuccessMsg(null);
              loadTransactions();
            }}
            className={`flex min-h-[40px] min-w-fit flex-1 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-3 ${
              tab === 'history' ? 'bg-[#FACC15] text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <History className="h-3.5 w-3.5 shrink-0" />
            <span>{t('wallet.tabHistory')}</span>
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs whitespace-pre-wrap break-words select-text text-red-300">
            {error}
          </div>
        )}

        {successMsg && (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium break-words text-emerald-300">
            {successMsg}
          </div>
        )}

        {/* TAB 1: RECARGA (PIX OU PAYPAL) */}
        {tab === 'deposit' && (
          <div className="mt-5">
            <form onSubmit={handleCreateDeposit} className="space-y-4">
              <div>
                <div className="text-xs font-semibold text-zinc-300">{t('wallet.chooseMethod')}</div>
                <div className={`mt-2 grid gap-2 ${isBrlCurrency ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {isBrlCurrency && (
                    <button
                      type="button"
                      onClick={() => {
                        setDepositMethod('pix');
                        setDepositInput('10,00');
                        setActiveDeposit(null);
                        setQrDataUrl(null);
                        setError(null);
                      }}
                      className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3 text-xs font-bold transition-colors ${
                        effectiveDepositMethod === 'pix'
                          ? 'border-[#FACC15] bg-[#FACC15] text-black'
                          : 'border-zinc-800 bg-zinc-950 text-white hover:border-zinc-700'
                      }`}
                    >
                      <QrCode className="h-4 w-4" />
                      <span>Pix (R$)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setDepositMethod('paypal');
                      const defaultPayPalCents =
                        currency === 'BRL' ? 1000 : usdCentsToCurrencyCents(500, currency, usdRates);
                      setDepositInput(centsToInputStr(defaultPayPalCents, currency));
                      setActiveDeposit(null);
                      setQrDataUrl(null);
                      setError(null);
                    }}
                    className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3 text-xs font-bold transition-colors ${
                      effectiveDepositMethod === 'paypal'
                        ? 'border-[#FACC15] bg-[#FACC15] text-black'
                        : 'border-zinc-800 bg-zinc-950 text-white hover:border-zinc-700'
                    }`}
                  >
                    <CreditCard className="h-4 w-4" />
                    <span>PayPal ({currency})</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-zinc-300">
                  {effectiveDepositMethod === 'paypal'
                    ? `${t('wallet.quickValues')} (${currencyLabel})`
                    : t('wallet.quickValuesBrl')}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {quickDeposits.map((cents) => {
                    const isSelected = parsedDepositCents === cents;
                    return (
                      <button
                        key={`${effectiveDepositMethod}-${depositCurrency}-${cents}`}
                        type="button"
                        onClick={() => {
                          setDepositInput(centsToInputStr(cents, depositCurrency));
                          setActiveDeposit(null);
                          setQrDataUrl(null);
                          setError(null);
                        }}
                        className={`font-mono-num min-h-[38px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
                          isSelected
                            ? 'border-[#FACC15] bg-[#FACC15]/15 text-[#FACC15]'
                            : 'border-zinc-800 bg-zinc-950 text-white hover:border-[#FACC15] hover:text-[#FACC15]'
                        }`}
                      >
                        {formatQuickDepositButtonLabel(cents, effectiveDepositMethod, depositCurrency)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300" htmlFor="deposit-amount">
                  {t('wallet.depositLabel', {
                    min: formatDepositMethodAmount(depositMinCents, effectiveDepositMethod, depositCurrency),
                    max: formatDepositMethodAmount(depositMaxCents, effectiveDepositMethod, depositCurrency),
                  })}
                </label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm font-bold text-[#FACC15]">
                    {depositSymbol}
                  </span>
                  <input
                    id="deposit-amount"
                    type="text"
                    inputMode="decimal"
                    value={depositInput}
                    onChange={(e) => {
                      setDepositInput(e.target.value);
                      setActiveDeposit(null);
                      setQrDataUrl(null);
                      setError(null);
                    }}
                    placeholder={centsToInputStr(depositMinCents, depositCurrency)}
                    aria-invalid={isDepositBelowMin || isDepositAboveMax}
                    className={`font-mono-num w-full rounded-lg border bg-zinc-950 py-2.5 pr-4 pl-14 text-base font-bold text-white focus:outline-none ${
                      isDepositBelowMin || isDepositAboveMax
                        ? 'border-red-500/70 focus:border-red-400'
                        : 'border-zinc-800 focus:border-[#FACC15]'
                    }`}
                  />
                </div>
                {isDepositBelowMin && (
                  <p className="mt-1.5 text-[11px] font-medium text-red-400">
                    {t('wallet.depositMinError', {
                      min: formatDepositMethodAmount(depositMinCents, effectiveDepositMethod, depositCurrency),
                    })}
                  </p>
                )}
              </div>

              <button
                type={effectiveDepositMethod === 'pix' ? 'button' : 'submit'}
                onClick={effectiveDepositMethod === 'pix' ? () => void handleGeneratePixClick() : undefined}
                disabled={loading || isDepositBelowMin || isDepositAboveMax}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-bold text-black hover:bg-[#EAB308] disabled:opacity-60"
              >
                {effectiveDepositMethod === 'pix' ? <QrCode className="h-4 w-4" /> : <CreditCard className="h-4 w-4" />}
                <span>
                  {loading
                    ? t('wallet.generatingPay')
                    : effectiveDepositMethod === 'pix'
                      ? t('wallet.generatePixBtn')
                      : t('wallet.generatePaypalBtn')}
                </span>
              </button>
            </form>

            {activeDeposit && (qrDataUrl || activeDeposit.pixCode || activeDeposit.checkoutUrl) && (
              <div className="mt-5 min-w-0 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 sm:p-4">
                <div className="flex min-w-0 flex-col items-center gap-4 sm:flex-row">
                  {qrDataUrl && (
                    <div className="shrink-0 overflow-hidden rounded-lg bg-white p-2.5">
                      <img
                        key={`${activeDeposit.id}-${qrGenerationNonce}`}
                        src={qrDataUrl}
                        alt={
                          activeDeposit.paymentMethod === 'paypal'
                            ? 'QR Code PayPal REIS DA DAMA'
                            : 'QR Code Pix REIS DA DAMA'
                        }
                        className="h-40 w-40 max-w-full"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  )}
                  <div className="w-full min-w-0 flex-1 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 break-all text-zinc-400">
                        {activeDeposit.paymentMethod === 'paypal'
                          ? `Checkout PayPal (${activeDeposit.displayCurrency || currency})`
                          : 'Checkout Pix'}{' '}
                        · {savedPaymentId || activeDeposit.id}
                      </span>
                      <span className="font-mono tabular-nums shrink-0 text-base font-bold text-[#FACC15]">
                        {activeDeposit.paymentMethod === 'paypal'
                          ? formatDepositMethodAmount(
                              activeDeposit.displayAmountCents ?? activeDeposit.amountCents,
                              'paypal',
                              activeDeposit.displayCurrency || currency,
                            )
                          : formatDepositMethodAmount(
                              activeDeposit.displayAmountCents ?? activeDeposit.amountCents,
                              'pix',
                              'BRL',
                            )}
                      </span>
                    </div>

                    {activeDeposit.status !== 'paid' && (
                      <div className="text-xs font-semibold text-[#FACC15]">
                        {t('wallet.waitingPayment')} · Liberação automática em tempo real
                      </div>
                    )}

                    <div className="max-h-24 overflow-y-auto rounded-lg border border-zinc-800 bg-black p-2.5 font-mono text-[11px] break-all text-zinc-300">
                      {activeDeposit.paymentMethod === 'paypal'
                        ? activeDeposit.checkoutUrl ||
                          `Pedido PayPal: ${activeDeposit.paypalOrderCode}`
                        : activeDeposit.pixCode}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-800 sm:w-auto"
                      >
                        {copied ? <Check className="h-3.5 w-3.5 shrink-0 text-[#FACC15]" /> : <Copy className="h-3.5 w-3.5 shrink-0" />}
                        <span className="whitespace-nowrap">
                          {copied
                            ? t('wallet.copiedBtn')
                            : activeDeposit.paymentMethod === 'paypal'
                              ? 'Copiar Link PayPal'
                              : t('wallet.copyPixBtn')}
                        </span>
                      </button>
                      {activeDeposit.paymentMethod === 'paypal' &&
                        isSafePayPalCheckoutUrl(activeDeposit.checkoutUrl) && (
                          <a
                            href={activeDeposit.checkoutUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#FACC15] px-3.5 py-2 text-xs font-bold text-black hover:bg-[#EAB308] sm:w-auto"
                          >
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                            <span className="whitespace-nowrap">Pagar no PayPal</span>
                          </a>
                        )}
                      {activeDeposit.status === 'paid' && (
                        <span className="flex min-h-[40px] items-center px-2 text-xs font-bold text-emerald-400">
                          {t('wallet.confirmedLabel')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: SAQUE (PIX OU PAYPAL) */}
        {tab === 'withdraw' && (
          <form onSubmit={handleWithdrawSubmit} className="mt-5 space-y-4">
            {user?.ban?.active && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2.5 text-xs font-semibold text-red-300">
                Conta suspensa por violação das regras. Saques bloqueados.
              </div>
            )}

            {hasActiveMatch && (
              <div className="rounded-lg border border-[#FACC15]/40 bg-[#FACC15]/10 px-3.5 py-2.5 text-xs font-semibold text-[#FACC15]">
                Você possui uma partida em andamento. Finalize a partida antes de solicitar um saque.
              </div>
            )}

            <div>
              <div className="text-xs font-semibold text-zinc-300">Escolha como receber seu saque</div>
              <div className={`mt-2 grid gap-2 ${isBrlCurrency ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {isBrlCurrency && (
                  <button
                    type="button"
                    onClick={() => {
                      setWithdrawMethod('pix');
                      setError(null);
                    }}
                    className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3 text-xs font-bold transition-colors ${
                      effectiveWithdrawMethod === 'pix'
                        ? 'border-[#FACC15] bg-[#FACC15] text-black'
                        : 'border-zinc-800 bg-zinc-950 text-white hover:border-zinc-700'
                    }`}
                  >
                    <QrCode className="h-4 w-4" />
                    <span>Pix</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setWithdrawMethod('paypal');
                    setError(null);
                  }}
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3 text-xs font-bold transition-colors ${
                    effectiveWithdrawMethod === 'paypal'
                      ? 'border-[#FACC15] bg-[#FACC15] text-black'
                      : 'border-zinc-800 bg-zinc-950 text-white hover:border-zinc-700'
                  }`}
                >
                  <CreditCard className="h-4 w-4" />
                  <span>PayPal</span>
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-[#FACC15]/35 bg-[#FACC15]/10 px-3.5 py-2.5 text-xs break-words text-zinc-200">
              {t('wallet.availableBalance')}:{' '}
              <span className="font-mono-num font-extrabold text-[#FACC15]">
                {user ? formatMoney(Math.max(0, user.balanceCents || 0)) : formatNative(0)}
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300" htmlFor="withdraw-amount">
                {t('wallet.withdrawAmountLabel', {
                  min: formatNative(withdrawMinCents),
                  max: formatNative(withdrawMaxCents),
                })}
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm font-bold text-[#FACC15]">
                  {currencySymbol}
                </span>
                <input
                  id="withdraw-amount"
                  type="text"
                  inputMode="decimal"
                  value={withdrawInput}
                  onChange={(e) => {
                    setWithdrawInput(e.target.value);
                    setError(null);
                  }}
                  placeholder={isBrazil ? '10,00' : '10.00'}
                  className={`font-mono-num w-full rounded-lg border bg-zinc-950 py-2.5 pr-4 pl-12 text-base font-bold text-white focus:outline-none ${
                    isWithdrawBelowMin || isWithdrawAboveMax
                      ? 'border-red-500/80 focus:border-red-400'
                      : 'border-zinc-800 focus:border-[#FACC15]'
                  }`}
                />
              </div>
              {isWithdrawBelowMin && (
                <p className="mt-1.5 text-xs font-semibold text-red-400" role="alert">
                  {t('wallet.withdrawMinError', { min: formatNative(withdrawMinCents) })}
                </p>
              )}
              {isWithdrawAboveMax && (
                <p className="mt-1.5 text-xs font-semibold text-red-400" role="alert">
                  {t('wallet.withdrawMaxError', { max: formatNative(withdrawMaxCents) })}
                </p>
              )}
            </div>

            {effectiveWithdrawMethod === 'pix' ? (
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-300" htmlFor="withdraw-pix-type">
                    Tipo de Chave Pix / Recebimento *
                  </label>
                  <select
                    id="withdraw-pix-type"
                    required
                    value={pixKeyType}
                    onChange={(e) => setPixKeyType(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm font-semibold text-white focus:border-[#FACC15] focus:outline-none"
                  >
                    <option value="CPF">CPF</option>
                    <option value="CNPJ">CNPJ</option>
                    <option value="E-mail">E-mail</option>
                    <option value="Telefone">Telefone (Celular)</option>
                    <option value="Chave Aleatória">Chave Aleatória</option>
                    <option value="Dados Bancários">Dados Bancários + Pix</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300" htmlFor="withdraw-pix-key">
                    Chave Pix Completa *
                  </label>
                  <input
                    id="withdraw-pix-key"
                    type="text"
                    required
                    minLength={5}
                    maxLength={140}
                    value={pixKey}
                    onChange={(e) => setPixKey(e.target.value)}
                    placeholder={
                      pixKeyType === 'CPF'
                        ? '000.000.000-00'
                        : pixKeyType === 'E-mail'
                          ? 'seuemail@exemplo.com'
                          : pixKeyType === 'Telefone'
                            ? '(11) 99999-9999'
                            : 'Digite sua chave Pix completa'
                    }
                    className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300" htmlFor="withdraw-pix-holder">
                    Nome do dono da chave Pix *
                  </label>
                  <input
                    id="withdraw-pix-holder"
                    type="text"
                    required
                    minLength={3}
                    maxLength={120}
                    value={pixHolderName}
                    onChange={(e) => setPixHolderName(e.target.value)}
                    placeholder="Nome completo do titular da conta Pix"
                    className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300" htmlFor="withdraw-bank-info">
                    Dados Bancários {pixKeyType === 'Dados Bancários' ? '(Obrigatório) *' : '(Banco / Agência / Conta — opcional)'}
                  </label>
                  <input
                    id="withdraw-bank-info"
                    type="text"
                    required={pixKeyType === 'Dados Bancários'}
                    maxLength={180}
                    value={bankInfo}
                    onChange={(e) => setBankInfo(e.target.value)}
                    placeholder="Ex: Nubank · Ag 0001 · Conta 123456-7"
                    className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-zinc-300" htmlFor="withdraw-paypal-email">
                  E-mail da conta PayPal
                </label>
                <input
                  id="withdraw-paypal-email"
                  type="email"
                  required
                  maxLength={140}
                  value={paypalEmail}
                  onChange={(e) => setPaypalEmail(e.target.value)}
                  placeholder="seuemail@paypal.com"
                  className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                />
              </div>
            )}

            <p className="text-[11px] text-zinc-400">
              Ao solicitar, o valor é descontado do seu saldo na hora e o pedido fica como{' '}
              <span className="font-bold text-[#FACC15]">PENDENTE</span> até a aprovação. Se for reprovado, o valor volta automaticamente para sua carteira.
            </p>

            <button
              type="submit"
              disabled={
                loading ||
                hasActiveMatch ||
                Boolean(user?.ban?.active) ||
                isWithdrawAmountInvalid
              }
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-bold text-black hover:bg-[#EAB308] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowUpCircle className="h-4 w-4" />
              <span>
                {loading
                  ? t('wallet.withdrawSubmitting')
                  : `${t('wallet.withdrawSubmitBtn')} (${withdrawMethod === 'pix' ? 'Pix' : 'PayPal'})`}
              </span>
            </button>
          </form>
        )}

        {/* TAB 3: HISTÓRICO */}
        {tab === 'history' && (
          <div className="mt-5">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', t('wallet.historyFilterAll')],
                  ['deposit', t('wallet.historyFilterDeposits')],
                  ['bet', t('wallet.historyFilterBets')],
                  ['withdraw', t('wallet.historyFilterWithdraws')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setHistoryFilter(key)}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors ${
                    historyFilter === key
                      ? 'bg-[#FACC15] text-black'
                      : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredTx.length === 0 ? (
              <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950 p-6 text-center text-xs text-zinc-400">
                {t('wallet.historyEmpty')}
              </div>
            ) : (
              <div className="mt-3 divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-zinc-950">
                {filteredTx.map((tx) => {
                  const st = statusLabel(tx.status, t);
                  const isNegative = tx.type === 'withdraw' || tx.type === 'bet';
                  const amountFormatted =
                    tx.displayCurrency === currency && tx.displayAmountCents
                      ? formatNative(tx.displayAmountCents)
                      : formatMoney(tx.amountCents);
                  return (
                    <div
                      key={tx.id}
                      className="flex min-w-0 flex-wrap items-start justify-between gap-2 px-3 py-3 text-xs sm:flex-nowrap sm:items-center sm:gap-3 sm:px-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-white">
                          <span className="break-words">{typeLabel(tx, t)}</span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide whitespace-nowrap uppercase ${st.badgeCls}`}
                          >
                            {st.text}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] leading-snug break-words text-zinc-400 [overflow-wrap:anywhere]">
                          {tx.type === 'withdraw' && tx.pixKey
                            ? `${tx.pixHolderName ? `${tx.pixHolderName} · ` : ''}Pix: ${tx.pixKey}`
                            : tx.description}
                        </div>
                        {tx.type === 'withdraw' && tx.status === 'rejected' && (
                          <div className="mt-0.5 text-[11px] font-medium break-words text-emerald-400">
                            {t('wallet.typeRefund')}
                          </div>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <div
                          className={`font-mono-num text-sm font-bold whitespace-nowrap ${
                            isNegative ? 'text-zinc-200' : 'text-[#FACC15]'
                          }`}
                        >
                          {isNegative ? '-' : '+'} {amountFormatted}
                        </div>
                        <div className="font-mono-num text-[10px] whitespace-nowrap text-zinc-500">
                          {new Date(tx.createdAt).toLocaleString(dateLocale, {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

