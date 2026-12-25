-- Fictional dispute tracking only: every case references a released fictional report.
create table creditpilot_preview_private.dispute_preview_cases (
 id uuid primary key default gen_random_uuid(),
 report_id uuid not null references creditpilot_preview_private.report_files(id) on delete cascade,
 finding_id text not null check(finding_id in ('DEMO-1042','DEMO-2077','DEMO-4055')),
 status text not null default 'requested' check(status in ('requested','reviewed','closed')),
 requested_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete set null,
 closed_at timestamptz,
 closed_by uuid references auth.users(id) on delete set null,
 outcome text check(outcome in ('sample_matches','sample_unchanged','sample_unavailable')),
 unique(report_id,finding_id),
 check((status='requested' and reviewed_at is null and reviewed_by is null and closed_at is null and closed_by is null and outcome is null)
 or (status='reviewed' and reviewed_at is not null and closed_at is null and closed_by is null and outcome is null)
 or (status='closed' and reviewed_at is not null and closed_at is not null and closed_at>=reviewed_at and outcome is not null))
);
alter table creditpilot_preview_private.dispute_preview_cases enable row level security;
revoke all on creditpilot_preview_private.dispute_preview_cases from public,anon,authenticated;

create function creditpilot_preview_private.dispute_preview_action(
 p_action text,p_report_id uuid default null,p_finding_id text default null,p_case_id uuid default null,p_outcome text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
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
   insert into creditpilot_preview_private.dispute_preview_cases(report_id,finding_id) values(p_report_id,p_finding_id) on conflict(report_id,finding_id) do nothing;
  end if;
 elsif p_action in ('owner_list','owner_review','owner_close') then
  if public.creditpilot_is_owner() is distinct from true then raise exception 'Owner access required' using errcode='42501';end if;
  is_owner:=true;
  if p_report_id is not null or p_finding_id is not null then raise exception 'Invalid request' using errcode='22023';end if;
  if p_action='owner_list' then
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
   jsonb_build_object('id',c.id,'report_id',c.report_id,'finding_id',c.finding_id,'status',c.status,'requested_at',c.requested_at,'reviewed_at',c.reviewed_at,'closed_at',c.closed_at,'outcome',c.outcome)
   || case when is_owner then jsonb_build_object('customer_email',a.email::text) else '{}'::jsonb end item
 from creditpilot_preview_private.dispute_preview_cases c
 join creditpilot_preview_private.report_files r on r.id=c.report_id
 join auth.users a on a.id=r.customer_id
 where r.status='published' and (is_owner or r.customer_id=u)
 order by 3,c.requested_at desc,c.id limit 250) q;
 return out_data;
end; $$;
revoke all on function creditpilot_preview_private.dispute_preview_action(text,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function creditpilot_preview_private.dispute_preview_action(text,uuid,text,uuid,text) to authenticated;

create function public.creditpilot_preview_dispute_cases(
 p_action text,p_report_id uuid default null,p_finding_id text default null,p_case_id uuid default null,p_outcome text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select creditpilot_preview_private.dispute_preview_action(p_action,p_report_id,p_finding_id,p_case_id,p_outcome);
$$;
revoke all on function public.creditpilot_preview_dispute_cases(text,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.creditpilot_preview_dispute_cases(text,uuid,text,uuid,text) to authenticated;
notify pgrst,'reload schema';