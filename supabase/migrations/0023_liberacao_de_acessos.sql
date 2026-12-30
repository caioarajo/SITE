-- Liberação da LP Casar e da LP Memórias: a conta nasce pendente e só usa o serviço
-- depois que um administrador libera em /admin/acessos. Já aplicada em produção.
create table if not exists public.service_access (
  user_id uuid not null references auth.users (id) on delete cascade,
  service text not null check (service in ('casar', 'memorias')),
  status text not null default 'pendente' check (status in ('pendente', 'liberado', 'recusado')),
  name text not null check (char_length(name) between 1 and 120),
  email text not null default '',
  phone text not null default '' check (char_length(phone) <= 40),
  event_date date,
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null,
  primary key (user_id, service)
);

create index if not exists service_access_status_idx on public.service_access (status, created_at desc);

-- RLS ligado e sem policy: só o servidor lê e grava, e ninguém se libera sozinho.
alter table public.service_access enable row level security;
revoke all on public.service_access from anon, authenticated;
grant all on public.service_access to service_role;

-- Quem já tinha site na LP Casar continua com acesso.
insert into public.service_access (user_id, service, status, name, email, note, decided_at)
select s.owner_id, 'casar', 'liberado',
       coalesce(nullif(left(trim(concat_ws(' e ', nullif(s.data->'couple'->>'name1', ''), nullif(s.data->'couple'->>'name2', ''))), 120), ''), s.slug),
       coalesce(u.email, ''), 'Já usava a LP Casar antes da liberação por cadastro.', now()
from public.casar_sites s join auth.users u on u.id = s.owner_id
on conflict do nothing;
