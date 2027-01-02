-- Fictional mailing authorization for owner-created sample-v1 drafts only.
-- Existing approved samples remain historical previews. No live dispatch or consent.
alter table creditpilot_preview_private.mailing_previews
  add column customer_preview_authorized_at timestamptz;
CREATE OR REPLACE FUNCTION creditpilot_preview_private.mailing_preview_action(p_action text, p_customer_id uuid DEFAULT NULL::uuid, p_letter_id uuid DEFAULT NULL::uuid, p_letter_type text DEFAULT NULL::text, p_recipient text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := creditpilot_preview_private.verified_actor();
  m creditpilot_preview_private.mailing_previews%rowtype;
  result jsonb; target uuid;
begin
  if not exists(select 1 from creditpilot_preview_private.acknowledgements a where a.user_id=u and a.version='dev-2026-12-19-v1') then
    raise exception 'Current preview acknowledgement required' using errcode='42501';
  end if;
  -- A customer can review a fixed template only for their own pending draft.
  -- This preview acknowledgement is not legal consent or real mailing authority.
  if p_action='review_list' then
    if p_customer_id is not null or p_letter_id is not null or p_letter_type is not null or p_recipient is not null then
      raise exception 'Invalid request' using errcode='22023';
    end if;
    select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id),'[]'::jsonb) into result
    from (select id,letter_type,recipient,template_version,status,created_at,customer_preview_authorized_at
      from creditpilot_preview_private.mailing_previews
      where customer_id=u and status='draft' and template_version='sample-v1'
      order by created_at desc,id limit 100) r;
    return result;
  elsif p_action='authorize_preview' then
    if p_letter_id is null or p_customer_id is not null or p_letter_type is not null or p_recipient is not null then
      raise exception 'Invalid request' using errcode='22023';
    end if;
    if public.creditpilot_is_owner() is distinct from false then
      raise exception 'Verified non-owner preview account required' using errcode='42501';
    end if;
    select * into m from creditpilot_preview_private.mailing_previews
      where id=p_letter_id and customer_id=u and template_version='sample-v1' and status='draft' for update;
    if not found then raise exception 'Sample letter unavailable' using errcode='42501'; end if;
    if m.customer_preview_authorized_at is null then
      update creditpilot_preview_private.mailing_previews
        set customer_preview_authorized_at=now(),updated_at=now()
        where id=m.id returning * into m;
    end if;
    return jsonb_build_object('id',m.id,'customer_preview_authorized_at',m.customer_preview_authorized_at);
  end if;
  if p_action='mine' then
    if p_customer_id is not null or p_letter_id is not null or p_letter_type is not null or p_recipient is not null then
      raise exception 'Invalid request' using errcode='22023';
    end if;
    select coalesce(jsonb_agg(to_jsonb(r) order by r.updated_at desc,r.id),'[]'::jsonb) into result
    from (select id,letter_type,recipient,template_version,status,approved_at,queued_at,in_transit_at,delivered_at,cancelled_at,updated_at,lob_attempted_at,lob_letter_id,lob_state,lob_synced_at,lob_tracking_count,lob_latest_event,lob_latest_event_at
      from creditpilot_preview_private.mailing_previews where customer_id=u and approved_at is not null order by updated_at desc,id limit 100) r;
    return result;
  end if;
  if public.creditpilot_is_owner() is distinct from true then raise exception 'Owner access required' using errcode='42501'; end if;
  if p_action in ('owner_list','create') then
    if p_customer_id is null or p_letter_id is not null then raise exception 'Select a preview customer' using errcode='22023'; end if;
    target:=p_customer_id;
  else
    if p_letter_id is null or p_customer_id is not null or p_letter_type is not null or p_recipient is not null then
      raise exception 'Invalid request' using errcode='22023'; end if;
    select * into m from creditpilot_preview_private.mailing_previews where id=p_letter_id for update;
    if not found then raise exception 'Sample letter unavailable' using errcode='42501'; end if;
    target:=m.customer_id;
  end if;
  if not exists(select 1 from auth.users a join creditpilot_preview_private.acknowledgements d on d.user_id=a.id
    where a.id=target and a.email_confirmed_at is not null and d.version='dev-2026-12-19-v1'
    and not exists(select 1 from private.owner_members o where o.user_id=a.id)) then
      raise exception 'Verified non-owner customer must finish preview onboarding' using errcode='42501';
  end if;
  if p_action='owner_list' then
    if p_letter_type is not null or p_recipient is not null then raise exception 'Invalid request' using errcode='22023'; end if;
    select coalesce(jsonb_agg(to_jsonb(r)-'lob_attempt_id'-'lob_operation_id' order by r.updated_at desc,r.id),'[]'::jsonb) into result
      from (select * from creditpilot_preview_private.mailing_previews where customer_id=target order by updated_at desc,id limit 100) r;
    return result;
  elsif p_action='create' then
    if p_letter_type is null or p_recipient is null or not (
      (p_letter_type='freeze' and p_recipient in ('innovis','lexis','sage','chex','nctue','factor','clarity')) or
      (p_letter_type in ('correction','dispute') and p_recipient in ('equifax','experian','transunion'))) then
      raise exception 'Only fixed sample templates are permitted' using errcode='22023';
    end if;
    -- Serializes new drafts for this customer; duplicate active templates cannot be created.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target::text,0));
    if exists(select 1 from creditpilot_preview_private.mailing_previews where customer_id=target and letter_type=p_letter_type and recipient=p_recipient and status not in ('cancelled','delivered')) then
      raise exception 'An active sample for this recipient and type already exists' using errcode='22023';
    end if;
    insert into creditpilot_preview_private.mailing_previews(customer_id,letter_type,recipient,created_by)
      values(target,p_letter_type,p_recipient,u) returning * into m;
  elsif p_action='approve' and m.status='draft' then
    if m.template_version is distinct from 'sample-v1' or m.customer_preview_authorized_at is null then
      raise exception 'Customer preview authorization required' using errcode='42501';
    end if;
    update creditpilot_preview_private.mailing_previews set status='approved',approved_at=now(),approved_by=u,updated_at=now() where id=m.id returning * into m;
  elsif m.lob_attempt_id is not null then
    raise exception 'Lob-linked samples are managed by the sandbox connection' using errcode='22023';
  elsif p_action='queue' and m.status='approved' then
    update creditpilot_preview_private.mailing_previews set status='queued',queued_at=now(),updated_at=now() where id=m.id returning * into m;
  elsif p_action='transit' and m.status='queued' then
    update creditpilot_preview_private.mailing_previews set status='in_transit',in_transit_at=now(),updated_at=now() where id=m.id returning * into m;
  elsif p_action='deliver' and m.status='in_transit' then
    update creditpilot_preview_private.mailing_previews set status='delivered',delivered_at=now(),updated_at=now() where id=m.id returning * into m;
  elsif p_action='cancel' and m.status in ('draft','approved','queued','in_transit') then
    update creditpilot_preview_private.mailing_previews set status='cancelled',cancelled_at=now(),updated_at=now() where id=m.id returning * into m;
  else
    raise exception 'Invalid sample transition; refresh the queue' using errcode='22023';
  end if;
  return to_jsonb(m);
end; $function$;
