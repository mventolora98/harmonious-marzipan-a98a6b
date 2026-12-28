-- Fictional enrollment audit only. Not a service contract, permission, or billing record.
create table public.creditpilot_contract_demo_events (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
 prior_event_id bigint not null check (prior_event_id >= 0),
 run_no smallint not null check (run_no between 1 and 10),
 event_code text not null check (event_code in ('started','rights_reviewed','terms_reviewed','simulated_signature','copies_reviewed','simulated_authorization','window_elapsed','cancelled')),
 packet_version text not null default 'contract-demo-2026-12-28-v1' check (packet_version='contract-demo-2026-12-28-v1'),
 created_at timestamptz not null default clock_timestamp(),
 unique(user_id,prior_event_id)
);
create index creditpilot_contract_demo_user_order on public.creditpilot_contract_demo_events(user_id,id desc);
alter table public.creditpilot_contract_demo_events enable row level security;
revoke all on public.creditpilot_contract_demo_events from public, anon, authenticated;
grant select on public.creditpilot_contract_demo_events to authenticated;
grant insert (event_code,prior_event_id) on public.creditpilot_contract_demo_events to authenticated;
create policy contract_demo_read on public.creditpilot_contract_demo_events for select to authenticated
 using (
   (select exists(select 1 from public.creditpilot_preview_onboarding_status() a where a.version='dev-2026-12-19-v1' and a.acknowledged_at is not null))
   and ((select auth.uid())=user_id or (select public.creditpilot_is_owner()))
 );
create policy contract_demo_insert on public.creditpilot_contract_demo_events for insert to authenticated
 with check (
   (select auth.uid())=user_id and
   (select exists(select 1 from public.creditpilot_preview_onboarding_status() a where a.version='dev-2026-12-19-v1' and a.acknowledged_at is not null))
 );
create function creditpilot_preview_private.contract_demo_guard()
 returns trigger language plpgsql security invoker set search_path='' as $guard$
declare previous public.creditpilot_contract_demo_events%rowtype; expected text; uid uuid:=auth.uid();
begin
 if uid is null or new.user_id is distinct from uid or not exists(select 1 from public.creditpilot_preview_onboarding_status() a where a.version='dev-2026-12-19-v1' and a.acknowledged_at is not null) then
   raise exception 'Verified current preview acknowledgement required' using errcode='42501';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,74261));
 select * into previous from public.creditpilot_contract_demo_events where user_id=uid order by id desc limit 1;
 if new.prior_event_id is distinct from coalesce(previous.id,0) then
   raise exception 'Refresh the preview before recording another step' using errcode='23514';
 end if;
 if previous.id is null or previous.event_code in ('cancelled','window_elapsed') then
   if new.event_code <> 'started' or coalesce(previous.run_no,0)>=10 then
      raise exception 'Start a new fictional run, up to 10 runs' using errcode='23514';
   end if;
   new.run_no:=coalesce(previous.run_no,0)+1;
 else
   expected:=case previous.event_code
     when 'started' then 'rights_reviewed'
     when 'rights_reviewed' then 'terms_reviewed'
     when 'terms_reviewed' then 'simulated_signature'
     when 'simulated_signature' then 'copies_reviewed'
     when 'copies_reviewed' then 'simulated_authorization'
     when 'simulated_authorization' then 'window_elapsed'
     else null end;
   if new.event_code <> 'cancelled' and new.event_code is distinct from expected then
     raise exception 'Complete the fictional steps in sequence' using errcode='23514';
   end if;
   new.run_no:=previous.run_no;
 end if;
 new.created_at:=pg_catalog.clock_timestamp();
 new.packet_version:='contract-demo-2026-12-28-v1';
 return new;
end $guard$;
revoke all on function creditpilot_preview_private.contract_demo_guard() from public, anon, authenticated;
create trigger contract_demo_sequence before insert on public.creditpilot_contract_demo_events
 for each row execute function creditpilot_preview_private.contract_demo_guard();
comment on table public.creditpilot_contract_demo_events is 'Fictional audit events only; cannot authorize service, report retrieval, mailing, payment, or binding signature.';
