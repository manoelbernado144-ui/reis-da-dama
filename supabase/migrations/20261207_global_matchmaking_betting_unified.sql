-- ============================================================================
-- REIS DA DAMA — Matchmaking Global (BRL & USD), Mínimos Unificados e Rake 10%
-- ============================================================================
-- Regras obrigatórias aplicadas no banco de dados (idempotente):
-- 1. Cotação base configurável (`platform_settings.usd_to_brl_rate`, padrão 5.50)
--    e taxa da plataforma (`platform_settings.admin_fee_percentage`, padrão 10%).
-- 2. Valor mínimo de entrada unificado em TODOS os jogos:
--    - BRL (Real): mínimo R$ 2,00 (`min_bet_brl = 2.00`)
--    - USD (Dólar): mínimo US$ 5,00 (`min_bet_usd = 5.00`)
--    Validado via trigger antes de criar/atualizar salas e via RPC antes de debitar.
-- 3. Cálculo proporcional de pote, desconto automático de 10% (house fee) e
--    crédito de 90% ao vencedor com registro em `admin_ledger`, `admin_earnings`
--    e `carteira_adm`.
-- ============================================================================

-- 1. CONFIGURAÇÕES GLOBAIS DA PLATAFORMA (`platform_settings`)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  admin_fee_percentage NUMERIC(5, 2) NOT NULL DEFAULT 10.00 CHECK (admin_fee_percentage >= 0 AND admin_fee_percentage <= 100),
  usd_to_brl_rate NUMERIC(10, 4) NOT NULL DEFAULT 5.5000 CHECK (usd_to_brl_rate >= 1.0000 AND usd_to_brl_rate <= 50.0000),
  min_bet_brl NUMERIC(10, 2) NOT NULL DEFAULT 2.00 CHECK (min_bet_brl >= 0.01),
  min_bet_usd NUMERIC(10, 2) NOT NULL DEFAULT 5.00 CHECK (min_bet_usd >= 0.01),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS admin_fee_percentage NUMERIC(5, 2) NOT NULL DEFAULT 10.00;
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS usd_to_brl_rate NUMERIC(10, 4) NOT NULL DEFAULT 5.5000;
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS min_bet_brl NUMERIC(10, 2) NOT NULL DEFAULT 2.00;
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS min_bet_usd NUMERIC(10, 2) NOT NULL DEFAULT 5.00;
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

INSERT INTO public.platform_settings (id, admin_fee_percentage, usd_to_brl_rate, min_bet_brl, min_bet_usd)
VALUES (1, 10.00, 5.5000, 2.00, 5.00)
ON CONFLICT (id) DO UPDATE
SET
  min_bet_brl = EXCLUDED.min_bet_brl,
  min_bet_usd = EXCLUDED.min_bet_usd,
  usd_to_brl_rate = COALESCE(public.platform_settings.usd_to_brl_rate, 5.5000),
  admin_fee_percentage = COALESCE(public.platform_settings.admin_fee_percentage, 10.00);

-- 2. FUNÇÃO AUXILIAR DE CONVERSÃO PROPORCIONAL (BRL <-> USD) VIA `platform_settings`
CREATE OR REPLACE FUNCTION public.convert_match_currency(
  p_amount NUMERIC,
  p_from_currency TEXT,
  p_to_currency TEXT
)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_from TEXT := UPPER(COALESCE(NULLIF(TRIM(p_from_currency), ''), 'BRL'));
  v_to   TEXT := UPPER(COALESCE(NULLIF(TRIM(p_to_currency), ''), 'BRL'));
  v_rate NUMERIC := 5.5000;
  v_usd  NUMERIC;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN 0;
  END IF;
  IF v_from = v_to THEN
    RETURN ROUND(p_amount, 2);
  END IF;

  SELECT COALESCE(usd_to_brl_rate, 5.5000)
    INTO v_rate
    FROM public.platform_settings
   WHERE id = 1;

  IF v_rate IS NULL OR v_rate < 1 THEN
    v_rate := 5.5000;
  END IF;

  -- Pivô em USD
  IF v_from = 'BRL' THEN
    v_usd := p_amount / v_rate;
  ELSIF v_from = 'TRY' THEN
    v_usd := p_amount / 35.0;
  ELSE
    v_usd := p_amount;
  END IF;

  IF v_to = 'USD' THEN
    RETURN ROUND(v_usd, 2);
  ELSIF v_to = 'TRY' THEN
    RETURN ROUND(v_usd * 35.0, 2);
  ELSE
    RETURN ROUND(v_usd * v_rate, 2);
  END IF;
END;
$$;

-- 3. TRIGGER UNIFICADO DE VALIDAÇÃO DE APOSTA MÍNIMA (R$ 2,00 BRL / US$ 5,00 USD)
CREATE OR REPLACE FUNCTION public.validate_global_match_bet_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_currency TEXT;
  v_amount   NUMERIC;
  v_min_brl  NUMERIC := 2.00;
  v_min_usd  NUMERIC := 5.00;
BEGIN
  SELECT COALESCE(min_bet_brl, 2.00), COALESCE(min_bet_usd, 5.00)
    INTO v_min_brl, v_min_usd
    FROM public.platform_settings
   WHERE id = 1;

  v_currency := UPPER(
    COALESCE(
      to_jsonb(NEW)->>'bet_currency',
      to_jsonb(NEW)->>'currency',
      'BRL'
    )
  );
  v_amount := COALESCE((to_jsonb(NEW)->>'bet_amount')::NUMERIC, 0);

  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'Aposta obrigatória. Valor mínimo: R$ % (BRL) ou US$ % (USD).', v_min_brl, v_min_usd;
  END IF;

  IF v_currency = 'USD' AND v_amount < v_min_usd THEN
    RAISE EXCEPTION 'Valor mínimo de entrada em Dólar (USD) é US$ %. Valor enviado: %', v_min_usd, v_amount;
  ELSIF v_currency = 'BRL' AND v_amount < v_min_brl THEN
    RAISE EXCEPTION 'Valor mínimo de entrada em Real (BRL) é R$ %. Valor enviado: %', v_min_brl, v_amount;
  ELSIF v_currency = 'TRY' AND v_amount < 175.00 THEN
    RAISE EXCEPTION 'Valor mínimo de entrada em Lira Turca (TRY) é 175.00. Valor enviado: %', v_amount;
  END IF;

  RETURN NEW;
END;
$$;

-- Atualiza constraint antiga em `public.matches` (era >= 3.00) e anexa trigger unificado
DO $$
BEGIN
  IF to_regclass('public.matches') IS NOT NULL THEN
    ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_bet_amount_check;
    ALTER TABLE public.matches
      ADD CONSTRAINT matches_bet_amount_check CHECK (
        (UPPER(currency) = 'USD' AND bet_amount >= 5.00)
        OR (UPPER(currency) = 'BRL' AND bet_amount >= 2.00)
        OR (UPPER(currency) = 'TRY' AND bet_amount >= 175.00)
      );
    DROP TRIGGER IF EXISTS trg_validate_matches_global_bet ON public.matches;
    CREATE TRIGGER trg_validate_matches_global_bet
      BEFORE INSERT OR UPDATE OF bet_amount, currency ON public.matches
      FOR EACH ROW
      EXECUTE FUNCTION public.validate_global_match_bet_trigger();
  END IF;
END $$;

-- Atualiza default e anexa trigger unificado em `public.f1_rooms`
DO $$
BEGIN
  IF to_regclass('public.f1_rooms') IS NOT NULL THEN
    ALTER TABLE public.f1_rooms ALTER COLUMN bet_amount SET DEFAULT 2.00;
    ALTER TABLE public.f1_rooms DROP CONSTRAINT IF EXISTS f1_rooms_bet_amount_check;
    ALTER TABLE public.f1_rooms
      ADD CONSTRAINT f1_rooms_bet_amount_check CHECK (
        (UPPER(bet_currency) = 'USD' AND bet_amount >= 5.00)
        OR (UPPER(bet_currency) = 'BRL' AND bet_amount >= 2.00)
      );
    DROP TRIGGER IF EXISTS trg_validate_f1_rooms_global_bet ON public.f1_rooms;
    CREATE TRIGGER trg_validate_f1_rooms_global_bet
      BEFORE INSERT OR UPDATE OF bet_amount, bet_currency ON public.f1_rooms
      FOR EACH ROW
      EXECUTE FUNCTION public.validate_global_match_bet_trigger();
  END IF;
END $$;

-- 4. RPC DE DÉBITO DE ENTRADA COM VALIDAÇÃO DE MÍNIMO E CONVERSÃO PROPORCIONAL
-- Mantém compatibilidade total com chamadas existentes `apostar_partida(p_email, p_valor)`
CREATE OR REPLACE FUNCTION public.apostar_partida(
  p_email TEXT,
  p_valor NUMERIC,
  p_currency TEXT DEFAULT 'BRL',
  p_is_cross_currency_join BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_email       TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_currency    TEXT := UPPER(COALESCE(NULLIF(TRIM(p_currency), ''), 'BRL'));
  v_min_brl     NUMERIC := 2.00;
  v_min_usd     NUMERIC := 5.00;
  v_debit_brl   NUMERIC;
  v_current_bal NUMERIC;
  v_new_bal     NUMERIC;
BEGIN
  IF v_email = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'E-mail do jogador inválido.');
  END IF;

  IF p_valor IS NULL OR p_valor <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Valor de aposta inválido.');
  END IF;

  SELECT COALESCE(min_bet_brl, 2.00), COALESCE(min_bet_usd, 5.00)
    INTO v_min_brl, v_min_usd
    FROM public.platform_settings
   WHERE id = 1;

  -- Validação de valor mínimo antes de debitar o saldo
  IF v_currency = 'USD' AND NOT p_is_cross_currency_join AND p_valor < v_min_usd THEN
    RETURN jsonb_build_object('ok', false, 'error', format('Valor mínimo de entrada em Dólar é US$ %s.', v_min_usd));
  END IF;

  v_debit_brl := public.convert_match_currency(p_valor, v_currency, 'BRL');

  IF v_debit_brl < v_min_brl THEN
    RETURN jsonb_build_object('ok', false, 'error', format('Valor mínimo de entrada é R$ %s.', v_min_brl));
  END IF;

  SELECT COALESCE(saldo_fichas, 0)
    INTO v_current_bal
    FROM public.profiles
   WHERE LOWER(email) = v_email
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Perfil do jogador não encontrado.');
  END IF;

  IF v_current_bal < v_debit_brl THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Saldo insuficiente para entrar na partida.');
  END IF;

  v_new_bal := ROUND(v_current_bal - v_debit_brl, 2);

  UPDATE public.profiles
     SET saldo_fichas = v_new_bal
   WHERE LOWER(email) = v_email;

  RETURN jsonb_build_object(
    'ok', true,
    'novo_saldo', v_new_bal,
    'saldo_fichas', v_new_bal,
    'debitado_brl', v_debit_brl
  );
END;
$$;

-- 5. RPC UNIFICADO DE LIQUIDAÇÃO (POTE TOTAL -> -10% ADM -> +90% VENCEDOR PROPORCIONAL)
CREATE OR REPLACE FUNCTION public.liquidar_partida_global(
  p_game_slug TEXT,
  p_room_id TEXT,
  p_winner_email TEXT,
  p_total_pot NUMERIC,
  p_pot_currency TEXT DEFAULT 'BRL',
  p_winner_currency TEXT DEFAULT 'BRL'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_email           TEXT := LOWER(TRIM(COALESCE(p_winner_email, '')));
  v_pot_currency    TEXT := UPPER(COALESCE(NULLIF(TRIM(p_pot_currency), ''), 'BRL'));
  v_win_currency    TEXT := UPPER(COALESCE(NULLIF(TRIM(p_winner_currency), ''), 'BRL'));
  v_game_slug       TEXT := LOWER(COALESCE(NULLIF(TRIM(p_game_slug), ''), 'geral'));
  v_fee_pct         NUMERIC := 10.00;
  v_admin_profit    NUMERIC;
  v_winner_payout   NUMERIC;
  v_winner_brl      NUMERIC;
  v_admin_brl       NUMERIC;
  v_new_bal         NUMERIC;
BEGIN
  IF v_email = '' OR p_total_pot IS NULL OR p_total_pot <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Parâmetros inválidos para liquidação.');
  END IF;

  SELECT COALESCE(admin_fee_percentage, 10.00)
    INTO v_fee_pct
    FROM public.platform_settings
   WHERE id = 1;

  v_admin_profit  := ROUND(p_total_pot * (v_fee_pct / 100.0), 2);
  v_winner_payout := ROUND(GREATEST(0, p_total_pot - v_admin_profit), 2);
  v_winner_brl    := public.convert_match_currency(v_winner_payout, v_pot_currency, 'BRL');
  v_admin_brl     := public.convert_match_currency(v_admin_profit, v_pot_currency, 'BRL');

  UPDATE public.profiles
     SET saldo_fichas = ROUND(COALESCE(saldo_fichas, 0) + v_winner_brl, 2)
   WHERE LOWER(email) = v_email
   RETURNING saldo_fichas INTO v_new_bal;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Vencedor não encontrado em profiles.');
  END IF;

  -- Registra extrato na tabela `admin_ledger` se existir
  IF to_regclass('public.admin_ledger') IS NOT NULL THEN
    INSERT INTO public.admin_ledger (
      game_slug, currency, total_pot, fee_percentage_applied, admin_profit, winner_payout
    ) VALUES (
      v_game_slug,
      CASE WHEN v_pot_currency = 'USD' THEN 'USD' ELSE 'BRL' END,
      ROUND(p_total_pot, 2),
      v_fee_pct,
      v_admin_profit,
      v_winner_payout
    );
  END IF;

  -- Registra em `admin_earnings` se existir (idempotente por room_id)
  IF to_regclass('public.admin_earnings') IS NOT NULL AND COALESCE(TRIM(p_room_id), '') <> '' THEN
    INSERT INTO public.admin_earnings (
      room_id, total_pot, house_fee_amount, winner_payout, currency
    ) VALUES (
      TRIM(p_room_id),
      ROUND(p_total_pot, 2),
      v_admin_profit,
      v_winner_payout,
      CASE WHEN v_pot_currency = 'USD' THEN 'USD' ELSE 'BRL' END
    )
    ON CONFLICT (room_id) DO NOTHING;
  END IF;

  -- Atualiza saldo consolidado em `carteira_adm` se existir
  IF to_regclass('public.carteira_adm') IS NOT NULL AND v_admin_brl > 0 THEN
    UPDATE public.carteira_adm
       SET saldo = ROUND(COALESCE(saldo, 0) + v_admin_brl, 2);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'fee_percentage_applied', v_fee_pct,
    'total_pot', ROUND(p_total_pot, 2),
    'admin_profit', v_admin_profit,
    'winner_payout', v_winner_payout,
    'winner_payout_in_winner_currency', public.convert_match_currency(v_winner_payout, v_pot_currency, v_win_currency),
    'novo_saldo', v_new_bal
  );
END;
$$;

GRANT SELECT ON public.platform_settings TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.convert_match_currency(NUMERIC, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apostar_partida(TEXT, NUMERIC, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.liquidar_partida_global(TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT) TO authenticated;
