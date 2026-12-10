-- Rollback for 20261209120000_contact_main_phone.
-- Drops the function, the marker trigger and the three marker columns. The chosen main numbers themselves
-- stay where they are (phone_1 is never touched); only the "a person chose this" marker is lost, so skip
-- trace and CSV updates may again reorder phone_1. Roll the application back first (the lead page and the
-- skip-trace / CSV guards select these columns).
begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

drop function if exists public.fn_set_contact_main_phone(uuid, uuid, text, text, uuid);
drop trigger if exists contacts_main_phone_marker_guard on public.contacts;
drop function if exists public.contacts_main_phone_marker_guard();
alter table public.contacts drop constraint if exists contacts_main_phone_e164_format;
alter table public.contacts
  drop column if exists main_phone_set_by,
  drop column if exists main_phone_set_at,
  drop column if exists main_phone_e164;

commit;
