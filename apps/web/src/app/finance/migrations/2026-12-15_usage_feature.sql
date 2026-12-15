-- Which feature made each AI call (chat entry, bill read, statement read, ledger suggestions, WhatsApp, voice …),
-- so the admin Costs panel can show the costliest features. Safe to run more than once.
alter table fw_usage_log add column if not exists feature text;
create index if not exists fw_usage_log_feature_at on fw_usage_log (feature, at);
