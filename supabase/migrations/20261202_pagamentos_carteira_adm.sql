-- =============================================================================
-- REIS DA DAMA — Migração Supabase: pagamentos, carteira_adm e movimentações
-- Script 100% idempotente: pode ser executado com segurança mesmo que a tabela
-- `public.pagamentos` já exista em produção.
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. TABELA: public.pagamentos
-- Colunas usadas em src/lib/supabaseServer.ts:
-- id, user_id, email, valor, status, payment_id, creditado, created_at
create table if not exists public.pagamentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid null,
  email text not null default '',
  valor numeric(12, 2) not null default 0.00 check (valor >= 0),
  status text not null default 'pending',
  payment_id text not null,
  creditado boolean not null default false,
  created_at timestamptz not null default now()
);

-- Garante a coluna `creditado` caso `public.pagamentos` já existisse anteriormente
alter table public.pagamentos
  add column if not exists creditado boolean not null default false;

create unique index if not exists pagamentos_payment_id_uidx
  on public.pagamentos (payment_id);

create index if not exists pagamentos_user_id_idx
  on public.pagamentos (user_id);

create index if not exists pagamentos_email_idx
  on public.pagamentos (lower(email));

create index if not exists pagamentos_created_at_idx
  on public.pagamentos (created_at desc);

-- 2. TABELA: public.carteira_adm
-- Colunas usadas em src/lib/supabaseServer.ts:
-- id, saldo, conta_destino, created_at, updated_at
create table if not exists public.carteira_adm (
  id uuid primary key default gen_random_uuid(),
  saldo numeric(12, 2) not null default 0.00 check (saldo >= 0),
  conta_destino text not null default 'manoelbernado144@gmail.com',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Trigger para atualizar `updated_at` automaticamente em cada alteração
create or replace function public.set_carteira_adm_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_carteira_adm_updated_at on public.carteira_adm;
create trigger trg_carteira_adm_updated_at
  before update on public.carteira_adm
  for each row
  execute function public.set_carteira_adm_updated_at();

-- Registro inicial da carteira_adm (inserido apenas se ainda não existir)
insert into public.carteira_adm (saldo, conta_destino)
select 0.00, 'manoelbernado144@gmail.com'
where not exists (select 1 from public.carteira_adm);

-- 3. TABELA: public.carteira_adm_movimentacoes
-- Colunas usadas em src/lib/supabaseServer.ts:
-- id, tipo, valor, status, destino, referencia, descricao, created_at
create table if not exists public.carteira_adm_movimentacoes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('entrada', 'saida')),
  valor numeric(12, 2) not null check (valor > 0),
  status text not null default 'concluido' check (status in ('concluido', 'pendente', 'erro')),
  destino text null,
  referencia text null,
  descricao text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists carteira_adm_mov_created_at_idx
  on public.carteira_adm_movimentacoes (created_at desc);

create index if not exists carteira_adm_mov_referencia_idx
  on public.carteira_adm_movimentacoes (referencia);

-- 4. POLÍTICAS RLS (Escrita exclusiva do servidor via Service Role + leitura Realtime)
alter table public.pagamentos enable row level security;
alter table public.carteira_adm enable row level security;
alter table public.carteira_adm_movimentacoes enable row level security;

-- Garante que roles públicos/clientes nunca consigam gravar diretamente no banco
revoke insert, update, delete on public.pagamentos from anon, authenticated;
revoke insert, update, delete on public.carteira_adm from anon, authenticated;
revoke insert, update, delete on public.carteira_adm_movimentacoes from anon, authenticated;

-- Políticas somente leitura (SELECT) para habilitar Supabase Realtime no Checkout e Painel ADM
drop policy if exists "pagamentos_realtime_select" on public.pagamentos;
create policy "pagamentos_realtime_select"
  on public.pagamentos
  for select
  to anon, authenticated
  using (true);

drop policy if exists "carteira_adm_realtime_select" on public.carteira_adm;
create policy "carteira_adm_realtime_select"
  on public.carteira_adm
  for select
  to anon, authenticated
  using (true);

drop policy if exists "carteira_adm_movimentacoes_realtime_select" on public.carteira_adm_movimentacoes;
create policy "carteira_adm_movimentacoes_realtime_select"
  on public.carteira_adm_movimentacoes
  for select
  to anon, authenticated
  using (true);

-- 5. SUPABASE REALTIME (Replica Identity + Publicação Idempotente)
alter table public.pagamentos replica identity full;
alter table public.carteira_adm replica identity full;
alter table public.carteira_adm_movimentacoes replica identity full;

do $$
declare
  tbl text;
begin
  foreach tbl in array array['pagamentos', 'carteira_adm', 'carteira_adm_movimentacoes']
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end;
$$;
