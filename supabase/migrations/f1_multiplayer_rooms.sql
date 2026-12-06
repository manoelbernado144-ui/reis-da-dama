-- Reference schema for Formula 1 Multiplayer (up to 8 players)
CREATE TABLE IF NOT EXISTS public.f1_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL DEFAULT 'Grande Prêmio F1',
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'racing', 'finished')),
  max_players INTEGER NOT NULL DEFAULT 8,
  host_id UUID,
  winner_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.f1_room_players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.f1_rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  username TEXT NOT NULL DEFAULT 'Piloto F1',
  color TEXT NOT NULL DEFAULT 'red',
  is_ready BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_f1_room_players_room_id ON public.f1_room_players(room_id);
CREATE INDEX IF NOT EXISTS idx_f1_rooms_status ON public.f1_rooms(status);

-- Ensure Supabase Realtime emits postgres_changes for lobby & room sync
ALTER PUBLICATION supabase_realtime ADD TABLE public.f1_rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.f1_room_players;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.f1_rooms TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.f1_room_players TO authenticated;
GRANT SELECT ON public.f1_rooms TO anon;
GRANT SELECT ON public.f1_room_players TO anon;
