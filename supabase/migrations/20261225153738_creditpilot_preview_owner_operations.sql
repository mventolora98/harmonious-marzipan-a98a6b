-- Read-only development owner operations summary. No report, support-message or payment content.
create or replace function creditpilot_preview_private.owner_operations(p_filter text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $fn$
declare result jsonb;
begin
  perform creditpilot_preview_private.verified_actor();
  if not coalesce(public.creditpilot_is_owner(),false)
     or not exists (select 1 from creditpilot_preview_private.onboarding_status() a where a.acknowledged_at is not null) then
    raise exception 'Verified owner and current preview acknowledgement required' using errcode='42501';
  end if;
  if p_filter is null or p_filter not in ('all','enrollment','reports','cases') then
    raise exception 'Invalid preview queue filter' using errcode='22023';
  end if;
  with enrollment as (
    select user_id,status,submitted_at from creditpilot_preview_private.idiq_enrollment_requests
  ), reports as (
    select id,customer_id,status,created_at,analyzed_at
    from creditpilot_preview_private.report_files
    where sample_key='creditpilot-demo-2026-11-01-v1'
  ), cases as (
    select c.id,r.customer_id,c.status,c.requested_at,c.reviewed_at,c.finding_id
    from creditpilot_preview_private.dispute_preview_cases c join reports r on r.id=c.report_id
    where r.status='published'
  ), support as (
    select status from public.creditpilot_support_tickets
  ), pending as (
    select 'enrollment'::text as category,'enrollment_review'::text as kind,user_id as record_id,user_id as customer_id,submitted_at as waiting_since,null::text as finding_id
    from enrollment where status='submitted'
    union all
    select 'reports',case when status='imported' then 'report_analyze' else 'report_approve' end,id,customer_id,
      case when status='imported' then created_at else analyzed_at end,null::text
    from reports where status in ('imported','analyzed')
    union all
    select 'cases',case when status='requested' then 'case_review' else 'case_followup' end,id,customer_id,
      case when status='requested' then requested_at else reviewed_at end,finding_id
    from cases where status in ('requested','reviewed')
  ), filtered as (
    select p.* from pending p where p_filter='all' or p.category=p_filter
  ), queue as (
    select f.*,u.email::text as customer_email,(u.email_confirmed_at is not null) as email_verified
    from filtered f join auth.users u on u.id=f.customer_id
    order by f.waiting_since asc,f.kind,f.record_id
    limit 50
  )
  select jsonb_build_object(
    'counts',jsonb_build_object(
      'enrollment_pending',(select count(*) from enrollment where status='submitted'),
      'enrollment_reviewed',(select count(*) from enrollment where status='reviewed'),
      'reports_imported',(select count(*) from reports where status='imported'),
      'reports_analyzed',(select count(*) from reports where status='analyzed'),
      'reports_published',(select count(*) from reports where status='published'),
      'cases_requested',(select count(*) from cases where status='requested'),
      'cases_reviewed',(select count(*) from cases where status='reviewed'),
      'cases_closed',(select count(*) from cases where status='closed'),
      'support_open',(select count(*) from support where status='open'),
      'support_progress',(select count(*) from support where status='in_progress'),
      'support_waiting',(select count(*) from support where status='waiting_on_customer'),
      'support_resolved',(select count(*) from support where status='resolved')
    ),
    'matching_pending',(select count(*) from filtered),
    'queue',coalesce((select jsonb_agg(to_jsonb(q) order by q.waiting_since asc,q.kind,q.record_id) from queue q),'[]'::jsonb),
    'generated_at',statement_timestamp()
  ) into result;
  return result;
end
$fn$;
revoke all on function creditpilot_preview_private.owner_operations(text) from public,anon,authenticated;
grant execute on function creditpilot_preview_private.owner_operations(text) to authenticated;

create or replace function public.creditpilot_preview_owner_operations(p_filter text default 'all')
returns jsonb language sql stable security invoker set search_path = ''
as $fn$
  select creditpilot_preview_private.owner_operations(p_filter);
$fn$;
revoke all on function public.creditpilot_preview_owner_operations(text) from public,anon,authenticated;
grant execute on function public.creditpilot_preview_owner_operations(text) to authenticated;
