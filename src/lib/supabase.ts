import { createClient, type SupabaseClient, type User as SupabaseAuthUser } from '@supabase/supabase-js';
import type { CurrencyCode, User } from '../types';

function readViteEnv(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

function normalizeSupabaseBaseUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

const DEFAULT_SUPABASE_URL = 'https://iprwsdaoioolygztjdzb.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_E1ioZsxDWCfpuoZyNMBGow_72plnanH';

export const SUPABASE_URL = normalizeSupabaseBaseUrl(
  readViteEnv(import.meta.env.VITE_SUPABASE_URL) || DEFAULT_SUPABASE_URL,
);
export const SUPABASE_ANON_KEY =
  readViteEnv(import.meta.env.VITE_SUPABASE_ANON_KEY) || DEFAULT_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export function getSupabaseConfigError(): string | null {
  const missing: string[] = [];
  if (!SUPABASE_URL) missing.push('VITE_SUPABASE_URL');
  if (!SUPABASE_ANON_KEY) missing.push('VITE_SUPABASE_ANON_KEY');
  if (missing.length === 0) return null;
  return `Variável(is) de ambiente ausente(s) no front-end: ${missing.join(' e ')}. Configure nas Secrets/Env e recarregue.`;
}

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

function getCurrentUiLangSafe(): 'pt' | 'es' | 'en' {
  if (typeof window === 'undefined') return 'pt';
  try {
    const saved = window.localStorage.getItem('reis_da_dama_lang');
    if (saved === 'pt') return 'pt';
    if (saved === 'es') return 'es';
    if (saved) return 'en';
  } catch {
    // ignore
  }
  return 'pt';
}

export function formatSupabaseAuthError(err: unknown, langOverride?: string): string {
  const uiLang: 'pt' | 'es' | 'en' =
    langOverride === 'pt'
      ? 'pt'
      : langOverride === 'es'
        ? 'es'
        : langOverride
          ? 'en'
          : getCurrentUiLangSafe();

  if (!err) {
    if (uiLang === 'es') return 'Error desconocido de autenticación.';
    if (uiLang === 'en') return 'Unknown authentication error.';
    return 'Erro desconhecido na autenticação.';
  }
  const rawMsg =
    typeof err === 'string'
      ? err.trim()
      : typeof err === 'object'
        ? (typeof (err as { message?: unknown }).message === 'string' &&
            (err as { message: string }).message.trim()) ||
          (typeof (err as { error_description?: unknown }).error_description === 'string' &&
            (err as { error_description: string }).error_description.trim()) ||
          ''
        : String(err);

  const lower = rawMsg.toLowerCase();
  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    if (uiLang === 'es') return 'Correo o contraseña incorrectos. Verifica tus datos o crea una cuenta.';
    if (uiLang === 'en') return 'Incorrect email or password. Check your details or click Sign Up if you do not have an account.';
    return 'E-mail ou senha incorretos. Verifique seus dados ou clique em Criar Conta caso ainda não tenha cadastro.';
  }
  if (lower.includes('email not confirmed')) {
    if (uiLang === 'es') return 'Tu correo aún no ha sido confirmado. Revisa tu bandeja de entrada o spam.';
    if (uiLang === 'en') return 'Your email has not been confirmed yet. Check your inbox (or spam) to confirm your registration.';
    return 'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada (ou spam) para confirmar o cadastro.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    if (uiLang === 'es') return 'Este correo ya está registrado. Inicia sesión o usa "Olvidé mi contraseña".';
    if (uiLang === 'en') return 'This email is already registered. Sign in or click "Forgot my password".';
    return 'Este e-mail já está cadastrado. Faça login ou clique em "Esqueci minha senha".';
  }
  if (lower.includes('password should be at least') || lower.includes('weak_password')) {
    if (uiLang === 'es') return 'La contraseña debe tener al menos 6 caracteres.';
    if (uiLang === 'en') return 'Password must be at least 6 characters.';
    return 'A senha deve ter pelo menos 6 caracteres.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    if (uiLang === 'es') return 'Demasiados intentos seguidos. Espera un momento e inténtalo de nuevo.';
    if (uiLang === 'en') return 'Too many attempts in a row. Wait a moment and try again.';
    return 'Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.';
  }
  if (lower.includes('unable to validate email') || lower.includes('invalid format')) {
    if (uiLang === 'es') return 'Ingresa un correo electrónico válido.';
    if (uiLang === 'en') return 'Please enter a valid email address.';
    return 'Informe um endereço de e-mail válido.';
  }

  if (rawMsg) return rawMsg;
  if (typeof err === 'object') {
    const rec = err as { name?: unknown; code?: unknown };
    if (typeof rec.name === 'string' && rec.name.trim()) {
      return rec.name.trim();
    }
    if (typeof rec.code === 'string' && rec.code.trim()) {
      return uiLang === 'en'
        ? `Authentication error (${rec.code.trim()}).`
        : uiLang === 'es'
          ? `Error de autenticación (${rec.code.trim()}).`
          : `Erro de autenticação (${rec.code.trim()}).`;
    }
  }
  if (uiLang === 'es') return 'No se pudo completar la autenticación. Inténtalo de nuevo.';
  if (uiLang === 'en') return 'Could not complete authentication. Please try again.';
  return 'Não foi possível concluir a autenticação. Tente novamente.';
}

function readNum(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function readStr(row: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

/**
 * Detects the player's 2-letter browser language code (e.g. "pt-BR" -> "pt", "en-US" -> "en", "es-MX" -> "es", "fr-FR" -> "fr").
 */
export function detectBrowserLanguageCode(fallback = 'pt'): string {
  const safeFallback = (fallback || 'pt').trim().toLowerCase().slice(0, 2) || 'pt';
  if (typeof navigator === 'undefined') return safeFallback;
  try {
    const raw =
      (Array.isArray(navigator.languages) && navigator.languages.find((l) => typeof l === 'string' && l.trim())) ||
      navigator.language ||
      '';
    const base = raw.trim().toLowerCase().split(/[-_]/)[0] || '';
    if (/^[a-z]{2}$/.test(base)) {
      return base;
    }
  } catch {
    // ignore browser restriction
  }
  return safeFallback;
}

function normalizeLanguageCode(raw?: string | null): string {
  const cleaned = (raw || '').trim().toLowerCase().split(/[-_]/)[0] || '';
  return /^[a-z]{2}$/.test(cleaned) ? cleaned : detectBrowserLanguageCode('pt');
}

/**
 * Persists the logged-in user's preferred language (`profiles.language`), country and currency
 * to Supabase Auth user_metadata and (best-effort) to `public.profiles`.
 */
export async function saveUserLocalePreferencesToSupabase(params: {
  lang: string;
  countryCode: string;
  currency: CurrencyCode;
}): Promise<void> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const userId = session?.user?.id;
    if (!userId) return;

    const normalizedLang = normalizeLanguageCode(params.lang);

    await supabase.auth.updateUser({
      data: {
        language: normalizedLang,
        preferred_language: normalizedLang,
        country_code: params.countryCode,
        currency: params.currency,
      },
    });

    // Best-effort profile table update: always prioritize saving `profiles.language`
    const { error: fullErr } = await supabase
      .from('profiles')
      .update({
        language: normalizedLang,
        preferred_language: normalizedLang,
        country_code: params.countryCode,
        currency: params.currency,
      })
      .eq('id', userId);

    if (fullErr) {
      const { error: langCountryErr } = await supabase
        .from('profiles')
        .update({
          language: normalizedLang,
          country_code: params.countryCode,
        })
        .eq('id', userId);

      if (langCountryErr) {
        const { error: langOnlyErr } = await supabase
          .from('profiles')
          .update({ language: normalizedLang })
          .eq('id', userId);

        if (langOnlyErr) {
          await supabase
            .from('profiles')
            .update({ country_code: params.countryCode })
            .eq('id', userId);
        }
      }
    }
  } catch {
    // Non-blocking: localStorage already retains the user's locale preference
  }
}

/**
 * Fetches (and on registration, safely ensures) the authenticated user's profile
 * directly via `@supabase/supabase-js` without touching any `/api` or `localhost` route.
 */
export async function fetchOrSyncSupabaseUserProfile(
  authUser: SupabaseAuthUser,
  options?: {
    isRegister?: boolean;
    fallbackName?: string;
    fallbackCountryCode?: string;
    fallbackLanguage?: string;
    fallbackCurrency?: CurrencyCode;
  },
): Promise<User> {
  const email = (authUser.email || '').trim().toLowerCase();
  const meta = (authUser.user_metadata || {}) as Record<string, unknown>;
  const fallbackName =
    options?.fallbackName?.trim() ||
    readStr(meta, ['nome', 'name', 'full_name']) ||
    (email ? email.split('@')[0] : 'Jogador');

  let localSavedLang: string | null = null;
  let localSavedCountry: string | null = null;
  let localSavedCurrency: CurrencyCode | null = null;
  if (typeof window !== 'undefined') {
    try {
      const l = window.localStorage.getItem('reis_da_dama_lang');
      const c = window.localStorage.getItem('reis_da_dama_country');
      const curr = window.localStorage.getItem('reis_da_dama_currency');
      if (l && /^[a-z]{2}$/i.test(l.trim())) localSavedLang = l.trim().toLowerCase();
      if (c && /^[a-z]{2}$/i.test(c.trim())) localSavedCountry = c.trim().toUpperCase();
      if (curr && curr.trim().length === 3) localSavedCurrency = curr.trim().toUpperCase() as CurrencyCode;
    } catch {
      // ignore storage restriction
    }
  }

  const detectedLang = normalizeLanguageCode(
    options?.fallbackLanguage ||
      readStr(meta, ['language', 'preferred_language', 'lang']) ||
      localSavedLang ||
      detectBrowserLanguageCode('en'),
  );
  const fallbackCountry =
    options?.fallbackCountryCode || localSavedCountry || (detectedLang === 'pt' ? 'BR' : 'US');
  const fallbackCurrency: CurrencyCode =
    options?.fallbackCurrency || localSavedCurrency || (fallbackCountry === 'BR' ? 'BRL' : 'USD');

  let profileRow: Record<string, unknown> | null = null;
  let hadSavedLocaleInSupabase = false;

  try {
    const { data: byId } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (byId && typeof byId === 'object') {
      profileRow = byId as Record<string, unknown>;
      const existingProfileLang = readStr(profileRow, ['language', 'preferred_language', 'idioma', 'lang']);
      const existingProfileCountry = readStr(profileRow, ['country_code', 'pais']);
      const existingProfileCurrency = readStr(profileRow, ['currency', 'moeda']);
      const existingMetaLang = readStr(meta, ['language', 'preferred_language', 'lang']);
      const existingMetaCountry = readStr(meta, ['country_code']);
      const existingMetaCurrency = readStr(meta, ['currency']);

      hadSavedLocaleInSupabase = Boolean(
        existingProfileLang ||
          existingProfileCountry ||
          existingProfileCurrency ||
          existingMetaLang ||
          existingMetaCountry ||
          existingMetaCurrency,
      );

      // On registration (or if profiles has no saved language yet), persist the active/auto-detected locale
      if (options?.isRegister || !existingProfileLang) {
        const nextLang = existingProfileLang || detectedLang;
        const nextCountry = existingProfileCountry || fallbackCountry;
        const nextCurrency = (existingProfileCurrency as CurrencyCode | null) || fallbackCurrency;
        const { error: syncErr } = await supabase
          .from('profiles')
          .update({
            language: nextLang,
            country_code: nextCountry,
            currency: nextCurrency,
          })
          .eq('id', authUser.id);

        if (syncErr) {
          await supabase
            .from('profiles')
            .update({ language: nextLang })
            .eq('id', authUser.id);
        }
      }
    } else if (options?.isRegister) {
      // Create minimal profile row via upsert(onConflict: 'id'); never set balance or role from client.
      const { data: upserted, error: upsertErr } = await supabase
        .from('profiles')
        .upsert(
          {
            id: authUser.id,
            email,
            nome: fallbackName,
            language: detectedLang,
            country_code: fallbackCountry,
            currency: fallbackCurrency,
          },
          { onConflict: 'id', ignoreDuplicates: true },
        )
        .select('*')
        .maybeSingle();

      if (upserted && typeof upserted === 'object') {
        profileRow = upserted as Record<string, unknown>;
      } else if (upsertErr) {
        const { data: langUpsert, error: langUpsertErr } = await supabase
          .from('profiles')
          .upsert(
            {
              id: authUser.id,
              email,
              nome: fallbackName,
              language: detectedLang,
            },
            { onConflict: 'id', ignoreDuplicates: true },
          )
          .select('*')
          .maybeSingle();

        if (langUpsert && typeof langUpsert === 'object') {
          profileRow = langUpsert as Record<string, unknown>;
        } else if (langUpsertErr) {
          const { data: minimalUpsert } = await supabase
            .from('profiles')
            .upsert(
              {
                id: authUser.id,
                email,
                nome: fallbackName,
              },
              { onConflict: 'id', ignoreDuplicates: true },
            )
            .select('*')
            .maybeSingle();
          if (minimalUpsert && typeof minimalUpsert === 'object') {
            profileRow = minimalUpsert as Record<string, unknown>;
          }
        }
      }
    } else {
      hadSavedLocaleInSupabase = Boolean(
        readStr(meta, ['language', 'preferred_language', 'lang']) ||
          readStr(meta, ['country_code']) ||
          readStr(meta, ['currency']),
      );
    }
  } catch {
    // If profiles table has strict RLS or is still syncing via DB trigger, still allow Auth login.
  }

  const row = profileRow || {};
  const rawFichas = readNum(row.saldo_fichas ?? row.balance ?? row.saldo ?? 0);
  const safeFichas = rawFichas >= 0 ? rawFichas : 0;
  const rawDolar = readNum(row.saldo_dolar ?? 0);
  const safeDolar = rawDolar >= 0 ? rawDolar : 0;

  const countryCode =
    readStr(row, ['country_code', 'pais']) ||
    readStr(meta, ['country_code']) ||
    fallbackCountry;
  const currency: CurrencyCode =
    (readStr(row, ['currency', 'moeda']) as CurrencyCode | null) ||
    (readStr(meta, ['currency']) as CurrencyCode | null) ||
    fallbackCurrency;

  const preferredLanguage =
    readStr(row, ['language', 'preferred_language', 'idioma', 'lang']) ||
    readStr(meta, ['language', 'preferred_language', 'lang']) ||
    detectedLang;

  const rawRole = readStr(row, ['role', 'cargo']) || readStr(meta, ['role']);
  const role: 'admin' | 'player' = rawRole === 'admin' ? 'admin' : 'player';

  const avatarUrl =
    readStr(row, ['avatar_url', 'foto_url', 'photo_url', 'foto']) ||
    readStr(meta, ['avatar_url', 'picture']) ||
    null;

  const rulesAcceptedAt =
    readStr(row, ['rules_accepted_at']) || readStr(meta, ['rules_accepted_at']) || null;

  const referralCode =
    readStr(row, ['referral_code', 'codigo_convite']) ||
    authUser.id.replace(/-/g, '').slice(0, 8).toUpperCase();

  return {
    id: authUser.id,
    name: readStr(row, ['nome', 'name', 'full_name']) || fallbackName,
    email,
    role,
    avatarUrl,
    countryCode,
    currency,
    preferredLanguage: preferredLanguage as User['preferredLanguage'],
    hasSavedProfileLocale: hadSavedLocaleInSupabase,
    balanceCents: Math.round(safeFichas * 100),
    withdrawBalanceCents: Math.round(safeDolar * 100),
    saldoFichas: safeFichas,
    saldoDolar: Number(safeDolar.toFixed(2)),
    referralCode,
    wins: Math.max(0, Math.trunc(readNum(row.wins ?? row.vitorias ?? 0))),
    draws: Math.max(0, Math.trunc(readNum(row.draws ?? row.empates ?? 0))),
    losses: Math.max(0, Math.trunc(readNum(row.losses ?? row.derrotas ?? 0))),
    points: Math.max(0, Math.trunc(readNum(row.pontos ?? row.points ?? 0))),
    rulesAcceptedAt,
    createdAt:
      readStr(row, ['created_at']) || authUser.created_at || new Date().toISOString(),
  };
}

function readProfileBalanceCentsFromRow(row: Record<string, unknown> | null | undefined): number {
  if (!row || typeof row !== 'object') return 0;
  for (const candidate of [row.saldo_fichas, row.balance, row.saldo, row.saldo_brl]) {
    if (candidate === null || candidate === undefined || candidate === '') continue;
    const n = readNum(candidate);
    if (Number.isFinite(n) && n >= 0) {
      return Math.round(n * 100);
    }
  }
  return 0;
}

/**
 * Reloads the currently authenticated user's profile and balance directly from Supabase
 * using `supabase.auth.getUser()` and `profiles.eq('id', user.id)`.
 */
export async function reloadAuthenticatedUserProfileFromSupabase(): Promise<{
  ok: boolean;
  user: User | null;
  authUserId: string | null;
  balanceCents: number | null;
  error?: string;
}> {
  try {
    const {
      data: { user: authUser },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !authUser?.id) {
      return {
        ok: false,
        user: null,
        authUserId: null,
        balanceCents: null,
        error: authErr?.message || 'Usuário autenticado não encontrado.',
      };
    }

    const freshUser = await fetchOrSyncSupabaseUserProfile(authUser, { isRegister: false });
    return {
      ok: true,
      user: freshUser,
      authUserId: authUser.id,
      balanceCents: freshUser.balanceCents,
    };
  } catch (err) {
    return {
      ok: false,
      user: null,
      authUserId: null,
      balanceCents: null,
      error: err instanceof Error ? err.message : 'Erro ao recarregar saldo do Supabase.',
    };
  }
}

/**
 * Deposit confirmation guard & persistence bound strictly to the authenticated user:
 * 1) Resolves the current logged-in user via `supabase.auth.getUser()`
 * 2) Reads `public.profiles` strictly by `.eq('id', authUser.id)`
 * 3) If the confirmed deposit has not yet been written to that exact `authUser.id` row,
 *    updates the balance strictly on `.eq('id', authUser.id)` (never an unlinked row)
 * 4) Reloads the authoritative user & balance directly from Supabase instead of summing local state
 */
export async function confirmDepositInSupabaseForCurrentUser(params: {
  depositAmountCents: number;
  baselineBalanceCents?: number | null;
  paymentId?: string;
}): Promise<{
  ok: boolean;
  user: User | null;
  balanceCents: number | null;
  persistedNow: boolean;
  error?: string;
}> {
  try {
    // 1) Always fetch the current authenticated user from Supabase Auth
    const {
      data: { user: authUser },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !authUser?.id) {
      return {
        ok: false,
        user: null,
        balanceCents: null,
        persistedNow: false,
        error: authErr?.message || 'Sessão inválida ao confirmar depósito.',
      };
    }

    const userId = authUser.id;
    const userEmail = (authUser.email || '').trim().toLowerCase();
    const safeDepositCents = Math.max(0, Math.round(params.depositAmountCents || 0));

    // 2) Read the exact profile row linked to this authenticated user.id
    const { data: existingProfile, error: selectErr } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    let persistedNow = false;

    if (!selectErr && safeDepositCents > 0) {
      const profileRec =
        existingProfile && typeof existingProfile === 'object'
          ? (existingProfile as Record<string, unknown>)
          : null;
      const currentDbCents = readProfileBalanceCentsFromRow(profileRec);
      const baselineCents =
        typeof params.baselineBalanceCents === 'number' && Number.isFinite(params.baselineBalanceCents)
          ? Math.max(0, Math.round(params.baselineBalanceCents))
          : null;

      // Avoid double-crediting if webhook/server already incremented this exact authUser.id row
      const alreadyReflectedInDb =
        baselineCents !== null && currentDbCents >= baselineCents + safeDepositCents;

      if (!alreadyReflectedInDb) {
        const nextBalanceReais = Number(((currentDbCents + safeDepositCents) / 100).toFixed(2));
        const hasBalanceCol = profileRec ? 'balance' in profileRec : false;
        const hasSaldoFichasCol = profileRec ? 'saldo_fichas' in profileRec : true;

        const updatePayload: Record<string, unknown> = {};
        if (hasSaldoFichasCol) updatePayload.saldo_fichas = nextBalanceReais;
        if (hasBalanceCol) updatePayload.balance = nextBalanceReais;
        if (Object.keys(updatePayload).length === 0) {
          updatePayload.saldo_fichas = nextBalanceReais;
        }

        if (profileRec) {
          // Update ONLY the exact row for this authenticated user.id
          const { error: updErr } = await supabase
            .from('profiles')
            .update(updatePayload)
            .eq('id', userId);

          if (!updErr) {
            persistedNow = true;
          } else if (hasBalanceCol && hasSaldoFichasCol) {
            // Retry with saldo_fichas only if dual-column update failed
            const { error: retryFichasErr } = await supabase
              .from('profiles')
              .update({ saldo_fichas: nextBalanceReais })
              .eq('id', userId);
            if (!retryFichasErr) {
              persistedNow = true;
            } else {
              const { error: retryBalanceErr } = await supabase
                .from('profiles')
                .update({ balance: nextBalanceReais })
                .eq('id', userId);
              if (!retryBalanceErr) persistedNow = true;
            }
          } else if (!hasBalanceCol) {
            const { error: retryBalanceErr } = await supabase
              .from('profiles')
              .update({ balance: nextBalanceReais })
              .eq('id', userId);
            if (!retryBalanceErr) persistedNow = true;
          }
        } else {
          // Ensure row exists strictly linked to authUser.id (never an unlinked row)
          const fallbackName =
            readStr((authUser.user_metadata || {}) as Record<string, unknown>, ['nome', 'name']) ||
            (userEmail ? userEmail.split('@')[0] : 'Jogador');
          const { error: upsertErr } = await supabase
            .from('profiles')
            .upsert(
              {
                id: userId,
                email: userEmail,
                nome: fallbackName,
                saldo_fichas: nextBalanceReais,
              },
              { onConflict: 'id' },
            );
          if (!upsertErr) persistedNow = true;
        }
      }
    }

    // 3) Always reload the authoritative user & balance directly from Supabase DB
    const freshUser = await fetchOrSyncSupabaseUserProfile(authUser, { isRegister: false });
    return {
      ok: true,
      user: freshUser,
      balanceCents: freshUser.balanceCents,
      persistedNow,
    };
  } catch (err) {
    return {
      ok: false,
      user: null,
      balanceCents: null,
      persistedNow: false,
      error: err instanceof Error ? err.message : 'Erro ao confirmar saldo no Supabase.',
    };
  }
}

export async function resolveCriarPixUrl(): Promise<string> {
  return `${SUPABASE_URL}/functions/v1/criar-pix`;
}

export async function ensureSupabaseClient(): Promise<SupabaseClient> {
  return supabase;
}

export function useSupabaseClient(): SupabaseClient {
  return supabase;
}

/**
 * Extracts a balance in cents from the return value of Supabase RPCs such as
 * `apostar_partida` or `premiar_vencedor` (supports scalar numeric, string,
 * object with saldo_fichas/novo_saldo/saldo/etc., or single-row array).
 */
export function parseRpcBalanceCents(data: unknown): number | null {
  if (data === null || data === undefined) return null;
  if (typeof data === 'number' && Number.isFinite(data) && data >= 0) {
    return Math.round(data * 100);
  }
  if (typeof data === 'string' && data.trim() !== '') {
    const parsed = Number(data.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.round(parsed * 100);
    }
    return null;
  }
  if (Array.isArray(data)) {
    if (data.length === 0) return null;
    return parseRpcBalanceCents(data[0]);
  }
  if (typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    const candidateKeys = [
      'novo_saldo',
      'saldo_fichas',
      'saldo',
      'saldo_atual',
      'new_balance',
      'balance',
      'apostar_partida',
      'premiar_vencedor',
    ];
    for (const key of candidateKeys) {
      if (key in rec && rec[key] !== null && rec[key] !== undefined) {
        const cents = parseRpcBalanceCents(rec[key]);
        if (cents !== null) return cents;
      }
    }
    const keys = Object.keys(rec);
    if (keys.length === 1) {
      return parseRpcBalanceCents(rec[keys[0]]);
    }
  }
  return null;
}

/**
 * Detects application-level error responses returned inside an RPC JSON payload
 * (e.g. `{ ok: false, error: 'Saldo insuficiente' }`).
 */
export function extractRpcPayloadError(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const rec = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!rec || typeof rec !== 'object') return null;

  const explicitlyFailed =
    rec.ok === false || rec.success === false || rec.sucesso === false;
  const rawErr =
    (typeof rec.error === 'string' && rec.error.trim()) ||
    (typeof rec.erro === 'string' && rec.erro.trim()) ||
    (typeof rec.message === 'string' && explicitlyFailed && rec.message.trim()) ||
    (typeof rec.mensagem === 'string' && explicitlyFailed && rec.mensagem.trim()) ||
    '';

  if (rawErr) return rawErr;
  if (explicitlyFailed) return 'Operação recusada pelo servidor de saldo.';
  return null;
}

/**
 * Calculates the 10% house commission from a match's total pot in cents
 * and returns the value in BRL rounded to 2 decimal places.
 */
export function computeHouseCommissionBrl(stakeCents: number): number {
  if (!Number.isFinite(stakeCents) || stakeCents <= 0) return 0;
  const poteTotalCents = stakeCents * 2;
  const taxaCents = Math.round(poteTotalCents * 0.1);
  return Number((taxaCents / 100).toFixed(2));
}

/**
 * Calls the Supabase RPC `registrar_comissao_adm` with `{ valor_comissao: taxa }`
 * to automatically credit the 10% house fee into the `carteira_adm` table.
 */
export async function registrarComissaoAdm(
  taxa: number,
): Promise<{ ok: boolean; data: unknown; error?: string }> {
  const valorComissao = Number(Number(taxa).toFixed(2));
  if (!Number.isFinite(valorComissao) || valorComissao <= 0) {
    return { ok: false, data: null, error: 'Valor de comissão inválido.' };
  }
  try {
    const { data, error } = await supabase.rpc('registrar_comissao_adm', {
      valor_comissao: valorComissao,
    });
    if (error) {
      console.error('[Supabase] Erro ao chamar registrar_comissao_adm:', error);
      return { ok: false, data: null, error: error.message };
    }
    const payloadErr = extractRpcPayloadError(data);
    if (payloadErr) {
      console.error('[Supabase] Resposta de erro em registrar_comissao_adm:', payloadErr);
      return { ok: false, data, error: payloadErr };
    }
    return { ok: true, data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro desconhecido ao registrar comissão ADM.';
    console.error('[Supabase] Exceção ao chamar registrar_comissao_adm:', err);
    return { ok: false, data: null, error: msg };
  }
}

export interface ClientCarteiraAdmSnapshot {
  ok: boolean;
  saldoCents: number | null;
  destinoEmail?: string;
  updatedAt?: string;
}

function parseNumericField(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Reads the current ADM wallet balance directly from the Supabase `carteira_adm` table.
 */
export async function fetchCarteiraAdmFromSupabase(): Promise<ClientCarteiraAdmSnapshot> {
  try {
    let rows: Array<Record<string, unknown>> | null = null;
    const ordered = await supabase
      .from('carteira_adm')
      .select('*')
      .order('id', { ascending: true })
      .limit(10);

    if (!ordered.error && Array.isArray(ordered.data)) {
      rows = ordered.data as Array<Record<string, unknown>>;
    } else {
      const fallback = await supabase.from('carteira_adm').select('*').limit(10);
      if (fallback.error || !Array.isArray(fallback.data)) {
        return { ok: false, saldoCents: null };
      }
      rows = fallback.data as Array<Record<string, unknown>>;
    }

    if (!rows || rows.length === 0) {
      return { ok: true, saldoCents: 0 };
    }

    const row = rows[0];
    const balanceKeys = [
      'saldo',
      'saldo_brl',
      'saldo_atual',
      'saldo_total',
      'saldo_comissoes',
      'saldo_taxas',
      'valor',
      'valor_total',
      'total',
    ];
    let parsedReais: number | null = null;
    for (const key of balanceKeys) {
      if (key in row && row[key] !== null && row[key] !== undefined) {
        const val = parseNumericField(row[key]);
        if (val !== null) {
          parsedReais = val;
          break;
        }
      }
    }

    const destinoEmail =
      typeof row.conta_destino === 'string' && row.conta_destino.trim()
        ? row.conta_destino.trim()
        : typeof row.email_destino === 'string' && row.email_destino.trim()
          ? row.email_destino.trim()
          : typeof row.paypal_email === 'string' && row.paypal_email.trim()
            ? row.paypal_email.trim()
            : undefined;

    const updatedAt =
      typeof row.updated_at === 'string'
        ? row.updated_at
        : typeof row.atualizado_em === 'string'
          ? row.atualizado_em
          : undefined;

    return {
      ok: true,
      saldoCents: parsedReais !== null ? Math.max(0, Math.round(parsedReais * 100)) : 0,
      destinoEmail,
      updatedAt,
    };
  } catch (err) {
    console.error('[Supabase] Erro ao ler tabela carteira_adm:', err);
    return { ok: false, saldoCents: null };
  }
}


