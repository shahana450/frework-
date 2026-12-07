-- AI reading cache: the same statement or bill uploaded again is answered from here — no second AI bill.
-- Server-only (service role); no policies, so browsers can't read it.
create table if not exists public.fw_fin_ai_cache (
  key         text primary key,
  business_id uuid,
  purpose     text not null,
  result      jsonb not null,
  created_at  timestamptz not null default now()
);
create index if not exists fw_fin_ai_cache_created on public.fw_fin_ai_cache (created_at);
alter table public.fw_fin_ai_cache enable row level security;
