-- CreditPilot AI development checklist only. These events never authorize paid service.
create table public.creditpilot_compliance_preview_events (
  id bigint generated always as identity primary key,
  task_key text not null check (task_key in ('bond','state_scope','consumer_rights','contract','cancellation','authorization','privacy_security','dispute_quality','billing','vendor_review','marketing','legal_review')),
  review_status text not null check (review_status in ('pending','in_progress','reviewed')),
  actor_id uuid not null default auth.uid(),
  created_at timestamptz not null default statement_timestamp()
);
alter table public.creditpilot_compliance_preview_events enable row level security;
revoke all on table public.creditpilot_compliance_preview_events from public, anon, authenticated;
grant select on table public.creditpilot_compliance_preview_events to authenticated;
grant insert (task_key,review_status) on table public.creditpilot_compliance_preview_events to authenticated;
create policy compliance_preview_owner_read on public.creditpilot_compliance_preview_events for select to authenticated
using ((select case when public.creditpilot_is_owner() then exists (
  select 1 from public.creditpilot_preview_onboarding_status() a
  where a.version='dev-2026-12-19-v1' and a.acknowledged_at is not null
) else false end));
create policy compliance_preview_owner_insert on public.creditpilot_compliance_preview_events for insert to authenticated
with check (actor_id=(select auth.uid()) and (select case when public.creditpilot_is_owner() then exists (
  select 1 from public.creditpilot_preview_onboarding_status() a
  where a.version='dev-2026-12-19-v1' and a.acknowledged_at is not null
) else false end));
create index creditpilot_compliance_preview_latest_idx on public.creditpilot_compliance_preview_events (task_key,id desc);
create view public.creditpilot_compliance_preview_latest with (security_invoker=true) as
  select distinct on (task_key) id,task_key,review_status,actor_id,created_at
  from public.creditpilot_compliance_preview_events order by task_key,id desc;
revoke all on public.creditpilot_compliance_preview_latest from public,anon,authenticated;
grant select on public.creditpilot_compliance_preview_latest to authenticated;
comment on table public.creditpilot_compliance_preview_events is 'Append-only owner checklist tracking for free development preview. No real customer information, legal approval, or launch/billing authority.';
