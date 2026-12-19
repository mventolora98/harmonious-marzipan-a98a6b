-- Free development-preview acknowledgement receipts; no signatures or paid-contract acceptance.
-- The published document body SHA-256 values correspond to preview-agreements-2026-12-19.html.
begin;
create schema creditpilot_preview_private;
revoke all on schema creditpilot_preview_private from public, anon, authenticated;
grant usage on schema creditpilot_preview_private to authenticated;

create table creditpilot_preview_private.acknowledgements (
  user_id uuid not null references auth.users(id) on delete cascade,
  version text not null,
  document_hashes jsonb not null,
  acknowledged_at timestamptz not null default now(),
  constraint creditpilot_preview_ack_pkey primary key(user_id,version)
);
create index creditpilot_preview_ack_recent on creditpilot_preview_private.acknowledgements(acknowledged_at desc);
alter table creditpilot_preview_private.acknowledgements enable row level security;
revoke all on creditpilot_preview_private.acknowledgements from public, anon, authenticated;

create function creditpilot_preview_private.verified_actor()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid();
begin
 if u is null or not exists(select 1 from auth.users a where a.id=u and a.email_confirmed_at is not null) then
   raise exception 'Verified login required' using errcode='42501';
 end if;
 return u;
end;
$$;

create function creditpilot_preview_private.onboarding_status()
returns table(version text, acknowledged_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := creditpilot_preview_private.verified_actor();
begin
 return query select 'dev-2026-12-19-v1'::text,
   (select a.acknowledged_at from creditpilot_preview_private.acknowledgements a
    where a.user_id=u and a.version='dev-2026-12-19-v1');
end;
$$;

create function creditpilot_preview_private.onboarding_acknowledge(p_version text,p_agreement boolean,p_terms boolean,p_privacy boolean,p_cancellation boolean)
returns table(version text, acknowledged_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare u uuid := creditpilot_preview_private.verified_actor();
begin
 if p_version is distinct from 'dev-2026-12-19-v1' or p_agreement is distinct from true
  or p_terms is distinct from true or p_privacy is distinct from true or p_cancellation is distinct from true then
    raise exception 'Review and acknowledge all current documents' using errcode='22023';
 end if;
 insert into creditpilot_preview_private.acknowledgements(user_id,version,document_hashes)
  values(u,'dev-2026-12-19-v1','{"agreement":"ae8ced668e900bfdf0f0a57ba9657a046bdb44d7551d451c08d7d1278070f2b8","terms":"322c6d4531039f545e96b5a3efb89c4602667e4e1b1621e70305a47f843a0a9f","privacy":"98440f6b9e6acb694e96f93e6842b3ac474931287f167d75a114e1492571a9d6","cancellation":"6dbd949fd0ef1d8307ac2188283025eb4581da131b49ea9187e3a2f30610f134"}'::jsonb)
  on conflict on constraint creditpilot_preview_ack_pkey do nothing;
 return query select a.version,a.acknowledged_at from creditpilot_preview_private.acknowledgements a
 where a.user_id=u and a.version='dev-2026-12-19-v1';
end;
$$;

create function creditpilot_preview_private.onboarding_owner_list()
returns table(customer_email text,version text,acknowledged_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := creditpilot_preview_private.verified_actor();
begin
 if public.creditpilot_is_owner() is distinct from true then
   raise exception 'Owner access required' using errcode='42501';
 end if;
 return query select auser.email::text,a.version,a.acknowledged_at
 from creditpilot_preview_private.acknowledgements a join auth.users auser on auser.id=a.user_id
 order by a.acknowledged_at desc,a.user_id limit 250;
end;
$$;

-- Public Data API entrypoints are security-invoker wrappers. Private functions
-- have explicit verified-session and owner checks. No direct tables are exposed.
create function public.creditpilot_preview_onboarding_status()
returns table(version text,acknowledged_at timestamptz)
language sql stable security invoker set search_path = '' as $$
 select * from creditpilot_preview_private.onboarding_status();
$$;
create function public.creditpilot_preview_onboarding_acknowledge(p_version text,p_agreement boolean,p_terms boolean,p_privacy boolean,p_cancellation boolean)
returns table(version text,acknowledged_at timestamptz)
language sql security invoker set search_path = '' as $$
 select * from creditpilot_preview_private.onboarding_acknowledge(p_version,p_agreement,p_terms,p_privacy,p_cancellation);
$$;
create function public.creditpilot_preview_onboarding_owner_list()
returns table(customer_email text,version text,acknowledged_at timestamptz)
language sql stable security invoker set search_path = '' as $$
 select * from creditpilot_preview_private.onboarding_owner_list();
$$;

revoke all on function creditpilot_preview_private.verified_actor() from public, anon, authenticated;
revoke all on function creditpilot_preview_private.onboarding_status() from public, anon, authenticated;
revoke all on function creditpilot_preview_private.onboarding_acknowledge(text,boolean,boolean,boolean,boolean) from public, anon, authenticated;
revoke all on function creditpilot_preview_private.onboarding_owner_list() from public, anon, authenticated;
revoke all on function public.creditpilot_preview_onboarding_status() from public, anon, authenticated;
revoke all on function public.creditpilot_preview_onboarding_acknowledge(text,boolean,boolean,boolean,boolean) from public, anon, authenticated;
revoke all on function public.creditpilot_preview_onboarding_owner_list() from public, anon, authenticated;
grant execute on function creditpilot_preview_private.onboarding_status() to authenticated;
grant execute on function creditpilot_preview_private.onboarding_acknowledge(text,boolean,boolean,boolean,boolean) to authenticated;
grant execute on function creditpilot_preview_private.onboarding_owner_list() to authenticated;
grant execute on function public.creditpilot_preview_onboarding_status() to authenticated;
grant execute on function public.creditpilot_preview_onboarding_acknowledge(text,boolean,boolean,boolean,boolean) to authenticated;
grant execute on function public.creditpilot_preview_onboarding_owner_list() to authenticated;
commit;
