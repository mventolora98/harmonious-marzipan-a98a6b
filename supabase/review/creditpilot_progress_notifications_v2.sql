-- Development preview notifications only. Extend the existing inbox and read
-- receipts; leave the v1 RPC intact so prior deployed clients remain compatible.
-- No outbox, email, SMS, provider call, dispatch, or automated dispute.
begin;
alter table creditpilot_preview_private.notification_reads
 drop constraint notification_reads_event_kind_check,
 add constraint notification_reads_event_kind_check check (event_kind in
 ('report_released','enrollment_reviewed','case_reviewed','case_followup',
 'mail_approved','mail_simulated_delivered','mail_sandbox_recorded','mail_cancelled',
 'mail_simulated_queued','mail_simulated_transit','followup_approved','followup_queued',
 'followup_transit','followup_delivered','followup_cancelled','planning_day16','planning_day31'));

create function creditpilot_preview_private.notification_events_v2(p_user uuid)
returns table(event_kind text,source_id uuid,occurred_at timestamptz,finding_id text)
language sql stable security invoker set search_path = ''
as $$
 with eligible_followups as (
  select f.case_id,c.finding_id,f.approved_at,f.queued_at,f.in_transit_at,f.delivered_at,f.cancelled_at
  from creditpilot_preview_private.followup_mailing_previews f
  join creditpilot_preview_private.dispute_preview_cases c on c.id=f.case_id
  join creditpilot_preview_private.report_files r on r.id=c.report_id
  where r.customer_id=p_user and r.status='published' and r.sample_key='creditpilot-demo-2026-11-01-v1'
   and c.status='closed' and c.outcome='sample_unchanged' and c.reviewed_at is not null and c.closed_at is not null
   and c.finding_id in ('DEMO-1042','DEMO-2077','DEMO-4055')
   and r.guidance @> jsonb_build_array(jsonb_build_object('id',c.finding_id))
   and f.template_version='followup-sample-v1' and f.recipient='experian' and f.approved_at is not null
 )
 select e.event_kind,e.source_id,e.occurred_at,e.finding_id
 from creditpilot_preview_private.notification_events(p_user) e
 union all
 select v.kind,m.id,v.occurred_at,null::text
 from creditpilot_preview_private.mailing_previews m
 cross join lateral (values ('mail_simulated_queued'::text,m.queued_at),('mail_simulated_transit'::text,m.in_transit_at)) v(kind,occurred_at)
 where m.customer_id=p_user and m.template_version='sample-v1' and m.approved_at is not null
  and m.lob_letter_id is null and m.lob_attempted_at is null and v.occurred_at is not null
 union all
 select v.kind,f.case_id,v.occurred_at,f.finding_id
 from eligible_followups f
 cross join lateral (values ('followup_approved'::text,f.approved_at),('followup_queued'::text,f.queued_at),
 ('followup_transit'::text,f.in_transit_at),('followup_delivered'::text,f.delivered_at),
 ('followup_cancelled'::text,f.cancelled_at)) v(kind,occurred_at)
 where v.occurred_at is not null
 union all
 -- Match the existing registration-based America/New_York calendar. Historical
 -- one-time planning milestones only; never declare submission or a repeat due.
 select v.kind,u.id,((u.created_at at time zone 'America/New_York')::date+v.days)::timestamp at time zone 'America/New_York',null::text
 from auth.users u
 cross join (values ('planning_day16'::text,15),('planning_day31'::text,30)) v(kind,days)
 where u.id=p_user and u.email_confirmed_at is not null and u.created_at<=now()
  and not exists(select 1 from private.owner_members o where o.user_id=u.id)
  and ((u.created_at at time zone 'America/New_York')::date+v.days)<= (now() at time zone 'America/New_York')::date;
$$;
revoke all on function creditpilot_preview_private.notification_events_v2(uuid) from public,anon,authenticated,service_role;

create function creditpilot_preview_private.notifications_action_v2(
 p_action text default 'list',p_event_kind text default null,p_source_id uuid default null
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare u uuid:=creditpilot_preview_private.verified_actor(); out_data jsonb; unread bigint;
begin
 if not exists(select 1 from creditpilot_preview_private.onboarding_status() s where s.acknowledged_at is not null) then
  raise exception 'Current preview acknowledgement required' using errcode='42501';
 end if;
 if p_action in ('list','mark_all') then
  if p_event_kind is not null or p_source_id is not null then raise exception 'Invalid notification request' using errcode='22023';end if;
  if p_action='mark_all' then
   insert into creditpilot_preview_private.notification_reads(user_id,event_kind,source_id)
   select u,e.event_kind,e.source_id from creditpilot_preview_private.notification_events_v2(u) e
   on conflict(user_id,event_kind,source_id) do nothing;
  end if;
 elsif p_action='mark_read' then
  if p_event_kind is null or p_source_id is null then raise exception 'Invalid notification request' using errcode='22023';end if;
  if not exists(select 1 from creditpilot_preview_private.notification_events_v2(u) e where e.event_kind=p_event_kind and e.source_id=p_source_id) then
   raise exception 'Notification unavailable' using errcode='42501';end if;
  insert into creditpilot_preview_private.notification_reads(user_id,event_kind,source_id)
   values(u,p_event_kind,p_source_id) on conflict(user_id,event_kind,source_id) do nothing;
 else raise exception 'Unsupported notification action' using errcode='22023';
 end if;
 -- A single statement snapshot for count and recent rows. No addresses, report
 -- contents, secrets, contact data, or actual response details are returned.
 with own as (
  select e.event_kind,e.source_id,e.occurred_at,e.finding_id,n.read_at,m.letter_type,m.recipient,
   case when c.outcome in ('sample_matches','sample_unchanged','sample_unavailable') then c.outcome else null end as case_outcome
  from creditpilot_preview_private.notification_events_v2(u) e
  left join creditpilot_preview_private.notification_reads n on n.user_id=u and n.event_kind=e.event_kind and n.source_id=e.source_id
  left join creditpilot_preview_private.mailing_previews m on m.id=e.source_id and m.customer_id=u and m.approved_at is not null
   and m.template_version='sample-v1' and e.event_kind in ('mail_approved','mail_simulated_delivered','mail_sandbox_recorded','mail_cancelled','mail_simulated_queued','mail_simulated_transit')
  left join creditpilot_preview_private.dispute_preview_cases c on c.id=e.source_id and e.event_kind='case_followup'
   and c.status='closed' and exists(select 1 from creditpilot_preview_private.report_files r
     where r.id=c.report_id and r.customer_id=u and r.status='published' and r.sample_key='creditpilot-demo-2026-11-01-v1')
 ), recent as (
  select * from own order by (read_at is not null),occurred_at desc,event_kind,source_id limit 100
 )
 select (select count(*) from own where read_at is null),
  coalesce((select jsonb_agg(to_jsonb(r) order by (r.read_at is not null),r.occurred_at desc,r.event_kind,r.source_id) from recent r),'[]'::jsonb)
 into unread,out_data;
 return jsonb_build_object('version','progress-notifications-v2','unread_count',unread,'notifications',out_data);
end;
$$;
revoke all on function creditpilot_preview_private.notifications_action_v2(text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function creditpilot_preview_private.notifications_action_v2(text,text,uuid) to authenticated;

create function public.creditpilot_preview_notifications_v2(
 p_action text default 'list',p_event_kind text default null,p_source_id uuid default null
) returns jsonb language sql security invoker set search_path = ''
as $$ select creditpilot_preview_private.notifications_action_v2(p_action,p_event_kind,p_source_id); $$;
revoke all on function public.creditpilot_preview_notifications_v2(text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.creditpilot_preview_notifications_v2(text,text,uuid) to authenticated;
commit;
