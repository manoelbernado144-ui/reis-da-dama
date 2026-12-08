-- Reference schema for Formula 1 Multiplayer (up to 8 players) with Global Multi-Currency Betting (BRL / USD)
CREATE TABLE IF NOT EXISTS public.f1_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL DEFAULT 'Grande Prêmio F1',
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'racing', 'finished')),
  max_players INTEGER NOT NULL DEFAULT 8,
  bet_amount NUMERIC(10, 2) NOT NULL DEFAULT 2.00,
  bet_currency TEXT NOT NULL DEFAULT 'BRL' CHECK (bet_currency IN ('BRL', 'USD')),
  exchange_rate NUMERIC(10, 4) NOT NULL DEFAULT 5.5000,
  host_id UUID,
  winner_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((bet_currency = 'USD' AND bet_amount >= 5.00) OR (bet_currency = 'BRL' AND bet_amount >= 2.00))
);

-- Safely add global betting columns if f1_rooms already existed
ALTER TABLE public.f1_rooms ADD COLUMN IF NOT EXISTS bet_amount NUMERIC(10, 2) NOT NULL DEFAULT 2.00;
ALTER TABLE public.f1_rooms ADD COLUMN IF NOT EXISTS bet_currency TEXT NOT NULL DEFAULT 'BRL';
ALTER TABLE public.f1_rooms ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(10, 4) NOT NULL DEFAULT 5.5000;

CREATE TABLE IF NOT EXISTS public.f1_room_players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.f1_rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  username TEXT NOT NULL DEFAULT 'Piloto F1',
  color TEXT NOT NULL DEFAULT 'red',
  is_ready BOOLEAN NOT NULL DEFAULT false,
  paid_currency TEXT DEFAULT 'BRL',
  paid_amount NUMERIC(10, 2) DEFAULT 0,
  paid_brl NUMERIC(10, 2) DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (room_id, user_id)
);

ALTER TABLE public.f1_room_players ADD COLUMN IF NOT EXISTS paid_currency TEXT DEFAULT 'BRL';
ALTER TABLE public.f1_room_players ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(10, 2) DEFAULT 0;
ALTER TABLE public.f1_room_players ADD COLUMN IF NOT EXISTS paid_brl NUMERIC(10, 2) DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_f1_room_players_room_id ON public.f1_room_players(room_id);
CREATE INDEX IF NOT EXISTS idx_f1_rooms_status ON public.f1_rooms(status);

-- Ensure Supabase Realtime emits postgres_changes for lobby & room sync
ALTER PUBLICATION supabase_realtime ADD TABLE public.f1_rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.f1_room_players;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.f1_rooms TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.f1_room_players TO authenticated;
GRANT SELECT ON public.f1_rooms TO anon;
GRANT SELECT ON public.f1_room_players TO anon;
