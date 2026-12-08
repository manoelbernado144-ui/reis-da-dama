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
    const body = (await req.json().catch(() => ({}))) as {
      email?: unknown;
      valor?: unknown;
      fichas?: unknown;
    };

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
      typeof body.email === 'string' && body.email.trim()
        ? body.email.trim().toLowerCase()
        : 'jogador@reisdadama.com';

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
        payer: {
          email,
        },
        metadata: {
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
