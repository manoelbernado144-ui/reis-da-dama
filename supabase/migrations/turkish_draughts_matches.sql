-- ============================================================================
-- Türk Daması (Damas Turcas) Multiplayer Online — Supabase SQL Schema
-- ============================================================================

-- 1. Profiles table (extends existing public.profiles safely if already present)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY,
  username TEXT NOT NULL DEFAULT 'Jogador',
  country_code TEXT NOT NULL DEFAULT 'BR',
  currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD', 'TRY')),
  balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS country_code TEXT DEFAULT 'BR';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'BRL';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS balance NUMERIC(12, 2) DEFAULT 0.00;

-- 2. Matches table for real-time 1v1 Türk Daması games with real stakes
CREATE TABLE IF NOT EXISTS public.matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player1_id UUID NOT NULL,
  player2_id UUID,
  bet_amount NUMERIC(10, 2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD', 'TRY')),
  CHECK (
    (currency = 'USD' AND bet_amount >= 5.00)
    OR (currency = 'BRL' AND bet_amount >= 2.00)
    OR (currency = 'TRY' AND bet_amount >= 175.00)
  ),
  board_state JSONB NOT NULL,
  current_turn TEXT NOT NULL DEFAULT 'white' CHECK (current_turn IN ('white', 'black')),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'finished', 'cancelled')),
  winner_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_matches_status_created
  ON public.matches (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_matches_players
  ON public.matches (player1_id, player2_id);

-- 3. Enable Supabase Realtime postgres_changes for `matches`
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.matches;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 4. Grants for authenticated clients & read-only open lobby listing
GRANT SELECT, INSERT, UPDATE ON public.matches TO authenticated;
GRANT SELECT ON public.matches TO anon;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
