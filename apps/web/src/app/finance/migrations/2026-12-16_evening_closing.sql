-- Evening closing on WhatsApp: the hour (India time) to send it, empty = off, and the day it was last sent.
-- Safe to run more than once.
alter table fw_fin_wa_links add column if not exists closing_hour int check (closing_hour between 0 and 23);
alter table fw_fin_wa_links add column if not exists closing_last date;
