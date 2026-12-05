// Supabase Edge Function: criar-paypal-
// URL base fixa do PayPal Produção (Live) e cobrança explícita em USD (mínimo US$ 2.00).

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PAYPAL_API_BASE = 'https://api-m.paypal.com';

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function isSafeReturnUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!bearerToken) {
      return jsonResponse({ error: 'Usuário não autenticado' }, 401);
    }

    let verifiedEmail: string | undefined;
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim().replace(/\/+$/, '');
    const supabaseAnonKey = (Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
    if (supabaseUrl && supabaseAnonKey) {
      const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          apikey: supabaseAnonKey,
        },
      });
      if (!userRes.ok) {
        return jsonResponse({ error: 'Usuário não autenticado' }, 401);
      }
      const userJson = (await userRes.json().catch(() => null)) as { email?: string } | null;
      if (typeof userJson?.email === 'string' && userJson.email.trim()) {
        verifiedEmail = userJson.email.trim().toLowerCase();
      }
    }

    const body = (await req.json().catch(() => ({}))) as {
      valor?: unknown;
      return_url?: unknown;
      email?: unknown;
    };

    const valorNum = Number(body.valor);
    if (!Number.isFinite(valorNum) || valorNum < 2) {
      return jsonResponse({ error: 'Valor mínimo US$ 2.00' }, 400);
    }

    const clientId = (Deno.env.get('PAYPAL_CLIENT_ID') || '').trim();
    const clientSecret = (Deno.env.get('PAYPAL_CLIENT_SECRET') || '').trim();
    if (!clientId || !clientSecret) {
      return jsonResponse(
        { error: 'Credenciais PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET não configuradas.' },
        500,
      );
    }

    // 1) Gera o access_token OAuth2 no PayPal
    const basicAuth = btoa(`${clientId}:${clientSecret}`);
    const authRes = await fetch(`${PAYPAL_API_BASE}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });

    const authJson = (await authRes.json().catch(() => null)) as {
      access_token?: string;
      error_description?: string;
    } | null;

    if (!authRes.ok || !authJson?.access_token) {
      return jsonResponse(
        { error: authJson?.error_description || 'Falha ao autenticar no PayPal.' },
        502,
      );
    }

    const safeReturnUrl = isSafeReturnUrl(body.return_url);
    const emailTag =
      verifiedEmail ||
      (typeof body.email === 'string' && body.email.trim()
        ? body.email.trim().toLowerCase().slice(0, 120)
        : undefined);

    // 2) Cria o pedido do PayPal explicitamente em USD
    const orderRes = await fetch(`${PAYPAL_API_BASE}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authJson.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [
          {
            ...(emailTag ? { custom_id: emailTag } : {}),
            description: `Recarga Reis da Dama (US$ ${valorNum.toFixed(2)})`,
            amount: {
              currency_code: 'USD',
              value: valorNum.toFixed(2),
            },
          },
        ],
        application_context: {
          brand_name: 'REIS DA DAMA',
          landing_page: 'LOGIN',
          user_action: 'PAY_NOW',
          shipping_preference: 'NO_SHIPPING',
          ...(safeReturnUrl ? { return_url: safeReturnUrl, cancel_url: safeReturnUrl } : {}),
        },
      }),
    });

    const orderJson = (await orderRes.json().catch(() => null)) as {
      id?: string;
      status?: string;
      links?: Array<{ href?: string; rel?: string }>;
      message?: string;
      details?: Array<{ description?: string }>;
    } | null;

    if (!orderRes.ok || !orderJson?.id) {
      const detail = orderJson?.details?.[0]?.description || orderJson?.message || 'Erro PayPal';
      return jsonResponse({ error: detail }, 502);
    }

    const approveUrl =
      orderJson.links?.find((l) => l.rel === 'approve' || l.rel === 'payer-action')?.href || '';

    return jsonResponse({
      id: orderJson.id,
      status: orderJson.status || 'CREATED',
      currency_code: 'USD',
      valor: Number(valorNum.toFixed(2)),
      approve_url: approveUrl,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao criar pedido PayPal.';
    return jsonResponse({ error: msg }, 500);
  }
});
