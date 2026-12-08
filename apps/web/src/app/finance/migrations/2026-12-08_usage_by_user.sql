-- Cost per user: every AI call and WhatsApp message is logged with the business it served (and who asked),
-- so the admin panel can show what each account costs. Safe to run more than once.
alter table fw_usage_log add column if not exists business_id uuid;
alter table fw_usage_log add column if not exists user_id uuid;
create index if not exists fw_usage_log_biz_at on fw_usage_log (business_id, at);

-- Totals per business, kind and model for a period (the log can grow large; the panel reads this)
create or replace function fw_usage_by_business(p_since timestamptz, p_until timestamptz)
returns table (business_id uuid, kind text, provider text, model text, calls bigint, input_tokens bigint, output_tokens bigint)
language sql stable security definer set search_path = public as $$
  select business_id, kind, coalesce(provider, ''), coalesce(model, ''),
         sum(units)::bigint, sum(input_tokens)::bigint, sum(output_tokens)::bigint
  from fw_usage_log where at >= p_since and at < p_until
  group by 1, 2, 3, 4;
$$;
revoke all on function fw_usage_by_business(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function fw_usage_by_business(timestamptz, timestamptz) to service_role;
