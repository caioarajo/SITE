-- Nota fiscal sem vencimento combinado: a parcela fica "em aberto" até ser paga,
-- sem nunca aparecer como vencida.
alter table public.accounts_receivable alter column due_date drop not null;
