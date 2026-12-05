import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://iprwsdaoioolygztjdzb.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_E1ioZsxDWCfpuoZyNMBGow_72plnanH';

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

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


