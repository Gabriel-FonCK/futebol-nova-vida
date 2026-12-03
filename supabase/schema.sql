-- Futebol Nova Vida — esquema do banco (Postgres / Supabase)
-- Execute no SQL Editor do Supabase antes do seed.sql.
--
-- Segurança: todas as tabelas têm RLS ativado e NENHUMA política.
-- Ou seja, a chave pública "anon" do Supabase não lê nem escreve nada.
-- Só o backend (funções da Vercel, conectando com DATABASE_URL) acessa os dados.

create extension if not exists pgcrypto;

create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists access_keys (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('participant', 'admin')),
  label text not null default '',
  key_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists sessions (
  token_hash text primary key,
  key_id uuid not null references access_keys(id) on delete cascade,
  role text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now()
);

create table if not exists login_attempts (
  id bigserial primary key,
  ip text not null,
  ok boolean not null,
  at timestamptz not null default now()
);
create index if not exists login_attempts_ip_at on login_attempts (ip, at);

create table if not exists shelves (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  position int not null default 0,
  -- peso técnico calibrável pelo admin (não é derivado do número da prateleira)
  weight double precision not null default 3,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  nickname text,
  name_key text not null unique,
  aliases jsonb not null default '[]',
  active boolean not null default true,
  category text not null default 'nao_definida' check (category in ('mensalista', 'diarista', 'convidado', 'nao_definida')),
  positions jsonb not null default '[]',
  is_goalkeeper boolean not null default false,
  shelf_id uuid references shelves(id) on delete set null,
  tier text check (tier in ('superior', 'intermediario', 'inferior')),
  sort_order int not null default 0,
  classification_status text not null default 'nao_classificado' check (classification_status in ('provisoria', 'validada', 'nao_classificado')),
  approval_status text not null default 'aprovado' check (approval_status in ('aprovado', 'pendente')),
  private_notes text not null default '',
  traits jsonb not null default '[]',
  attributes jsonb not null default '{}',
  created_by text not null default 'admin',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists classification_suggestions (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references players(id) on delete cascade,
  comparisons jsonb not null default '[]',
  suggested_shelf_id uuid references shelves(id) on delete set null,
  suggested_tier text,
  confidence text not null default 'nenhuma',
  notes jsonb not null default '[]',
  source text not null default 'participante',
  status text not null default 'pendente' check (status in ('pendente', 'aprovada', 'rejeitada')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists rounds (
  id uuid primary key default gen_random_uuid(),
  game_date date not null unique,
  status text not null default 'aberta' check (status in ('aberta', 'sorteada', 'publicada', 'encerrada')),
  team_count int not null default 3,
  pins jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists attendance (
  round_id uuid not null references rounds(id) on delete cascade,
  player_id uuid not null references players(id) on delete cascade,
  confirmed boolean not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (round_id, player_id)
);

create table if not exists draws (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  kind text not null default 'gerado' check (kind in ('gerado', 'manual', 'referencia')),
  teams jsonb not null,
  penalty double precision,
  breakdown jsonb not null default '{}',
  params jsonb not null default '{}',
  pins jsonb not null default '{}',
  parent_draw_id uuid references draws(id) on delete set null,
  is_approved boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists draws_round on draws (round_id, created_at);

-- Escalação publicada: snapshot apenas com dados públicos (nomes, cores, quantidades).
create table if not exists publications (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  draw_id uuid references draws(id) on delete set null,
  payload jsonb not null,
  active boolean not null default true,
  published_at timestamptz not null default now()
);

create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null references draws(id) on delete cascade,
  rating text not null check (rating in ('equilibrado', 'parcial', 'desequilibrado')),
  stronger_team int,
  weaker_team int,
  swap_pairs jsonb not null default '[]',
  bad_combinations jsonb not null default '[]',
  misclassified jsonb not null default '[]',
  shelf_suggestions jsonb not null default '[]',
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists player_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  player_ids jsonb not null default '[]',
  max_per_team int not null default 2,
  weight double precision not null default 1,
  active boolean not null default true,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  role text,
  key_id uuid,
  action text not null,
  details jsonb not null default '{}'
);

-- Bloqueia acesso direto pela API pública do Supabase.
do $$
declare t text;
begin
  foreach t in array array['settings','access_keys','sessions','login_attempts','shelves','players',
    'classification_suggestions','rounds','attendance','draws','publications','feedback','player_groups','audit_log']
  loop
    execute format('alter table %I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table %I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on table %I from authenticated', t);
    end if;
  end loop;
end $$;
