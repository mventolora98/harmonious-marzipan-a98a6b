-- Development-only simulation. No provider credentials, real member identifiers,
-- credit reports, enrollment, consent or live webhook endpoint.
create table creditpilot_preview_private.idiq_auto_preview_links (
 user_id uuid primary key references auth.users(id) on delete cascade,
 correlation_ref uuid not null unique default pg_catalog.gen_random_uuid(),
 fixture_event uuid not null unique default pg_catalog.gen_random_uuid(),
 fixture_member uuid not null unique default pg_catalog.gen_random_uuid(),
 unmatched_event uuid not null unique default pg_catalog.gen_random_uuid(),
 unmatched_ref uuid not null unique default pg_catalog.gen_random_uuid(),
 unmatched_member uuid not null unique default pg_catalog.gen_random_uuid(),
 started_at timestamptz not null default pg_catalog.clock_timestamp(),
 linked_fixture uuid unique,
 linked_at timestamptz,
 check ((linked_fixture is null) = (linked_at is null))
);
create table creditpilot_preview_private.idiq_auto_preview_events (
 event_id uuid primary key,
 actor_id uuid not null references auth.users(id) on delete cascade,
 correlation_ref uuid not null,
 fixture_member uuid not null,
 outcome text not null check(outcome in ('matched','unmatched','conflict')),
 received_at timestamptz not null default pg_catalog.clock_timestamp(),
 replays integer not null default 0 check (replays between 0 and 1000)
);
create index idiq_auto_preview_events_actor on creditpilot_preview_private.idiq_auto_preview_events(actor_id);
alter table creditpilot_preview_private.idiq_auto_preview_links enable row level security;
alter table creditpilot_preview_private.idiq_auto_preview_events enable row level security;
revoke all on creditpilot_preview_private.idiq_auto_preview_links, creditpilot_preview_private.idiq_auto_preview_events from public, anon, authenticated, service_role;

-- Private normalised synthetic-event processor. NOT an IDIQ authentication adapter.
-- All arguments are UUID fixtures issued by the server; no browser can set them.
create function creditpilot_preview_private.idiq_auto_apply_fixture(p_actor uuid, p_event uuid, p_ref uuid, p_member uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare e creditpilot_preview_private.idiq_auto_preview_events%rowtype;
        l creditpilot_preview_private.idiq_auto_preview_links%rowtype;
        result text;
begin
 if p_actor is null or p_event is null or p_ref is null or p_member is null then
   raise exception 'Invalid fixture' using errcode='22023';
 end if;
 -- Serialize only the low-volume preview state; real ingestion requires its own
 -- verified sender, transactional deduplication and production security review.
 perform pg_catalog.pg_advisory_xact_lock(482191,60103);
 select * into e from creditpilot_preview_private.idiq_auto_preview_events where event_id=p_event;
 if found then
   if e.actor_id<>p_actor or e.correlation_ref<>p_ref or e.fixture_member<>p_member then
     return 'conflict';
   end if;
   update creditpilot_preview_private.idiq_auto_preview_events
     set replays=least(replays+1,1000) where event_id=p_event;
   return 'duplicate';
 end if;
 -- Require the intended authenticated preview account AND opaque correlation;
 -- never match by name or email, and do not disclose whether another user exists.
 select * into l from creditpilot_preview_private.idiq_auto_preview_links
   where correlation_ref=p_ref and user_id=p_actor;
 if not found then result:='unmatched';
 elsif l.linked_fixture is not null and l.linked_fixture<>p_member then result:='conflict';
 elsif exists(select 1 from creditpilot_preview_private.idiq_auto_preview_links
   where linked_fixture=p_member and user_id<>p_actor) then result:='conflict';
 else
   update creditpilot_preview_private.idiq_auto_preview_links
     set linked_fixture=p_member, linked_at=coalesce(linked_at,pg_catalog.clock_timestamp())
     where user_id=p_actor and correlation_ref=p_ref;
   result:='matched';
 end if;
 insert into creditpilot_preview_private.idiq_auto_preview_events(event_id,actor_id,correlation_ref,fixture_member,outcome)
 values(p_event,p_actor,p_ref,p_member,result);
 return result;
end $$;
revoke all on function creditpilot_preview_private.idiq_auto_apply_fixture(uuid,uuid,uuid,uuid) from public, anon, authenticated, service_role;

create function creditpilot_preview_private.idiq_auto_customer(p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=creditpilot_preview_private.idiq_preview_actor();
        l creditpilot_preview_private.idiq_auto_preview_links%rowtype;
        result text:=null;
begin
 if u is null then raise exception 'Verified preview account required' using errcode='42501'; end if;
 if p_action is null or p_action not in ('status','start','match','unmatched') then
   raise exception 'Unsupported preview action' using errcode='22023';
 end if;
 if p_action='start' then
   insert into creditpilot_preview_private.idiq_auto_preview_links(user_id) values(u)
   on conflict(user_id) do nothing;
 end if;
 select * into l from creditpilot_preview_private.idiq_auto_preview_links where user_id=u;
 if not found then
   if p_action in ('match','unmatched') then raise exception 'Start preview first' using errcode='22023'; end if;
   return pg_catalog.jsonb_build_object('state','not_started','matched_at',null,'last_outcome',null,'exception_count',0,'replay_count',0);
 end if;
 if p_action='match' then
   result:=creditpilot_preview_private.idiq_auto_apply_fixture(u,l.fixture_event,l.correlation_ref,l.fixture_member);
 elsif p_action='unmatched' then
   result:=creditpilot_preview_private.idiq_auto_apply_fixture(u,l.unmatched_event,l.unmatched_ref,l.unmatched_member);
 end if;
 select * into l from creditpilot_preview_private.idiq_auto_preview_links where user_id=u;
 return pg_catalog.jsonb_build_object(
  'state',case when l.linked_at is null then 'waiting' else 'matched' end,
  'matched_at',l.linked_at,'last_outcome',result,
  'exception_count',(select count(*) from creditpilot_preview_private.idiq_auto_preview_events where actor_id=u and outcome in ('unmatched','conflict')),
  'replay_count',(select coalesce(sum(replays),0) from creditpilot_preview_private.idiq_auto_preview_events where actor_id=u)
 );
end $$;
revoke all on function creditpilot_preview_private.idiq_auto_customer(text) from public, anon, authenticated, service_role;
grant execute on function creditpilot_preview_private.idiq_auto_customer(text) to authenticated;

create function public.creditpilot_preview_idiq_auto_customer(p_action text default 'status')
returns jsonb language sql security invoker set search_path='' as $$
 select creditpilot_preview_private.idiq_auto_customer(p_action);
$$;
revoke all on function public.creditpilot_preview_idiq_auto_customer(text) from public, anon, authenticated, service_role;
grant execute on function public.creditpilot_preview_idiq_auto_customer(text) to authenticated;

create function creditpilot_preview_private.idiq_auto_owner()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=creditpilot_preview_private.idiq_preview_actor();
begin
 if u is null or public.creditpilot_is_owner() is distinct from true then
   raise exception 'Verified owner required' using errcode='42501';
 end if;
 return pg_catalog.jsonb_build_object(
 'waiting',(select count(*) from creditpilot_preview_private.idiq_auto_preview_links where linked_at is null),
 'matched',(select count(*) from creditpilot_preview_private.idiq_auto_preview_links where linked_at is not null),
 'exceptions',(select count(*) from creditpilot_preview_private.idiq_auto_preview_events where outcome in ('unmatched','conflict')),
 'replays',(select coalesce(sum(replays),0) from creditpilot_preview_private.idiq_auto_preview_events));
end $$;
revoke all on function creditpilot_preview_private.idiq_auto_owner() from public, anon, authenticated, service_role;
grant execute on function creditpilot_preview_private.idiq_auto_owner() to authenticated;
create function public.creditpilot_preview_idiq_auto_owner()
returns jsonb language sql stable security invoker set search_path='' as $$
 select creditpilot_preview_private.idiq_auto_owner();
$$;
revoke all on function public.creditpilot_preview_idiq_auto_owner() from public, anon, authenticated, service_role;
grant execute on function public.creditpilot_preview_idiq_auto_owner() to authenticated;
comment on table creditpilot_preview_private.idiq_auto_preview_links is 'Synthetic enrollment matching only; never proves real IDIQ consent or service eligibility.';
comment on table creditpilot_preview_private.idiq_auto_preview_events is 'Synthetic event processing ledger, never real webhook payloads.';
