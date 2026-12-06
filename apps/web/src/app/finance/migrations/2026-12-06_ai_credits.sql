-- AI credits: one row per account owner per month (credits used), plus "bonus" (staff grants) and "topup" (credits
-- bought). Free users get 300 credits in total; plans get their monthly credits. Counting starts from the moment this
-- runs — earlier use is not counted. Run once in Supabase → SQL Editor. Safe to re-run.
create table if not exists fw_fin_statement_usage (
  owner_id   uuid not null,
  month      text not null,               -- 'YYYY-MM' (India time), or 'bonus' / 'topup'
  pages      int  not null default 0,     -- credits
  updated_at timestamptz not null default now(),
  primary key (owner_id, month)
);
alter table fw_fin_statement_usage enable row level security;   -- server (service role) only

-- Adds credits atomically (two requests finishing together can't lose a count)
create or replace function fw_fin_add_statement_pages(p_owner uuid, p_month text, p_pages int)
returns int language sql security definer set search_path = public as $$
  insert into fw_fin_statement_usage (owner_id, month, pages) values (p_owner, p_month, p_pages)
  on conflict (owner_id, month) do update set pages = fw_fin_statement_usage.pages + excluded.pages, updated_at = now()
  returning pages;
$$;
revoke all on function fw_fin_add_statement_pages(uuid, text, int) from public, anon, authenticated;
grant execute on function fw_fin_add_statement_pages(uuid, text, int) to service_role;
