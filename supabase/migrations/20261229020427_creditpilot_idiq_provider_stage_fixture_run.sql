-- Single IDIQ-supplied staging fixture. No live membership or consumer records.
create table creditpilot_preview_private.idiq_stage_run (
  slot text primary key check (slot='provider-stage-1'),
  fixture_ciphertext text not null check (length(fixture_ciphertext) between 40 and 6000),
  state text not null default 'ready' check (state in ('ready','claimed','enrolled','reconciliation_required')),
  actor_id uuid,
  receipt_ciphertext text check (receipt_ciphertext is null or length(receipt_ciphertext) between 40 and 1000),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  check ((state='enrolled')=(receipt_ciphertext is not null)),
  check ((state='ready')=(actor_id is null))
);
alter table creditpilot_preview_private.idiq_stage_run enable row level security;
revoke all on creditpilot_preview_private.idiq_stage_run from public,anon,authenticated,service_role;

-- Service-only RPC. The Netlify handler separately verifies current owner access
-- and agreement. All plaintext exists only inside the stage-only server function.
create function public.creditpilot_stage_fixture_run(p_action text,p_actor uuid,p_receipt text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r creditpilot_preview_private.idiq_stage_run%rowtype;
begin
 if p_actor is null or p_action not in ('read','claim','save','uncertain') or p_action is null
   or (p_action='save' and (p_receipt is null or length(p_receipt) not between 40 and 1000))
   or (p_action<>'save' and p_receipt is not null)
 then raise exception 'Invalid stage request' using errcode='22023'; end if;
 select * into r from creditpilot_preview_private.idiq_stage_run where slot='provider-stage-1' for update;
 if not found then return jsonb_build_object('state','not_configured'); end if;
 if r.actor_id is not null and r.actor_id<>p_actor then return jsonb_build_object('state','reserved_other'); end if;
 if p_action='claim' then
   if r.state<>'ready' then return jsonb_build_object('state',r.state,'claimed',false); end if;
   update creditpilot_preview_private.idiq_stage_run set state='claimed',actor_id=p_actor,updated_at=pg_catalog.clock_timestamp() where slot=r.slot;
   return jsonb_build_object('state','claimed','claimed',true);
 elsif p_action='save' or p_action='uncertain' then
   if r.state<>'claimed' then return jsonb_build_object('state',r.state); end if;
   update creditpilot_preview_private.idiq_stage_run set state=case when p_action='save' then 'enrolled' else 'reconciliation_required' end,
    receipt_ciphertext=p_receipt,updated_at=pg_catalog.clock_timestamp() where slot=r.slot returning * into r;
 end if;
 return jsonb_build_object('state',r.state,'fixture',case when r.state='ready' then r.fixture_ciphertext else null end,
 'receipt',case when r.state='enrolled' then r.receipt_ciphertext else null end);
end $$;
revoke all on function public.creditpilot_stage_fixture_run(text,uuid,text) from public,anon,authenticated;
grant execute on function public.creditpilot_stage_fixture_run(text,uuid,text) to service_role;
