-- Distinguish owner-prepared fictional review cases from customer-requested cases.
alter table creditpilot_preview_private.dispute_preview_cases add column initiator text not null default 'customer' check(initiator in ('customer','owner'));
alter table creditpilot_preview_private.dispute_preview_cases add column initiated_by uuid references auth.users(id) on delete set null;
comment on column creditpilot_preview_private.dispute_preview_cases.initiator is 'Fictional review origin; older cases were created by the requesting account. No consumer permission or real dispute.';
CREATE OR REPLACE FUNCTION creditpilot_preview_private.dispute_preview_action(p_action text, p_report_id uuid DEFAULT NULL::uuid, p_finding_id text DEFAULT NULL::text, p_case_id uuid DEFAULT NULL::uuid, p_outcome text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=creditpilot_preview_private.verified_actor(); is_owner boolean:=false; out_data jsonb;
begin
 if not exists(select 1 from creditpilot_preview_private.onboarding_status() s where s.acknowledged_at is not null) then
  raise exception 'Current preview acknowledgement required' using errcode='42501';
 end if;
 if p_action in ('mine','request') then
  if p_case_id is not null or p_outcome is not null then raise exception 'Invalid request' using errcode='22023';end if;
  if p_action='mine' then
   if p_report_id is not null or p_finding_id is not null then raise exception 'Invalid request' using errcode='22023';end if;
  else
   if p_report_id is null or p_finding_id is null or p_finding_id not in ('DEMO-1042','DEMO-2077','DEMO-4055') then raise exception 'Only fictional findings may be tracked' using errcode='22023';end if;
   if not exists(select 1 from creditpilot_preview_private.report_files r where r.id=p_report_id and r.customer_id=u and r.status='published' and r.sample_key='creditpilot-demo-2026-11-01-v1' and r.guidance @> jsonb_build_array(jsonb_build_object('id',p_finding_id))) then
    raise exception 'Released report unavailable' using errcode='42501';
   end if;
   insert into creditpilot_preview_private.dispute_preview_cases(report_id,finding_id,initiator,initiated_by) values(p_report_id,p_finding_id,'customer',u) on conflict(report_id,finding_id) do nothing;
  end if;
 elsif p_action in ('owner_list','owner_prepare','owner_review','owner_close') then
  if public.creditpilot_is_owner() is distinct from true then raise exception 'Owner access required' using errcode='42501';end if;
  is_owner:=true;
  if p_action <> 'owner_prepare' and (p_report_id is not null or p_finding_id is not null) then raise exception 'Invalid request' using errcode='22023';end if;
  if p_action='owner_prepare' then
   if p_case_id is not null or p_outcome is not null or p_report_id is null or p_finding_id is null or p_finding_id not in ('DEMO-1042','DEMO-2077','DEMO-4055') then raise exception 'Only fictional findings may be prepared' using errcode='22023';end if;
   if not exists(select 1 from creditpilot_preview_private.report_files r join auth.users a on a.id=r.customer_id join creditpilot_preview_private.acknowledgements ack on ack.user_id=r.customer_id and ack.version='dev-2026-12-19-v1'
    where r.id=p_report_id and a.email_confirmed_at is not null and r.status='published' and r.sample_key='creditpilot-demo-2026-11-01-v1' and r.guidance @> jsonb_build_array(jsonb_build_object('id',p_finding_id))) then
    raise exception 'Released fictional report or verified preview account unavailable' using errcode='42501';
   end if;
   insert into creditpilot_preview_private.dispute_preview_cases(report_id,finding_id,initiator,initiated_by) values(p_report_id,p_finding_id,'owner',u) on conflict(report_id,finding_id) do nothing;
  elsif p_action='owner_list' then
   if p_case_id is not null or p_outcome is not null then raise exception 'Invalid request' using errcode='22023';end if;
  elsif p_action='owner_review' then
   if p_case_id is null or p_outcome is not null then raise exception 'Invalid request' using errcode='22023';end if;
   update creditpilot_preview_private.dispute_preview_cases c set status='reviewed',reviewed_at=now(),reviewed_by=u
   where c.id=p_case_id and c.status='requested' and exists(select 1 from creditpilot_preview_private.report_files r where r.id=c.report_id and r.status='published');
   if not found then raise exception 'Case changed; refresh' using errcode='22023';end if;
  elsif p_action='owner_close' then
   if p_case_id is null or p_outcome is null or p_outcome not in ('sample_matches','sample_unchanged','sample_unavailable') then raise exception 'Choose a fictional follow-up' using errcode='22023';end if;
   update creditpilot_preview_private.dispute_preview_cases c set status='closed',closed_at=greatest(now(),c.reviewed_at),closed_by=u,outcome=p_outcome
   where c.id=p_case_id and c.status='reviewed' and exists(select 1 from creditpilot_preview_private.report_files r where r.id=c.report_id and r.status='published');
   if not found then raise exception 'Review the case first or refresh' using errcode='22023';end if;
  end if;
 else raise exception 'Unsupported fictional action' using errcode='22023';
 end if;
 select coalesce(jsonb_agg(q.item order by q.priority,q.requested_at desc,q.id),'[]'::jsonb) into out_data
 from (select c.id,c.requested_at,case c.status when 'requested' then 0 when 'reviewed' then 1 else 2 end priority,
   jsonb_build_object('id',c.id,'report_id',c.report_id,'finding_id',c.finding_id,'status',c.status,'requested_at',c.requested_at,'reviewed_at',c.reviewed_at,'closed_at',c.closed_at,'outcome',c.outcome,'initiator',c.initiator)
   || case when is_owner then jsonb_build_object('customer_email',a.email::text) else '{}'::jsonb end item
 from creditpilot_preview_private.dispute_preview_cases c
 join creditpilot_preview_private.report_files r on r.id=c.report_id
 join auth.users a on a.id=r.customer_id
 where r.status='published' and (is_owner or r.customer_id=u)
 order by 3,c.requested_at desc,c.id limit 250) q;
 return out_data;
end; $function$
;

-- Read-only, account-scoped progress over existing fictional records. No actual permissions.
create function creditpilot_preview_private.journey_status(p_customer_id uuid default null)
 returns jsonb language plpgsql stable security definer set search_path='' as $journey$
declare actor uuid:=creditpilot_preview_private.verified_actor(); target uuid:=actor; owner_view boolean:=p_customer_id is not null;
 report_row creditpilot_preview_private.report_files%rowtype; enrollment text; cases jsonb; correspondence jsonb;
begin
 if not exists(select 1 from creditpilot_preview_private.onboarding_status() a where a.version='dev-2026-12-19-v1' and a.acknowledged_at is not null) then
  raise exception 'Current preview acknowledgement required' using errcode='42501';
 end if;
 if owner_view then
  if public.creditpilot_is_owner() is distinct from true then raise exception 'Owner access required' using errcode='42501';end if;
  target:=p_customer_id;
  if not exists(select 1 from auth.users a join creditpilot_preview_private.acknowledgements ack on ack.user_id=a.id and ack.version='dev-2026-12-19-v1' where a.id=target and a.email_confirmed_at is not null) then
   raise exception 'Verified acknowledged preview account required' using errcode='42501';
  end if;
 end if;
 select e.event_code into enrollment from public.creditpilot_contract_demo_events e where e.user_id=target order by e.id desc limit 1;
 select * into report_row from creditpilot_preview_private.report_files r where r.customer_id=target and r.sample_key='creditpilot-demo-2026-11-01-v1';
 select jsonb_agg(jsonb_build_object('finding',f.finding,'status',case when report_row.status='published' and report_row.guidance @> jsonb_build_array(jsonb_build_object('id',f.finding)) then coalesce(c.status,'not_opened') else 'unavailable' end,'initiator',c.initiator) order by f.n)
 into cases from (values (1,'DEMO-1042'),(2,'DEMO-2077'),(3,'DEMO-4055')) f(n,finding)
 left join creditpilot_preview_private.dispute_preview_cases c on c.report_id=report_row.id and c.finding_id=f.finding and report_row.status='published';
 select jsonb_agg(jsonb_build_object('type',f.typ,'recipient',f.recipient,'status',
 case when m.id is null then 'not_recorded'
      when m.lob_state='deleted' then 'test_deleted'
      when m.lob_state='failed' then 'test_failed'
      when m.lob_state='created' then 'test_created'
      when m.lob_attempted_at is not null then 'test_pending'
      else m.status end) order by f.n)
 into correspondence
 from (values (1,'freeze','innovis'),(2,'freeze','lexis'),(3,'freeze','sage'),(4,'freeze','chex'),(5,'freeze','nctue'),(6,'freeze','factor'),(7,'freeze','clarity'),
 (8,'correction','equifax'),(9,'correction','experian'),(10,'correction','transunion'),(11,'dispute','equifax'),(12,'dispute','experian'),(13,'dispute','transunion')) f(n,typ,recipient)
 left join lateral (select m.* from creditpilot_preview_private.mailing_previews m where m.customer_id=target and m.template_version='sample-v1' and m.letter_type=f.typ and m.recipient=f.recipient and (owner_view or m.approved_at is not null)
   order by m.created_at desc,m.id desc limit 1) m on true;
 return jsonb_build_object('version','journey-preview-v1','enrollment',coalesce(enrollment,'not_started'),'report_status',coalesce(report_row.status,'not_attached'),'report_id',case when owner_view then report_row.id else null end,'cases',cases,'correspondence',correspondence);
end $journey$;
revoke all on function creditpilot_preview_private.journey_status(uuid) from public, anon, authenticated;
grant execute on function creditpilot_preview_private.journey_status(uuid) to authenticated;
create function public.creditpilot_preview_journey(p_customer_id uuid default null) returns jsonb language sql stable security invoker set search_path='' as $wrapper$
 select creditpilot_preview_private.journey_status(p_customer_id);
$wrapper$;
revoke all on function public.creditpilot_preview_journey(uuid) from public,anon,authenticated;
grant execute on function public.creditpilot_preview_journey(uuid) to authenticated;
notify pgrst, 'reload schema';
