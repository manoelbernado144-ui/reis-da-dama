-- House 10% fee earnings ledger for Formula 1 Grand Prix 8P & global multi-currency matches
CREATE TABLE IF NOT EXISTS public.admin_earnings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id TEXT NOT NULL UNIQUE,
  total_pot NUMERIC(12, 2) NOT NULL CHECK (total_pot >= 0),
  house_fee_amount NUMERIC(12, 2) NOT NULL CHECK (house_fee_amount >= 0),
  winner_payout NUMERIC(12, 2) NOT NULL CHECK (winner_payout >= 0),
  currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_earnings_created_at
  ON public.admin_earnings (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_earnings_currency
  ON public.admin_earnings (currency);

-- Enable live updates for Admin Panel
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_earnings;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Privileges: authenticated sessions can insert on race finish & read in Admin Panel
GRANT SELECT, INSERT ON public.admin_earnings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_earnings TO service_role;
