-- Café Mania: persistência do servidor do jogo (snapshot completo do db.json)
-- Salvando no Supabase: o servidor do jogo (cafe-mania/server/store.cjs) grava
-- o estado inteiro como JSONB nesta tabela, acessível só pela service_role.
create table if not exists public.cafe_game_state (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.cafe_game_state enable row level security;
-- Sem policies: anon/authenticated não acessam; service_role ignora RLS.
