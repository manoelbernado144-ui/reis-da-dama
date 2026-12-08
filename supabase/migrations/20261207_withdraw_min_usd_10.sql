-- ============================================================================
-- REIS DA DAMA — Validação de Saque Mínimo em Dólar (US$ 10,00) no Supabase
-- ============================================================================
-- Script 100% idempotente:
-- 1. Registra `min_withdraw_brl = 10.00` e `min_withdraw_usd = 10.00` em `platform_settings`.
-- 2. Garante colunas opcionais `currency` e `valor_solicitado` em `admin_saques` (se existir).
-- 3. Instala trigger BEFORE INSERT OR UPDATE validando saque mínimo (>= US$ 10,00 em USD
--    e >= R$ 10,00 em BRL) em `admin_saques`, `saques` e `withdrawals` (se existirem).
-- 4. Cria RPC transacional `solicitar_saque_usuario(...)` com row-lock (`FOR UPDATE`) que
--    valida `p_currency = 'USD' AND p_valor >= 10.00` ANTES de debitar o saldo ou registrar o saque.
-- ============================================================================

-- 1. CONFIGURAÇÕES DE SAQUE MÍNIMO EM `platform_settings`
ALTER TABLE IF EXISTS public.platform_settings
  ADD COLUMN IF NOT EXISTS min_withdraw_brl NUMERIC(10, 2) NOT NULL DEFAULT 10.00;

ALTER TABLE IF EXISTS public.platform_settings
  ADD COLUMN IF NOT EXISTS min_withdraw_usd NUMERIC(10, 2) NOT NULL DEFAULT 10.00;

DO $$
BEGIN
  IF to_regclass('public.platform_settings') IS NOT NULL THEN
    UPDATE public.platform_settings
       SET min_withdraw_brl = COALESCE(min_withdraw_brl, 10.00),
           min_withdraw_usd = GREATEST(COALESCE(min_withdraw_usd, 10.00), 10.00)
     WHERE id = 1;
  END IF;
END $$;

-- 2. COLUNAS DE MOEDA / VALOR SOLICITADO EM `admin_saques` (SE A TABELA EXISTIR)
DO $$
BEGIN
  IF to_regclass('public.admin_saques') IS NOT NULL THEN
    ALTER TABLE public.admin_saques
      ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'BRL';
    ALTER TABLE public.admin_saques
      ADD COLUMN IF NOT EXISTS valor_solicitado NUMERIC(12, 2);
  END IF;
END $$;

-- 3. TRIGGER DE VALIDAÇÃO DE SAQUE MÍNIMO (BLOQUEIA USD < 10.00 ANTES DO INSERT/UPDATE)
CREATE OR REPLACE FUNCTION public.validate_withdrawal_min_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_row        JSONB := to_jsonb(NEW);
  v_currency   TEXT;
  v_amount     NUMERIC;
  v_destino    TEXT;
  v_is_player  BOOLEAN;
  v_min_brl    NUMERIC := 10.00;
  v_min_usd    NUMERIC := 10.00;
BEGIN
  IF to_regclass('public.platform_settings') IS NOT NULL THEN
    SELECT COALESCE(min_withdraw_brl, 10.00), COALESCE(min_withdraw_usd, 10.00)
      INTO v_min_brl, v_min_usd
      FROM public.platform_settings
     WHERE id = 1;
  END IF;

  IF v_min_usd IS NULL OR v_min_usd < 10.00 THEN
    v_min_usd := 10.00;
  END IF;
  IF v_min_brl IS NULL OR v_min_brl < 10.00 THEN
    v_min_brl := 10.00;
  END IF;

  v_currency := UPPER(
    COALESCE(
      NULLIF(TRIM(v_row->>'currency'), ''),
      NULLIF(TRIM(v_row->>'moeda'), ''),
      'BRL'
    )
  );

  v_amount := COALESCE(
    NULLIF(v_row->>'valor_solicitado', '')::NUMERIC,
    NULLIF(v_row->>'requested_amount', '')::NUMERIC,
    NULLIF(v_row->>'amount', '')::NUMERIC,
    NULLIF(v_row->>'valor', '')::NUMERIC,
    0
  );

  v_destino := COALESCE(v_row->>'destino', '');

  -- Em `admin_saques`, saques internos do ADM (sem prefixo [Saque Jogador]) têm regra própria
  v_is_player := (TG_TABLE_NAME <> 'admin_saques') OR (v_destino ILIKE '[Saque Jogador]%');

  IF NOT v_is_player THEN
    RETURN NEW;
  END IF;

  IF v_currency = 'USD' AND v_amount < v_min_usd THEN
    RAISE EXCEPTION 'O valor mínimo para saque em Dólar (USD) é de US$ %. Valor solicitado: %',
      to_char(v_min_usd, 'FM999999990.00'),
      to_char(v_amount, 'FM999999990.00');
  END IF;

  IF v_currency = 'BRL' AND v_amount < v_min_brl THEN
    RAISE EXCEPTION 'O valor mínimo para saque em Real (BRL) é de R$ %. Valor solicitado: %',
      to_char(v_min_brl, 'FM999999990.00'),
      to_char(v_amount, 'FM999999990.00');
  END IF;

  RETURN NEW;
END;
$$;

-- Anexa o trigger idempotente às tabelas de saque existentes
DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['admin_saques', 'saques', 'withdrawals']
  LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_validate_min_withdrawal ON public.%I', v_table);
      EXECUTE format(
        'CREATE TRIGGER trg_validate_min_withdrawal
           BEFORE INSERT OR UPDATE ON public.%I
           FOR EACH ROW
           EXECUTE FUNCTION public.validate_withdrawal_min_trigger()',
        v_table
      );
    END IF;
  END LOOP;
END $$;

-- 4. RPC TRANSACIONAL DE SOLICITAÇÃO DE SAQUE COM VALIDAÇÃO DE MÍNIMO EM USD (>= 10.00)
-- Valida o mínimo em USD/BRL e trava a linha do usuário (`FOR UPDATE`) ANTES de debitar o saldo.
CREATE OR REPLACE FUNCTION public.solicitar_saque_usuario(
  p_email TEXT,
  p_valor NUMERIC,
  p_currency TEXT DEFAULT 'BRL',
  p_metodo TEXT DEFAULT 'pix',
  p_destino TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email        TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_caller_email TEXT := LOWER(TRIM(COALESCE(auth.jwt() ->> 'email', '')));
  v_currency     TEXT := UPPER(COALESCE(NULLIF(TRIM(p_currency), ''), 'BRL'));
  v_metodo       TEXT := LOWER(COALESCE(NULLIF(TRIM(p_metodo), ''), 'pix'));
  v_destino      TEXT := TRIM(COALESCE(p_destino, ''));
  v_min_brl      NUMERIC := 10.00;
  v_min_usd      NUMERIC := 10.00;
  v_debit_brl    NUMERIC;
  v_current_bal  NUMERIC;
  v_new_bal      NUMERIC;
  v_saque_id     UUID;
BEGIN
  IF v_email = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'E-mail do usuário inválido.');
  END IF;

  -- Garante que um usuário autenticado só possa solicitar saque da própria conta
  IF COALESCE(auth.role(), '') = 'authenticated' AND (v_caller_email = '' OR v_caller_email <> v_email) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Acesso não autorizado para solicitar saque desta conta.');
  END IF;

  IF p_valor IS NULL OR p_valor <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Informe um valor válido para saque.');
  END IF;

  IF to_regclass('public.platform_settings') IS NOT NULL THEN
    SELECT COALESCE(min_withdraw_brl, 10.00), COALESCE(min_withdraw_usd, 10.00)
      INTO v_min_brl, v_min_usd
      FROM public.platform_settings
     WHERE id = 1;
  END IF;

  IF v_min_usd IS NULL OR v_min_usd < 10.00 THEN
    v_min_usd := 10.00;
  END IF;
  IF v_min_brl IS NULL OR v_min_brl < 10.00 THEN
    v_min_brl := 10.00;
  END IF;

  -- Validação estrita do valor mínimo antes de debitar o saldo ou registrar a solicitação
  IF v_currency = 'USD' AND p_valor < v_min_usd THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', format('O valor mínimo para saque em Dólar é de US$ %s.', to_char(v_min_usd, 'FM999999990.00'))
    );
  END IF;

  IF v_currency = 'BRL' AND p_valor < v_min_brl THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', format('O valor mínimo para saque é de R$ %s.', to_char(v_min_brl, 'FM999999990.00'))
    );
  END IF;

  -- Converte para BRL usando a cotação configurada em `platform_settings`
  IF to_regprocedure('public.convert_match_currency(numeric,text,text)') IS NOT NULL THEN
    v_debit_brl := public.convert_match_currency(p_valor, v_currency, 'BRL');
  ELSE
    v_debit_brl := CASE WHEN v_currency = 'USD' THEN ROUND(p_valor * 5.50, 2) ELSE ROUND(p_valor, 2) END;
  END IF;

  SELECT COALESCE(saldo_fichas, 0)
    INTO v_current_bal
    FROM public.profiles
   WHERE LOWER(email) = v_email
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Perfil do usuário não encontrado.');
  END IF;

  IF v_current_bal < v_debit_brl THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Saldo insuficiente para solicitar este saque.');
  END IF;

  v_new_bal := ROUND(v_current_bal - v_debit_brl, 2);

  UPDATE public.profiles
     SET saldo_fichas = v_new_bal
   WHERE LOWER(email) = v_email;

  IF to_regclass('public.admin_saques') IS NOT NULL THEN
    INSERT INTO public.admin_saques (valor, currency, valor_solicitado, destino, status, email)
    VALUES (
      v_debit_brl,
      v_currency,
      ROUND(p_valor, 2),
      format('[Saque Jogador] (%s) | Método: %s | Destino: %s', v_email, UPPER(v_metodo), v_destino),
      'pendente',
      v_email
    )
    RETURNING id INTO v_saque_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'saque_id', v_saque_id,
    'currency', v_currency,
    'valor_solicitado', ROUND(p_valor, 2),
    'debitado_brl', v_debit_brl,
    'novo_saldo', v_new_bal
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.solicitar_saque_usuario(TEXT, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;
