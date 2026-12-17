-- GSTR-3B input tax credit chosen from GSTR-2B, invoice by invoice. Invoices not claimed in a month are carried
-- forward and offered again the next month. Safe to run more than once.
create table if not exists fw_fin_itc_claims (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references fw_fin_businesses(id) on delete cascade,
  doc_key       text not null,                    -- supplier GSTIN | document number | date
  gstin         text, supplier text, doc_no text, doc_date date,
  is_note       boolean not null default false,   -- credit note from the supplier (reduces ITC)
  rcm           boolean not null default false,
  taxable       numeric not null default 0, igst numeric not null default 0, cgst numeric not null default 0,
  sgst          numeric not null default 0, cess numeric not null default 0,
  first_period  text not null,                    -- the GSTR-2B month it appeared in (YYYY-MM)
  status        text not null default 'deferred' check (status in ('claimed', 'deferred', 'ineligible')),
  claimed_period text,                            -- the GSTR-3B month it was claimed in
  updated_at    timestamptz not null default now(),
  unique (business_id, doc_key)
);
create index if not exists fw_fin_itc_claims_biz on fw_fin_itc_claims (business_id, status, first_period);
alter table fw_fin_itc_claims enable row level security;
