-- Faster books reads (QA item 5). REVIEW, then run in Supabase → SQL editor. Safe to run more than once.
-- The slow query was: fw_fin_journal_lines joined to fw_fin_journals, filtered by journals.business_id + status + date,
-- and by journal_lines.account_id (TDS page) — so index the join key and those filters.
-- On a big table, prefer CREATE INDEX CONCURRENTLY (run each statement on its own, outside a transaction).
create index if not exists fw_fin_journal_lines_journal_id on public.fw_fin_journal_lines (journal_id);
create index if not exists fw_fin_journal_lines_account_id on public.fw_fin_journal_lines (account_id);
create index if not exists fw_fin_journals_biz_status_date on public.fw_fin_journals (business_id, status, date);
create index if not exists fw_fin_chart_of_accounts_business on public.fw_fin_chart_of_accounts (business_id);

-- Totals per month and ledger for a period, added up in the database instead of the browser.
-- SECURITY INVOKER: it runs as the caller, so the tables' row-level security still decides which rows they can see.
create or replace function public.fw_fin_ledger_month_totals(p_business uuid, p_from date, p_to date)
returns table (month text, account_id uuid, dr numeric, cr numeric)
language sql stable security invoker set search_path = public as $$
  select to_char(j.date, 'YYYY-MM') as month, l.account_id, sum(coalesce(l.dr_amount, 0)) as dr, sum(coalesce(l.cr_amount, 0)) as cr
  from public.fw_fin_journal_lines l
  join public.fw_fin_journals j on j.id = l.journal_id
  where j.business_id = p_business and j.status = 'posted' and j.date between p_from and p_to
  group by 1, 2;
$$;
grant execute on function public.fw_fin_ledger_month_totals(uuid, date, date) to authenticated, service_role;
