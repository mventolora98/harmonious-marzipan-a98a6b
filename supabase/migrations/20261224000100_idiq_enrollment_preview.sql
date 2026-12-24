-- CreditPilot AI: fictional IdentityIQ enrollment workflow only. No provider calls.
create table creditpilot_preview_private.idiq_enrollment_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'submitted' check (status in ('submitted','reviewed')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  constraint idiq_preview_status_check check ((status='submitted' and reviewed_at is null and reviewed_by is null) or (status='reviewed' and reviewed_at is not null))
);
alter table creditpilot_preview_private.idiq_enrollment_requests enable row level security;
revoke all on creditpilot_preview_private.idiq_enrollment_requests from public, anon, authenticated;

create function creditpilot_preview_private.idiq_preview_actor() returns uuid
language plpgsql stable security definer set search_path='' as $$
declare u uuid := creditpilot_preview_private.verified_actor();
begin
  if not exists(select 1 from creditpilot_preview_private.onboarding_status() s where s.acknowledged_at is not null) then
    raise exception 'Current preview acknowledgement required' using errcode='42501';
  end if;
  return u;
end; $$;
revoke all on function creditpilot_preview_private.idiq_preview_actor() from public, anon, authenticated;

create function creditpilot_preview_private.idiq_customer_request(p_submit boolean)
returns table(status text,submitted_at timestamptz,reviewed_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare u uuid := creditpilot_preview_private.idiq_preview_actor();
begin
  if p_submit is true then
    insert into creditpilot_preview_private.idiq_enrollment_requests(user_id) values(u)
      on conflict(user_id) do nothing;
  end if;
  return query select r.status,r.submitted_at,r.reviewed_at from creditpilot_preview_private.idiq_enrollment_requests r where r.user_id=u;
end; $$;
revoke all on function creditpilot_preview_private.idiq_customer_request(boolean) from public, anon;
grant execute on function creditpilot_preview_private.idiq_customer_request(boolean) to authenticated;

create function creditpilot_preview_private.idiq_owner_requests(p_review_user uuid)
returns table(user_id uuid,customer_email text,status text,submitted_at timestamptz,reviewed_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare u uuid := creditpilot_preview_private.idiq_preview_actor();
begin
  if public.creditpilot_is_owner() is distinct from true then
    raise exception 'Owner access required' using errcode='42501';
  end if;
  if p_review_user is not null then
    update creditpilot_preview_private.idiq_enrollment_requests r
      set status='reviewed', reviewed_at=now(), reviewed_by=u
      where r.user_id=p_review_user and r.status='submitted';
  end if;
  return query select r.user_id,a.email::text,r.status,r.submitted_at,r.reviewed_at
    from creditpilot_preview_private.idiq_enrollment_requests r
    join auth.users a on a.id=r.user_id
    order by (r.status='submitted') desc,r.submitted_at desc,r.user_id limit 250;
end; $$;
revoke all on function creditpilot_preview_private.idiq_owner_requests(uuid) from public, anon;
grant execute on function creditpilot_preview_private.idiq_owner_requests(uuid) to authenticated;

create function public.creditpilot_preview_idiq_customer_request(p_submit boolean default false)
returns table(status text,submitted_at timestamptz,reviewed_at timestamptz)
language sql security invoker set search_path='' as $$
  select * from creditpilot_preview_private.idiq_customer_request(p_submit);
$$;
revoke all on function public.creditpilot_preview_idiq_customer_request(boolean) from public,anon;
grant execute on function public.creditpilot_preview_idiq_customer_request(boolean) to authenticated;

create function public.creditpilot_preview_idiq_owner_requests(p_review_user uuid default null)
returns table(user_id uuid,customer_email text,status text,submitted_at timestamptz,reviewed_at timestamptz)
language sql security invoker set search_path='' as $$
  select * from creditpilot_preview_private.idiq_owner_requests(p_review_user);
$$;
revoke all on function public.creditpilot_preview_idiq_owner_requests(uuid) from public,anon;
grant execute on function public.creditpilot_preview_idiq_owner_requests(uuid) to authenticated;
notify pgrst,'reload schema';