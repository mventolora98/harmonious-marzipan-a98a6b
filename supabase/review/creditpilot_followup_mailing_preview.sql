-- Isolated fictional follow-up correspondence ledger. No changes to Lob or the
-- first-round queue. No provider address, SSN, report content, real letter body,
-- dispatch action, background worker, or payment fields.
begin;
create table creditpilot_preview_private.followup_mailing_previews (
  case_id uuid primary key references creditpilot_preview_private.dispute_preview_cases(id) on delete cascade,
  template_version text not null default 'followup-sample-v1' check (template_version='followup-sample-v1'),
  recipient text not null default 'experian' check (recipient='experian'),
  status text not null default 'draft' check (status in ('draft','approved','queued','in_transit','delivered','cancelled')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  evidence_reviewed_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  queued_at timestamptz,
  in_transit_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  updated_at timestamptz not null default now(),
  check ((approved_at is null) = (approved_by is null)),
  check (queued_at is null or approved_at is not null),
  check (in_transit_at is null or queued_at is not null),
  check (delivered_at is null or in_transit_at is not null),
  check ((status='cancelled') = (cancelled_at is not null)),
  check (status<>'draft' or approved_at is null),
  check (status not in ('approved','queued','in_transit','delivered') or approved_at is not null),
  check (status not in ('queued','in_transit','delivered') or queued_at is not null),
  check (status not in ('in_transit','delivered') or in_transit_at is not null),
  check ((status='delivered') = (delivered_at is not null))
);
alter table creditpilot_preview_private.followup_mailing_previews enable row level security;
revoke all on table creditpilot_preview_private.followup_mailing_previews from public, anon, authenticated, service_role;

create function creditpilot_preview_private.followup_mailing_action(
 p_action text, p_customer_id uuid default null, p_case_id uuid default null, p_evidence_reviewed boolean default false
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid:=creditpilot_preview_private.verified_actor(); target uuid; owner_view boolean:=false;
  m creditpilot_preview_private.followup_mailing_previews%rowtype; result jsonb; t timestamptz:=now();
begin
 if not exists(select 1 from creditpilot_preview_private.acknowledgements a
  where a.user_id=actor and a.version='dev-2026-12-19-v1') then
  raise exception 'Current preview acknowledgement required' using errcode='42501';
 end if;
 if p_action is null or p_action not in ('mine','owner_list','create','approve','queue','transit','deliver','cancel')
  or p_evidence_reviewed is null then
  raise exception 'Unsupported fictional follow-up action' using errcode='22023';
 end if;
 if p_action='mine' then
  if p_customer_id is not null or p_case_id is not null or p_evidence_reviewed then
   raise exception 'Invalid request' using errcode='22023';
  end if;
  target:=actor;
 else
  if public.creditpilot_is_owner() is distinct from true then
   raise exception 'Owner access required' using errcode='42501';
  end if;
  owner_view:=true; target:=p_customer_id;
  if target is null or not exists(select 1 from auth.users a
   join creditpilot_preview_private.acknowledgements d on d.user_id=a.id and d.version='dev-2026-12-19-v1'
   where a.id=target and a.email_confirmed_at is not null
   and not exists(select 1 from private.owner_members o where o.user_id=a.id)) then
   raise exception 'Verified non-owner preview account required' using errcode='42501';
  end if;
  if p_action='owner_list' then
   if p_case_id is not null or p_evidence_reviewed then raise exception 'Invalid request' using errcode='22023'; end if;
  else
   if p_case_id is null or (p_evidence_reviewed is distinct from (p_action in ('create','approve'))) then
    raise exception 'Explicit sample review required' using errcode='22023';
   end if;
   -- A persisted, unchanged fictional response for this exact case and account is
   -- required on every transition. Dates, scores, or generic delivery alone are not evidence.
   perform 1 from creditpilot_preview_private.dispute_preview_cases c
   join creditpilot_preview_private.report_files r on r.id=c.report_id
   where c.id=p_case_id and r.customer_id=target
     and c.finding_id in ('DEMO-1042','DEMO-2077','DEMO-4055')
     and c.status='closed' and c.outcome='sample_unchanged'
     and c.reviewed_at is not null and c.closed_at is not null
     and r.status='published' and r.sample_key='creditpilot-demo-2026-11-01-v1'
     and r.guidance @> jsonb_build_array(jsonb_build_object('id',c.finding_id))
   for update of c;
   if not found then raise exception 'Eligible fictional follow-up case unavailable' using errcode='42501'; end if;
   if p_action='create' then
    -- One follow-up sample per original result, even if cancelled. Retries are
    -- idempotent and never create a second record.
    insert into creditpilot_preview_private.followup_mailing_previews(case_id,created_by)
    values(p_case_id,actor) on conflict(case_id) do nothing;
   else
    select * into m from creditpilot_preview_private.followup_mailing_previews x where x.case_id=p_case_id for update;
    if not found then raise exception 'Sample unavailable' using errcode='42501'; end if;
    t:=clock_timestamp();
    if p_action='approve' and m.status='draft' then
     update creditpilot_preview_private.followup_mailing_previews set status='approved',approved_at=t,approved_by=actor,updated_at=t where case_id=p_case_id;
    elsif p_action='queue' and m.status='approved' then
     update creditpilot_preview_private.followup_mailing_previews set status='queued',queued_at=t,updated_at=t where case_id=p_case_id;
    elsif p_action='transit' and m.status='queued' then
     update creditpilot_preview_private.followup_mailing_previews set status='in_transit',in_transit_at=t,updated_at=t where case_id=p_case_id;
    elsif p_action='deliver' and m.status='in_transit' then
     update creditpilot_preview_private.followup_mailing_previews set status='delivered',delivered_at=t,updated_at=t where case_id=p_case_id;
    elsif p_action='cancel' and m.status in ('draft','approved','queued','in_transit') then
     update creditpilot_preview_private.followup_mailing_previews set status='cancelled',cancelled_at=t,updated_at=t where case_id=p_case_id;
    else raise exception 'Invalid sample transition; refresh' using errcode='22023';
    end if;
   end if;
  end if;
 end if;
 -- Minimal account-scoped result. Customers see only previously approved samples.
 select coalesce(jsonb_agg(to_jsonb(q) order by q.updated_at desc,q.case_id),'[]'::jsonb) into result
 from (
  select f.case_id,c.finding_id,f.template_version,f.recipient,f.status,f.created_at,f.approved_at,
   f.queued_at,f.in_transit_at,f.delivered_at,f.cancelled_at,f.updated_at
  from creditpilot_preview_private.followup_mailing_previews f
  join creditpilot_preview_private.dispute_preview_cases c on c.id=f.case_id
  join creditpilot_preview_private.report_files r on r.id=c.report_id
  where r.customer_id=target and r.status='published' and r.sample_key='creditpilot-demo-2026-11-01-v1'
   and c.status='closed' and c.outcome='sample_unchanged'
   and c.finding_id in ('DEMO-1042','DEMO-2077','DEMO-4055')
   and r.guidance @> jsonb_build_array(jsonb_build_object('id',c.finding_id))
   and (owner_view or f.approved_at is not null)
  order by f.updated_at desc,f.case_id limit 100
 ) q;
 return jsonb_build_object('version','followup-mail-v1','rows',result);
end
$$;
revoke all on function creditpilot_preview_private.followup_mailing_action(text,uuid,uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function creditpilot_preview_private.followup_mailing_action(text,uuid,uuid,boolean) to authenticated;

-- The API wrapper is SECURITY INVOKER; only the private guarded function has
-- elevated access. Explicit grants keep anonymous callers out.
create function public.creditpilot_preview_followup_mail(
 p_action text, p_customer_id uuid default null, p_case_id uuid default null, p_evidence_reviewed boolean default false
) returns jsonb
language sql security invoker set search_path = ''
as $$ select creditpilot_preview_private.followup_mailing_action(p_action,p_customer_id,p_case_id,p_evidence_reviewed); $$;
revoke all on function public.creditpilot_preview_followup_mail(text,uuid,uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.creditpilot_preview_followup_mail(text,uuid,uuid,boolean) to authenticated;
commit;
