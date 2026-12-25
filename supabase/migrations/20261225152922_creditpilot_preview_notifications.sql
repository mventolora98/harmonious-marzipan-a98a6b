-- In-app notifications for the fictional development workflows. Events are derived
-- from existing immutable milestone timestamps; only per-user read receipts are stored.
create table creditpilot_preview_private.notification_reads (
 user_id uuid not null references auth.users(id) on delete cascade,
 event_kind text not null check(event_kind in ('report_released','enrollment_reviewed','case_reviewed','case_followup')),
 source_id uuid not null,
 read_at timestamptz not null default now(),
 primary key(user_id,event_kind,source_id)
);
alter table creditpilot_preview_private.notification_reads enable row level security;
revoke all on creditpilot_preview_private.notification_reads from public,anon,authenticated;

-- Internal helper only; callers cannot choose a recipient through the API.
create function creditpilot_preview_private.notification_events(p_user uuid)
returns table(event_kind text,source_id uuid,occurred_at timestamptz,finding_id text)
language sql stable security invoker set search_path='' as $$
 select 'report_released'::text,r.id,r.published_at,null::text
 from creditpilot_preview_private.report_files r
 where r.customer_id=p_user and r.status='published' and r.published_at is not null and r.sample_key='creditpilot-demo-2026-11-01-v1'
 union all
 select 'enrollment_reviewed'::text,e.user_id,e.reviewed_at,null::text
 from creditpilot_preview_private.idiq_enrollment_requests e
 where e.user_id=p_user and e.status='reviewed' and e.reviewed_at is not null
 union all
 select 'case_reviewed'::text,c.id,c.reviewed_at,c.finding_id
 from creditpilot_preview_private.dispute_preview_cases c join creditpilot_preview_private.report_files r on r.id=c.report_id
 where r.customer_id=p_user and r.status='published' and r.sample_key='creditpilot-demo-2026-11-01-v1' and c.status in ('reviewed','closed') and c.reviewed_at is not null
 union all
 select 'case_followup'::text,c.id,c.closed_at,c.finding_id
 from creditpilot_preview_private.dispute_preview_cases c join creditpilot_preview_private.report_files r on r.id=c.report_id
 where r.customer_id=p_user and r.status='published' and r.sample_key='creditpilot-demo-2026-11-01-v1' and c.status='closed' and c.closed_at is not null;
$$;
revoke all on function creditpilot_preview_private.notification_events(uuid) from public,anon,authenticated;

create function creditpilot_preview_private.notifications_action(
 p_action text default 'list',p_event_kind text default null,p_source_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=creditpilot_preview_private.verified_actor(); out_data jsonb; unread bigint;
begin
 if not exists(select 1 from creditpilot_preview_private.onboarding_status() s where s.acknowledged_at is not null) then
  raise exception 'Current preview acknowledgement required' using errcode='42501';
 end if;
 if p_action in ('list','mark_all') then
  if p_event_kind is not null or p_source_id is not null then raise exception 'Invalid notification request' using errcode='22023';end if;
  if p_action='mark_all' then
   insert into creditpilot_preview_private.notification_reads(user_id,event_kind,source_id)
    select u,e.event_kind,e.source_id from creditpilot_preview_private.notification_events(u) e
    on conflict(user_id,event_kind,source_id) do nothing;
  end if;
 elsif p_action='mark_read' then
  if p_event_kind is null or p_source_id is null or p_event_kind not in ('report_released','enrollment_reviewed','case_reviewed','case_followup') then
   raise exception 'Invalid notification request' using errcode='22023';end if;
  -- Check ownership and existence, without leaking whether another user's event exists.
  if not exists(select 1 from creditpilot_preview_private.notification_events(u) e where e.event_kind=p_event_kind and e.source_id=p_source_id) then
   raise exception 'Notification unavailable' using errcode='42501';end if;
  insert into creditpilot_preview_private.notification_reads(user_id,event_kind,source_id)
   values(u,p_event_kind,p_source_id) on conflict(user_id,event_kind,source_id) do nothing;
 else raise exception 'Unsupported notification action' using errcode='22023';
 end if;
 -- Count and history are returned together, under one statement snapshot.
 with own as (
  select e.event_kind,e.source_id,e.occurred_at,e.finding_id,n.read_at
  from creditpilot_preview_private.notification_events(u) e
  left join creditpilot_preview_private.notification_reads n on n.user_id=u and n.event_kind=e.event_kind and n.source_id=e.source_id
 ), recent as (
  select * from own order by (read_at is not null),occurred_at desc,event_kind,source_id limit 100
 )
 select (select count(*) from own where read_at is null),
  coalesce((select jsonb_agg(to_jsonb(r) order by (r.read_at is not null),r.occurred_at desc,r.event_kind,r.source_id) from recent r),'[]'::jsonb)
 into unread,out_data;
 return jsonb_build_object('unread_count',unread,'notifications',out_data);
end; $$;
revoke all on function creditpilot_preview_private.notifications_action(text,text,uuid) from public,anon,authenticated;
grant execute on function creditpilot_preview_private.notifications_action(text,text,uuid) to authenticated;

create function public.creditpilot_preview_notifications(
 p_action text default 'list',p_event_kind text default null,p_source_id uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
 select creditpilot_preview_private.notifications_action(p_action,p_event_kind,p_source_id);
$$;
revoke all on function public.creditpilot_preview_notifications(text,text,uuid) from public,anon,authenticated;
grant execute on function public.creditpilot_preview_notifications(text,text,uuid) to authenticated;
notify pgrst,'reload schema';