-- Financeiro separado por empresa (LP, W2 e Tacacaria) e controle de notas
-- fiscais emitidas. A nota gera as parcelas em accounts_receivable: existe um
-- lançamento só, e a situação da nota é calculada pelas parcelas.

create table public.companies (
  id text primary key check (id ~ '^[a-z0-9-]+$'),
  name text not null,
  display_order integer not null default 0,
  -- false = só administradores veem o financeiro desta empresa
  staff_access boolean not null default false
);

insert into public.companies (id, name, display_order, staff_access) values
  ('lp', 'LP Cerimonial', 1, true),
  ('w2', 'W2', 2, false),
  ('tacacaria', 'Tacacaria', 3, false);

create function public.can_access_company(p_company text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.current_user_role() = 'admin'
    or (
      public.current_user_role() = 'usuario_avancado'
      and exists (select 1 from public.companies where id = p_company and staff_access)
    ), false)
$$;
revoke execute on function public.can_access_company(text) from public, anon;
grant execute on function public.can_access_company(text) to authenticated;

-- Quem vê a empresa pode listá-la; nomes e acesso só mudam por migration.
alter table public.companies enable row level security;
create policy "companies_read" on public.companies
  for select to authenticated using (public.can_access_company(id));

-- -------------------------------------------------------------
-- NOTAS FISCAIS
-- -------------------------------------------------------------

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references public.companies(id),
  number text not null check (btrim(number) <> ''),
  series text not null default '',
  issue_date date not null,
  customer_name text not null check (btrim(customer_name) <> ''),
  client_id uuid references public.clients(id) on delete set null,
  event_id uuid references public.events(id) on delete set null,
  amount numeric(12, 2) not null check (amount > 0),
  -- imposto retido pelo cliente: a receber = amount - withheld_amount
  withheld_amount numeric(12, 2) not null default 0,
  status text not null default 'emitida' check (status in ('emitida', 'cancelada')),
  pdf_path text,
  xml_path text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (withheld_amount >= 0 and withheld_amount < amount),
  unique (company_id, series, number),
  unique (id, company_id)
);
create index invoices_company_issue_idx on public.invoices(company_id, issue_date desc);
create index invoices_client_id_idx on public.invoices(client_id);
create index invoices_event_id_idx on public.invoices(event_id);

alter table public.invoices enable row level security;
create policy "invoices_company_all" on public.invoices
  for all to authenticated
  using (public.can_access_company(company_id))
  with check (public.can_access_company(company_id));

-- -------------------------------------------------------------
-- CONTAS A PAGAR E A RECEBER POR EMPRESA
-- -------------------------------------------------------------

-- O que já existe (e o que não informar a empresa) é da LP.
alter table public.accounts_payable
  add column company_id text not null default 'lp' references public.companies(id),
  add column counterparty text;

-- counterparty: nome livre, porque clientes e fornecedores cadastrados são da LP.
alter table public.accounts_receivable
  add column company_id text not null default 'lp' references public.companies(id),
  add column counterparty text,
  add column invoice_id uuid,
  -- chave composta: a parcela é sempre da mesma empresa da nota
  add constraint accounts_receivable_invoice_fkey
    foreign key (invoice_id, company_id) references public.invoices(id, company_id) on delete cascade;

create index accounts_payable_company_due_idx on public.accounts_payable(company_id, due_date);
create index accounts_receivable_company_due_idx on public.accounts_receivable(company_id, due_date);
create index accounts_receivable_invoice_id_idx on public.accounts_receivable(invoice_id);

drop policy "payable_staff_all" on public.accounts_payable;
create policy "payable_company_all" on public.accounts_payable
  for all to authenticated
  using (public.can_access_company(company_id))
  with check (public.can_access_company(company_id));

drop policy "receivable_staff_all" on public.accounts_receivable;
create policy "receivable_company_all" on public.accounts_receivable
  for all to authenticated
  using (public.can_access_company(company_id))
  with check (public.can_access_company(company_id));

-- -------------------------------------------------------------
-- AÇÕES (security invoker: o RLS de quem chama continua valendo)
-- -------------------------------------------------------------

-- Grava a nota e as parcelas juntas, ou nada.
-- p_installments: [{"amount": 100, "due_date": "2027-01-10", "received_date": null}]
create function public.create_invoice(p_invoice jsonb, p_installments jsonb)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  inv public.invoices;
  total integer := jsonb_array_length(p_installments);
begin
  insert into invoices (company_id, number, series, issue_date, customer_name, client_id, event_id, amount, withheld_amount, notes)
  values (
    p_invoice->>'company_id', btrim(p_invoice->>'number'), btrim(coalesce(p_invoice->>'series', '')),
    (p_invoice->>'issue_date')::date, btrim(p_invoice->>'customer_name'),
    (p_invoice->>'client_id')::uuid, (p_invoice->>'event_id')::uuid,
    (p_invoice->>'amount')::numeric, coalesce((p_invoice->>'withheld_amount')::numeric, 0), p_invoice->>'notes'
  ) returning * into inv;

  if (select sum((x->>'amount')::numeric) from jsonb_array_elements(p_installments) x)
     is distinct from inv.amount - inv.withheld_amount then
    raise exception 'A soma das parcelas não confere com o valor a receber da nota.';
  end if;

  insert into accounts_receivable
    (company_id, invoice_id, description, counterparty, client_id, event_id, amount, due_date, received_date, status, payment_method)
  select inv.company_id, inv.id,
         'NF ' || inv.number || case when total > 1 then ' - parcela ' || i || '/' || total else '' end,
         inv.customer_name, inv.client_id, inv.event_id,
         (x->>'amount')::numeric, (x->>'due_date')::date, (x->>'received_date')::date,
         case when x->>'received_date' is null then 'pendente' else 'recebido' end,
         x->>'payment_method'
  from jsonb_array_elements(p_installments) with ordinality as t(x, i);

  return inv.id;
end $$;

-- Cancela a nota e a cobrança que ainda estava em aberto; o que já foi recebido fica.
create function public.cancel_invoice(p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  update invoices set status = 'cancelada', updated_at = now() where id = p_id;
  if not found then raise exception 'Nota não encontrada.'; end if;
  update accounts_receivable set status = 'cancelado', updated_at = now()
    where invoice_id = p_id and status = 'pendente';
end $$;

revoke execute on function public.create_invoice(jsonb, jsonb) from public, anon;
revoke execute on function public.cancel_invoice(uuid) from public, anon;
grant execute on function public.create_invoice(jsonb, jsonb) to authenticated;
grant execute on function public.cancel_invoice(uuid) to authenticated;

-- -------------------------------------------------------------
-- ARQUIVOS (PDF e XML): privados, em <empresa>/<nota>/arquivo
-- -------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('notas-fiscais', 'notas-fiscais', false, 10485760);

create policy "notas_fiscais_company_all" on storage.objects
  for all to authenticated
  using (bucket_id = 'notas-fiscais' and public.can_access_company((storage.foldername(name))[1]))
  with check (bucket_id = 'notas-fiscais' and public.can_access_company((storage.foldername(name))[1]));
