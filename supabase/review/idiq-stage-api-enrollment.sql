-- Review candidate only. DO NOT apply to hosted Supabase or automatic migrations.
-- Separate API enrollment attempt ledger; requires a dedicated restricted role,
-- verified actor/fixture resolver, and existing-attempt reconciliation before use.
create schema creditpilot_idiq_api_stage_private;
revoke all on schema creditpilot_idiq_api_stage_private from public, anon, authenticated, service_role;
create table creditpilot_idiq_api_stage_private.attempts (
 partner_id text not null check (partner_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
 user_id uuid not null references auth.users(id) on delete restrict,
 fixture_id uuid not null,
 attempt_id uuid not null unique,
 state text not null check(state in ('sending','linked','reconciliation_required')),
 member_digest text,
 member_ciphertext text,
 created_at timestamptz not null default pg_catalog.clock_timestamp(),
 updated_at timestamptz not null default pg_catalog.clock_timestamp(),
 primary key(partner_id,user_id),
 unique(partner_id,fixture_id),
 unique(partner_id,member_digest),
 check((state='linked' and member_digest is not null and member_digest ~ '^[0-9a-f]{64}$' and member_ciphertext is not null and member_ciphertext ~ '^[A-Za-z0-9_-]{39,144}$') or (state<>'linked' and member_digest is null and member_ciphertext is null))
);
alter table creditpilot_idiq_api_stage_private.attempts enable row level security;
revoke all on creditpilot_idiq_api_stage_private.attempts from public,anon,authenticated,service_role;

create function creditpilot_idiq_api_stage_private.claim_attempt(p_partner text,p_user uuid,p_fixture uuid,p_attempt uuid) returns text language plpgsql security invoker set search_path='' as $$
declare existing text;
begin
 if p_partner is null or p_partner !~ '^[A-Za-z0-9_.:-]{1,128}$' or p_user is null or p_fixture is null or p_attempt is null then return 'invalid_request'; end if;
 -- Serialize stage-only writes to avoid racing fixture or account uniqueness.
 perform pg_catalog.pg_advisory_xact_lock(482191,60151);
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null and not is_anonymous) then return 'not_authorized'; end if;
 select state into existing from creditpilot_idiq_api_stage_private.attempts where partner_id=p_partner and user_id=p_user;
 if found then return existing; end if;
 if exists(select 1 from creditpilot_idiq_api_stage_private.attempts where partner_id=p_partner and fixture_id=p_fixture) then return 'fixture_reserved'; end if;
 insert into creditpilot_idiq_api_stage_private.attempts(partner_id,user_id,fixture_id,attempt_id,state) values(p_partner,p_user,p_fixture,p_attempt,'sending');
 return 'claimed';
end $$;

create function creditpilot_idiq_api_stage_private.finish_attempt(p_partner text,p_user uuid,p_attempt uuid,p_member_digest text,p_ciphertext text) returns text language plpgsql security invoker set search_path='' as $$
declare current_state text;
begin
 if p_partner is null or p_user is null or p_attempt is null or p_member_digest is null or p_member_digest !~ '^[0-9a-f]{64}$' or p_ciphertext is null or p_ciphertext !~ '^[A-Za-z0-9_-]{39,144}$' then return 'invalid_request'; end if;
 perform pg_catalog.pg_advisory_xact_lock(482191,60151);
 select state into current_state from creditpilot_idiq_api_stage_private.attempts where partner_id=p_partner and user_id=p_user and attempt_id=p_attempt for update;
 if not found then return 'not_found'; end if;
 if current_state<>'sending' then return current_state; end if;
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null and not is_anonymous) or exists(select 1 from creditpilot_idiq_api_stage_private.attempts where partner_id=p_partner and member_digest=p_member_digest) then
   update creditpilot_idiq_api_stage_private.attempts set state='reconciliation_required',updated_at=pg_catalog.clock_timestamp() where partner_id=p_partner and user_id=p_user and attempt_id=p_attempt;
   return 'reconciliation_required';
 end if;
 update creditpilot_idiq_api_stage_private.attempts set state='linked',member_digest=p_member_digest,member_ciphertext=p_ciphertext,updated_at=pg_catalog.clock_timestamp() where partner_id=p_partner and user_id=p_user and attempt_id=p_attempt;
 return 'linked';
end $$;

create function creditpilot_idiq_api_stage_private.mark_uncertain(p_partner text,p_user uuid,p_attempt uuid) returns text language plpgsql security invoker set search_path='' as $$
declare current_state text;
begin
 perform pg_catalog.pg_advisory_xact_lock(482191,60151);
 select state into current_state from creditpilot_idiq_api_stage_private.attempts where partner_id=p_partner and user_id=p_user and attempt_id=p_attempt for update;
 if not found then return 'not_found'; end if;
 if current_state='sending' then
   update creditpilot_idiq_api_stage_private.attempts set state='reconciliation_required',updated_at=pg_catalog.clock_timestamp() where partner_id=p_partner and user_id=p_user and attempt_id=p_attempt;
   return 'reconciliation_required';
 end if;
 return current_state;
end $$;

create function creditpilot_idiq_api_stage_private.attempt_status(p_partner text,p_user uuid) returns text language plpgsql security invoker set search_path='' as $$
declare current_state text;
begin
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null and not is_anonymous) then return 'not_authorized'; end if;
 select state into current_state from creditpilot_idiq_api_stage_private.attempts where partner_id=p_partner and user_id=p_user;
 return coalesce(current_state,'not_started');
end $$;
revoke all on all functions in schema creditpilot_idiq_api_stage_private from public,anon,authenticated,service_role;
-- No reset/retry or member-read function. A confirmed response binds the initiating
-- account only; it does not establish ShareView consent or report access rights.
