begin;
create table if not exists public.creditpilot_marketing_leads (
 id uuid primary key default gen_random_uuid(),
 first_name text not null check (char_length(first_name) between 1 and 80),
 last_name text not null check (char_length(last_name) between 1 and 80),
 email text not null check (char_length(email) between 3 and 254),
 phone text check (char_length(phone) <= 40),
 marketing_consent boolean not null default false,
 consent_version text not null default 'flight-plan-v1',
 created_at timestamptz not null default now(),
 unsubscribed_at timestamptz,
 source text not null default 'credit-flight-plan'
);
alter table public.creditpilot_marketing_leads enable row level security;
revoke all on public.creditpilot_marketing_leads from public, anon, authenticated;
grant select, insert on public.creditpilot_marketing_leads to service_role;
create or replace function public.creditpilot_owner_marketing_leads()
returns setof public.creditpilot_marketing_leads
language plpgsql security definer set search_path = ''
as $$
begin
 if not coalesce(public.creditpilot_is_owner(), false) then
  raise exception 'Not authorized' using errcode = '42501';
 end if;
 return query select * from public.creditpilot_marketing_leads order by created_at desc limit 500;
end;
$$;
revoke all on function public.creditpilot_owner_marketing_leads() from public, anon, authenticated;
grant execute on function public.creditpilot_owner_marketing_leads() to authenticated;
commit;
notify pgrst, 'reload schema';