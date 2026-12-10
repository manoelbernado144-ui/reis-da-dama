// Supabase Edge Function: send-invite-email
// Envia convites de partida traduzidos dinamicamente para o idioma salvo em `profiles.language` (pt, en, es, fr; fallback en)
// usando a API do Resend e consulta privilegiada via SUPABASE_SERVICE_ROLE_KEY.
//
// SQL recomendado no Supabase (caso a coluna ainda não exista):
//   ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'pt';
//
// Secrets obrigatórias no Supabase Edge Functions:
//   - SUPABASE_URL (fornecida automaticamente pelo Supabase)
//   - SUPABASE_ANON_KEY (fornecida automaticamente pelo Supabase)
//   - SUPABASE_SERVICE_ROLE_KEY (fornecida automaticamente pelo Supabase)
//   - RESEND_API_KEY (sua chave de API do Resend: https://resend.com)
//   - RESEND_FROM_EMAIL (opcional, ex: "Reis da Dama <convites@seudominio.com>")

const RESEND_API_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM_EMAIL = 'Reis da Dama <onboarding@resend.dev>';
const MAX_BATCH_RECIPIENTS = 15;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SupportedEmailLang = 'pt' | 'en' | 'es' | 'fr';

interface EmailTemplateCopy {
  subject: (sender: string, game: string) => string;
  badge: string;
  greeting: (recipient: string) => string;
  headline: (sender: string, game: string) => string;
  body: (sender: string, game: string, entryFee: string) => string;
  gameLabel: string;
  challengerLabel: string;
  entryLabel: string;
  ctaLabel: string;
  fallbackLinkLabel: string;
  footerNote: string;
}

const GAME_NAME_TRANSLATIONS: Record<string, Record<SupportedEmailLang, string>> = {
  dama: { pt: 'Damas Clássicas', en: 'Classic Checkers', es: 'Damas Clásicas', fr: 'Dames Classiques' },
  damas_turcas: { pt: 'Damas Turcas', en: 'Turkish Draughts', es: 'Damas Turcas', fr: 'Dames Turques' },
  velha: { pt: 'Jogo da Velha', en: 'Tic-Tac-Toe', es: 'Tres en Raya', fr: 'Morpion' },
  xadrez: { pt: 'Xadrez', en: 'Chess', es: 'Ajedrez', fr: 'Échecs' },
  f1: { pt: 'Fórmula 1', en: 'Formula 1', es: 'Fórmula 1', fr: 'Formule 1' },
  corrida: { pt: 'Corrida 3D', en: '3D Racing', es: 'Carreras 3D', fr: 'Course 3D' },
  downhill: { pt: 'Downhill MTB', en: 'Downhill MTB', es: 'Downhill MTB', fr: 'Downhill VTT' },
  domino: { pt: 'Dominó', en: 'Dominoes', es: 'Dominó', fr: 'Dominos' },
  truco: { pt: 'Truco', en: 'Truco', es: 'Truco', fr: 'Truco' },
  ww2_fps: { pt: 'Front de Guerra 3D', en: 'WW2 Frontline 3D', es: 'Frente de Guerra 3D', fr: 'Front de Guerre 3D' },
};

const EMAIL_COPY: Record<SupportedEmailLang, EmailTemplateCopy> = {
  pt: {
    subject: (sender, game) => `${sender} te desafiou para uma partida de ${game}!`,
    badge: 'NOVO DESAFIO DE PARTIDA',
    greeting: (recipient) => (recipient ? `Olá, ${recipient}!` : 'Olá, jogador!'),
    headline: (sender, game) => `${sender} convidou você para jogar ${game}`,
    body: (sender, game, entryFee) =>
      `${sender} abriu uma sala de ${game} e está esperando por você para um duelo valendo prêmio. Valor de entrada: ${entryFee}. Clique no botão abaixo para entrar direto na mesa!`,
    gameLabel: 'Jogo',
    challengerLabel: 'Desafiante',
    entryLabel: 'Valor de entrada',
    ctaLabel: 'Aceitar Desafio Agora',
    fallbackLinkLabel: 'Se o botão não abrir, copie e cole este link no navegador:',
    footerNote: 'Você recebeu este e-mail porque tem cadastro na arena Reis da Dama.',
  },
  en: {
    subject: (sender, game) => `${sender} challenged you to a ${game} match!`,
    badge: 'NEW MATCH CHALLENGE',
    greeting: (recipient) => (recipient ? `Hi, ${recipient}!` : 'Hi there!'),
    headline: (sender, game) => `${sender} invited you to play ${game}`,
    body: (sender, game, entryFee) =>
      `${sender} opened a ${game} room and is waiting for you to join the match. Entry fee: ${entryFee}. Click the button below to accept the challenge and enter the room!`,
    gameLabel: 'Game',
    challengerLabel: 'Challenger',
    entryLabel: 'Entry fee',
    ctaLabel: 'Accept Challenge Now',
    fallbackLinkLabel: 'If the button does not open, copy and paste this link in your browser:',
    footerNote: 'You received this email because you are registered at Reis da Dama Arena.',
  },
  es: {
    subject: (sender, game) => `¡${sender} te desafió a una partida de ${game}!`,
    badge: 'NUEVO DESAFÍO DE PARTIDA',
    greeting: (recipient) => (recipient ? `¡Hola, ${recipient}!` : '¡Hola, jugador!'),
    headline: (sender, game) => `${sender} te invitó a jugar ${game}`,
    body: (sender, game, entryFee) =>
      `${sender} abrió una sala de ${game} y te está esperando para el duelo. Valor de entrada: ${entryFee}. ¡Haz clic en el botón de abajo para aceptar el desafío y entrar a la sala!`,
    gameLabel: 'Juego',
    challengerLabel: 'Desafiante',
    entryLabel: 'Valor de entrada',
    ctaLabel: 'Aceptar Desafío Ahora',
    fallbackLinkLabel: 'Si el botón no abre, copia y pega este enlace en tu navegador:',
    footerNote: 'Recibiste este correo porque estás registrado en la arena Reis da Dama.',
  },
  fr: {
    subject: (sender, game) => `${sender} vous défie pour une partie de ${game} !`,
    badge: 'NOUVEAU DÉFI DE PARTIE',
    greeting: (recipient) => (recipient ? `Bonjour, ${recipient} !` : 'Bonjour !'),
    headline: (sender, game) => `${sender} vous invite à jouer à ${game}`,
    body: (sender, game, entryFee) =>
      `${sender} a ouvert une salle de ${game} et vous attend pour relever le défi. Frais d'entrée : ${entryFee}. Cliquez sur le bouton ci-dessous pour rejoindre la partie immédiatement !`,
    gameLabel: 'Jeu',
    challengerLabel: 'Adversaire',
    entryLabel: "Frais d'entrée",
    ctaLabel: 'Relever le Défi Maintenant',
    fallbackLinkLabel: "Si le bouton ne s'ouvre pas, copiez et collez ce lien dans votre navigateur :",
    footerNote: 'Vous avez reçu cet e-mail car vous êtes inscrit sur Reis da Dama Arena.',
  },
};

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = (req.headers.get('Origin') || '').trim();
  const allowedList = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let allowOrigin = '';
  if (origin) {
    try {
      const parsed = new URL(origin);
      const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
      if (isHttp && (allowedList.length === 0 || allowedList.includes(origin))) {
        allowOrigin = origin;
      }
    } catch {
      allowOrigin = '';
    }
  }

  return {
    ...(allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin } : {}),
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

function jsonResponse(req: Request, body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      'Content-Type': 'application/json',
    },
  });
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHeaderText(input: string, maxLen = 140): string {
  return input.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function resolveSafeRoomLink(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function resolveEmailLang(rawLang?: string | null, countryCode?: string | null): SupportedEmailLang {
  const base = (rawLang || '').trim().toLowerCase().split(/[-_]/)[0] || '';
  if (base === 'pt' || base === 'en' || base === 'es' || base === 'fr') {
    return base;
  }
  const cc = (countryCode || '').trim().toUpperCase();
  if (cc === 'BR' || cc === 'PT' || cc === 'AO' || cc === 'MZ') return 'pt';
  if (cc === 'ES' || cc === 'AR' || cc === 'MX' || cc === 'CO' || cc === 'CL' || cc === 'PE') return 'es';
  if (cc === 'FR' || cc === 'BE' || cc === 'CH') return 'fr';
  return 'en';
}

function resolveLocalizedGameName(
  gameType: string | undefined,
  fallbackGameName: string,
  targetLang: SupportedEmailLang,
): string {
  const key = (gameType || '').trim().toLowerCase();
  if (key && GAME_NAME_TRANSLATIONS[key]) {
    return GAME_NAME_TRANSLATIONS[key][targetLang] || GAME_NAME_TRANSLATIONS[key].en;
  }
  return sanitizeHeaderText(fallbackGameName || 'Reis da Dama', 64);
}

function formatRecipientEntryFee(params: {
  lang: SupportedEmailLang;
  currency?: string | null;
  countryCode?: string | null;
  stakeBrl?: number | null;
  stakeUsd?: number | null;
}): string {
  const curr = (params.currency || '').trim().toUpperCase();
  const cc = (params.countryCode || '').trim().toUpperCase();
  const isBrazil = curr === 'BRL' || (!curr && (cc === 'BR' || params.lang === 'pt'));

  if (isBrazil) {
    const brlVal =
      typeof params.stakeBrl === 'number' && Number.isFinite(params.stakeBrl) && params.stakeBrl >= 2
        ? params.stakeBrl
        : 2;
    return `R$ ${brlVal.toFixed(2).replace('.', ',')}`;
  }

  const usdVal =
    typeof params.stakeUsd === 'number' && Number.isFinite(params.stakeUsd) && params.stakeUsd >= 5
      ? params.stakeUsd
      : 5;
  return `US$ ${usdVal.toFixed(2)}`;
}

function buildInviteEmailHtml(params: {
  lang: SupportedEmailLang;
  senderName: string;
  recipientName: string;
  gameName: string;
  entryFee: string;
  roomLink: string;
}): string {
  const copy = EMAIL_COPY[params.lang] || EMAIL_COPY.en;
  const safeSender = escapeHtml(params.senderName);
  const safeRecipient = escapeHtml(params.recipientName);
  const safeGame = escapeHtml(params.gameName);
  const safeEntryFee = escapeHtml(params.entryFee);
  const safeLink = escapeHtml(params.roomLink);

  return `<!DOCTYPE html>
<html lang="${params.lang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(copy.subject(params.senderName, params.gameName))}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#09090b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f4f4f5;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#09090b;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#111114;border:1px solid #27272a;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background:linear-gradient(135deg,#18181b 0%,#09090b 100%);padding:24px 28px;border-bottom:1px solid #27272a;">
                <div style="display:inline-block;background-color:rgba(250,204,21,0.14);border:1px solid rgba(250,204,21,0.45);color:#facc15;font-size:11px;font-weight:800;letter-spacing:1.2px;padding:5px 10px;border-radius:6px;text-transform:uppercase;">
                  ${escapeHtml(copy.badge)}
                </div>
                <h1 style="margin:14px 0 0;font-size:24px;line-height:1.25;font-weight:800;color:#ffffff;">
                  ${escapeHtml(copy.headline(params.senderName, params.gameName))}
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:26px 28px;">
                <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#e4e4e7;font-weight:600;">
                  ${escapeHtml(copy.greeting(params.recipientName))}
                </p>
                <p style="margin:0 0 22px;font-size:14px;line-height:1.65;color:#a1a1aa;">
                  ${escapeHtml(copy.body(params.senderName, params.gameName, params.entryFee))}
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#09090b;border:1px solid #27272a;border-radius:12px;margin-bottom:24px;">
                  <tr>
                    <td style="padding:14px 16px;border-bottom:1px solid #1f1f23;font-size:12px;color:#a1a1aa;text-transform:uppercase;font-weight:700;">
                      ${escapeHtml(copy.challengerLabel)}
                    </td>
                    <td align="right" style="padding:14px 16px;border-bottom:1px solid #1f1f23;font-size:14px;color:#ffffff;font-weight:700;">
                      ${safeSender}
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:14px 16px;border-bottom:1px solid #1f1f23;font-size:12px;color:#a1a1aa;text-transform:uppercase;font-weight:700;">
                      ${escapeHtml(copy.gameLabel)}
                    </td>
                    <td align="right" style="padding:14px 16px;border-bottom:1px solid #1f1f23;font-size:14px;color:#facc15;font-weight:800;">
                      ${safeGame}
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:14px 16px;font-size:12px;color:#a1a1aa;text-transform:uppercase;font-weight:700;">
                      ${escapeHtml(copy.entryLabel)}
                    </td>
                    <td align="right" style="padding:14px 16px;font-size:14px;color:#34d399;font-weight:800;">
                      ${safeEntryFee}
                    </td>
                  </tr>
                </table>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td align="center">
                      <a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#facc15;color:#09090b;font-size:15px;font-weight:900;text-decoration:none;text-transform:uppercase;letter-spacing:0.6px;padding:15px 30px;border-radius:10px;">
                        ${escapeHtml(copy.ctaLabel)}
                      </a>
                    </td>
                  </tr>
                </table>

                <p style="margin:22px 0 6px;font-size:12px;line-height:1.5;color:#71717a;">
                  ${escapeHtml(copy.fallbackLinkLabel)}
                </p>
                <p style="margin:0;font-size:12px;line-height:1.5;word-break:break-all;">
                  <a href="${safeLink}" style="color:#facc15;text-decoration:underline;">${safeLink}</a>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px;background-color:#09090b;border-top:1px solid #27272a;text-align:center;font-size:11px;color:#71717a;">
                ${escapeHtml(copy.footerNote)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

interface RecipientLookup {
  id: string;
  email: string;
  name: string;
  language: SupportedEmailLang;
  currency: string | null;
  countryCode: string | null;
}

async function lookupRecipient(
  supabaseUrl: string,
  serviceRoleKey: string,
  recipientId: string,
): Promise<RecipientLookup | null> {
  const headers = {
    Authorization: `Bearer ${serviceRoleKey}`,
    apikey: serviceRoleKey,
    Accept: 'application/json',
  };

  let email = '';
  let name = '';
  let rawLang = '';
  let currency: string | null = null;
  let countryCode: string | null = null;

  // 1) Query public.profiles with service role key (try full column set, fallback to select=*)
  const profileUrl = `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(recipientId)}&select=*&limit=1`;
  const profileRes = await fetch(profileUrl, { headers });
  if (profileRes.ok) {
    const rows = (await profileRes.json().catch(() => [])) as Array<Record<string, unknown>>;
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (row && typeof row === 'object') {
      if (typeof row.email === 'string' && row.email.trim()) email = row.email.trim().toLowerCase();
      if (typeof row.nome === 'string' && row.nome.trim()) name = row.nome.trim();
      else if (typeof row.name === 'string' && row.name.trim()) name = row.name.trim();

      if (typeof row.language === 'string' && row.language.trim()) rawLang = row.language.trim();
      else if (typeof row.preferred_language === 'string' && row.preferred_language.trim()) {
        rawLang = row.preferred_language.trim();
      } else if (typeof row.idioma === 'string' && row.idioma.trim()) {
        rawLang = row.idioma.trim();
      }

      if (typeof row.currency === 'string' && row.currency.trim()) currency = row.currency.trim().toUpperCase();
      else if (typeof row.moeda === 'string' && row.moeda.trim()) currency = row.moeda.trim().toUpperCase();

      if (typeof row.country_code === 'string' && row.country_code.trim()) {
        countryCode = row.country_code.trim().toUpperCase();
      } else if (typeof row.pais === 'string' && row.pais.trim()) {
        countryCode = row.pais.trim().toUpperCase();
      }
    }
  }

  // 2) Fallback to Supabase Auth Admin user record if email or language was missing on public.profiles
  if (!email || !rawLang) {
    const adminUserRes = await fetch(
      `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(recipientId)}`,
      { headers },
    );
    if (adminUserRes.ok) {
      const authUser = (await adminUserRes.json().catch(() => null)) as {
        email?: string;
        user_metadata?: Record<string, unknown>;
      } | null;
      if (authUser) {
        if (!email && typeof authUser.email === 'string' && authUser.email.trim()) {
          email = authUser.email.trim().toLowerCase();
        }
        const meta = authUser.user_metadata || {};
        if (!rawLang) {
          if (typeof meta.language === 'string' && meta.language.trim()) rawLang = meta.language.trim();
          else if (typeof meta.preferred_language === 'string' && meta.preferred_language.trim()) {
            rawLang = meta.preferred_language.trim();
          }
        }
        if (!name) {
          if (typeof meta.nome === 'string' && meta.nome.trim()) name = meta.nome.trim();
          else if (typeof meta.name === 'string' && meta.name.trim()) name = meta.name.trim();
        }
        if (!currency && typeof meta.currency === 'string' && meta.currency.trim()) {
          currency = meta.currency.trim().toUpperCase();
        }
        if (!countryCode && typeof meta.country_code === 'string' && meta.country_code.trim()) {
          countryCode = meta.country_code.trim().toUpperCase();
        }
      }
    }
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return null;
  }

  const language = resolveEmailLang(rawLang, countryCode);
  return {
    id: recipientId,
    email,
    name: name || email.split('@')[0] || '',
    language,
    currency,
    countryCode,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim().replace(/\/+$/, '');
    const supabaseAnonKey = (Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
    const resendApiKey = (Deno.env.get('RESEND_API_KEY') || '').trim();
    const fromEmail = (Deno.env.get('RESEND_FROM_EMAIL') || DEFAULT_FROM_EMAIL).trim();

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse(req, { error: 'Supabase service credentials are not configured.' }, 500);
    }
    if (!resendApiKey) {
      return jsonResponse(req, { error: 'RESEND_API_KEY is not configured.' }, 500);
    }

    // Verify caller JWT via Supabase Auth
    const authHeader = req.headers.get('Authorization') ?? '';
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!bearerToken) {
      return jsonResponse(req, { error: 'Authentication required.' }, 401);
    }

    const authCheckRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        apikey: supabaseAnonKey || serviceRoleKey,
      },
    });
    if (!authCheckRes.ok) {
      return jsonResponse(req, { error: 'Invalid or expired authentication token.' }, 401);
    }
    const callerUser = (await authCheckRes.json().catch(() => null)) as {
      id?: string;
      email?: string;
      user_metadata?: Record<string, unknown>;
    } | null;
    if (!callerUser?.id) {
      return jsonResponse(req, { error: 'Unable to verify authenticated user.' }, 401);
    }

    const body = (await req.json().catch(() => ({}))) as {
      sender_name?: unknown;
      recipient_id?: unknown;
      recipient_ids?: unknown;
      game_name?: unknown;
      game_type?: unknown;
      room_link?: unknown;
      stake_brl?: unknown;
      stake_usd?: unknown;
    };

    const rawSender =
      typeof body.sender_name === 'string' && body.sender_name.trim()
        ? body.sender_name
        : typeof callerUser.user_metadata?.nome === 'string'
          ? callerUser.user_metadata.nome
          : typeof callerUser.user_metadata?.name === 'string'
            ? callerUser.user_metadata.name
            : callerUser.email?.split('@')[0] || 'Player';
    const senderName = sanitizeHeaderText(rawSender, 60) || 'Player';

    const fallbackGameName =
      typeof body.game_name === 'string' && body.game_name.trim()
        ? sanitizeHeaderText(body.game_name, 64)
        : 'Reis da Dama';
    const gameType =
      typeof body.game_type === 'string' && body.game_type.trim()
        ? body.game_type.trim().toLowerCase()
        : undefined;

    const safeRoomLink = resolveSafeRoomLink(body.room_link);
    if (!safeRoomLink) {
      return jsonResponse(req, { error: 'Valid room_link (http/https) is required.' }, 400);
    }

    const rawIds: string[] = [];
    if (typeof body.recipient_id === 'string' && body.recipient_id.trim()) {
      rawIds.push(body.recipient_id.trim());
    }
    if (Array.isArray(body.recipient_ids)) {
      for (const item of body.recipient_ids) {
        if (typeof item === 'string' && item.trim()) {
          rawIds.push(item.trim());
        }
      }
    }

    const uniqueRecipientIds = Array.from(
      new Set(rawIds.filter((id) => UUID_REGEX.test(id) && id !== callerUser.id)),
    ).slice(0, MAX_BATCH_RECIPIENTS);

    if (uniqueRecipientIds.length === 0) {
      return jsonResponse(req, { error: 'At least one valid recipient_id is required.' }, 400);
    }

    const stakeBrl = typeof body.stake_brl === 'number' && Number.isFinite(body.stake_brl) ? body.stake_brl : null;
    const stakeUsd = typeof body.stake_usd === 'number' && Number.isFinite(body.stake_usd) ? body.stake_usd : null;

    const results: Array<{ recipient_id: string; language?: SupportedEmailLang; status: 'sent' | 'skipped' | 'failed' }> = [];
    let sentCount = 0;
    let skippedCount = 0;

    for (const recipientId of uniqueRecipientIds) {
      const recipient = await lookupRecipient(supabaseUrl, serviceRoleKey, recipientId);
      if (!recipient) {
        skippedCount += 1;
        results.push({ recipient_id: recipientId, status: 'skipped' });
        continue;
      }

      const localizedGame = resolveLocalizedGameName(gameType, fallbackGameName, recipient.language);
      const copy = EMAIL_COPY[recipient.language] || EMAIL_COPY.en;
      const entryFee = formatRecipientEntryFee({
        lang: recipient.language,
        currency: recipient.currency,
        countryCode: recipient.countryCode,
        stakeBrl,
        stakeUsd,
      });

      const subject = sanitizeHeaderText(copy.subject(senderName, localizedGame), 160);
      const html = buildInviteEmailHtml({
        lang: recipient.language,
        senderName,
        recipientName: recipient.name,
        gameName: localizedGame,
        entryFee,
        roomLink: safeRoomLink,
      });

      const resendRes = await fetch(RESEND_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [recipient.email],
          subject,
          html,
        }),
      });

      if (resendRes.ok) {
        sentCount += 1;
        results.push({ recipient_id: recipientId, language: recipient.language, status: 'sent' });
      } else {
        results.push({ recipient_id: recipientId, language: recipient.language, status: 'failed' });
      }
    }

    return jsonResponse(req, {
      ok: sentCount > 0 || skippedCount === uniqueRecipientIds.length,
      sentCount,
      skippedCount,
      totalRequested: uniqueRecipientIds.length,
      results,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Internal error sending invite email.';
    return jsonResponse(req, { error: msg }, 500);
  }
});
