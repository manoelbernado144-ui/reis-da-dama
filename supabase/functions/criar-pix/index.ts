// Supabase Edge Function: criar-pix
// Gera cobrança Pix via Mercado Pago com valor mínimo de R$ 2,00.

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MIN_PIX_VALOR = 2;
const MAX_PIX_VALOR = 5000;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  try {
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const body = (await req.json().catch(() => ({}))) as {
      user_id?: unknown;
      email?: unknown;
      valor?: unknown;
      fichas?: unknown;
    };

    let verifiedUserId = '';
    let verifiedEmail = '';
    const authHeader = req.headers.get('Authorization') ?? '';
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim().replace(/\/+$/, '');
    const supabaseAnonKey = (Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
    if (bearerToken && supabaseUrl && supabaseAnonKey) {
      const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          apikey: supabaseAnonKey,
        },
      });
      if (userRes.ok) {
        const userJson = (await userRes.json().catch(() => null)) as {
          id?: string;
          email?: string;
        } | null;
        if (typeof userJson?.id === 'string' && UUID_REGEX.test(userJson.id.trim())) {
          verifiedUserId = userJson.id.trim();
        }
        if (typeof userJson?.email === 'string' && userJson.email.trim()) {
          verifiedEmail = userJson.email.trim().toLowerCase();
        }
      }
    }

    const userId =
      verifiedUserId ||
      (typeof body.user_id === 'string' && UUID_REGEX.test(body.user_id.trim())
        ? body.user_id.trim()
        : '');

    const rawValor = body.valor ?? body.fichas;
    const valorNum =
      typeof rawValor === 'string'
        ? Number(rawValor.trim().replace(',', '.'))
        : Number(rawValor);
    if (!Number.isFinite(valorNum) || valorNum < MIN_PIX_VALOR) {
      return jsonResponse({ error: 'Valor mínimo para depósito via Pix é R$ 2,00.' }, 400);
    }
    if (valorNum > MAX_PIX_VALOR) {
      return jsonResponse({ error: 'Valor máximo para depósito via Pix é R$ 5.000,00.' }, 400);
    }

    const email =
      verifiedEmail ||
      (typeof body.email === 'string' && body.email.trim()
        ? body.email.trim().toLowerCase()
        : 'jogador@reisdadama.com');

    const mpToken = (
      Deno.env.get('MERCADO_PAGO_ACCESS_TOKEN') ||
      Deno.env.get('MP_ACCESS_TOKEN') ||
      ''
    ).trim();
    if (!mpToken) {
      return jsonResponse(
        { error: 'Credencial MERCADO_PAGO_ACCESS_TOKEN não configurada na Edge Function.' },
        500,
      );
    }

    const transactionAmount = Number(valorNum.toFixed(2));
    const idempotencyKey = crypto.randomUUID();

    const mpRes = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        transaction_amount: transactionAmount,
        description: `Recarga Reis da Dama (R$ ${transactionAmount.toFixed(2).replace('.', ',')})`,
        payment_method_id: 'pix',
        ...(userId ? { external_reference: userId } : {}),
        payer: {
          email,
        },
        metadata: {
          ...(userId ? { user_id: userId } : {}),
          email,
          valor: transactionAmount,
          fichas: transactionAmount,
        },
      }),
    });

    const mpJson = (await mpRes.json().catch(() => null)) as {
      id?: string | number;
      status?: string;
      message?: string;
      cause?: unknown;
      point_of_interaction?: {
        transaction_data?: {
          qr_code?: string;
          qr_code_base64?: string;
        };
      };
    } | null;

    if (!mpRes.ok || !mpJson?.id) {
      return jsonResponse(
        {
          error: mpJson?.message || 'Erro ao gerar cobrança Pix no Mercado Pago.',
          cause: mpJson?.cause ?? null,
        },
        502,
      );
    }

    const qrCode = mpJson.point_of_interaction?.transaction_data?.qr_code || '';
    const qrCodeBase64 = mpJson.point_of_interaction?.transaction_data?.qr_code_base64 || '';

    return jsonResponse({
      id: mpJson.id,
      user_id: userId || null,
      status: mpJson.status || 'pending',
      valor: transactionAmount,
      qr_code: qrCode,
      copia_e_cola: qrCode,
      qr_code_base64: qrCodeBase64,
      point_of_interaction: mpJson.point_of_interaction,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao gerar cobrança Pix.';
    return jsonResponse({ error: msg }, 500);
  }
});
