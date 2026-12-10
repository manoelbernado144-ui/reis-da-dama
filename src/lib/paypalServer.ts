import crypto from 'node:crypto';
import type { IncomingHttpHeaders } from 'http';

export interface PayPalConfigStatus {
  configured: boolean;
  mode: 'live';
  apiBase: string;
  checkoutBase: string;
  hasClientId: boolean;
  hasClientSecret: boolean;
  hasWebhookId: boolean;
  defaultDestinationEmail: string;
}

export interface PayPalOrderResult {
  ok: boolean;
  orderId?: string;
  approveUrl?: string;
  status?: string;
  error?: string;
}

export interface PayPalPayoutResult {
  ok: boolean;
  payoutBatchId?: string;
  batchStatus?: string;
  error?: string;
}

export interface PayPalConnectionTestResult {
  ok: boolean;
  mode: 'live';
  apiBase: string;
  checkoutBase: string;
  hasClientId: boolean;
  hasClientSecret: boolean;
  hasWebhookId: boolean;
  message: string;
  error?: string;
}

// PayPal Produção (Live) — URLs oficiais (REST API e Checkout Web)
const PAYPAL_LIVE_API_BASE = 'https://api-m.paypal.com';
const PAYPAL_LIVE_CHECKOUT_BASE = 'https://www.paypal.com';

let cachedAccessToken: { token: string; expiresAtMs: number; credHash: string } | null = null;

/**
 * Lê uma variável de ambiente removendo espaços extras, quebras de linha
 * e aspas acidentais ao redor do valor (causa comum de "Client Authentication failed").
 */
function readCleanEnv(name: string): string {
  const raw = process.env[name];
  if (typeof raw !== 'string') return '';
  let cleaned = raw.replace(/[\r\n]/g, '').trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function getPayPalCredentials() {
  return {
    clientId: readCleanEnv('PAYPAL_CLIENT_ID'),
    clientSecret: readCleanEnv('PAYPAL_CLIENT_SECRET'),
    webhookId: readCleanEnv('PAYPAL_WEBHOOK_ID'),
    destinationEmail: readCleanEnv('PAYPAL_DESTINO_EMAIL'),
  };
}

export function getPayPalConfigStatus(): PayPalConfigStatus {
  const creds = getPayPalCredentials();
  return {
    configured: Boolean(creds.clientId && creds.clientSecret),
    mode: 'live',
    apiBase: PAYPAL_LIVE_API_BASE,
    checkoutBase: PAYPAL_LIVE_CHECKOUT_BASE,
    hasClientId: Boolean(creds.clientId),
    hasClientSecret: Boolean(creds.clientSecret),
    hasWebhookId: Boolean(creds.webhookId),
    defaultDestinationEmail: creds.destinationEmail,
  };
}

export function isAllowedPayPalCheckoutUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'www.paypal.com' || host === 'paypal.com';
  } catch {
    return false;
  }
}

async function getPayPalAccessToken(
  forceRefresh = false,
): Promise<{ ok: boolean; token?: string; error?: string }> {
  const { clientId, clientSecret } = getPayPalCredentials();
  if (!clientId || !clientSecret) {
    return {
      ok: false,
      error:
        'Credenciais PAYPAL_CLIENT_ID e PAYPAL_CLIENT_SECRET não configuradas nas variáveis de ambiente do servidor.',
    };
  }

  const credHash = crypto
    .createHash('sha256')
    .update(`${clientId}:${clientSecret}`)
    .digest('hex');

  if (
    !forceRefresh &&
    cachedAccessToken &&
    cachedAccessToken.credHash === credHash &&
    Date.now() < cachedAccessToken.expiresAtMs - 60_000
  ) {
    return { ok: true, token: cachedAccessToken.token };
  }

  try {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const res = await fetch(`${PAYPAL_LIVE_API_BASE}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        Accept: 'application/json',
        'Accept-Language': 'pt_BR',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(12_000),
    });
    const json = (await res.json().catch(() => null)) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
      message?: string;
    } | null;

    if (!res.ok || !json?.access_token) {
      const detail =
        json?.error_description ||
        json?.message ||
        json?.error ||
        `HTTP ${res.status}`;
      return {
        ok: false,
        error: `PayPal Produção (Live) recusou a autenticação: ${detail}. Verifique se PAYPAL_CLIENT_ID e PAYPAL_CLIENT_SECRET são do app Live no PayPal Developer.`,
      };
    }

    const ttlSec =
      typeof json.expires_in === 'number' && json.expires_in > 120 ? json.expires_in : 3000;
    cachedAccessToken = {
      token: json.access_token,
      expiresAtMs: Date.now() + ttlSec * 1000,
      credHash,
    };
    return { ok: true, token: json.access_token };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro de conexão ao autenticar no PayPal Live.',
    };
  }
}

export async function testPayPalLiveConnection(): Promise<PayPalConnectionTestResult> {
  const status = getPayPalConfigStatus();
  if (!status.hasClientId || !status.hasClientSecret) {
    const missing: string[] = [];
    if (!status.hasClientId) missing.push('PAYPAL_CLIENT_ID');
    if (!status.hasClientSecret) missing.push('PAYPAL_CLIENT_SECRET');
    return {
      ok: false,
      mode: 'live',
      apiBase: status.apiBase,
      checkoutBase: status.checkoutBase,
      hasClientId: status.hasClientId,
      hasClientSecret: status.hasClientSecret,
      hasWebhookId: status.hasWebhookId,
      message: `Variáveis ausentes no servidor: ${missing.join(', ')}.`,
      error: `Configure ${missing.join(' e ')} nos Secrets do servidor.`,
    };
  }

  const auth = await getPayPalAccessToken(true);
  if (!auth.ok) {
    return {
      ok: false,
      mode: 'live',
      apiBase: status.apiBase,
      checkoutBase: status.checkoutBase,
      hasClientId: status.hasClientId,
      hasClientSecret: status.hasClientSecret,
      hasWebhookId: status.hasWebhookId,
      message: 'Falha na autenticação com o PayPal Produção (Live).',
      error: auth.error,
    };
  }

  return {
    ok: true,
    mode: 'live',
    apiBase: status.apiBase,
    checkoutBase: status.checkoutBase,
    hasClientId: status.hasClientId,
    hasClientSecret: status.hasClientSecret,
    hasWebhookId: status.hasWebhookId,
    message: status.hasWebhookId
      ? 'Autenticado com sucesso no PayPal Produção (Live) · PAYPAL_WEBHOOK_ID configurado.'
      : 'Autenticado com sucesso no PayPal Produção (Live) · PAYPAL_WEBHOOK_ID ainda não definido.',
  };
}

const ALLOWED_PAYPAL_CURRENCIES = new Set([
  'BRL', 'USD', 'EUR', 'GBP', 'ARS', 'MXN', 'CAD', 'AUD', 'CLP', 'COP', 'PEN', 'CHF', 'JPY',
]);
const ZERO_DECIMAL_PAYPAL_CURRENCIES = new Set(['JPY', 'CLP']);

export async function createPayPalCheckoutOrder(input: {
  amountCents: number;
  currency?: string;
  referenceId: string;
  description: string;
  returnUrl?: string;
  cancelUrl?: string;
}): Promise<PayPalOrderResult> {
  const rawCurrency = String(input.currency || 'USD').trim().toUpperCase();
  const resolvedCurrency = ALLOWED_PAYPAL_CURRENCIES.has(rawCurrency) ? rawCurrency : 'USD';
  const isZeroDecimal = ZERO_DECIMAL_PAYPAL_CURRENCIES.has(resolvedCurrency);

  if (!Number.isFinite(input.amountCents) || Math.round(input.amountCents) <= 0) {
    return { ok: false, error: `Valor inválido para pagamento em ${resolvedCurrency}.` };
  }
  if (resolvedCurrency === 'BRL' && Math.round(input.amountCents) < 200) {
    return { ok: false, error: 'Valor mínimo R$ 2,00' };
  }
  if (resolvedCurrency === 'USD' && Math.round(input.amountCents) < 500) {
    return { ok: false, error: 'Valor mínimo US$ 5.00' };
  }

  const auth = await getPayPalAccessToken();
  if (!auth.ok || !auth.token) {
    return { ok: false, error: auth.error };
  }

  const safeCents = Math.max(100, Math.round(input.amountCents));
  const valueStr = isZeroDecimal ? String(Math.round(safeCents / 100)) : (safeCents / 100).toFixed(2);

  const applicationContext: Record<string, unknown> = {
    brand_name: 'REIS DA DAMA',
    landing_page: 'LOGIN',
    user_action: 'PAY_NOW',
    shipping_preference: 'NO_SHIPPING',
  };
  if (input.returnUrl) applicationContext.return_url = input.returnUrl;
  if (input.cancelUrl) applicationContext.cancel_url = input.cancelUrl;

  try {
    const res = await fetch(`${PAYPAL_LIVE_API_BASE}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        'PayPal-Request-Id': input.referenceId,
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: input.referenceId,
            custom_id: input.referenceId,
            description: input.description.slice(0, 120),
            amount: {
              currency_code: resolvedCurrency,
              value: valueStr,
            },
          },
        ],
        application_context: applicationContext,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const json = (await res.json().catch(() => null)) as {
      id?: string;
      status?: string;
      links?: Array<{ href?: string; rel?: string }>;
      message?: string;
      details?: Array<{ description?: string; issue?: string }>;
    } | null;

    if (!res.ok || !json?.id) {
      const detail = json?.details?.[0]?.description || json?.message || `HTTP ${res.status}`;
      return { ok: false, error: `Erro ao criar pedido no PayPal Live: ${detail}` };
    }

    const approveLink =
      json.links?.find((l) => l.rel === 'approve' || l.rel === 'payer-action')?.href || '';
    const resolvedApproveUrl = isAllowedPayPalCheckoutUrl(approveLink)
      ? approveLink
      : `${PAYPAL_LIVE_CHECKOUT_BASE}/checkoutnow?token=${encodeURIComponent(json.id)}`;

    return {
      ok: true,
      orderId: json.id,
      approveUrl: resolvedApproveUrl,
      status: json.status || 'CREATED',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro de rede ao criar pedido PayPal.',
    };
  }
}

export async function getPayPalOrderDetails(orderId: string): Promise<{
  ok: boolean;
  orderId?: string;
  status?: string;
  amountCents?: number;
  currency?: string;
  customId?: string;
  error?: string;
}> {
  const cleanId = orderId.trim();
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(cleanId)) {
    return { ok: false, error: 'ID do pedido PayPal inválido.' };
  }
  const auth = await getPayPalAccessToken();
  if (!auth.ok || !auth.token) {
    return { ok: false, error: auth.error };
  }

  try {
    const res = await fetch(
      `${PAYPAL_LIVE_API_BASE}/v2/checkout/orders/${encodeURIComponent(cleanId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(12_000),
      },
    );
    const json = (await res.json().catch(() => null)) as {
      id?: string;
      status?: string;
      purchase_units?: Array<{
        reference_id?: string;
        custom_id?: string;
        amount?: { value?: string; currency_code?: string };
      }>;
      message?: string;
    } | null;

    if (!res.ok || !json?.id) {
      return { ok: false, error: json?.message || `HTTP ${res.status}` };
    }
    const unit = json.purchase_units?.[0];
    const parsedVal = Number(unit?.amount?.value);
    const amountCents =
      Number.isFinite(parsedVal) && parsedVal > 0 ? Math.round(parsedVal * 100) : undefined;
    return {
      ok: true,
      orderId: json.id,
      status: String(json.status || '').toUpperCase(),
      amountCents,
      currency: unit?.amount?.currency_code,
      customId: unit?.custom_id || unit?.reference_id,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Falha ao consultar pedido PayPal.',
    };
  }
}

export async function capturePayPalOrder(orderId: string): Promise<{
  ok: boolean;
  status?: string;
  captureId?: string;
  error?: string;
}> {
  const cleanId = orderId.trim();
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(cleanId)) {
    return { ok: false, error: 'ID do pedido PayPal inválido.' };
  }
  const auth = await getPayPalAccessToken();
  if (!auth.ok || !auth.token) {
    return { ok: false, error: auth.error };
  }

  try {
    const res = await fetch(
      `${PAYPAL_LIVE_API_BASE}/v2/checkout/orders/${encodeURIComponent(cleanId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': 'application/json',
          'PayPal-Request-Id': `CAP-${cleanId}`,
        },
        signal: AbortSignal.timeout(15_000),
      },
    );
    const json = (await res.json().catch(() => null)) as {
      status?: string;
      purchase_units?: Array<{
        payments?: { captures?: Array<{ id?: string; status?: string }> };
      }>;
      message?: string;
      details?: Array<{ issue?: string; description?: string }>;
    } | null;

    if (!res.ok) {
      const issue = json?.details?.[0]?.issue;
      if (issue === 'ORDER_ALREADY_CAPTURED') {
        return { ok: true, status: 'COMPLETED' };
      }
      return {
        ok: false,
        error: json?.details?.[0]?.description || json?.message || `HTTP ${res.status}`,
      };
    }

    const capture = json?.purchase_units?.[0]?.payments?.captures?.[0];
    return {
      ok: true,
      status: String(json?.status || capture?.status || '').toUpperCase(),
      captureId: capture?.id,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Falha ao capturar pedido PayPal.',
    };
  }
}

export async function verifyPayPalWebhookSignature(
  headers: IncomingHttpHeaders,
  webhookEvent: Record<string, unknown>,
): Promise<{ configured: boolean; valid: boolean }> {
  const { webhookId } = getPayPalCredentials();
  if (!webhookId) {
    return { configured: false, valid: false };
  }
  const auth = await getPayPalAccessToken();
  if (!auth.ok || !auth.token) {
    return { configured: true, valid: false };
  }

  const getHeader = (name: string) => {
    const v = headers[name.toLowerCase()];
    return typeof v === 'string' ? v.trim() : '';
  };

  const transmissionId = getHeader('paypal-transmission-id');
  const transmissionTime = getHeader('paypal-transmission-time');
  const certUrl = getHeader('paypal-cert-url');
  const authAlgo = getHeader('paypal-auth-algo');
  const transmissionSig = getHeader('paypal-transmission-sig');

  if (!transmissionId || !transmissionTime || !certUrl || !authAlgo || !transmissionSig) {
    return { configured: true, valid: false };
  }

  try {
    const res = await fetch(`${PAYPAL_LIVE_API_BASE}/v1/notifications/verify-webhook-signature`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        transmission_id: transmissionId,
        transmission_time: transmissionTime,
        cert_url: certUrl,
        auth_algo: authAlgo,
        transmission_sig: transmissionSig,
        webhook_id: webhookId,
        webhook_event: webhookEvent,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => null)) as { verification_status?: string } | null;
    return {
      configured: true,
      valid: res.ok && json?.verification_status === 'SUCCESS',
    };
  } catch {
    return { configured: true, valid: false };
  }
}

export async function sendPayPalPayout(input: {
  recipientEmail: string;
  amountCents: number;
  currency?: 'BRL' | 'USD';
  senderBatchId: string;
  note?: string;
}): Promise<PayPalPayoutResult> {
  const email = input.recipientEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'E-mail de destino PayPal inválido.' };
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents < 100) {
    return { ok: false, error: 'Valor mínimo de saque PayPal é R$ 1,00.' };
  }

  const auth = await getPayPalAccessToken();
  if (!auth.ok || !auth.token) {
    return { ok: false, error: auth.error };
  }

  const currency = input.currency || 'BRL';
  const valueStr = (input.amountCents / 100).toFixed(2);

  try {
    const res = await fetch(`${PAYPAL_LIVE_API_BASE}/v1/payments/payouts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        'PayPal-Request-Id': input.senderBatchId,
      },
      body: JSON.stringify({
        sender_batch_header: {
          sender_batch_id: input.senderBatchId,
          email_subject: 'Saque da Carteira ADM — Reis da Dama',
          email_message: 'Transferência automática enviada a partir da Carteira ADM do Reis da Dama.',
        },
        items: [
          {
            recipient_type: 'EMAIL',
            amount: {
              value: valueStr,
              currency,
            },
            note: (input.note || 'Retirada Carteira ADM Reis da Dama').slice(0, 120),
            sender_item_id: `${input.senderBatchId}_ITEM1`,
            receiver: email,
          },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const json = (await res.json().catch(() => null)) as {
      batch_header?: {
        payout_batch_id?: string;
        batch_status?: string;
      };
      message?: string;
      details?: Array<{ issue?: string; description?: string }>;
    } | null;

    if (!res.ok || !json?.batch_header?.payout_batch_id) {
      const detail = json?.details?.[0]?.description || json?.message || `HTTP ${res.status}`;
      return { ok: false, error: `PayPal recusou o saque: ${detail}` };
    }

    return {
      ok: true,
      payoutBatchId: json.batch_header.payout_batch_id,
      batchStatus: json.batch_header.batch_status || 'PENDING',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro de rede ao enviar saque pelo PayPal Live.',
    };
  }
}
