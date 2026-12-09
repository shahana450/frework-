-- RLS review (QA item 22). REVIEW, then run in Supabase → SQL editor. Safe to run more than once.
--
-- 1) fw_orders: the policy "Service role insert" has no role on it — `for insert with check (true)` applies to EVERY
--    role, so anyone holding the public (anon) key could insert a fake paid order. The service role bypasses RLS and
--    doesn't need a policy, so drop it. Users keep reading only their own orders.
drop policy if exists "Service role insert" on public.fw_orders;
drop policy if exists "Service role all" on public.fw_orders;
revoke insert, update, delete on public.fw_orders from anon;

-- 2) Bank e-mail import tables: read policies only looked at the business OWNER; team members of the business were
--    shut out. Same rule as every fw_fin_* table now (owner or active team member, via fw_fin_is_member).
drop policy if exists "bank_sources_owner_read" on public.fw_bank_email_sources;
drop policy if exists "bank_accounts_owner_read" on public.fw_bank_mail_accounts;
drop policy if exists "bank_tx_owner_read" on public.fw_bank_transactions;
drop policy if exists member_read on public.fw_bank_email_sources;
drop policy if exists member_read on public.fw_bank_mail_accounts;
drop policy if exists member_read on public.fw_bank_transactions;
create policy member_read on public.fw_bank_email_sources for select to authenticated using (fw_fin_is_member(business_id));
create policy member_read on public.fw_bank_mail_accounts for select to authenticated using (fw_fin_is_member(business_id));
create policy member_read on public.fw_bank_transactions for select to authenticated using (fw_fin_is_member(business_id));

-- 3) Belt and braces: every fw_* table has RLS on, and the anon role can't touch fw_fin_* tables.
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' and tablename like 'fw\_%' loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
  for r in select tablename from pg_tables where schemaname = 'public' and tablename like 'fw\_fin\_%' loop
    execute format('revoke all on public.%I from anon', r.tablename);
  end loop;
end $$;

-- To check the live database afterwards (read only):
--   select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename like 'fw\_%' order by 1;
--   select tablename, policyname, roles, cmd, qual, with_check from pg_policies where schemaname = 'public' and tablename like 'fw\_%' order by 1, 2;
--   Any policy with qual/with_check = 'true' and roles = '{public}' is open to everyone — review it.
