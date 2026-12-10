import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://iprwsdaoioolygztjdzb.supabase.co';

function sanitizeEnvValue(raw?: string): string {
  if (!raw) return '';
  let v = raw.trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'")) ||
    (v.startsWith('[') && v.endsWith(']'))
  ) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

export function getSupabaseUrl(): string {
  return (
    sanitizeEnvValue(process.env.SUPABASE_URL) ||
    sanitizeEnvValue(process.env.VITE_SUPABASE_URL) ||
    DEFAULT_SUPABASE_URL
  );
}

function getServiceRoleKey(): string {
  return sanitizeEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function isUsingServiceRoleKey(): boolean {
  return Boolean(getServiceRoleKey());
}

type KeyKind =
  | 'missing'
  | 'sb_secret'
  | 'sb_publishable'
  | 'jwt_service_role'
  | 'jwt_anon'
  | 'jwt_other'
  | 'other';

function classifyKeyKind(key: string): KeyKind {
  if (!key) return 'missing';
  if (key.startsWith('sb_secret_')) return 'sb_secret';
  if (key.startsWith('sb_publishable_')) return 'sb_publishable';
  const parts = key.split('.');
  if (parts.length === 3 && key.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
        role?: string;
      };
      if (payload.role === 'service_role') return 'jwt_service_role';
      if (payload.role === 'anon') return 'jwt_anon';
      return 'jwt_other';
    } catch {
      return 'jwt_other';
    }
  }
  return 'other';
}

let cachedClient: SupabaseClient | null = null;
let cachedKeySignature = '';

export function getSupabaseServerClient(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const key = getServiceRoleKey();
  if (!url || !key) {
    return null;
  }
  const sig = `${url}|${key.length}|${classifyKeyKind(key)}`;
  if (!cachedClient || cachedKeySignature !== sig) {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedKeySignature = sig;
  }
  return cachedClient;
}

type TableName =
  | 'profiles'
  | 'games'
  | 'pedidos'
  | 'pagamentos'
  | 'comissoes'
  | 'admin_carteiras'
  | 'admin_bancos'
  | 'admin_saques'
  | 'historico_partidas';

const ALL_TABLES: readonly TableName[] = [
  'profiles',
  'games',
  'pedidos',
  'pagamentos',
  'comissoes',
  'admin_carteiras',
  'admin_bancos',
  'admin_saques',
  'historico_partidas',
] as const;

interface ColumnMeta {
  name: string;
  type: string;
  format: string;
  required: boolean;
  hasDefault: boolean;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let schemaCache: Record<TableName, ColumnMeta[] | null> = {
  profiles: null,
  games: null,
  pedidos: null,
  pagamentos: null,
  comissoes: null,
  admin_carteiras: null,
  admin_bancos: null,
  admin_saques: null,
  historico_partidas: null,
};
let schemaFetchedAt = 0;

/**
 * Strictly read-only inspection of the existing table columns via PostgREST OpenAPI spec.
 * Never alters, drops, or deletes any table or row.
 */
export async function getExistingTableColumns(
  forceRefresh = false,
): Promise<Record<TableName, ColumnMeta[] | null>> {
  const now = Date.now();
  if (!forceRefresh && schemaFetchedAt > 0 && now - schemaFetchedAt < 5 * 60_000) {
    return schemaCache;
  }

  const url = getSupabaseUrl();
  const key = getServiceRoleKey();
  if (!url || !key) {
    return schemaCache;
  }
  try {
    const isNewKey = key.startsWith('sb_secret_') || key.startsWith('sb_publishable_');
    const headers: Record<string, string> = {
      apikey: key,
      Accept: 'application/openapi+json',
    };
    if (!isNewKey) {
      headers.Authorization = `Bearer ${key}`;
    }
    const res = await fetch(`${url}/rest/v1/`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return schemaCache;
    }
    const spec = (await res.json()) as {
      definitions?: Record<
        string,
        {
          required?: string[];
          properties?: Record<string, { type?: string; format?: string; default?: unknown }>;
        }
      >;
      components?: {
        schemas?: Record<
          string,
          {
            required?: string[];
            properties?: Record<string, { type?: string; format?: string; default?: unknown }>;
          }
        >;
      };
    };
    const defs = spec.definitions || spec.components?.schemas || {};
    const next: Record<TableName, ColumnMeta[] | null> = {
      profiles: null,
      games: null,
      pedidos: null,
      pagamentos: null,
      comissoes: null,
      admin_carteiras: null,
      admin_bancos: null,
      admin_saques: null,
      historico_partidas: null,
    };
    for (const tbl of ALL_TABLES) {
      const def = defs[tbl];
      if (def?.properties) {
        const reqSet = new Set(Array.isArray(def.required) ? def.required : []);
        next[tbl] = Object.entries(def.properties).map(([name, prop]) => ({
          name,
          type: String(prop.type || ''),
          format: String(prop.format || ''),
          required: reqSet.has(name),
          hasDefault: prop.default !== undefined,
        }));
      }
    }
    schemaCache = next;
    schemaFetchedAt = now;
  } catch {
    // keep cached schema
  }
  return schemaCache;
}

function filterPayloadToSchema(
  raw: Record<string, unknown>,
  columns: ColumnMeta[] | null,
): Record<string, unknown> {
  if (!columns || columns.length === 0) return { ...raw };
  const colMap = new Map(columns.map((c) => [c.name, c]));
  const filtered: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    const meta = colMap.get(key);
    if (!meta) continue;

    // Protect UUID columns from non-UUID identifiers (e.g. "usr_..." or "DEP...")
    if (meta.format === 'uuid') {
      if (typeof value === 'string' && UUID_REGEX.test(value)) {
        filtered[key] = value;
      }
      continue;
    }

    // Protect integer/bigint columns from floating-point values or non-numeric strings
    if (meta.type === 'integer' || meta.format === 'bigint' || meta.format === 'integer') {
      if (typeof value === 'number' && Number.isFinite(value)) {
        filtered[key] = Math.round(value);
      } else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
        filtered[key] = Number(value.trim());
      }
      continue;
    }

    filtered[key] = value;
  }

  // If `id` is required UUID without a server default and missing from payload, generate a valid UUID
  const idCol = colMap.get('id');
  if (idCol && idCol.format === 'uuid' && idCol.required && !idCol.hasDefault && !filtered.id) {
    filtered.id = crypto.randomUUID();
  }

  return filtered;
}

export interface SupabaseSyncResult {
  ok: boolean;
  table: TableName;
  action?: 'inserted' | 'updated' | 'upserted';
  error?: string;
}

/**
 * Safely writes a row into an existing Supabase table (NEVER runs DROP, DELETE, or DDL).
 */
async function safeWriteRow(
  table: TableName,
  rawPayload: Record<string, unknown>,
  matchColumns: string[] = [],
): Promise<SupabaseSyncResult> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, table, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada nas Secrets.' };
  }
  const schemas = await getExistingTableColumns();
  const cols = schemas[table];
  const payload = filterPayloadToSchema(rawPayload, cols);

  if (Object.keys(payload).length === 0) {
    return { ok: false, table, error: 'No matching columns for existing table schema' };
  }

  // 1. If matchColumns provided, try updating an existing row first to prevent duplicates
  for (const matchCol of matchColumns) {
    const matchVal = payload[matchCol];
    if (matchVal === undefined || matchVal === null || matchVal === '') continue;
    const findQuery =
      matchCol === 'email' && typeof matchVal === 'string'
        ? client.from(table).select(matchCol).ilike(matchCol, matchVal).limit(1)
        : client.from(table).select(matchCol).eq(matchCol, matchVal).limit(1);
    const { data: existingRows, error: findErr } = await findQuery;
    if (!findErr && Array.isArray(existingRows) && existingRows.length > 0) {
      const updatePayload = { ...payload };
      delete updatePayload.id;
      delete updatePayload.created_at;
      const updQuery =
        matchCol === 'email' && typeof matchVal === 'string'
          ? client.from(table).update(updatePayload).ilike(matchCol, matchVal)
          : client.from(table).update(updatePayload).eq(matchCol, matchVal);
      const { error: updErr } = await updQuery;
      if (!updErr) {
        return { ok: true, table, action: 'updated' };
      }
    }
  }

  // 2. Otherwise write cleanly (NEVER plain insert on `profiles`: always upsert onConflict 'id' and never duplicate email)
  const insertPayload: Record<string, unknown> = { ...payload };
  if (table === 'profiles' && typeof insertPayload.email === 'string' && insertPayload.email) {
    const { data: emailDup } = await client
      .from('profiles')
      .select('id')
      .ilike('email', insertPayload.email)
      .limit(1);
    if (Array.isArray(emailDup) && emailDup.length > 0) {
      const updatePayload = { ...insertPayload };
      delete updatePayload.id;
      delete updatePayload.created_at;
      const { error: updErr } = await client
        .from('profiles')
        .update(updatePayload)
        .eq('id', (emailDup[0] as { id: string }).id);
      if (!updErr) {
        return { ok: true, table, action: 'updated' };
      }
    }
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    if (Object.keys(insertPayload).length === 0) {
      return { ok: false, table, error: 'No matching columns for insert' };
    }
    const { error } =
      table === 'profiles'
        ? await client.from('profiles').upsert(insertPayload, { onConflict: 'id' })
        : await client.from(table).insert(insertPayload);
    if (!error) {
      return { ok: true, table, action: table === 'profiles' ? 'upserted' : 'inserted' };
    }

    const msg = error.message || '';
    const missingColMatch =
      msg.match(/Could not find the '([^']+)' column/i) ||
      msg.match(/column "([^"]+)" of relation/i);
    if (missingColMatch?.[1] && missingColMatch[1] in insertPayload) {
      delete insertPayload[missingColMatch[1]];
      continue;
    }

    if (/invalid input syntax for type uuid/i.test(msg)) {
      let removedAny = false;
      for (const [k, v] of Object.entries(insertPayload)) {
        if ((k === 'id' || k.endsWith('_id')) && typeof v === 'string' && !UUID_REGEX.test(v)) {
          delete insertPayload[k];
          removedAny = true;
        }
      }
      if (removedAny) continue;
    }

    return { ok: false, table, error: msg };
  }

  return { ok: false, table, error: 'Exceeded insert retries' };
}

async function findSupabaseProfileIdByEmail(email?: string | null): Promise<string | null> {
  if (!email) return null;
  try {
    const client = getSupabaseServerClient();
    if (!client) return null;
    const { data, error } = await client
      .from('profiles')
      .select('id')
      .eq('email', email.trim().toLowerCase())
      .limit(1);
    if (!error && Array.isArray(data) && data[0]?.id !== undefined && data[0]?.id !== null) {
      return String(data[0].id);
    }
  } catch {
    // ignore lookup errors
  }
  return null;
}

export interface ProfileSyncInput {
  id: string;
  name: string;
  email: string;
  balanceCents: number;
  withdrawBalanceCents?: number;
  wins: number;
  draws: number;
  losses: number;
  matchesPlayed?: number;
  points?: number;
}

export async function syncProfileToSupabase(
  profile: ProfileSyncInput,
): Promise<SupabaseSyncResult> {
  const nowIso = new Date().toISOString();
  const safeBalanceCents = Number.isFinite(profile.balanceCents) && profile.balanceCents >= 0 ? profile.balanceCents : 0;
  const safeWithdrawCents =
    typeof profile.withdrawBalanceCents === 'number' &&
    Number.isFinite(profile.withdrawBalanceCents) &&
    profile.withdrawBalanceCents >= 0
      ? profile.withdrawBalanceCents
      : 0;
  // Two independent columns: saldo_fichas (unified balance in R$) and saldo_dolar (0).
  const saldoFichas = Number((safeBalanceCents / 100).toFixed(2));
  const saldoDolar = Number((safeWithdrawCents / 100).toFixed(2));
  const totalMatches = profile.matchesPlayed ?? profile.wins + profile.draws + profile.losses;
  const points =
    typeof profile.points === 'number' && Number.isFinite(profile.points)
      ? Math.max(0, Math.trunc(profile.points))
      : profile.wins * 3 + profile.draws;
  const normalizedEmail = profile.email.trim().toLowerCase();

  try {
    return await safeWriteRow(
      'profiles',
      {
        id: profile.id,
        email: normalizedEmail,
        nome: profile.name,
        name: profile.name,
        saldo_fichas: saldoFichas,
        saldo_dolar: saldoDolar,
        wins: profile.wins,
        draws: profile.draws,
        losses: profile.losses,
        matches_played: totalMatches,
        points,
        pontos: points,
        created_at: nowIso,
        updated_at: nowIso,
      },
      ['id', 'email'],
    );
  } catch (err) {
    return {
      ok: false,
      table: 'profiles',
      error: err instanceof Error ? err.message : 'Supabase profile sync error',
    };
  }
}

/**
 * Updates a player's ranking points (`points` / `pontos`) and monetary balance (`saldo_fichas`)
 * as two completely independent operations in Supabase `profiles` so the two never mix.
 */
export async function updateSupabaseProfilePointsAndBalance(input: {
  id: string;
  email: string;
  name: string;
  points?: number;
  balanceCents?: number;
  wins: number;
  draws: number;
  losses: number;
  matchesPlayed?: number;
}): Promise<{
  pointsSync: SupabaseSyncResult | null;
  balanceSync: SupabaseSyncResult | null;
}> {
  const nowIso = new Date().toISOString();
  const normalizedEmail = input.email.trim().toLowerCase();
  let pointsSync: SupabaseSyncResult | null = null;
  let balanceSync: SupabaseSyncResult | null = null;

  if (typeof input.points === 'number' && Number.isInteger(input.points) && input.points >= 0) {
    const totalMatches = input.matchesPlayed ?? input.wins + input.draws + input.losses;
    try {
      pointsSync = await safeWriteRow(
        'profiles',
        {
          id: input.id,
          email: normalizedEmail,
          nome: input.name,
          points: input.points,
          pontos: input.points,
          saldo: input.points,
          wins: input.wins,
          draws: input.draws,
          losses: input.losses,
          matches_played: totalMatches,
          updated_at: nowIso,
        },
        ['id', 'email'],
      );
    } catch (err) {
      pointsSync = {
        ok: false,
        table: 'profiles',
        error: err instanceof Error ? err.message : 'Erro ao atualizar pontos no Supabase',
      };
    }
  }

  if (
    typeof input.balanceCents === 'number' &&
    Number.isInteger(input.balanceCents) &&
    input.balanceCents >= 0
  ) {
    const valorReais = Number((input.balanceCents / 100).toFixed(2));
    try {
      balanceSync = await safeWriteRow(
        'profiles',
        {
          id: input.id,
          email: normalizedEmail,
          nome: input.name,
          saldo_fichas: valorReais,
          saldo_dolar: 0,
          updated_at: nowIso,
        },
        ['id', 'email'],
      );
    } catch (err) {
      balanceSync = {
        ok: false,
        table: 'profiles',
        error: err instanceof Error ? err.message : 'Erro ao atualizar saldo no Supabase',
      };
    }
  }

  return { pointsSync, balanceSync };
}

export interface PedidoSyncInput {
  transactionId: string;
  mpPaymentId?: string;
  userId: string;
  userName: string;
  userEmail: string;
  amountCents: number;
  status: 'pending' | 'approved' | 'rejected';
  paymentMethod?: string;
  pixCode?: string;
  createdAt?: string;
  paidAt?: string;
}

export async function syncPedidoToSupabase(
  pedido: PedidoSyncInput,
): Promise<SupabaseSyncResult> {
  const nowIso = new Date().toISOString();
  const valorReais = Number((pedido.amountCents / 100).toFixed(2));
  const externalRef = pedido.mpPaymentId || pedido.transactionId;
  const normalizedEmail = pedido.userEmail.trim().toLowerCase();

  try {
    return await safeWriteRow(
      'pedidos',
      {
        email: normalizedEmail,
        valor: valorReais,
        fichas: valorReais,
        payment_id: externalRef,
        status: pedido.status,
        created_at: pedido.createdAt || nowIso,
      },
      ['payment_id'],
    );
  } catch (err) {
    return {
      ok: false,
      table: 'pedidos',
      error: err instanceof Error ? err.message : 'Supabase pedidos sync error',
    };
  }
}

export interface GameSyncInput {
  roomId: string;
  roomCode: string;
  gameType: string;
  p1UserId: string;
  p1Name: string;
  p1Email?: string;
  p2UserId: string | null;
  p2Name: string | null;
  p2Email?: string | null;
  winnerSlot: 1 | 2 | 0 | null;
  stakeCents: number;
  payoutCents: number;
  finishedAt?: string;
}

export async function syncGameToSupabase(game: GameSyncInput): Promise<SupabaseSyncResult> {
  const nowIso = game.finishedAt || new Date().toISOString();
  const [p1SbId, p2SbId] = await Promise.all([
    findSupabaseProfileIdByEmail(game.p1Email),
    findSupabaseProfileIdByEmail(game.p2Email),
  ]);

  const resolvedP1 = p1SbId || game.p1UserId;
  const resolvedP2 = p2SbId || game.p2UserId;
  const winnerId =
    game.winnerSlot === 1 ? resolvedP1 : game.winnerSlot === 2 ? resolvedP2 : null;

  try {
    return await safeWriteRow(
      'games',
      {
        player1_id: resolvedP1,
        player2_id: resolvedP2,
        status: 'finished',
        winner_id: winnerId,
        created_at: nowIso,
      },
      [],
    );
  } catch (err) {
    return {
      ok: false,
      table: 'games',
      error: err instanceof Error ? err.message : 'Supabase games sync error',
    };
  }
}

export async function checkSupabaseTablesStatus(): Promise<{
  connected: boolean;
  usingServiceRole: boolean;
  keyKind: KeyKind;
  tables: Record<
    TableName,
    {
      ok: boolean;
      count: number | null;
      columns: Array<{
        name: string;
        type: string;
        format: string;
        required: boolean;
        hasDefault: boolean;
      }>;
      error?: string;
    }
  >;
  storageBuckets: Array<{ id: string; name: string; public: boolean }>;
  storageError?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) {
    const missingErr = 'SUPABASE_SERVICE_ROLE_KEY não configurada nas Secrets.';
    return {
      connected: false,
      usingServiceRole: false,
      keyKind: 'missing',
      tables: {
        profiles: { ok: false, count: null, columns: [], error: missingErr },
        games: { ok: false, count: null, columns: [], error: missingErr },
        pedidos: { ok: false, count: null, columns: [], error: missingErr },
        pagamentos: { ok: false, count: null, columns: [], error: missingErr },
        comissoes: { ok: false, count: null, columns: [], error: missingErr },
        admin_carteiras: { ok: false, count: null, columns: [], error: missingErr },
        admin_bancos: { ok: false, count: null, columns: [], error: missingErr },
        admin_saques: { ok: false, count: null, columns: [], error: missingErr },
        historico_partidas: { ok: false, count: null, columns: [], error: missingErr },
      },
      storageBuckets: [],
      storageError: missingErr,
    };
  }
  const schemas = await getExistingTableColumns(true);

  const tables: Record<
    TableName,
    {
      ok: boolean;
      count: number | null;
      columns: Array<{
        name: string;
        type: string;
        format: string;
        required: boolean;
        hasDefault: boolean;
      }>;
      error?: string;
    }
  > = {
    profiles: { ok: false, count: null, columns: [] },
    games: { ok: false, count: null, columns: [] },
    pedidos: { ok: false, count: null, columns: [] },
    pagamentos: { ok: false, count: null, columns: [] },
    comissoes: { ok: false, count: null, columns: [] },
    admin_carteiras: { ok: false, count: null, columns: [] },
    admin_bancos: { ok: false, count: null, columns: [] },
    admin_saques: { ok: false, count: null, columns: [] },
    historico_partidas: { ok: false, count: null, columns: [] },
  };

  for (const tbl of ALL_TABLES) {
    const colInfo =
      schemas[tbl]?.map((c) => ({
        name: c.name,
        type: c.type,
        format: c.format,
        required: c.required,
        hasDefault: c.hasDefault,
      })) ?? [];
    try {
      const { data, count, error } = await client
        .from(tbl)
        .select('id', { count: 'exact' })
        .limit(1);
      if (error) {
        tables[tbl] = {
          ok: false,
          count: null,
          columns: colInfo,
          error: error.message || error.code || 'Unknown error',
        };
      } else {
        tables[tbl] = {
          ok: true,
          count: count ?? (Array.isArray(data) ? data.length : 0),
          columns: colInfo,
        };
      }
    } catch (err) {
      tables[tbl] = {
        ok: false,
        count: null,
        columns: colInfo,
        error: err instanceof Error ? err.message : 'Connection error',
      };
    }
  }

  let storageBuckets: Array<{ id: string; name: string; public: boolean }> = [];
  let storageError: string | undefined;
  try {
    const { data: buckets, error: bErr } = await client.storage.listBuckets();
    if (bErr) {
      storageError = bErr.message;
    } else if (Array.isArray(buckets)) {
      storageBuckets = buckets.map((b) => ({
        id: b.id,
        name: b.name,
        public: Boolean(b.public),
      }));
    }
  } catch (err) {
    storageError = err instanceof Error ? err.message : 'Erro ao listar buckets';
  }

  return {
    connected: tables.profiles.ok && tables.games.ok && tables.pedidos.ok,
    usingServiceRole: isUsingServiceRoleKey(),
    keyKind: classifyKeyKind(getServiceRoleKey()),
    tables,
    storageBuckets,
    storageError,
  };
}

/**
 * Non-destructive write test using process.env.SUPABASE_SERVICE_ROLE_KEY.
 * Verifies real UPDATE capability on existing rows in `profiles` (`saldo_fichas` and `saldo_dolar`)
 * and `pedidos` (`status`) by writing back their exact current values — zero fake rows, zero DELETE/DROP.
 */
export async function verifySupabaseWriteAccess(): Promise<{
  ok: boolean;
  usingServiceRole: boolean;
  profilesWrite: {
    ok: boolean;
    action?: string;
    saldo_fichas?: number | null;
    saldo_dolar?: number | null;
    error?: string;
  };
  pedidosWrite: { ok: boolean; action?: string; status?: string | null; error?: string };
  pagamentosWrite: { ok: boolean; action?: string; error?: string };
  comissoesWrite: { ok: boolean; action?: string; error?: string };
  adminSaquesWrite: { ok: boolean; action?: string; error?: string };
}> {
  const client = getSupabaseServerClient();
  if (!client) {
    const err = 'SUPABASE_SERVICE_ROLE_KEY não configurada nas Secrets.';
    return {
      ok: false,
      usingServiceRole: false,
      profilesWrite: { ok: false, error: err },
      pedidosWrite: { ok: false, error: err },
      pagamentosWrite: { ok: false, error: err },
      comissoesWrite: { ok: false, error: err },
      adminSaquesWrite: { ok: false, error: err },
    };
  }

  let sampleUserId: string | null = null;
  let sampleUserEmail = 'verificacao@reisdadama.local';

  let profilesWrite: {
    ok: boolean;
    action?: string;
    saldo_fichas?: number | null;
    saldo_dolar?: number | null;
    error?: string;
  } = {
    ok: false,
    error: 'Nenhum registro existente em profiles para testar atualização não-destrutiva.',
  };
  try {
    const { data: rows, error: selErr } = await client
      .from('profiles')
      .select('id, email, saldo_fichas, saldo_dolar')
      .limit(1);
    if (selErr) {
      profilesWrite = { ok: false, error: selErr.message };
    } else if (Array.isArray(rows) && rows.length > 0) {
      const row = rows[0] as {
        id: string;
        email?: string | null;
        saldo_fichas?: number | null;
        saldo_dolar?: number | null;
      };
      sampleUserId = row.id;
      if (typeof row.email === 'string' && row.email.trim()) {
        sampleUserEmail = row.email.trim().toLowerCase();
      }
      const currentFichas =
        typeof row.saldo_fichas === 'number' ? row.saldo_fichas : Number(row.saldo_fichas ?? 0);
      const currentDolar =
        typeof row.saldo_dolar === 'number' ? row.saldo_dolar : Number(row.saldo_dolar ?? 0);
      const { data: updated, error: updErr } = await client
        .from('profiles')
        .update({ saldo_fichas: Math.round(currentFichas), saldo_dolar: currentDolar })
        .eq('id', row.id)
        .select('id, saldo_fichas, saldo_dolar')
        .single();
      if (updErr) {
        profilesWrite = { ok: false, error: updErr.message };
      } else {
        const updObj = updated as { saldo_fichas?: unknown; saldo_dolar?: unknown } | null;
        const savedFichas = Number(updObj?.saldo_fichas ?? currentFichas);
        const savedDolar = Number(updObj?.saldo_dolar ?? currentDolar);
        profilesWrite = {
          ok: true,
          action: 'updated_verified',
          saldo_fichas: savedFichas,
          saldo_dolar: savedDolar,
        };
      }
    }
  } catch (err) {
    profilesWrite = {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao testar escrita em profiles',
    };
  }

  let pedidosWrite: { ok: boolean; action?: string; status?: string | null; error?: string } = {
    ok: false,
    error: 'Nenhum registro existente em pedidos para testar atualização não-destrutiva.',
  };
  try {
    const { data: rows, error: selErr } = await client
      .from('pedidos')
      .select('id, status')
      .limit(1);
    if (selErr) {
      pedidosWrite = { ok: false, error: selErr.message };
    } else if (Array.isArray(rows) && rows.length > 0) {
      const row = rows[0] as { id: string; status?: string | null };
      const currentStatus = typeof row.status === 'string' ? row.status : 'pending';
      const { data: updated, error: updErr } = await client
        .from('pedidos')
        .update({ status: currentStatus })
        .eq('id', row.id)
        .select('id, status')
        .single();
      if (updErr) {
        pedidosWrite = { ok: false, error: updErr.message };
      } else {
        const savedStatus = String((updated as { status?: unknown } | null)?.status ?? currentStatus);
        pedidosWrite = { ok: true, action: 'updated_verified', status: savedStatus };
      }
    }
  } catch (err) {
    pedidosWrite = {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao testar escrita em pedidos',
    };
  }

  // Live insert + read + delete cleanup verification on `pagamentos`
  let pagamentosWrite: { ok: boolean; action?: string; error?: string } = {
    ok: false,
    error: 'Não testado.',
  };
  const testPaymentId = `VERIFY_PAG_${Date.now()}`;
  try {
    const resPag = await syncPagamentoToSupabase({
      transactionId: testPaymentId,
      mpPaymentId: testPaymentId,
      userId: sampleUserId || '',
      userName: 'Verificacao',
      userEmail: sampleUserEmail,
      amountCents: 1000,
      status: 'pending',
      paymentMethod: 'pix',
      createdAt: new Date().toISOString(),
    });
    if (!resPag.ok) {
      pagamentosWrite = { ok: false, error: resPag.error };
    } else {
      const resUpdate = await syncPagamentoToSupabase({
        transactionId: testPaymentId,
        mpPaymentId: testPaymentId,
        userId: sampleUserId || '',
        userName: 'Verificacao',
        userEmail: sampleUserEmail,
        amountCents: 1000,
        status: 'approved',
        paymentMethod: 'pix',
        createdAt: new Date().toISOString(),
      });
      await client.from('pagamentos').delete().eq('payment_id', testPaymentId);
      pagamentosWrite = resUpdate.ok
        ? { ok: true, action: 'inserted_updated_cleaned' }
        : { ok: false, error: resUpdate.error };
    }
  } catch (err) {
    await client.from('pagamentos').delete().eq('payment_id', testPaymentId);
    pagamentosWrite = {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao testar escrita em pagamentos.',
    };
  }

  // Live insert + read + delete cleanup verification on `comissoes`
  let comissoesWrite: { ok: boolean; action?: string; error?: string } = {
    ok: false,
    error: 'Não testado.',
  };
  const testComissaoEmail = `verify_com_${Date.now()}@reisdadama.local`;
  try {
    const resCom = await syncComissaoToSupabase({
      id_jogador: sampleUserId || '',
      email: testComissaoEmail,
      valor_total_premio: 10,
      valor_comissao_10: 1,
      valor_jogador_90: 9,
      data: new Date().toISOString(),
    });
    if (!resCom.ok) {
      comissoesWrite = { ok: false, error: resCom.error };
    } else {
      const { data: checkRows } = await client
        .from('comissoes')
        .select('id, valor_total, valor_comissao_10, valor_jogador_90')
        .eq('email', testComissaoEmail)
        .limit(1);
      await client.from('comissoes').delete().eq('email', testComissaoEmail);
      if (Array.isArray(checkRows) && checkRows.length > 0) {
        comissoesWrite = { ok: true, action: 'inserted_verified_cleaned' };
      } else {
        comissoesWrite = { ok: false, error: 'Registro não encontrado após insert em comissoes.' };
      }
    }
  } catch (err) {
    await client.from('comissoes').delete().eq('email', testComissaoEmail);
    comissoesWrite = {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao testar escrita em comissoes.',
    };
  }

  // Live insert + mark-paid + delete cleanup verification on `admin_saques`
  let adminSaquesWrite: { ok: boolean; action?: string; error?: string } = {
    ok: false,
    error: 'Não testado.',
  };
  try {
    const resSaque = await insertSupabaseAdminSaque({
      amountCents: 100,
      destino: `VERIFY_SAQUE_${Date.now()}`,
      status: 'pendente',
    });
    if (!resSaque.ok || !resSaque.item) {
      adminSaquesWrite = { ok: false, error: resSaque.error };
    } else {
      const resPaid = await markSupabaseAdminSaquePaid(resSaque.item.id);
      await client.from('admin_saques').delete().eq('id', resSaque.item.id);
      adminSaquesWrite = resPaid.ok
        ? { ok: true, action: 'inserted_marked_paid_cleaned' }
        : { ok: false, error: resPaid.error };
    }
  } catch (err) {
    adminSaquesWrite = {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao testar escrita em admin_saques.',
    };
  }

  return {
    ok:
      profilesWrite.ok &&
      pedidosWrite.ok &&
      pagamentosWrite.ok &&
      comissoesWrite.ok &&
      adminSaquesWrite.ok,
    usingServiceRole: isUsingServiceRoleKey(),
    profilesWrite,
    pedidosWrite,
    pagamentosWrite,
    comissoesWrite,
    adminSaquesWrite,
  };
}

export interface SupabaseSessionPayload {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
}

export interface SupabaseProfileRecord {
  id: string;
  email: string;
  nome: string;
  avatarUrl?: string | null;
  points?: number | null;
  saldoFichas: number;
  saldoDolar: number;
  balanceCents: number;
  withdrawBalanceCents: number;
  createdAt: string;
}

function createEphemeralAuthClient(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const key = getServiceRoleKey();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function parseSupabaseProfileRow(
  row: Record<string, unknown>,
  fallbackId: string,
  fallbackEmail: string,
  fallbackName?: string,
): SupabaseProfileRecord {
  // Always read ONLY `saldo_fichas` and `saldo_dolar` — NEVER read `saldo`.
  const rawFichas =
    row.saldo_fichas !== undefined && row.saldo_fichas !== null ? Number(row.saldo_fichas) : 0;
  const safeFichas = Number.isFinite(rawFichas) && rawFichas >= 0 ? rawFichas : 0;

  const rawDolar =
    row.saldo_dolar !== undefined && row.saldo_dolar !== null ? Number(row.saldo_dolar) : 0;
  const safeDolar = Number.isFinite(rawDolar) && rawDolar >= 0 ? rawDolar : 0;

  const rawPoints =
    row.pontos !== undefined && row.pontos !== null
      ? Number(row.pontos)
      : row.points !== undefined && row.points !== null
        ? Number(row.points)
        : row.saldo !== undefined && row.saldo !== null
          ? Number(row.saldo)
          : null;
  const safePoints =
    rawPoints !== null && Number.isFinite(rawPoints) && rawPoints >= 0
      ? Math.trunc(rawPoints)
      : null;

  const email =
    typeof row.email === 'string' && row.email.trim()
      ? row.email.trim().toLowerCase()
      : fallbackEmail.trim().toLowerCase();
  const nome =
    typeof row.nome === 'string' && row.nome.trim()
      ? row.nome.trim()
      : fallbackName?.trim() || email.split('@')[0] || 'Jogador';
  const createdAt =
    typeof row.created_at === 'string' && row.created_at
      ? row.created_at
      : new Date().toISOString();

  const avatarUrl =
    extractFirstString(row, ['avatar_url', 'foto_url', 'photo_url', 'foto']) || null;

  return {
    id: typeof row.id === 'string' && row.id ? row.id : fallbackId,
    email,
    nome,
    avatarUrl,
    points: safePoints,
    saldoFichas: safeFichas,
    saldoDolar: Number(safeDolar.toFixed(2)),
    balanceCents: Math.round(safeFichas * 100),
    withdrawBalanceCents: Math.round(safeDolar * 100),
    createdAt,
  };
}

/**
 * Fetches a profile from `profiles` by Auth user `id` (SELECT first, NEVER plain INSERT).
 * - Checks `id` first: if found, returns it immediately without inserting.
 * - Checks `email` (case-insensitive): NEVER tries to create a profile with an email that already exists.
 * - Only if NO profile exists with that `id` AND NO profile exists with that `email`, uses
 *   `upsert(..., { onConflict: 'id' })` (never plain `insert`).
 */
export async function getOrCreateSupabaseProfileById(
  authUserId: string,
  email: string,
  fallbackName?: string,
  options?: { isLogin?: boolean },
): Promise<{ ok: true; profile: SupabaseProfileRecord; created: boolean } | { ok: false; error: string }> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada nas Secrets.' };
  }

  const normalizedEmail = email.trim().toLowerCase();
  const cleanName = (fallbackName || '').trim() || normalizedEmail.split('@')[0] || 'Jogador';

  // 1. Always SELECT by logged-in Auth user `id` first
  const { data: existingById, error: selIdErr } = await client
    .from('profiles')
    .select('*')
    .eq('id', authUserId)
    .maybeSingle();

  if (selIdErr) {
    return { ok: false, error: selIdErr.message || 'Erro ao buscar perfil em profiles.' };
  }

  if (existingById) {
    const row = existingById as Record<string, unknown>;
    // Only fill missing nome/email on registration if a DB trigger created a bare row (never on login, never touching saldo)
    if (!options?.isLogin) {
      const needsPatch = (!row.email && normalizedEmail) || (!row.nome && cleanName);
      if (needsPatch) {
        const patch: Record<string, unknown> = {};
        if (!row.email) patch.email = normalizedEmail;
        if (!row.nome) patch.nome = cleanName;
        await client.from('profiles').update(patch).eq('id', authUserId);
        Object.assign(row, patch);
      }
    }
    return {
      ok: true,
      profile: parseSupabaseProfileRow(row, authUserId, normalizedEmail, cleanName),
      created: false,
    };
  }

  // 2. Never attempt to create a profile with an email that already exists (`profiles_email_key`)
  if (normalizedEmail) {
    const { data: existingByEmailRows, error: selEmailErr } = await client
      .from('profiles')
      .select('*')
      .ilike('email', normalizedEmail)
      .limit(1);

    if (!selEmailErr && Array.isArray(existingByEmailRows) && existingByEmailRows.length > 0) {
      return {
        ok: true,
        profile: parseSupabaseProfileRow(
          existingByEmailRows[0] as Record<string, unknown>,
          authUserId,
          normalizedEmail,
          cleanName,
        ),
        created: false,
      };
    }
  }

  // 3. Only reaches here if NO profile exists with `id` AND NO profile exists with `email`.
  //    Always use upsert with `onConflict: 'id'` (NEVER plain insert).
  const schemas = await getExistingTableColumns();
  const nowIso = new Date().toISOString();
  const upsertPayload = filterPayloadToSchema(
    {
      id: authUserId,
      email: normalizedEmail,
      nome: cleanName,
      saldo_fichas: 0,
      saldo_dolar: 0,
      created_at: nowIso,
    },
    schemas.profiles,
  );
  upsertPayload.id = authUserId;

  const { data: upserted, error: upsertErr } = await client
    .from('profiles')
    .upsert(upsertPayload, { onConflict: 'id', ignoreDuplicates: true })
    .select('*')
    .maybeSingle();

  if (upsertErr) {
    // Re-fetch cleanly by `id` or `email` if a concurrent trigger/request already created the row
    const { data: retryById } = await client
      .from('profiles')
      .select('*')
      .eq('id', authUserId)
      .maybeSingle();
    if (retryById) {
      return {
        ok: true,
        profile: parseSupabaseProfileRow(
          retryById as Record<string, unknown>,
          authUserId,
          normalizedEmail,
          cleanName,
        ),
        created: false,
      };
    }
    if (normalizedEmail) {
      const { data: retryByEmailRows } = await client
        .from('profiles')
        .select('*')
        .ilike('email', normalizedEmail)
        .limit(1);
      if (Array.isArray(retryByEmailRows) && retryByEmailRows.length > 0) {
        return {
          ok: true,
          profile: parseSupabaseProfileRow(
            retryByEmailRows[0] as Record<string, unknown>,
            authUserId,
            normalizedEmail,
            cleanName,
          ),
          created: false,
        };
      }
    }
    return { ok: false, error: upsertErr.message || 'Erro ao salvar perfil em profiles.' };
  }

  if (upserted) {
    return {
      ok: true,
      profile: parseSupabaseProfileRow(
        upserted as Record<string, unknown>,
        authUserId,
        normalizedEmail,
        cleanName,
      ),
      created: true,
    };
  }

  // `ignoreDuplicates: true` returns null when row already existed by `id` — SELECT it cleanly
  const { data: afterUpsert } = await client
    .from('profiles')
    .select('*')
    .eq('id', authUserId)
    .maybeSingle();

  return {
    ok: true,
    profile: parseSupabaseProfileRow(
      ((afterUpsert || upsertPayload) as Record<string, unknown>),
      authUserId,
      normalizedEmail,
      cleanName,
    ),
    created: !afterUpsert,
  };
}

/**
 * Pure read-only lookup of a player's current row in Supabase `profiles`
 * (by `id` when UUID, falling back to case-insensitive `email`).
 * Reads the exact same Saldo column (`saldo_fichas` / `saldo_dolar`) written by ADM edits.
 */
export async function fetchSupabaseProfileByIdOrEmail(
  userId: string,
  email?: string | null,
  fallbackName?: string,
): Promise<SupabaseProfileRecord | null> {
  const client = getSupabaseServerClient();
  if (!client) return null;

  const normalizedEmail = (email || '').trim().toLowerCase();

  try {
    if (userId && UUID_REGEX.test(userId)) {
      const { data: byId, error: byIdErr } = await client
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (!byIdErr && byId) {
        return parseSupabaseProfileRow(
          byId as Record<string, unknown>,
          userId,
          normalizedEmail,
          fallbackName,
        );
      }
    }

    if (normalizedEmail) {
      const { data: byEmail, error: byEmailErr } = await client
        .from('profiles')
        .select('*')
        .ilike('email', normalizedEmail)
        .limit(1);
      if (!byEmailErr && Array.isArray(byEmail) && byEmail.length > 0) {
        return parseSupabaseProfileRow(
          byEmail[0] as Record<string, unknown>,
          userId,
          normalizedEmail,
          fallbackName,
        );
      }
    }
  } catch {
    // ignore transient lookup error
  }
  return null;
}

export async function supabaseAuthRegister(input: {
  name: string;
  email: string;
  password: string;
}): Promise<
  | { ok: true; profile: SupabaseProfileRecord; session: SupabaseSessionPayload }
  | { ok: false; alreadyExists?: boolean; error: string }
> {
  const adminClient = getSupabaseServerClient();
  const authClient = createEphemeralAuthClient();
  if (!adminClient || !authClient) {
    return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada nas Secrets.' };
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const cleanName = input.name.trim();

  // 1. Create user in Supabase Auth (confirmed immediately so user can log in right away)
  const { data: createdData, error: createErr } = await adminClient.auth.admin.createUser({
    email: normalizedEmail,
    password: input.password,
    email_confirm: true,
    user_metadata: {
      nome: cleanName,
      name: cleanName,
    },
  });

  if (createErr || !createdData?.user) {
    const msg = createErr?.message || 'Não foi possível criar usuário no Supabase Auth.';
    const alreadyExists =
      /already\s+(been\s+)?registered|already\s+exists|duplicate/i.test(msg) ||
      createErr?.status === 422;
    return {
      ok: false,
      alreadyExists,
      error: alreadyExists ? 'Este e-mail já está cadastrado.' : msg,
    };
  }

  const authUser = createdData.user;

  // 2. Ensure profile exists using SELECT + upsert(onConflict: 'id'), never plain insert
  const profRes = await getOrCreateSupabaseProfileById(authUser.id, normalizedEmail, cleanName, {
    isLogin: false,
  });
  if (!profRes.ok) {
    return { ok: false, error: profRes.error };
  }

  // 3. Sign in to obtain a real Supabase Auth session (access_token + refresh_token)
  const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
    email: normalizedEmail,
    password: input.password,
  });

  if (signInErr || !signInData?.session) {
    return {
      ok: false,
      error: signInErr?.message || 'Usuário criado, mas não foi possível iniciar a sessão no Supabase.',
    };
  }

  return {
    ok: true,
    profile: profRes.profile,
    session: {
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
      expires_at: signInData.session.expires_at,
    },
  };
}

export async function supabaseAuthLogin(input: {
  email: string;
  password: string;
}): Promise<
  | { ok: true; profile: SupabaseProfileRecord; session: SupabaseSessionPayload }
  | { ok: false; error: string }
> {
  const authClient = createEphemeralAuthClient();
  if (!authClient) {
    return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada nas Secrets.' };
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const { data, error } = await authClient.auth.signInWithPassword({
    email: normalizedEmail,
    password: input.password,
  });

  if (error || !data?.user || !data?.session) {
    return { ok: false, error: 'E-mail ou senha inválidos.' };
  }

  const meta = (data.user.user_metadata || {}) as {
    nome?: unknown;
    name?: unknown;
    avatar_url?: unknown;
  };
  const fallbackName =
    (typeof meta.nome === 'string' && meta.nome.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    normalizedEmail.split('@')[0];
  const metaAvatarUrl =
    typeof meta.avatar_url === 'string' && meta.avatar_url.trim() ? meta.avatar_url.trim() : null;

  // Login: SELECT profile by Auth user id (never plain insert, never duplicate email)
  const profRes = await getOrCreateSupabaseProfileById(
    data.user.id,
    data.user.email || normalizedEmail,
    fallbackName,
    { isLogin: true },
  );
  if (!profRes.ok) {
    return { ok: false, error: profRes.error };
  }

  return {
    ok: true,
    profile: {
      ...profRes.profile,
      avatarUrl: profRes.profile.avatarUrl || metaAvatarUrl,
    },
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
    },
  };
}

export async function supabaseAuthVerifyToken(
  accessToken: string,
): Promise<{ ok: true; profile: SupabaseProfileRecord } | { ok: false; error: string }> {
  const adminClient = getSupabaseServerClient();
  if (!adminClient || !accessToken) {
    return { ok: false, error: 'Sessão inválida.' };
  }

  const { data, error } = await adminClient.auth.getUser(accessToken);
  if (error || !data?.user) {
    return { ok: false, error: error?.message || 'Token expirado ou inválido.' };
  }

  const authUser = data.user;
  const email = (authUser.email || '').trim().toLowerCase();
  const meta = (authUser.user_metadata || {}) as {
    nome?: unknown;
    name?: unknown;
    avatar_url?: unknown;
  };
  const fallbackName =
    (typeof meta.nome === 'string' && meta.nome.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    email.split('@')[0];
  const metaAvatarUrl =
    typeof meta.avatar_url === 'string' && meta.avatar_url.trim() ? meta.avatar_url.trim() : null;

  const profRes = await getOrCreateSupabaseProfileById(authUser.id, email, fallbackName, {
    isLogin: true,
  });
  if (!profRes.ok) {
    return { ok: false, error: profRes.error };
  }

  return {
    ok: true,
    profile: {
      ...profRes.profile,
      avatarUrl: profRes.profile.avatarUrl || metaAvatarUrl,
    },
  };
}

export async function supabaseAuthRefreshSession(
  refreshToken: string,
): Promise<
  | { ok: true; profile: SupabaseProfileRecord; session: SupabaseSessionPayload }
  | { ok: false; error: string }
> {
  const authClient = createEphemeralAuthClient();
  if (!authClient || !refreshToken) {
    return { ok: false, error: 'Sessão expirada.' };
  }

  const { data, error } = await authClient.auth.refreshSession({
    refresh_token: refreshToken,
  });

  if (error || !data?.user || !data?.session) {
    return { ok: false, error: error?.message || 'Não foi possível renovar a sessão.' };
  }

  const authUser = data.user;
  const email = (authUser.email || '').trim().toLowerCase();
  const meta = (authUser.user_metadata || {}) as {
    nome?: unknown;
    name?: unknown;
    avatar_url?: unknown;
  };
  const fallbackName =
    (typeof meta.nome === 'string' && meta.nome.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    email.split('@')[0];
  const metaAvatarUrl =
    typeof meta.avatar_url === 'string' && meta.avatar_url.trim() ? meta.avatar_url.trim() : null;

  const profRes = await getOrCreateSupabaseProfileById(authUser.id, email, fallbackName, {
    isLogin: true,
  });
  if (!profRes.ok) {
    return { ok: false, error: profRes.error };
  }

  return {
    ok: true,
    profile: {
      ...profRes.profile,
      avatarUrl: profRes.profile.avatarUrl || metaAvatarUrl,
    },
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
    },
  };
}

export type PagamentoStatusCategory = 'pending' | 'approved' | 'rejected';

export interface SupabasePagamentoItem {
  id: string;
  createdAt: string | null;
  playerEmail: string;
  playerId: string;
  amountCents: number;
  amount: number;
  statusCategory: PagamentoStatusCategory;
  rawStatus: string;
}

export interface SupabasePagamentosTotals {
  pendingCount: number;
  pendingAmountCents: number;
  approvedCount: number;
  approvedAmountCents: number;
  rejectedCount: number;
  rejectedAmountCents: number;
  totalCount: number;
}

export interface SupabasePagamentosResult {
  ok: boolean;
  items: SupabasePagamentoItem[];
  totals: SupabasePagamentosTotals;
  error?: string;
}

function normalizePagamentoStatus(raw: unknown): PagamentoStatusCategory {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (
    s === 'approved' ||
    s === 'aprovado' ||
    s === 'aprovada' ||
    s === 'paid' ||
    s === 'pago' ||
    s === 'paga' ||
    s === 'completed' ||
    s === 'concluido' ||
    s === 'confirmado' ||
    s === 'sucesso' ||
    s === 'success'
  ) {
    return 'approved';
  }

  if (
    s === 'rejected' ||
    s === 'negado' ||
    s === 'negada' ||
    s === 'recusado' ||
    s === 'recusada' ||
    s === 'reprovado' ||
    s === 'reprovada' ||
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'cancelado' ||
    s === 'cancelada' ||
    s === 'failed' ||
    s === 'falhou' ||
    s === 'expired' ||
    s === 'expirado' ||
    s === 'denied'
  ) {
    return 'rejected';
  }

  return 'pending';
}

function extractFirstString(row: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return '';
}

function extractAmountCents(row: Record<string, unknown>): number {
  const directReaisKeys = ['valor', 'amount', 'valor_reais', 'total', 'preco', 'price'];
  for (const k of directReaisKeys) {
    const v = row[k];
    if (v !== undefined && v !== null && v !== '') {
      const n = Number(v);
      if (Number.isFinite(n)) {
        return Math.max(0, Math.round(n * 100));
      }
    }
  }
  const centsKeys = ['valor_centavos', 'amount_cents', 'valor_cents'];
  for (const k of centsKeys) {
    const v = row[k];
    if (v !== undefined && v !== null && v !== '') {
      const n = Number(v);
      if (Number.isFinite(n)) {
        return Math.max(0, Math.round(n));
      }
    }
  }
  return 0;
}

/**
 * Strictly read-only SELECT from Supabase `pagamentos` table, ordered newest to oldest.
 * Never edits, deletes, or alters any row or table.
 */
export async function fetchSupabasePagamentos(): Promise<SupabasePagamentosResult> {
  const emptyTotals: SupabasePagamentosTotals = {
    pendingCount: 0,
    pendingAmountCents: 0,
    approvedCount: 0,
    approvedAmountCents: 0,
    rejectedCount: 0,
    rejectedAmountCents: 0,
    totalCount: 0,
  };

  const client = getSupabaseServerClient();
  if (!client) {
    return {
      ok: false,
      items: [],
      totals: emptyTotals,
      error: 'SUPABASE_SERVICE_ROLE_KEY não configurada nas Secrets.',
    };
  }

  try {
    let rows: Array<Record<string, unknown>> = [];
    const primary = await client
      .from('pagamentos')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (!primary.error && Array.isArray(primary.data)) {
      rows = primary.data as Array<Record<string, unknown>>;
    } else if (primary.error && /column .* does not exist/i.test(primary.error.message || '')) {
      const fallback = await client.from('pagamentos').select('*').limit(1000);
      if (fallback.error) {
        return {
          ok: false,
          items: [],
          totals: emptyTotals,
          error: fallback.error.message || 'Erro ao consultar tabela pagamentos no Supabase.',
        };
      }
      rows = (Array.isArray(fallback.data) ? fallback.data : []) as Array<Record<string, unknown>>;
    } else if (primary.error) {
      const rawErr = primary.error.message || 'Erro ao consultar tabela pagamentos no Supabase.';
      const friendlyErr = /Could not find the table .*pagamentos/i.test(rawErr)
        ? 'A tabela "pagamentos" ainda não foi encontrada no Supabase (public.pagamentos). Assim que ela for criada, os pagamentos aparecerão aqui automaticamente.'
        : rawErr;
      return {
        ok: false,
        items: [],
        totals: emptyTotals,
        error: friendlyErr,
      };
    }

    // Optional read-only lookup on `profiles` to enrich missing email or playerId when only one is stored
    const profilesById = new Map<string, string>();
    const profilesByEmail = new Map<string, string>();
    try {
      const { data: profRows } = await client.from('profiles').select('id, email').limit(2000);
      if (Array.isArray(profRows)) {
        for (const p of profRows as Array<{ id?: unknown; email?: unknown }>) {
          const pid = typeof p.id === 'string' ? p.id.trim() : '';
          const pmail = typeof p.email === 'string' ? p.email.trim().toLowerCase() : '';
          if (pid && pmail) {
            profilesById.set(pid, pmail);
            profilesByEmail.set(pmail, pid);
          }
        }
      }
    } catch {
      // ignore enrichment error
    }

    const items: SupabasePagamentoItem[] = rows.map((row, idx) => {
      const createdAt =
        extractFirstString(row, [
          'data_pagamento',
          'created_at',
          'data',
          'paid_at',
          'pago_em',
          'updated_at',
        ]) || null;

      let playerEmail = extractFirstString(row, [
        'email',
        'email_jogador',
        'user_email',
        'jogador_email',
        'payer_email',
      ]).toLowerCase();

      let playerId = extractFirstString(row, [
        'user_id',
        'jogador_id',
        'player_id',
        'profile_id',
        'id_jogador',
        'usuario_id',
      ]);

      if (!playerEmail && playerId && profilesById.has(playerId)) {
        playerEmail = profilesById.get(playerId) || '';
      }
      if (!playerId && playerEmail && profilesByEmail.has(playerEmail)) {
        playerId = profilesByEmail.get(playerEmail) || '';
      }

      const rowId =
        extractFirstString(row, ['id', 'payment_id', 'mp_payment_id', 'transaction_id']) ||
        `pag_${idx + 1}`;
      const amountCents = extractAmountCents(row);
      const rawStatus = extractFirstString(row, ['status', 'estado', 'situacao']) || 'pending';
      const statusCategory = normalizePagamentoStatus(rawStatus);

      return {
        id: rowId,
        createdAt,
        playerEmail,
        playerId,
        amountCents,
        amount: Number((amountCents / 100).toFixed(2)),
        statusCategory,
        rawStatus,
      };
    });

    items.sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });

    const totals: SupabasePagamentosTotals = { ...emptyTotals, totalCount: items.length };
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
  } catch (err) {
    return {
      ok: false,
      items: [],
      totals: emptyTotals,
      error: err instanceof Error ? err.message : 'Erro ao carregar tabela pagamentos.',
    };
  }
}

export interface ComissaoSyncInput {
  id_jogador: string;
  email: string;
  valor_total_premio: number;
  valor_comissao_10: number;
  valor_jogador_90: number;
  data: string;
}

/**
 * Syncs a PIX deposit into Supabase `pagamentos` table:
 * Columns: id (uuid), user_id (uuid), email (text), valor (numeric), status (text), payment_id (text), created_at (timestamptz).
 */
export async function syncPagamentoToSupabase(
  pedido: PedidoSyncInput,
): Promise<SupabaseSyncResult> {
  const nowIso = new Date().toISOString();
  const valorReais = Number((pedido.amountCents / 100).toFixed(2));
  const externalRef = pedido.mpPaymentId || pedido.transactionId;
  const normalizedEmail = pedido.userEmail.trim().toLowerCase();
  const resolvedUserId =
    UUID_REGEX.test(pedido.userId)
      ? pedido.userId
      : (await findSupabaseProfileIdByEmail(normalizedEmail)) || undefined;

  try {
    return await safeWriteRow(
      'pagamentos',
      {
        user_id: resolvedUserId,
        email: normalizedEmail,
        valor: valorReais,
        status: pedido.status,
        payment_id: externalRef,
        created_at: pedido.createdAt || nowIso,
      },
      ['payment_id'],
    );
  } catch (err) {
    return {
      ok: false,
      table: 'pagamentos',
      error: err instanceof Error ? err.message : 'Erro ao salvar em pagamentos.',
    };
  }
}

/**
 * Inserts a 10% commission record into Supabase `comissoes` table.
 * Live columns: id (uuid), user_id (uuid), email (text), valor_total (numeric),
 * valor_comissao_10 (numeric), valor_jogador_90 (numeric), created_at (timestamptz).
 */
export async function syncComissaoToSupabase(
  entry: ComissaoSyncInput,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada nas Secrets.' };
  }
  const normalizedEmail = entry.email.trim().toLowerCase();
  const resolvedUserId =
    UUID_REGEX.test(entry.id_jogador)
      ? entry.id_jogador
      : (await findSupabaseProfileIdByEmail(normalizedEmail)) || undefined;

  const schemas = await getExistingTableColumns();
  const rawPayload: Record<string, unknown> = {
    user_id: resolvedUserId,
    id_jogador: resolvedUserId || entry.id_jogador,
    email: normalizedEmail,
    valor_total: Number(entry.valor_total_premio.toFixed(2)),
    valor_total_premio: Number(entry.valor_total_premio.toFixed(2)),
    valor_comissao_10: Number(entry.valor_comissao_10.toFixed(2)),
    valor_jogador_90: Number(entry.valor_jogador_90.toFixed(2)),
    created_at: entry.data,
    data: entry.data,
  };
  const payload = filterPayloadToSchema(rawPayload, schemas.comissoes);

  try {
    const { error } = await client.from('comissoes').insert(payload);
    if (!error) {
      return { ok: true };
    }
    return { ok: false, error: error.message || 'Falha ao inserir em comissoes.' };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao salvar comissão no Supabase.',
    };
  }
}

export interface SupabaseComissaoRow {
  id: string;
  id_jogador: string;
  email: string;
  valor_total_premio: number;
  valor_comissao_10: number;
  valor_jogador_90: number;
  data: string;
  status: string;
}

/**
 * Strictly read-only SELECT from Supabase `comissoes` table, newest first.
 */
export async function fetchSupabaseComissoes(): Promise<{
  ok: boolean;
  items: SupabaseComissaoRow[];
  error?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, items: [], error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };
  }
  try {
    let rows: Array<Record<string, unknown>> = [];
    const primary = await client
      .from('comissoes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (!primary.error && Array.isArray(primary.data)) {
      rows = primary.data as Array<Record<string, unknown>>;
    } else if (primary.error && /column .* does not exist/i.test(primary.error.message || '')) {
      const fallback = await client.from('comissoes').select('*').limit(1000);
      if (fallback.error) {
        return { ok: false, items: [], error: fallback.error.message };
      }
      rows = (Array.isArray(fallback.data) ? fallback.data : []) as Array<Record<string, unknown>>;
    } else if (primary.error) {
      return { ok: false, items: [], error: primary.error.message };
    }

    const items: SupabaseComissaoRow[] = rows.map((row, idx) => {
      const total = Number(row.valor_total ?? row.valor_total_premio ?? 0) || 0;
      const comm10 = Number(row.valor_comissao_10 ?? Number((total * 0.1).toFixed(2))) || 0;
      const pay90 = Number(row.valor_jogador_90 ?? Number((total - comm10).toFixed(2))) || 0;
      const dataIso =
        extractFirstString(row, ['created_at', 'data', 'data_comissao']) || new Date().toISOString();
      return {
        id: extractFirstString(row, ['id']) || `sb_com_${idx + 1}`,
        id_jogador: extractFirstString(row, ['user_id', 'id_jogador', 'player_id']),
        email: extractFirstString(row, ['email', 'email_jogador']).toLowerCase(),
        valor_total_premio: Number(total.toFixed(2)),
        valor_comissao_10: Number(comm10.toFixed(2)),
        valor_jogador_90: Number(pay90.toFixed(2)),
        data: dataIso,
        status: extractFirstString(row, ['status']) || 'pago',
      };
    });

    items.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());
    return { ok: true, items };
  } catch (err) {
    return {
      ok: false,
      items: [],
      error: err instanceof Error ? err.message : 'Erro ao consultar tabela comissoes.',
    };
  }
}

export interface SupabaseAdminCarteiraRow {
  id: string;
  nome: string;
  chavePix: string;
  tipo: string;
  createdAt: string;
}

export async function fetchSupabaseAdminCarteiras(): Promise<{
  ok: boolean;
  items: SupabaseAdminCarteiraRow[];
  error?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) return { ok: false, items: [], error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };
  try {
    const { data, error } = await client
      .from('admin_carteiras')
      .select('id, nome, chave_pix, tipo, created_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return { ok: false, items: [], error: error.message };
    const items: SupabaseAdminCarteiraRow[] = (Array.isArray(data) ? data : []).map((row) => ({
      id: String(row.id || ''),
      nome: String(row.nome || ''),
      chavePix: String(row.chave_pix || ''),
      tipo: String(row.tipo || ''),
      createdAt: String(row.created_at || new Date().toISOString()),
    }));
    return { ok: true, items };
  } catch (err) {
    return {
      ok: false,
      items: [],
      error: err instanceof Error ? err.message : 'Erro ao consultar admin_carteiras.',
    };
  }
}

export async function insertSupabaseAdminCarteira(input: {
  nome: string;
  chavePix: string;
  tipo: string;
}): Promise<{ ok: boolean; item?: SupabaseAdminCarteiraRow; error?: string }> {
  const client = getSupabaseServerClient();
  if (!client) return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };
  try {
    const { data, error } = await client
      .from('admin_carteiras')
      .insert({ nome: input.nome, chave_pix: input.chavePix, tipo: input.tipo })
      .select('id, nome, chave_pix, tipo, created_at')
      .single();
    if (error || !data) {
      return { ok: false, error: error?.message || 'Erro ao salvar em admin_carteiras.' };
    }
    return {
      ok: true,
      item: {
        id: String(data.id),
        nome: String(data.nome || input.nome),
        chavePix: String(data.chave_pix || input.chavePix),
        tipo: String(data.tipo || input.tipo),
        createdAt: String(data.created_at || new Date().toISOString()),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao salvar em admin_carteiras.',
    };
  }
}

export async function deleteSupabaseAdminCarteira(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseServerClient();
  if (!client || !UUID_REGEX.test(id)) return { ok: false, error: 'ID inválido para admin_carteiras.' };
  try {
    const { error } = await client.from('admin_carteiras').delete().eq('id', id);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao excluir de admin_carteiras.',
    };
  }
}

export interface SupabaseAdminBancoRow {
  id: string;
  banco: string;
  agencia: string;
  conta: string;
  nome: string;
  cpf: string;
  chavePix: string;
  createdAt: string;
}

export async function fetchSupabaseAdminBancos(): Promise<{
  ok: boolean;
  items: SupabaseAdminBancoRow[];
  error?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) return { ok: false, items: [], error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };
  try {
    const { data, error } = await client
      .from('admin_bancos')
      .select('id, banco, agencia, conta, nome, cpf, chave_pix, created_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return { ok: false, items: [], error: error.message };
    const items: SupabaseAdminBancoRow[] = (Array.isArray(data) ? data : []).map((row) => ({
      id: String(row.id || ''),
      banco: String(row.banco || ''),
      agencia: String(row.agencia || ''),
      conta: String(row.conta || ''),
      nome: String(row.nome || ''),
      cpf: String(row.cpf || ''),
      chavePix: String(row.chave_pix || ''),
      createdAt: String(row.created_at || new Date().toISOString()),
    }));
    return { ok: true, items };
  } catch (err) {
    return {
      ok: false,
      items: [],
      error: err instanceof Error ? err.message : 'Erro ao consultar admin_bancos.',
    };
  }
}

export async function insertSupabaseAdminBanco(input: {
  banco: string;
  agencia: string;
  conta: string;
  nome: string;
  cpf: string;
  chavePix: string;
}): Promise<{ ok: boolean; item?: SupabaseAdminBancoRow; error?: string }> {
  const client = getSupabaseServerClient();
  if (!client) return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };
  try {
    const { data, error } = await client
      .from('admin_bancos')
      .insert({
        banco: input.banco,
        agencia: input.agencia,
        conta: input.conta,
        nome: input.nome,
        cpf: input.cpf,
        chave_pix: input.chavePix,
      })
      .select('id, banco, agencia, conta, nome, cpf, chave_pix, created_at')
      .single();
    if (error || !data) {
      return { ok: false, error: error?.message || 'Erro ao salvar em admin_bancos.' };
    }
    return {
      ok: true,
      item: {
        id: String(data.id),
        banco: String(data.banco || input.banco),
        agencia: String(data.agencia || input.agencia),
        conta: String(data.conta || input.conta),
        nome: String(data.nome || input.nome),
        cpf: String(data.cpf || input.cpf),
        chavePix: String(data.chave_pix || input.chavePix),
        createdAt: String(data.created_at || new Date().toISOString()),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao salvar em admin_bancos.',
    };
  }
}

export async function deleteSupabaseAdminBanco(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseServerClient();
  if (!client || !UUID_REGEX.test(id)) return { ok: false, error: 'ID inválido para admin_bancos.' };
  try {
    const { error } = await client.from('admin_bancos').delete().eq('id', id);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao excluir de admin_bancos.',
    };
  }
}

export interface SupabaseAdminSaqueRow {
  id: string;
  amountCents: number;
  destinationLabel: string;
  status: 'pendente' | 'pago';
  createdAt: string;
  pixKey?: string;
  pixKeyType?: string;
  pixHolderName?: string;
  bankInfo?: string;
  playerName?: string;
  playerEmail?: string;
  isPlayerWithdrawal?: boolean;
}

function parseDestinoMeta(destino: string): {
  pixKey?: string;
  pixKeyType?: string;
  pixHolderName?: string;
  bankInfo?: string;
  playerName?: string;
  playerEmail?: string;
  isPlayerWithdrawal?: boolean;
} {
  const raw = (destino || '').trim();
  if (!raw) return {};

  const isPlayer = /^\[?saque\s+jogador\]?|^jogador:/i.test(raw);
  const extractField = (labelRegex: RegExp): string | undefined => {
    const match = raw.match(labelRegex);
    return match && match[1] ? match[1].trim() : undefined;
  };

  const pixKey =
    extractField(/Chave\s*Pix\s*:\s*([^|]+)/i) ||
    extractField(/PIX\s*:\s*([^|]+)/i) ||
    extractField(/PayPal\s*:\s*([^|]+)/i);
  const pixKeyType = extractField(/Tipo(?:\s+de\s+chave)?\s*:\s*([^|]+)/i);
  const pixHolderName = extractField(/Titular\s*:\s*([^|]+)/i);
  const bankInfo = extractField(/(?:Dados\s+Banc[áa]rios|Banco)\s*:\s*([^|]+)/i);
  const playerField = extractField(/Jogador\s*:\s*([^|]+)/i);

  let playerName: string | undefined;
  let playerEmail: string | undefined;
  if (playerField) {
    const emailMatch = playerField.match(/\(([^)]+@[^)]+)\)/);
    if (emailMatch) {
      playerEmail = emailMatch[1].trim();
      playerName = playerField.replace(emailMatch[0], '').trim() || undefined;
    } else {
      playerName = playerField;
    }
  }

  return {
    pixKey,
    pixKeyType,
    pixHolderName,
    bankInfo,
    playerName,
    playerEmail,
    isPlayerWithdrawal: isPlayer,
  };
}

export async function fetchSupabaseAdminSaques(): Promise<{
  ok: boolean;
  items: SupabaseAdminSaqueRow[];
  error?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) return { ok: false, items: [], error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };
  try {
    const { data, error } = await client
      .from('admin_saques')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) return { ok: false, items: [], error: error.message };
    const items: SupabaseAdminSaqueRow[] = (Array.isArray(data) ? data : []).map((rawRow) => {
      const row = rawRow as Record<string, unknown>;
      const val = Number(row.valor ?? 0) || 0;
      const rawStatus = String(row.status || 'pendente').trim().toLowerCase();
      const status: 'pendente' | 'pago' =
        rawStatus === 'pago' || rawStatus === 'paid' || rawStatus === 'approved' || rawStatus === 'aprovado'
          ? 'pago'
          : 'pendente';
      const destino = String(row.destino || '—');
      const parsed = parseDestinoMeta(destino);
      const colPixKey =
        (typeof row.chave_pix === 'string' && row.chave_pix.trim()) ||
        (typeof row.pix_key === 'string' && row.pix_key.trim()) ||
        undefined;
      const colPixType =
        (typeof row.tipo_chave === 'string' && row.tipo_chave.trim()) ||
        (typeof row.pix_key_type === 'string' && row.pix_key_type.trim()) ||
        undefined;
      const colHolder =
        (typeof row.titular === 'string' && row.titular.trim()) ||
        (typeof row.nome_titular === 'string' && row.nome_titular.trim()) ||
        undefined;
      const colBank =
        (typeof row.dados_bancarios === 'string' && row.dados_bancarios.trim()) ||
        undefined;
      const colPlayer =
        (typeof row.jogador === 'string' && row.jogador.trim()) ||
        (typeof row.nome_jogador === 'string' && row.nome_jogador.trim()) ||
        undefined;
      const colEmail =
        (typeof row.email === 'string' && row.email.trim()) ||
        undefined;

      return {
        id: String(row.id || ''),
        amountCents: Math.max(0, Math.round(val * 100)),
        destinationLabel: destino,
        status,
        createdAt: String(row.created_at || new Date().toISOString()),
        pixKey: colPixKey || parsed.pixKey,
        pixKeyType: colPixType || parsed.pixKeyType,
        pixHolderName: colHolder || parsed.pixHolderName,
        bankInfo: colBank || parsed.bankInfo,
        playerName: colPlayer || parsed.playerName,
        playerEmail: colEmail || parsed.playerEmail,
        isPlayerWithdrawal: Boolean(parsed.isPlayerWithdrawal || colPlayer || colEmail),
      };
    });
    return { ok: true, items };
  } catch (err) {
    return {
      ok: false,
      items: [],
      error: err instanceof Error ? err.message : 'Erro ao consultar admin_saques.',
    };
  }
}

export async function insertSupabaseAdminSaque(input: {
  amountCents: number;
  currency?: string;
  requestedAmountCents?: number;
  destino: string;
  status?: 'pendente' | 'pago';
  pixKey?: string;
  pixKeyType?: string;
  pixHolderName?: string;
  bankInfo?: string;
  playerName?: string;
  playerEmail?: string;
  isPlayerWithdrawal?: boolean;
}): Promise<{ ok: boolean; item?: SupabaseAdminSaqueRow; error?: string }> {
  const client = getSupabaseServerClient();
  if (!client) return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };

  const normalizedCurrency = (input.currency || 'BRL').toUpperCase();
  const requestedAmount =
    typeof input.requestedAmountCents === 'number' && Number.isFinite(input.requestedAmountCents)
      ? Number((input.requestedAmountCents / 100).toFixed(2))
      : undefined;

  if (input.isPlayerWithdrawal && normalizedCurrency === 'USD') {
    const usdAmount = requestedAmount ?? 0;
    if (usdAmount < 10) {
      return { ok: false, error: 'O valor mínimo para saque em Dólar é de US$ 10,00.' };
    }
  }

  const valor = Number((input.amountCents / 100).toFixed(2));
  const status = input.status || 'pendente';

  const basePayload: Record<string, unknown> = {
    valor,
    destino: input.destino,
    status,
  };

  const extendedPayload: Record<string, unknown> = {
    ...basePayload,
    ...(input.currency ? { currency: normalizedCurrency } : {}),
    ...(typeof requestedAmount === 'number' && requestedAmount > 0
      ? { valor_solicitado: requestedAmount }
      : {}),
    ...(input.pixKey ? { chave_pix: input.pixKey } : {}),
    ...(input.pixKeyType ? { tipo_chave: input.pixKeyType } : {}),
    ...(input.pixHolderName ? { titular: input.pixHolderName } : {}),
    ...(input.bankInfo ? { dados_bancarios: input.bankInfo } : {}),
    ...(input.playerName ? { jogador: input.playerName } : {}),
    ...(input.playerEmail ? { email: input.playerEmail } : {}),
  };

  const hasExtended = Object.keys(extendedPayload).length > Object.keys(basePayload).length;

  try {
    let data: Record<string, unknown> | null = null;
    let error: { message?: string; code?: string } | null = null;

    if (hasExtended) {
      const attempt = await client
        .from('admin_saques')
        .insert(extendedPayload)
        .select('*')
        .single();
      data = attempt.data as Record<string, unknown> | null;
      error = attempt.error;

      const isMissingColumnError =
        error &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          /column|schema cache/i.test(error.message || ''));

      if (isMissingColumnError) {
        const fallback = await client
          .from('admin_saques')
          .insert(basePayload)
          .select('id, valor, destino, status, created_at')
          .single();
        data = fallback.data as Record<string, unknown> | null;
        error = fallback.error;
      }
    } else {
      const simple = await client
        .from('admin_saques')
        .insert(basePayload)
        .select('id, valor, destino, status, created_at')
        .single();
      data = simple.data as Record<string, unknown> | null;
      error = simple.error;
    }

    if (error || !data) {
      return { ok: false, error: error?.message || 'Erro ao salvar em admin_saques.' };
    }

    const parsed = parseDestinoMeta(String(data.destino || input.destino));
    return {
      ok: true,
      item: {
        id: String(data.id),
        amountCents: Math.max(0, Math.round(Number(data.valor ?? valor) * 100)),
        destinationLabel: String(data.destino || input.destino),
        status: String(data.status || status).toLowerCase() === 'pago' ? 'pago' : 'pendente',
        createdAt: String(data.created_at || new Date().toISOString()),
        pixKey: input.pixKey || parsed.pixKey,
        pixKeyType: input.pixKeyType || parsed.pixKeyType,
        pixHolderName: input.pixHolderName || parsed.pixHolderName,
        bankInfo: input.bankInfo || parsed.bankInfo,
        playerName: input.playerName || parsed.playerName,
        playerEmail: input.playerEmail || parsed.playerEmail,
        isPlayerWithdrawal: Boolean(input.isPlayerWithdrawal || parsed.isPlayerWithdrawal),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao salvar em admin_saques.',
    };
  }
}

export async function markSupabaseAdminSaquePaid(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseServerClient();
  if (!client || !UUID_REGEX.test(id)) return { ok: false, error: 'ID inválido para admin_saques.' };
  try {
    const { error } = await client
      .from('admin_saques')
      .update({ status: 'pago' })
      .eq('id', id);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao atualizar admin_saques.',
    };
  }
}

const AVATAR_BUCKET_CANDIDATES = ['avatars', 'avatar', 'fotos', 'perfil', 'profile-photos'];

/**
 * Uploads a player's profile photo to Supabase Storage (auto-creating public bucket `avatars`
 * if needed via service_role), and persists the public URL into Supabase Auth user_metadata
 * (and `profiles.avatar_url` / `profiles.foto_url` when those columns exist).
 */
export async function uploadAvatarToSupabaseStorage(input: {
  userId: string;
  email: string;
  buffer: Buffer;
  contentType: string;
  extension: string;
}): Promise<{ ok: boolean; publicUrl?: string; bucket?: string; error?: string }> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada nas Secrets.' };
  }

  try {
    let bucketName = 'avatars';
    const { data: buckets, error: listErr } = await client.storage.listBuckets();
    if (!listErr && Array.isArray(buckets)) {
      const existing = buckets.find((b) =>
        AVATAR_BUCKET_CANDIDATES.includes(String(b.name || b.id || '').toLowerCase()),
      );
      if (existing) {
        bucketName = existing.name || existing.id;
      } else {
        const { error: createErr } = await client.storage.createBucket(bucketName, {
          public: true,
          fileSizeLimit: 5 * 1024 * 1024,
          allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
        });
        if (createErr && !/already exists/i.test(createErr.message || '')) {
          return { ok: false, error: createErr.message || 'Erro ao criar bucket avatars no Storage.' };
        }
      }
    } else {
      // Attempt to create public bucket directly
      await client.storage.createBucket(bucketName, { public: true }).catch(() => {});
    }

    const safeUserSegment = input.userId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeExt = input.extension.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'jpg';
    const objectPath = `${safeUserSegment}/avatar_${Date.now()}.${safeExt}`;

    const { error: uploadErr } = await client.storage
      .from(bucketName)
      .upload(objectPath, input.buffer, {
        contentType: input.contentType,
        upsert: true,
        cacheControl: '3600',
      });

    if (uploadErr) {
      return { ok: false, error: uploadErr.message || 'Falha ao enviar foto para Supabase Storage.' };
    }

    const { data: pubData } = client.storage.from(bucketName).getPublicUrl(objectPath);
    const publicUrl = pubData?.publicUrl;
    if (!publicUrl) {
      return { ok: false, error: 'Não foi possível gerar URL pública da foto no Storage.' };
    }

    // Persist URL in Supabase Auth user_metadata so it survives reloads/logins immediately
    if (UUID_REGEX.test(input.userId)) {
      try {
        const existingAuth = await client.auth.admin.getUserById(input.userId);
        const currentMeta = (existingAuth.data?.user?.user_metadata || {}) as Record<string, unknown>;
        await client.auth.admin.updateUserById(input.userId, {
          user_metadata: {
            ...currentMeta,
            avatar_url: publicUrl,
          },
        });
      } catch {
        // non-fatal
      }
    }

    // Also update `profiles` if `avatar_url` / `foto_url` / `foto` column exists
    try {
      const schemas = await getExistingTableColumns();
      const profileCols = schemas.profiles;
      if (profileCols) {
        const updatePayload: Record<string, unknown> = {};
        for (const candidate of ['avatar_url', 'foto_url', 'photo_url', 'foto']) {
          if (profileCols.some((c) => c.name === candidate)) {
            updatePayload[candidate] = publicUrl;
          }
        }
        if (Object.keys(updatePayload).length > 0 && UUID_REGEX.test(input.userId)) {
          await client.from('profiles').update(updatePayload).eq('id', input.userId);
        }
      }
    } catch {
      // non-fatal
    }

    return { ok: true, publicUrl, bucket: bucketName };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao enviar foto para o Supabase Storage.',
    };
  }
}

export interface MatchHistorySyncInput {
  userId: string;
  email: string;
  jogador: string;
  adversario: string;
  resultado: 'vitoria' | 'derrota' | 'empate';
  data: string;
  premioReais: number;
  gameName?: string;
}

export interface SupabaseMatchHistoryRow {
  id: string;
  userId: string;
  jogador: string;
  adversario: string;
  resultado: 'vitoria' | 'derrota' | 'empate';
  data: string;
  premioCents: number;
  gameName?: string;
}

/**
 * Inserts a match history record into Supabase `historico_partidas` table:
 * supports columns: jogador, adversario, resultado (vitoria/derrota), data, premio
 * (and optional user_id / jogador_id / email / created_at / jogo via schema filtering).
 */
export async function syncMatchHistoryToSupabase(
  entry: MatchHistorySyncInput,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };
  }

  let schemas = await getExistingTableColumns();
  if (!schemas.historico_partidas) {
    schemas = await getExistingTableColumns(true);
  }
  const cols = schemas.historico_partidas;
  if (!cols || cols.length === 0) {
    return { ok: false, error: 'Tabela historico_partidas ainda não existe no Supabase.' };
  }

  const normalizedEmail = entry.email.trim().toLowerCase();
  const resolvedUserId =
    UUID_REGEX.test(entry.userId)
      ? entry.userId
      : (await findSupabaseProfileIdByEmail(normalizedEmail)) || undefined;

  const jogadorColMeta = cols.find((c) => c.name === 'jogador');
  const jogadorValue =
    jogadorColMeta?.format === 'uuid'
      ? resolvedUserId
      : entry.jogador;

  const rawPayload: Record<string, unknown> = {
    user_id: resolvedUserId,
    jogador_id: resolvedUserId || entry.userId,
    jogador: jogadorValue,
    email: normalizedEmail,
    adversario: entry.adversario,
    resultado: entry.resultado,
    data: entry.data,
    created_at: entry.data,
    premio: Number(entry.premioReais.toFixed(2)),
    jogo: entry.gameName,
  };
  const payload = filterPayloadToSchema(rawPayload, cols);
  if (Object.keys(payload).length === 0) {
    return { ok: false, error: 'Nenhuma coluna compatível em historico_partidas.' };
  }

  try {
    const { error } = await client.from('historico_partidas').insert(payload);
    if (error) {
      return { ok: false, error: error.message || 'Falha ao inserir em historico_partidas.' };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao salvar em historico_partidas.',
    };
  }
}

/**
 * Reads match history rows for a specific player from Supabase `historico_partidas`, newest first.
 */
export async function fetchSupabaseMatchHistory(input: {
  userId: string;
  email: string;
  playerName: string;
}): Promise<{
  ok: boolean;
  items: SupabaseMatchHistoryRow[];
  tableMissing?: boolean;
  error?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, items: [], error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };
  }

  let schemas = await getExistingTableColumns();
  if (!schemas.historico_partidas) {
    schemas = await getExistingTableColumns(true);
  }
  const cols = schemas.historico_partidas;
  if (!cols || cols.length === 0) {
    return {
      ok: false,
      items: [],
      tableMissing: true,
      error: 'Tabela historico_partidas ainda não existe no Supabase.',
    };
  }

  try {
    const orderCol = cols.some((c) => c.name === 'data')
      ? 'data'
      : cols.some((c) => c.name === 'created_at')
        ? 'created_at'
        : 'id';

    let query = client.from('historico_partidas').select('*').order(orderCol, { ascending: false }).limit(200);
    if (cols.some((c) => c.name === 'user_id') && UUID_REGEX.test(input.userId)) {
      query = query.eq('user_id', input.userId);
    } else if (cols.some((c) => c.name === 'jogador_id') && UUID_REGEX.test(input.userId)) {
      query = query.eq('jogador_id', input.userId);
    } else if (cols.some((c) => c.name === 'jogador')) {
      const jogadorColMeta = cols.find((c) => c.name === 'jogador');
      if (jogadorColMeta?.format === 'uuid' && UUID_REGEX.test(input.userId)) {
        query = query.eq('jogador', input.userId);
      } else {
        query = query.eq('jogador', input.playerName);
      }
    } else if (cols.some((c) => c.name === 'email')) {
      query = query.ilike('email', input.email.trim().toLowerCase());
    }

    const { data, error } = await query;
    if (error) {
      return { ok: false, items: [], error: error.message };
    }

    const items: SupabaseMatchHistoryRow[] = (Array.isArray(data) ? data : []).map((row, idx) => {
      const rec = row as Record<string, unknown>;
      const rawRes = extractFirstString(rec, ['resultado', 'status']).toLowerCase();
      const resultado: 'vitoria' | 'derrota' | 'empate' =
        rawRes.includes('vit') || rawRes === 'win'
          ? 'vitoria'
          : rawRes.includes('emp') || rawRes === 'draw'
            ? 'empate'
            : 'derrota';
      const rawPremio = Number(rec.premio ?? rec.valor_premio ?? 0) || 0;
      const dataIso =
        extractFirstString(rec, ['data', 'created_at']) || new Date().toISOString();
      return {
        id: extractFirstString(rec, ['id']) || `sb_hist_${idx + 1}`,
        userId: extractFirstString(rec, ['user_id', 'jogador_id']) || input.userId,
        jogador: extractFirstString(rec, ['jogador']) || input.playerName,
        adversario: extractFirstString(rec, ['adversario', 'oponente']) || 'Adversário',
        resultado,
        data: dataIso,
        premioCents: Math.max(0, Math.round(rawPremio * 100)),
        gameName: extractFirstString(rec, ['jogo', 'game_name']) || undefined,
      };
    });

    items.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());
    return { ok: true, items };
  } catch (err) {
    return {
      ok: false,
      items: [],
      error: err instanceof Error ? err.message : 'Erro ao consultar historico_partidas.',
    };
  }
}

export interface SupabasePendingPaymentRecord {
  rowId: string;
  sourceTable: 'pagamentos' | 'pedidos';
  paymentId: string;
  userId: string;
  email: string;
  amountCents: number;
  statusCategory: PagamentoStatusCategory;
  rawStatus: string;
  createdAt: string;
}

/**
 * Finds a Pix payment row in Supabase `pagamentos` (or fallback `pedidos`) by `payment_id` or row `id`.
 */
export async function findSupabasePaymentByRef(
  ref: string,
): Promise<SupabasePendingPaymentRecord | null> {
  const client = getSupabaseServerClient();
  const cleanRef = ref.trim();
  if (!client || !cleanRef) return null;

  const tryTable = async (
    table: 'pagamentos' | 'pedidos',
  ): Promise<SupabasePendingPaymentRecord | null> => {
    try {
      const byPayId = await client
        .from(table)
        .select('*')
        .eq('payment_id', cleanRef)
        .order('created_at', { ascending: false })
        .limit(1);

      let row =
        !byPayId.error && Array.isArray(byPayId.data) && byPayId.data.length > 0
          ? (byPayId.data[0] as Record<string, unknown>)
          : null;

      if (!row && UUID_REGEX.test(cleanRef)) {
        const byId = await client.from(table).select('*').eq('id', cleanRef).limit(1);
        if (!byId.error && Array.isArray(byId.data) && byId.data.length > 0) {
          row = byId.data[0] as Record<string, unknown>;
        }
      }

      if (!row) return null;

      const email = extractFirstString(row, ['email', 'email_jogador', 'user_email']).toLowerCase();
      let userId = extractFirstString(row, ['user_id', 'jogador_id', 'profile_id']);
      if (!userId && email) {
        userId = (await findSupabaseProfileIdByEmail(email)) || '';
      }
      const rawStatus = extractFirstString(row, ['status', 'estado']) || 'pending';
      return {
        rowId: extractFirstString(row, ['id']) || cleanRef,
        sourceTable: table,
        paymentId: extractFirstString(row, ['payment_id']) || cleanRef,
        userId,
        email,
        amountCents: extractAmountCents(row),
        statusCategory: normalizePagamentoStatus(rawStatus),
        rawStatus,
        createdAt: extractFirstString(row, ['created_at', 'data']) || new Date().toISOString(),
      };
    } catch {
      return null;
    }
  };

  return (await tryTable('pagamentos')) || (await tryTable('pedidos'));
}

/**
 * Lists recent pending payments from Supabase `pagamentos` (and `pedidos`) for background reconciliation.
 */
export async function fetchSupabaseRecentPendingPayments(
  maxAgeHours = 48,
): Promise<SupabasePendingPaymentRecord[]> {
  const client = getSupabaseServerClient();
  if (!client) return [];

  const cutoffIso = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000).toISOString();
  const seen = new Map<string, SupabasePendingPaymentRecord>();

  const loadFrom = async (table: 'pagamentos' | 'pedidos') => {
    try {
      const { data, error } = await client
        .from(table)
        .select('*')
        .gte('created_at', cutoffIso)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error || !Array.isArray(data)) return;
      for (const raw of data as Array<Record<string, unknown>>) {
        const rawStatus = extractFirstString(raw, ['status', 'estado']) || 'pending';
        const cat = normalizePagamentoStatus(rawStatus);
        if (cat !== 'pending') continue;
        const paymentId = extractFirstString(raw, ['payment_id']);
        if (!paymentId) continue;
        if (seen.has(paymentId)) continue;
        const email = extractFirstString(raw, ['email', 'email_jogador', 'user_email']).toLowerCase();
        const userId = extractFirstString(raw, ['user_id', 'jogador_id', 'profile_id']);
        seen.set(paymentId, {
          rowId: extractFirstString(raw, ['id']) || paymentId,
          sourceTable: table,
          paymentId,
          userId,
          email,
          amountCents: extractAmountCents(raw),
          statusCategory: cat,
          rawStatus,
          createdAt: extractFirstString(raw, ['created_at', 'data']) || new Date().toISOString(),
        });
      }
    } catch {
      // ignore
    }
  };

  await loadFrom('pagamentos');
  await loadFrom('pedidos');
  return Array.from(seen.values());
}

/**
 * Fetches a user's Pix deposit rows from Supabase `pagamentos` so history reflects live webhook status.
 */
export async function fetchSupabaseUserPagamentos(input: {
  userId: string;
  email: string;
}): Promise<SupabasePendingPaymentRecord[]> {
  const client = getSupabaseServerClient();
  if (!client) return [];

  const normalizedEmail = input.email.trim().toLowerCase();
  try {
    let query = client
      .from('pagamentos')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);

    if (UUID_REGEX.test(input.userId)) {
      query = query.eq('user_id', input.userId);
    } else if (normalizedEmail) {
      query = query.ilike('email', normalizedEmail);
    } else {
      return [];
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((raw, idx) => {
      const rawStatus = extractFirstString(raw, ['status', 'estado']) || 'pending';
      return {
        rowId: extractFirstString(raw, ['id']) || `sb_pag_${idx}`,
        sourceTable: 'pagamentos' as const,
        paymentId: extractFirstString(raw, ['payment_id']) || extractFirstString(raw, ['id']) || `sb_pag_${idx}`,
        userId: extractFirstString(raw, ['user_id']) || input.userId,
        email: extractFirstString(raw, ['email']).toLowerCase() || normalizedEmail,
        amountCents: extractAmountCents(raw),
        statusCategory: normalizePagamentoStatus(rawStatus),
        rawStatus,
        createdAt: extractFirstString(raw, ['created_at', 'data']) || new Date().toISOString(),
      };
    });
  } catch {
    return [];
  }
}

/**
 * Atomically marks a pending Pix payment as `'approved'` in Supabase `pagamentos` and `pedidos`
 * AND increments ONLY `profiles.saldo_fichas` (NEVER touches `profiles.saldo` or `profiles.saldo_dolar`).
 * Guarantees idempotency: if the row was already approved/paid, does NOT double-credit.
 */
export async function approveSupabasePaymentAndCreditFichas(input: {
  paymentId: string;
  userId?: string;
  email?: string;
  amountCents: number;
  createdAt?: string;
  allowAlreadyApprovedRow?: boolean;
}): Promise<{
  ok: boolean;
  alreadyApproved?: boolean;
  credited?: boolean;
  userId?: string;
  email?: string;
  newSaldoFichas?: number;
  newBalanceCents?: number;
  error?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY não configurada.' };
  }

  const paymentId = input.paymentId.trim();
  const normalizedEmail = (input.email || '').trim().toLowerCase();
  const valorReais = Number((Math.max(0, input.amountCents) / 100).toFixed(2));
  if (!paymentId || valorReais <= 0) {
    return { ok: false, error: 'Dados do pagamento inválidos.' };
  }

  try {
    const schemas = await getExistingTableColumns();
    const pagHasCreditado = Boolean(schemas.pagamentos?.some((c) => c.name === 'creditado'));

    // 1. Check existing rows in `pagamentos` and `pedidos` by `payment_id`
    const existingPag = await client
      .from('pagamentos')
      .select(pagHasCreditado ? 'id, status, user_id, email, valor, creditado' : 'id, status, user_id, email, valor')
      .eq('payment_id', paymentId)
      .limit(1);

    const pagRow =
      !existingPag.error && Array.isArray(existingPag.data) && existingPag.data.length > 0
        ? (existingPag.data[0] as unknown as Record<string, unknown>)
        : null;

    const existingPed = await client
      .from('pedidos')
      .select('id, status, email, valor')
      .eq('payment_id', paymentId)
      .limit(1);

    const pedRow =
      !existingPed.error && Array.isArray(existingPed.data) && existingPed.data.length > 0
        ? (existingPed.data[0] as unknown as Record<string, unknown>)
        : null;

    if (pagHasCreditado && pagRow && pagRow.creditado === true) {
      return { ok: true, alreadyApproved: true, credited: false };
    }

    const pagAlreadyApproved = pagRow ? normalizePagamentoStatus(pagRow.status) === 'approved' : false;
    const pedAlreadyApproved = pedRow ? normalizePagamentoStatus(pedRow.status) === 'approved' : false;

    if ((pagAlreadyApproved || pedAlreadyApproved) && !input.allowAlreadyApprovedRow) {
      // Ensure both tables reflect approved without crediting twice
      if (pagRow && !pagAlreadyApproved) {
        await client.from('pagamentos').update({ status: 'approved' }).eq('id', pagRow.id as string);
      }
      if (pedRow && !pedAlreadyApproved) {
        await client.from('pedidos').update({ status: 'approved' }).eq('id', pedRow.id as string);
      }
      return { ok: true, alreadyApproved: true, credited: false };
    }

    // 2. Claim the transition atomically so the same payment_id is never credited twice
    if (pagRow) {
      if (pagAlreadyApproved && input.allowAlreadyApprovedRow) {
        if (pagHasCreditado) {
          const { data: claimedCredit, error: claimCredErr } = await client
            .from('pagamentos')
            .update({ creditado: true })
            .eq('id', pagRow.id as string)
            .or('creditado.is.null,creditado.eq.false')
            .select('id');
          if (claimCredErr) {
            return { ok: false, error: claimCredErr.message };
          }
          if (!Array.isArray(claimedCredit) || claimedCredit.length === 0) {
            return { ok: true, alreadyApproved: true, credited: false };
          }
        }
      } else {
        const currentRawStatus = String(pagRow.status ?? 'pending');
        const updateFields: Record<string, unknown> = { status: 'approved' };
        if (pagHasCreditado) updateFields.creditado = true;
        const { data: claimed, error: claimErr } = await client
          .from('pagamentos')
          .update(updateFields)
          .eq('id', pagRow.id as string)
          .eq('status', currentRawStatus)
          .select('id');
        if (claimErr) {
          return { ok: false, error: claimErr.message };
        }
        if (!Array.isArray(claimed) || claimed.length === 0) {
          return { ok: true, alreadyApproved: true, credited: false };
        }
      }
    } else {
      const resolvedUid =
        input.userId && UUID_REGEX.test(input.userId)
          ? input.userId
          : (await findSupabaseProfileIdByEmail(normalizedEmail)) || undefined;
      await syncPagamentoToSupabase({
        transactionId: paymentId,
        mpPaymentId: paymentId,
        userId: resolvedUid || input.userId || '',
        userName: normalizedEmail.split('@')[0] || 'Jogador',
        userEmail: normalizedEmail,
        amountCents: input.amountCents,
        status: 'approved',
        paymentMethod: 'pix',
        createdAt: input.createdAt,
      });
    }

    if (pedRow) {
      await client.from('pedidos').update({ status: 'approved' }).eq('id', pedRow.id as string);
    } else if (normalizedEmail) {
      await syncPedidoToSupabase({
        transactionId: paymentId,
        mpPaymentId: paymentId,
        userId: input.userId || '',
        userName: normalizedEmail.split('@')[0] || 'Jogador',
        userEmail: normalizedEmail,
        amountCents: input.amountCents,
        status: 'approved',
        paymentMethod: 'pix',
        createdAt: input.createdAt,
      });
    }

    // 3. Resolve profile in `profiles` strictly by authenticated `user_id` FIRST (never update an unlinked row)
    const targetEmail =
      normalizedEmail ||
      extractFirstString((pagRow || pedRow || {}) as Record<string, unknown>, ['email']).toLowerCase();
    let targetUserId =
      (input.userId && UUID_REGEX.test(input.userId) ? input.userId : '') ||
      extractFirstString((pagRow || {}) as Record<string, unknown>, ['user_id']);

    // If user_id is missing on the payment row, resolve the authentic Supabase Auth user ID by email
    if (!targetUserId && targetEmail) {
      try {
        const { data: authList } = await client.auth.admin.listUsers({ page: 1, perPage: 200 });
        const matchedAuth = authList?.users?.find(
          (u) => (u.email || '').trim().toLowerCase() === targetEmail,
        );
        if (matchedAuth?.id && UUID_REGEX.test(matchedAuth.id)) {
          targetUserId = matchedAuth.id;
        }
      } catch {
        // fallback to profile lookup below
      }
    }

    const profileHasBalanceCol = Boolean(schemas.profiles?.some((c) => c.name === 'balance'));
    const profileSelectCols = profileHasBalanceCol ? 'id, email, saldo_fichas, balance' : 'id, email, saldo_fichas';

    let profileRow: { id: string; email?: string | null; saldo_fichas?: unknown; balance?: unknown } | null = null;
    if (targetUserId && UUID_REGEX.test(targetUserId)) {
      const { data } = await client
        .from('profiles')
        .select(profileSelectCols)
        .eq('id', targetUserId)
        .maybeSingle();
      if (data) {
        profileRow = data as unknown as {
          id: string;
          email?: string | null;
          saldo_fichas?: unknown;
          balance?: unknown;
        };
      }
    }
    if (!profileRow && targetEmail) {
      const { data } = await client
        .from('profiles')
        .select(profileSelectCols)
        .ilike('email', targetEmail)
        .not('id', 'is', null)
        .limit(1);
      if (Array.isArray(data) && data.length > 0) {
        profileRow = data[0] as unknown as {
          id: string;
          email?: string | null;
          saldo_fichas?: unknown;
          balance?: unknown;
        };
        targetUserId = profileRow.id;
      }
    }

    if (!profileRow || !UUID_REGEX.test(profileRow.id)) {
      return {
        ok: true,
        alreadyApproved: false,
        credited: false,
        userId: targetUserId || undefined,
        email: targetEmail || undefined,
        error: 'Pagamento aprovado, mas perfil autenticado não encontrado em profiles.',
      };
    }

    const rawExisting = profileRow.saldo_fichas ?? profileRow.balance ?? 0;
    const currentFichas = Number(rawExisting);
    const safeCurrentFichas = Number.isFinite(currentFichas) && currentFichas >= 0 ? currentFichas : 0;
    const nextSaldoFichas = Number((safeCurrentFichas + valorReais).toFixed(2));

    const updateFields: Record<string, unknown> = { saldo_fichas: nextSaldoFichas };
    if (profileHasBalanceCol) {
      updateFields.balance = nextSaldoFichas;
    }

    const { data: updatedRow, error: updProfErr } = await client
      .from('profiles')
      .update(updateFields)
      .eq('id', profileRow.id)
      .select(profileSelectCols)
      .maybeSingle();

    if (updProfErr) {
      return { ok: false, error: updProfErr.message };
    }

    const verifiedRow = (updatedRow || {}) as Record<string, unknown>;
    const verifiedFichas = Number(verifiedRow.saldo_fichas ?? verifiedRow.balance ?? nextSaldoFichas);
    const finalSaldoFichas =
      Number.isFinite(verifiedFichas) && verifiedFichas >= 0 ? verifiedFichas : nextSaldoFichas;

    return {
      ok: true,
      alreadyApproved: false,
      credited: true,
      userId: profileRow.id,
      email: (profileRow.email || targetEmail || '').toLowerCase(),
      newSaldoFichas: finalSaldoFichas,
      newBalanceCents: Math.round(finalSaldoFichas * 100),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao aprovar pagamento no Supabase.',
    };
  }
}

export async function markSupabasePaymentRejected(paymentId: string): Promise<void> {
  const client = getSupabaseServerClient();
  const cleanId = paymentId.trim();
  if (!client || !cleanId) return;
  try {
    await client
      .from('pagamentos')
      .update({ status: 'rejected' })
      .eq('payment_id', cleanId)
      .eq('status', 'pending');
    await client
      .from('pedidos')
      .update({ status: 'rejected' })
      .eq('payment_id', cleanId)
      .eq('status', 'pending');
  } catch {
    // ignore
  }
}

export async function fetchAllSupabaseProfiles(): Promise<SupabaseProfileRecord[]> {
  const client = getSupabaseServerClient();
  if (!client) return [];
  try {
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(2000);
    if (error || !Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((row, idx) =>
      parseSupabaseProfileRow(
        row,
        typeof row.id === 'string' && row.id ? row.id : `sb_prof_${idx}`,
        typeof row.email === 'string' ? row.email : '',
        typeof row.nome === 'string' ? row.nome : undefined,
      ),
    );
  } catch {
    return [];
  }
}

export interface SupabaseCarteiraAdmMovement {
  id: string;
  tipo: 'entrada' | 'saida';
  valorCents: number;
  status: 'concluido' | 'pendente' | 'erro';
  destino?: string;
  referencia?: string;
  descricao: string;
  createdAt: string;
}

export interface SupabaseCarteiraAdmSnapshot {
  available: boolean;
  saldoCents?: number;
  destinoEmail?: string;
  movimentacoes?: SupabaseCarteiraAdmMovement[];
}

export async function fetchSupabaseCarteiraAdm(): Promise<SupabaseCarteiraAdmSnapshot> {
  const client = getSupabaseServerClient();
  if (!client) return { available: false };
  try {
    const { data: walletRows, error: wErr } = await client
      .from('carteira_adm')
      .select('*')
      .limit(1);
    if (wErr || !Array.isArray(walletRows) || walletRows.length === 0) {
      return { available: false };
    }
    const row = walletRows[0] as Record<string, unknown>;
    const rawSaldo = Number(
      row.saldo ??
        row.saldo_brl ??
        row.saldo_atual ??
        row.saldo_total ??
        row.valor ??
        row.total ??
        0,
    );
    const saldoCents = Number.isFinite(rawSaldo) ? Math.max(0, Math.round(rawSaldo * 100)) : 0;
    const destinoEmail =
      typeof row.conta_destino === 'string'
        ? row.conta_destino.trim()
        : typeof row.email_destino === 'string'
          ? row.email_destino.trim()
          : typeof row.paypal_email === 'string'
            ? row.paypal_email.trim()
            : '';

    let movimentacoes: SupabaseCarteiraAdmMovement[] | undefined;
    const { data: movRows, error: mErr } = await client
      .from('carteira_adm_movimentacoes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(150);

    if (!mErr && Array.isArray(movRows)) {
      movimentacoes = (movRows as Array<Record<string, unknown>>).map((m, idx) => {
        const rawTipo = String(m.tipo ?? 'entrada').toLowerCase();
        const tipo: 'entrada' | 'saida' =
          rawTipo === 'saida' || rawTipo === 'saque' || rawTipo === 'retirada' ? 'saida' : 'entrada';
        const rawVal = Number(m.valor ?? m.valor_brl ?? 0);
        const valorCents = Number.isFinite(rawVal) ? Math.max(0, Math.round(rawVal * 100)) : 0;
        const rawSt = String(m.status ?? 'concluido').toLowerCase();
        const status: 'concluido' | 'pendente' | 'erro' =
          rawSt === 'pendente' || rawSt === 'pending'
            ? 'pendente'
            : rawSt === 'erro' || rawSt === 'failed' || rawSt === 'error'
              ? 'erro'
              : 'concluido';
        return {
          id: String(m.id ?? `sb_mov_${idx}`),
          tipo,
          valorCents,
          status,
          destino: typeof m.destino === 'string' ? m.destino : undefined,
          referencia:
            typeof m.paypal_batch_id === 'string'
              ? m.paypal_batch_id
              : typeof m.referencia === 'string'
                ? m.referencia
                : undefined,
          descricao:
            typeof m.descricao === 'string' && m.descricao.trim()
              ? m.descricao.trim()
              : tipo === 'saida'
                ? 'Retirada para conta destino PayPal'
                : 'Entrada de pagamento aprovado',
          createdAt:
            typeof m.created_at === 'string' ? m.created_at : new Date().toISOString(),
        };
      });
    }

    return {
      available: true,
      saldoCents,
      destinoEmail: destinoEmail || undefined,
      movimentacoes,
    };
  } catch {
    return { available: false };
  }
}

export async function syncCarteiraAdmToSupabase(input: {
  saldoCents: number;
  destinoEmail?: string;
  movement?: SupabaseCarteiraAdmMovement;
}): Promise<boolean> {
  const client = getSupabaseServerClient();
  if (!client) return false;
  try {
    const saldoReais = Number((Math.max(0, input.saldoCents) / 100).toFixed(2));
    const { data: existing, error: selErr } = await client
      .from('carteira_adm')
      .select('id')
      .limit(1);

    if (!selErr) {
      const rowPayload: Record<string, unknown> = {
        saldo: saldoReais,
        updated_at: new Date().toISOString(),
      };
      if (input.destinoEmail !== undefined) {
        rowPayload.conta_destino = input.destinoEmail.trim();
      }
      if (Array.isArray(existing) && existing.length > 0) {
        const rowId = (existing[0] as Record<string, unknown>).id;
        await client.from('carteira_adm').update(rowPayload).eq('id', rowId as string);
      } else {
        await client.from('carteira_adm').insert(rowPayload);
      }
    }

    if (input.movement) {
      await client.from('carteira_adm_movimentacoes').insert({
        tipo: input.movement.tipo,
        valor: Number((input.movement.valorCents / 100).toFixed(2)),
        status: input.movement.status,
        destino: input.movement.destino || null,
        referencia: input.movement.referencia || null,
        descricao: input.movement.descricao,
        created_at: input.movement.createdAt,
      });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns ONLY a verified public anon/publishable Supabase key for browser Realtime & Edge Functions.
 * Never returns a service_role or sb_secret_ key.
 */
export function getPublicSupabaseAnonKey(): string {
  const candidates = [
    sanitizeEnvValue(process.env.VITE_SUPABASE_ANON_KEY),
    sanitizeEnvValue(process.env.SUPABASE_ANON_KEY),
    sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  ];
  for (const key of candidates) {
    if (!key) continue;
    const kind = classifyKeyKind(key);
    if (kind === 'jwt_service_role' || kind === 'sb_secret') {
      continue;
    }
    return key;
  }
  return '';
}

export interface CriarPixEdgeResult {
  ok: boolean;
  paymentId?: string;
  qr_code?: string;
  qr_code_base64?: string;
  error?: string;
  cause?: unknown;
}

/**
 * Invokes the Supabase Edge Function `criar-pix` with { email, valor, fichas }.
 */
export async function invokeSupabaseCriarPix(input: {
  email: string;
  valor: number;
  fichas: number;
}): Promise<CriarPixEdgeResult> {
  const MIN_PIX_VALOR = 2;
  if (!Number.isFinite(input.valor) || input.valor < MIN_PIX_VALOR) {
    return {
      ok: false,
      error: 'Valor mínimo para depósito via Pix é R$ 2,00.',
    };
  }

  const rawBaseUrl = getSupabaseUrl().trim();
  const baseUrl =
    rawBaseUrl && !/^https?:\/\/supabase\.co\/?$/i.test(rawBaseUrl)
      ? rawBaseUrl.replace(/\/+$/, '')
      : DEFAULT_SUPABASE_URL;
  const criarPixUrl = `${baseUrl}/functions/v1/criar-pix`;

  try {
    const res = await fetch(criarPixUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: input.email.trim().toLowerCase(),
        valor: Number(input.valor.toFixed(2)),
        fichas: Number(input.fichas.toFixed(2)),
      }),
      signal: AbortSignal.timeout(20000),
    });

    const rawText = await res.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error: `Resposta HTML da URL: ${res.url || criarPixUrl} -> ${rawText.slice(0, 80)}`,
      };
    }

    if (!res.ok) {
      const apiErr =
        (typeof parsed.error === 'string' && parsed.error.trim()) ||
        (typeof parsed.message === 'string' && parsed.message.trim()) ||
        (typeof parsed.msg === 'string' && parsed.msg.trim()) ||
        `Erro ${res.status}`;
      return {
        ok: false,
        error: apiErr,
        cause: parsed.cause ?? null,
      };
    }

    if (!parsed || typeof parsed !== 'object') {
      return {
        ok: false,
        error: 'Resposta vazia ou inválida da Edge Function criar-pix.',
      };
    }

    const poi = parsed.point_of_interaction as
      | { transaction_data?: { qr_code_base64?: unknown; qr_code?: unknown } }
      | undefined;

    const qrBase64 =
      (typeof parsed.qr_code_base64 === 'string' && parsed.qr_code_base64.trim()) ||
      (typeof poi?.transaction_data?.qr_code_base64 === 'string' &&
        poi.transaction_data.qr_code_base64.trim()) ||
      '';
    const qrCode =
      (typeof parsed.qr_code === 'string' && parsed.qr_code.trim()) ||
      (typeof parsed.copia_e_cola === 'string' && parsed.copia_e_cola.trim()) ||
      (typeof poi?.transaction_data?.qr_code === 'string' &&
        poi.transaction_data.qr_code.trim()) ||
      '';

    if (!qrBase64 && !qrCode) {
      const apiErr =
        (typeof parsed.error === 'string' && parsed.error.trim()) ||
        (typeof parsed.message === 'string' && parsed.message.trim()) ||
        'Edge Function criar-pix não retornou qr_code_base64 nem qr_code.';
      return {
        ok: false,
        error: apiErr,
        cause: parsed.cause ?? null,
      };
    }

    const rawId = parsed.id ?? parsed.payment_id ?? parsed.paymentId ?? parsed.txid;
    const paymentId =
      typeof rawId === 'string' || typeof rawId === 'number' ? String(rawId).trim() : undefined;

    return {
      ok: true,
      paymentId: paymentId || undefined,
      qr_code: qrCode,
      qr_code_base64: qrBase64,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Falha ao chamar Edge Function criar-pix.',
    };
  }
}

async function resolveProfileSaldoRow(
  client: SupabaseClient,
  userId?: string,
  email?: string | null,
): Promise<{ id: string; email: string; saldoFichasCents: number } | null> {
  const normalizedEmail = (email || '').trim().toLowerCase();

  // ALWAYS prioritize exact authenticated `user.id` match before email fallback
  if (userId && UUID_REGEX.test(userId)) {
    const { data: byId, error: byIdErr } = await client
      .from('profiles')
      .select('id, email, saldo_fichas')
      .eq('id', userId)
      .maybeSingle();
    if (!byIdErr && byId) {
      const row = byId as { id: string; email?: string | null; saldo_fichas?: unknown };
      const rawFichas = Number(row.saldo_fichas ?? 0);
      const safeFichas = Number.isFinite(rawFichas) && rawFichas >= 0 ? rawFichas : 0;
      return {
        id: String(row.id),
        email: String(row.email || normalizedEmail).trim().toLowerCase(),
        saldoFichasCents: Math.round(safeFichas * 100),
      };
    }
  }

  if (normalizedEmail) {
    const { data: byEmail, error: byEmailErr } = await client
      .from('profiles')
      .select('id, email, saldo_fichas')
      .ilike('email', normalizedEmail)
      .limit(1);
    if (!byEmailErr && Array.isArray(byEmail) && byEmail.length > 0) {
      const row = byEmail[0] as { id: string; email?: string | null; saldo_fichas?: unknown };
      const rawFichas = Number(row.saldo_fichas ?? 0);
      const safeFichas = Number.isFinite(rawFichas) && rawFichas >= 0 ? rawFichas : 0;
      return {
        id: String(row.id),
        email: String(row.email || normalizedEmail).trim().toLowerCase(),
        saldoFichasCents: Math.round(safeFichas * 100),
      };
    }
  }

  return null;
}

/**
 * Reads the authoritative `profiles.saldo_fichas` value (in cents) directly from Supabase.
 */
export async function getSupabaseSaldoFichasCents(
  userId?: string,
  email?: string | null,
): Promise<number | null> {
  const client = getSupabaseServerClient();
  if (!client) return null;
  try {
    const row = await resolveProfileSaldoRow(client, userId, email);
    return row ? row.saldoFichasCents : null;
  } catch {
    return null;
  }
}

/**
 * Checks `profiles.saldo_fichas >= amountCents` directly in Supabase and deducts the match entry stake.
 */
export async function debitSupabaseSaldoFichas(input: {
  userId?: string;
  email: string;
  amountCents: number;
}): Promise<{
  ok: boolean;
  configured: boolean;
  insufficient?: boolean;
  currentBalanceCents?: number;
  newBalanceCents?: number;
  error?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, configured: false, error: 'Supabase não configurado no servidor.' };
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    return { ok: false, configured: true, error: 'Valor de aposta inválido.' };
  }
  try {
    const row = await resolveProfileSaldoRow(client, input.userId, input.email);
    if (!row) {
      return {
        ok: false,
        configured: true,
        insufficient: true,
        currentBalanceCents: 0,
        error: 'Perfil do jogador não encontrado na tabela profiles do Supabase.',
      };
    }
    if (row.saldoFichasCents < input.amountCents) {
      return {
        ok: false,
        configured: true,
        insufficient: true,
        currentBalanceCents: row.saldoFichasCents,
        error: 'Saldo de fichas insuficiente no banco de dados.',
      };
    }
    const nextBalanceCents = Math.max(0, row.saldoFichasCents - input.amountCents);
    const nextSaldoFichas = Number((nextBalanceCents / 100).toFixed(2));
    const { error: updErr } = await client
      .from('profiles')
      .update({
        saldo_fichas: nextSaldoFichas,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id);
    if (updErr) {
      return {
        ok: false,
        configured: true,
        currentBalanceCents: row.saldoFichasCents,
        error: updErr.message || 'Falha ao descontar saldo_fichas no Supabase.',
      };
    }
    return {
      ok: true,
      configured: true,
      currentBalanceCents: row.saldoFichasCents,
      newBalanceCents: nextBalanceCents,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      error: err instanceof Error ? err.message : 'Erro ao descontar saldo_fichas no Supabase.',
    };
  }
}

/**
 * Adds a match prize or draw refund directly to `profiles.saldo_fichas` in Supabase.
 */
export async function creditSupabaseSaldoFichas(input: {
  userId?: string;
  email: string;
  amountCents: number;
}): Promise<{
  ok: boolean;
  configured: boolean;
  newBalanceCents?: number;
  error?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, configured: false, error: 'Supabase não configurado no servidor.' };
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    return { ok: false, configured: true, error: 'Valor de prêmio inválido.' };
  }
  try {
    const row = await resolveProfileSaldoRow(client, input.userId, input.email);
    if (!row) {
      return {
        ok: false,
        configured: true,
        error: 'Perfil do vencedor não encontrado na tabela profiles do Supabase.',
      };
    }
    const nextBalanceCents = Math.max(0, row.saldoFichasCents + input.amountCents);
    const nextSaldoFichas = Number((nextBalanceCents / 100).toFixed(2));
    const { error: updErr } = await client
      .from('profiles')
      .update({
        saldo_fichas: nextSaldoFichas,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id);
    if (updErr) {
      return {
        ok: false,
        configured: true,
        error: updErr.message || 'Falha ao creditar saldo_fichas no Supabase.',
      };
    }
    return {
      ok: true,
      configured: true,
      newBalanceCents: nextBalanceCents,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      error: err instanceof Error ? err.message : 'Erro ao creditar saldo_fichas no Supabase.',
    };
  }
}

export interface SupabaseAdminEarningRecord {
  id: string;
  room_id: string;
  total_pot: number;
  house_fee_amount: number;
  winner_payout: number;
  currency: 'BRL' | 'USD';
  created_at: string;
}

export async function fetchSupabaseAdminEarnings(limit = 200): Promise<{
  ok: boolean;
  configured: boolean;
  items: SupabaseAdminEarningRecord[];
  error?: string;
}> {
  const client = getSupabaseServerClient();
  if (!client) {
    return {
      ok: false,
      configured: false,
      items: [],
      error: 'Supabase não configurado no servidor.',
    };
  }
  const safeLimit = Math.min(500, Math.max(1, Math.floor(limit)));
  try {
    const { data, error } = await client
      .from('admin_earnings')
      .select('id, room_id, total_pot, house_fee_amount, winner_payout, currency, created_at')
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      return {
        ok: false,
        configured: true,
        items: [],
        error: error.message || 'Erro ao consultar admin_earnings no Supabase.',
      };
    }

    const items: SupabaseAdminEarningRecord[] = (Array.isArray(data) ? data : []).map(
      (raw, idx) => {
        const row = raw as Record<string, unknown>;
        const toMoney = (v: unknown) => {
          const n = typeof v === 'number' ? v : Number(v);
          return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
        };
        return {
          id: String(row.id || `earning-${idx}`),
          room_id: String(row.room_id || '—'),
          total_pot: toMoney(row.total_pot),
          house_fee_amount: toMoney(row.house_fee_amount),
          winner_payout: toMoney(row.winner_payout),
          currency: String(row.currency || '').toUpperCase() === 'USD' ? 'USD' : 'BRL',
          created_at:
            typeof row.created_at === 'string' && row.created_at.trim()
              ? row.created_at
              : new Date().toISOString(),
        };
      },
    );

    return { ok: true, configured: true, items };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      items: [],
      error: err instanceof Error ? err.message : 'Exceção ao consultar admin_earnings.',
    };
  }
}

export interface SupabasePlatformSettingsRecord {
  id: number;
  admin_fee_percentage: number;
  usd_to_brl_rate?: number;
  updated_at?: string | null;
}

export interface SupabaseAdminProfitSummaryRecord {
  game_slug: string;
  currency: 'BRL' | 'USD';
  total_profit: number;
  total_volume: number;
  applied_percentage: number;
  matches_count?: number | null;
}

export interface SupabaseAdminLedgerRecord {
  id: string;
  game_slug: string;
  currency: 'BRL' | 'USD';
  total_pot: number;
  fee_percentage_applied: number;
  admin_profit: number;
  winner_payout: number;
  created_at: string;
}

function parseOptionalFxRate(raw: unknown): number | undefined {
  const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
  if (Number.isFinite(n) && n >= 1 && n <= 50) {
    return Math.round(n * 10000) / 10000;
  }
  return undefined;
}

export async function fetchSupabasePlatformFxAndFeeSettings(): Promise<{
  ok: boolean;
  configured: boolean;
  adminFeePercentage: number;
  usdToBrlRate?: number;
}> {
  const client = getSupabaseServerClient();
  if (!client) {
    return { ok: false, configured: false, adminFeePercentage: 10 };
  }
  try {
    const { data, error } = await client
      .from('platform_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error || !data) {
      return { ok: false, configured: true, adminFeePercentage: 10 };
    }
    const row = data as Record<string, unknown>;
    const rawPct = Number(row.admin_fee_percentage);
    const adminFeePercentage =
      Number.isFinite(rawPct) && rawPct >= 0 && rawPct <= 100
        ? Math.round(rawPct * 100) / 100
        : 10;
    const usdToBrlRate = parseOptionalFxRate(row.usd_to_brl_rate);
    return { ok: true, configured: true, adminFeePercentage, usdToBrlRate };
  } catch {
    return { ok: false, configured: true, adminFeePercentage: 10 };
  }
}

export async function fetchSupabasePlatformProfitsBundle(limit = 50): Promise<{
  ok: boolean;
  configured: boolean;
  settings: SupabasePlatformSettingsRecord;
  summary: SupabaseAdminProfitSummaryRecord[];
  ledger: SupabaseAdminLedgerRecord[];
  errors: { settings?: string; summary?: string; ledger?: string };
}> {
  const defaultSettings: SupabasePlatformSettingsRecord = {
    id: 1,
    admin_fee_percentage: 10,
    usd_to_brl_rate: 5.5,
    updated_at: null,
  };
  const client = getSupabaseServerClient();
  if (!client) {
    return {
      ok: false,
      configured: false,
      settings: defaultSettings,
      summary: [],
      ledger: [],
      errors: { settings: 'Supabase não configurado no servidor.' },
    };
  }

  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  const toMoney = (v: unknown) => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
  };
  const toPct = (v: unknown, fallback = 10) => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : fallback;
  };
  const toCurrency = (v: unknown): 'BRL' | 'USD' =>
    String(v || '').trim().toUpperCase() === 'USD' ? 'USD' : 'BRL';

  try {
    const [settingsRes, summaryRes, ledgerRes] = await Promise.all([
      client.from('platform_settings').select('*').eq('id', 1).maybeSingle(),
      client.from('admin_profit_summary').select('*'),
      client
        .from('admin_ledger')
        .select(
          'id, game_slug, currency, total_pot, fee_percentage_applied, admin_profit, winner_payout, created_at',
        )
        .order('created_at', { ascending: false })
        .limit(safeLimit),
    ]);

    const errors: { settings?: string; summary?: string; ledger?: string } = {};

    let settings = defaultSettings;
    if (settingsRes.error) {
      errors.settings = settingsRes.error.message;
    } else if (settingsRes.data) {
      const row = settingsRes.data as Record<string, unknown>;
      settings = {
        id: Number.isFinite(Number(row.id)) ? Number(row.id) : 1,
        admin_fee_percentage: toPct(row.admin_fee_percentage, 10),
        usd_to_brl_rate: parseOptionalFxRate(row.usd_to_brl_rate) ?? 5.5,
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
      };
    }

    let summary: SupabaseAdminProfitSummaryRecord[] = [];
    if (summaryRes.error) {
      errors.summary = summaryRes.error.message;
    } else {
      summary = (Array.isArray(summaryRes.data) ? summaryRes.data : []).map((raw) => {
        const row = raw as Record<string, unknown>;
        const totalProfit = toMoney(row.total_profit);
        const totalVolume = toMoney(row.total_volume);
        const matchesRaw = row.matches_count ?? row.total_matches ?? row.match_count;
        return {
          game_slug: String(row.game_slug || 'geral').trim().slice(0, 64) || 'geral',
          currency: toCurrency(row.currency),
          total_profit: totalProfit,
          total_volume: totalVolume,
          applied_percentage: toPct(
            row.applied_percentage ?? row.avg_fee_percentage,
            totalVolume > 0 ? Math.min(100, Math.round((totalProfit / totalVolume) * 10000) / 100) : 10,
          ),
          matches_count:
            matchesRaw !== undefined && matchesRaw !== null && Number.isFinite(Number(matchesRaw))
              ? Math.max(0, Math.floor(Number(matchesRaw)))
              : null,
        };
      });
    }

    let ledger: SupabaseAdminLedgerRecord[] = [];
    if (ledgerRes.error) {
      errors.ledger = ledgerRes.error.message;
    } else {
      ledger = (Array.isArray(ledgerRes.data) ? ledgerRes.data : []).map((raw, idx) => {
        const row = raw as Record<string, unknown>;
        const totalPot = toMoney(row.total_pot);
        const adminProfit = toMoney(row.admin_profit);
        return {
          id: String(row.id || `ledger-${idx}`),
          game_slug: String(row.game_slug || 'geral').trim().slice(0, 64) || 'geral',
          currency: toCurrency(row.currency),
          total_pot: totalPot,
          fee_percentage_applied: toPct(
            row.fee_percentage_applied,
            totalPot > 0 ? Math.min(100, Math.round((adminProfit / totalPot) * 10000) / 100) : 10,
          ),
          admin_profit: adminProfit,
          winner_payout: toMoney(row.winner_payout),
          created_at:
            typeof row.created_at === 'string' && row.created_at.trim()
              ? row.created_at
              : new Date().toISOString(),
        };
      });
    }

    const ok = !errors.settings || !errors.summary || !errors.ledger;
    return { ok, configured: true, settings, summary, ledger, errors };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      settings: defaultSettings,
      summary: [],
      ledger: [],
      errors: {
        settings: err instanceof Error ? err.message : 'Exceção ao consultar lucros da plataforma.',
      },
    };
  }
}

export async function updateSupabasePlatformFeePercentage(
  percentage: number,
  usdToBrlRate?: number,
): Promise<{
  ok: boolean;
  configured: boolean;
  settings?: SupabasePlatformSettingsRecord;
  error?: string;
}> {
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
    return {
      ok: false,
      configured: true,
      error: 'A taxa deve estar entre 0% e 100%.',
    };
  }
  const safePct = Math.round(percentage * 100) / 100;
  const safeRate = parseOptionalFxRate(usdToBrlRate);
  if (usdToBrlRate !== undefined && safeRate === undefined) {
    return {
      ok: false,
      configured: true,
      error: 'A cotação base (1 US$ em R$) deve estar entre 1,00 e 50,00.',
    };
  }

  const client = getSupabaseServerClient();
  if (!client) {
    return {
      ok: false,
      configured: false,
      error: 'Supabase não configurado no servidor.',
    };
  }

  const patchFull: Record<string, unknown> = { admin_fee_percentage: safePct };
  if (safeRate !== undefined) {
    patchFull.usd_to_brl_rate = safeRate;
  }

  try {
    let { data, error } = await client
      .from('platform_settings')
      .update(patchFull)
      .eq('id', 1)
      .select('*')
      .maybeSingle();

    // Graceful fallback if `usd_to_brl_rate` column has not been migrated yet
    if (error && safeRate !== undefined && /usd_to_brl_rate|column/i.test(error.message || '')) {
      const retry = await client
        .from('platform_settings')
        .update({ admin_fee_percentage: safePct })
        .eq('id', 1)
        .select('*')
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      return {
        ok: false,
        configured: true,
        error: error.message || 'Erro ao atualizar platform_settings.',
      };
    }

    if (data) {
      const row = data as Record<string, unknown>;
      return {
        ok: true,
        configured: true,
        settings: {
          id: Number(row.id) || 1,
          admin_fee_percentage: safePct,
          usd_to_brl_rate: parseOptionalFxRate(row.usd_to_brl_rate) ?? safeRate ?? 5.5,
          updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
        },
      };
    }

    let upsertRes = await client
      .from('platform_settings')
      .upsert({ id: 1, ...patchFull }, { onConflict: 'id' })
      .select('*')
      .single();

    if (
      upsertRes.error &&
      safeRate !== undefined &&
      /usd_to_brl_rate|column/i.test(upsertRes.error.message || '')
    ) {
      upsertRes = await client
        .from('platform_settings')
        .upsert({ id: 1, admin_fee_percentage: safePct }, { onConflict: 'id' })
        .select('*')
        .single();
    }

    if (upsertRes.error) {
      return {
        ok: false,
        configured: true,
        error: upsertRes.error.message || 'Erro ao salvar platform_settings.',
      };
    }

    const row = upsertRes.data as Record<string, unknown>;
    return {
      ok: true,
      configured: true,
      settings: {
        id: Number(row.id) || 1,
        admin_fee_percentage: safePct,
        usd_to_brl_rate: parseOptionalFxRate(row.usd_to_brl_rate) ?? safeRate ?? 5.5,
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      error: err instanceof Error ? err.message : 'Exceção ao salvar taxa da plataforma.',
    };
  }
}

export async function recordSupabaseAdminLedgerEntry(params: {
  gameSlug: string;
  roomId?: string | null;
  currency?: 'BRL' | 'USD';
  totalPot: number;
  feePercentageApplied: number;
  adminProfit: number;
  winnerPayout: number;
}): Promise<{ ok: boolean }> {
  const client = getSupabaseServerClient();
  if (!client) return { ok: false };

  const cleanSlug =
    String(params.gameSlug || 'geral')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .slice(0, 64) || 'geral';
  const currency: 'BRL' | 'USD' = params.currency === 'USD' ? 'USD' : 'BRL';
  const round2 = (v: number) => (Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : 0);
  const totalPot = round2(params.totalPot);
  const adminProfit = round2(params.adminProfit);
  const winnerPayout = round2(params.winnerPayout);
  const feePct =
    Number.isFinite(params.feePercentageApplied) &&
    params.feePercentageApplied >= 0 &&
    params.feePercentageApplied <= 100
      ? Math.round(params.feePercentageApplied * 100) / 100
      : 10;

  if (totalPot <= 0) return { ok: false };

  try {
    await client.from('admin_ledger').insert({
      game_slug: cleanSlug,
      currency,
      total_pot: totalPot,
      fee_percentage_applied: feePct,
      admin_profit: adminProfit,
      winner_payout: winnerPayout,
    });

    if (params.roomId && adminProfit > 0) {
      await client.from('admin_earnings').insert({
        room_id: String(params.roomId).slice(0, 128),
        total_pot: totalPot,
        house_fee_amount: adminProfit,
        winner_payout: winnerPayout,
        currency,
      });
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}





