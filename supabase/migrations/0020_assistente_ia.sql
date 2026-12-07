-- Assistente de IA do painel (fases 1 e 2).
--
-- 1. ai_actions: registro de tudo o que o assistente gravou depois que alguém
--    da equipe confirmou. Serve de auditoria: quem pediu, o que foi proposto e
--    o que de fato entrou no banco.
-- 2. event_suppliers: quais fornecedores atendem cada evento. Antes isso só
--    aparecia de forma indireta (agenda e contas a pagar), e sem essa ligação
--    não dá para responder "o que falta contratar para o casamento X?".
-- 3. opportunities: campos que o assistente extrai de uma conversa de
--    WhatsApp/Instagram e que antes iam parar soltos nas observações.

-- 1. Log das ações ----------------------------------------------------------
create table public.ai_actions (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references public.profiles(id) on delete set null,
  summary text,
  actions jsonb not null default '[]'::jsonb,   -- o que foi proposto e confirmado
  results jsonb not null default '[]'::jsonb,   -- o que cada ação gravou (ids) ou o erro
  created_at timestamptz not null default now()
);

create index ai_actions_created_at_idx on public.ai_actions(created_at desc);

alter table public.ai_actions enable row level security;

create policy "ai_actions_staff_read" on public.ai_actions
  for select to authenticated
  using (public.current_user_role() in ('admin', 'usuario_avancado'));

-- Só insere em nome de si mesmo; ninguém edita nem apaga o histórico pelo app.
create policy "ai_actions_staff_insert" on public.ai_actions
  for insert to authenticated
  with check (
    public.current_user_role() in ('admin', 'usuario_avancado')
    and user_id = auth.uid()
  );

-- 2. Fornecedores por evento ------------------------------------------------
create table public.event_suppliers (
  id uuid primary key default uuid_generate_v4(),
  event_id uuid not null references public.events(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  service text,                  -- o que ele faz neste evento (buffet, som...)
  amount numeric(12, 2),         -- valor combinado
  status text not null default 'contratado'
    check (status in ('orcamento', 'contratado', 'confirmado', 'cancelado')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index event_suppliers_event_idx on public.event_suppliers(event_id);
create index event_suppliers_supplier_idx on public.event_suppliers(supplier_id);

alter table public.event_suppliers enable row level security;

create policy "event_suppliers_staff_all" on public.event_suppliers
  for all to authenticated
  using (public.current_user_role() in ('admin', 'usuario_avancado'))
  with check (public.current_user_role() in ('admin', 'usuario_avancado'));

-- 3. Dados do pedido nas oportunidades ---------------------------------------
alter table public.opportunities
  add column if not exists desired_event_date date,
  add column if not exists location text,
  add column if not exists guest_count int,
  add column if not exists instagram_handle text;
