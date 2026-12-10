-- "Make main number": a person deliberately picks which of a homeowner's saved numbers is the main one.
--
-- Three nullable columns on public.contacts record that choice. No default, no backfill: every existing
-- contact has no marker, so nothing about today's behaviour changes until a person presses the button.
--   main_phone_e164    E.164 of the number the person chose
--   main_phone_set_at  when
--   main_phone_set_by  the acting user id (no foreign key: contacts has no precedent for one to auth users)
--
-- Invariant kept in the database: when main_phone_e164 is not null it equals the normalized phone_1,
-- otherwise the marker is cleared. A BEFORE trigger enforces that for every writer (skip trace, CSV
-- updates, imports, hand edits), so a number that was removed or demoted can never stay, or silently come
-- back, as "main". The trigger only ever clears the three marker columns; it never touches a phone.
--
-- public.fn_set_contact_main_phone does the one deliberate write (service_role only): one transaction,
-- contact row locked, every refusal returned as a distinct machine-readable code.
--
-- Nothing here changes an existing trigger, constraint or function.
begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.contacts
  add column main_phone_e164 text,
  add column main_phone_set_at timestamptz,
  add column main_phone_set_by uuid;

alter table public.contacts
  add constraint contacts_main_phone_e164_format
  check (main_phone_e164 is null or main_phone_e164 ~ '^\+1[0-9]{10}$');

comment on column public.contacts.main_phone_e164 is
  'E.164 of the number a person deliberately chose as main. Equals the normalized phone_1 or is null (trigger contacts_main_phone_marker_guard).';
comment on column public.contacts.main_phone_set_at is 'When main_phone_e164 was set.';
comment on column public.contacts.main_phone_set_by is 'User id that set main_phone_e164.';

-- Clears the marker whenever the contact's phone_1 is no longer the marked number. Same normalizer as the
-- contact_phone_numbers sync trigger. Named so it fires before the other contacts_* BEFORE triggers; it
-- writes only the three marker columns, so none of their checks can be affected.
-- SECURITY DEFINER because the normalizer's EXECUTE is revoked from authenticated: an org member editing a
-- phone through the app must not fail inside this trigger. The normalizer is only called when a marker exists.
create or replace function public.contacts_main_phone_marker_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.main_phone_e164 is not null then
    if public.dialpad_cti_normalize_us_phone(new.phone_1) is distinct from new.main_phone_e164 then
      new.main_phone_e164 := null;
      new.main_phone_set_at := null;
      new.main_phone_set_by := null;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.contacts_main_phone_marker_guard() from public, anon, authenticated, service_role;

create trigger contacts_main_phone_marker_guard
  before insert or update of phone_1, phone_2, phone_3, main_phone_e164 on public.contacts
  for each row execute function public.contacts_main_phone_marker_guard();

create or replace function public.fn_set_contact_main_phone(
  p_org_id uuid,
  p_property_id uuid,
  p_e164 text,
  p_replace_e164 text,
  p_actor uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e164 text := public.dialpad_cti_normalize_us_phone(p_e164);
  v_prop record;
  v_contact public.contacts%rowtype;
  v_raw text[];
  v_type text[];
  v_norm text[] := array[null, null, null];
  v_pos int;
  v_is_new boolean;
  v_free int;
  v_replaced int;
  v_replace_norm text;
  v_replaced_raw text;
  v_replaced_norm text;
  v_out_raw text[] := array[null, null, null];
  v_out_type text[] := array['unknown', 'unknown', 'unknown'];
  v_k int := 2;
  v_i int;
  v_chosen_raw text;
  v_chosen_type text;
  v_prev_flag text;
begin
  if p_org_id is null or p_property_id is null or p_actor is null then
    raise exception 'MAIN_PHONE_INVALID_INPUT: org, property and actor are required' using errcode = 'P0001';
  end if;
  if v_e164 is null or v_e164 !~ '^\+1[2-9][0-9]{9}$' then
    raise exception 'MAIN_PHONE_INVALID_NUMBER: expected a US phone number' using errcode = 'P0001';
  end if;
  if not public.dialpad_cti_member_is_active(p_org_id, p_actor) then
    raise exception 'MAIN_PHONE_NOT_MEMBER: actor is not an active member of this organization' using errcode = 'P0001';
  end if;

  -- Same shared write barrier every other DNC-aware writer takes, before any row lock.
  perform pg_catalog.pg_advisory_xact_lock_shared(
    pg_catalog.hashtextextended('switchboard-global-dnc-write-barrier-v1', 0)
  );

  -- a. the property's homeowner contact in this org. Lock order matches the DNC code: barrier, contact row,
  -- then every linked property in id order (the DNC guards lock the contact first, then linked properties by id).
  select p.homeowner_contact_id as contact_id, p.is_training, p.is_dnc_locked, p.deleted_at
    into v_prop
  from public.properties p
  where p.id = p_property_id and p.org_id = p_org_id;
  if not found or v_prop.deleted_at is not null or v_prop.contact_id is null then
    raise exception 'MAIN_PHONE_NO_HOMEOWNER: this lead has no homeowner contact' using errcode = 'P0001';
  end if;

  select c.* into v_contact
  from public.contacts c
  where c.id = v_prop.contact_id and c.org_id = p_org_id
  for update;
  if not found then
    raise exception 'MAIN_PHONE_NO_HOMEOWNER: this lead has no homeowner contact' using errcode = 'P0001';
  end if;

  -- Lock EVERY property linked to this contact, in ascending id order, in one statement: the same predicate,
  -- order and lock mode reject_locked_property_contact_mutation uses when the contact UPDATE below fires it.
  -- Locking only the selected property first could deadlock against a writer holding a lower-id linked
  -- property. Then re-read the selected one: a homeowner reassignment that committed first is seen here
  -- (it is no longer linked to this contact), and one in flight made the lock wait.
  perform 1
  from public.properties lp
  where lp.homeowner_contact_id = v_contact.id and lp.org_id = p_org_id
  order by lp.id
  for no key update;

  select p.is_training, p.is_dnc_locked, p.deleted_at, p.homeowner_contact_id as contact_id
    into v_prop
  from public.properties p
  where p.id = p_property_id and p.org_id = p_org_id;
  if not found or v_prop.deleted_at is not null or v_prop.contact_id is distinct from v_contact.id then
    raise exception 'MAIN_PHONE_NO_HOMEOWNER: this lead has no homeowner contact' using errcode = 'P0001';
  end if;
  if v_prop.is_training or public.is_training_target(p_property_id, v_contact.id) then
    raise exception 'MAIN_PHONE_TRAINING: practice leads cannot be changed' using errcode = 'P0001';
  end if;
  if v_prop.is_dnc_locked
     or v_contact.do_not_contact
     or exists (
       select 1 from public.properties lp
       where lp.homeowner_contact_id = v_contact.id and lp.org_id = p_org_id and lp.is_dnc_locked
     ) then
    raise exception 'MAIN_PHONE_DNC_LOCKED: this lead is permanently locked' using errcode = 'P0001';
  end if;

  -- c. a number on the do-not-contact registry is never written (an existing trigger would lock the property).
  if exists (
    select 1 from public.global_phone_dnc_registry r
    where r.org_id = p_org_id and r.phone_e164 = v_e164
  ) then
    raise exception 'MAIN_PHONE_NUMBER_DNC: this number is on the do-not-contact list' using errcode = 'P0001';
  end if;

  v_raw := array[v_contact.phone_1, v_contact.phone_2, v_contact.phone_3];
  v_type := array[v_contact.phone_1_type, v_contact.phone_2_type, v_contact.phone_3_type];
  for v_i in 1..3 loop
    v_raw[v_i] := nullif(btrim(coalesce(v_raw[v_i], '')), '');
    v_norm[v_i] := public.dialpad_cti_normalize_us_phone(v_raw[v_i]);
  end loop;

  v_pos := null;
  for v_i in 1..3 loop
    if v_norm[v_i] = v_e164 then
      v_pos := v_i;
      exit;
    end if;
  end loop;
  v_is_new := v_pos is null;

  -- Idempotent: the marker already points at this number in slot 1.
  if v_pos = 1 and v_contact.main_phone_e164 = v_e164 then
    return jsonb_build_object('changed', false, 'from_slot', 1, 'added', false, 'replaced_slot', null);
  end if;

  -- The number is another contact's primary phone in this org (contacts_phone_1_key).
  if v_raw[1] is distinct from v_e164 and (
    exists (
      select 1 from public.contacts o
      where o.org_id = p_org_id and o.id <> v_contact.id and o.phone_1 = v_e164
    )
    or exists (
      select 1 from public.contact_phone_numbers n
      where n.org_id = p_org_id and n.slot = 1 and n.contact_id <> v_contact.id
        and n.digits10 = right(v_e164, 10)
    )
  ) then
    raise exception 'MAIN_PHONE_NUMBER_IN_USE: another contact already uses this number as its main number' using errcode = 'P0001';
  end if;

  -- All three slots full and the number is new: the caller must say which one to replace.
  -- (A number to replace sent when nothing needs replacing is ignored: nothing is dropped.)
  v_replaced := null;
  if v_is_new then
    v_free := 0;
    for v_i in 1..3 loop
      if v_raw[v_i] is null then v_free := v_free + 1; end if;
    end loop;
    if v_free = 0 then
      -- The caller names the NUMBER to replace; it must still be one of the saved numbers (checked under the lock).
      v_replace_norm := public.dialpad_cti_normalize_us_phone(p_replace_e164);
      if p_replace_e164 is null then
        raise exception 'MAIN_PHONE_SLOTS_FULL: all three numbers are saved; choose one to replace' using errcode = 'P0001';
      end if;
      v_replaced := null;
      for v_i in 1..3 loop
        if (v_norm[v_i] is not null and v_norm[v_i] = v_replace_norm)
           or v_raw[v_i] = nullif(btrim(coalesce(p_replace_e164, '')), '') then
          v_replaced := v_i;
          exit;
        end if;
      end loop;
      if v_replaced is null then
        raise exception 'MAIN_PHONE_REPLACE_STALE: the saved numbers changed; check them and try again' using errcode = 'P0001';
      end if;
      v_replaced_raw := v_raw[v_replaced];
      v_replaced_norm := v_norm[v_replaced];
      if exists (
        select 1 from public.messages m
        where m.org_id = p_org_id
          and m.contact_id = v_contact.id
          and m.direction = 'outbound'
          and m.status in ('queued', 'pending', 'paused')
          and (m.to_address = v_replaced_raw or (v_replaced_norm is not null and m.to_address = v_replaced_norm))
      ) then
        raise exception 'MAIN_PHONE_QUEUED_MESSAGES: that number still has messages waiting to send' using errcode = 'P0001';
      end if;
    end if;
  end if;

  -- d. new slot list: chosen number first, the others after it in their existing order.
  -- The chosen number is always written as normalized E.164, so (org_id, phone_1) uniqueness protects
  -- concurrent promotions of the same number. The other slots keep their saved text.
  v_chosen_raw := v_e164;
  if v_is_new then
    v_chosen_type := 'mobile';
  else
    v_chosen_type := case when v_type[v_pos] in ('mobile', 'landline') then v_type[v_pos] else 'mobile' end;
  end if;
  v_out_raw[1] := v_chosen_raw;
  v_out_type[1] := v_chosen_type;
  for v_i in 1..3 loop
    continue when v_raw[v_i] is null;
    continue when v_pos is not null and v_i = v_pos;
    continue when v_replaced is not null and v_i = v_replaced;
    -- dedupe by normalized number (or by the raw text when it does not normalize)
    continue when coalesce(v_norm[v_i], v_raw[v_i]) = v_e164;
    continue when exists (
      select 1 from generate_series(2, v_k - 1) g
      where coalesce(public.dialpad_cti_normalize_us_phone(v_out_raw[g]), v_out_raw[g]) = coalesce(v_norm[v_i], v_raw[v_i])
    );
    exit when v_k > 3;
    v_out_raw[v_k] := v_raw[v_i];
    v_out_type[v_k] := v_type[v_i];
    v_k := v_k + 1;
  end loop;

  -- e. one update. Shifting an unverified ('unknown') number must not trip contacts_phone_type_required,
  -- so use the same transaction-local switch lead intake uses, then put it back.
  v_prev_flag := coalesce(current_setting('sandra.allow_unverified_lead_phone', true), '');
  perform set_config('sandra.allow_unverified_lead_phone', 'on', true);
  begin
    update public.contacts
    set phone_1 = v_out_raw[1], phone_1_type = v_out_type[1],
        phone_2 = v_out_raw[2], phone_2_type = v_out_type[2],
        phone_3 = v_out_raw[3], phone_3_type = v_out_type[3],
        main_phone_e164 = v_e164,
        main_phone_set_at = now(),
        main_phone_set_by = p_actor
    where id = v_contact.id and org_id = p_org_id;
  exception when unique_violation then
    perform set_config('sandra.allow_unverified_lead_phone', v_prev_flag, true);
    raise exception 'MAIN_PHONE_NUMBER_IN_USE: another contact already uses this number as its main number' using errcode = 'P0001';
  end;
  perform set_config('sandra.allow_unverified_lead_phone', v_prev_flag, true);

  return jsonb_build_object(
    'changed', true,
    'from_slot', v_pos,
    'added', v_is_new,
    'replaced_slot', v_replaced
  );
end;
$$;

revoke all on function public.fn_set_contact_main_phone(uuid, uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.fn_set_contact_main_phone(uuid, uuid, text, text, uuid) to service_role;

comment on function public.fn_set_contact_main_phone(uuid, uuid, text, text, uuid) is
  'Makes one of a homeowner''s numbers the main number (phone_1 plus a deliberate-choice marker), or adds a new one and makes it main. Service role only. Refusals are P0001 errors whose message starts with a MAIN_PHONE_* code.';

commit;
