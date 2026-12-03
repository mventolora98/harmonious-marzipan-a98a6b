begin;
create table if not exists public.creditpilot_billing_preview (
 user_id uuid primary key references auth.users(id) on delete cascade,
 plan_code text not null check(plan_code in ('education_preview')),
 status text not null check(status in ('preview','cancelled')),
 updated_at timestamptz not null default now()
);
alter table public.creditpilot_billing_preview enable row level security;
revoke all on public.creditpilot_billing_preview from public,anon,authenticated;
create or replace function public.creditpilot_billing_preview_get()
returns table(plan_code text,status text,updated_at timestamptz)
language sql security definer set search_path='' as $$
 select b.plan_code,b.status,b.updated_at from public.creditpilot_billing_preview b where b.user_id=auth.uid() and exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null);
$$;
create or replace function public.creditpilot_billing_preview_set(p_action text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null) then raise exception 'Verified login required' using errcode='42501'; end if;
 if p_action is null or p_action not in ('start','cancel') then raise exception 'Invalid action'; end if;
 if p_action='start' then
 insert into public.creditpilot_billing_preview(user_id,plan_code,status) values(auth.uid(),'education_preview','preview') on conflict(user_id) do update set status='preview',updated_at=now();
 else
 update public.creditpilot_billing_preview set status='cancelled',updated_at=now() where user_id=auth.uid();
 end if;
end;
$$;
revoke all on function public.creditpilot_billing_preview_get() from public,anon,authenticated;
revoke all on function public.creditpilot_billing_preview_set(text) from public,anon,authenticated;
grant execute on function public.creditpilot_billing_preview_get() to authenticated;
grant execute on function public.creditpilot_billing_preview_set(text) to authenticated;
commit;
notify pgrst,'reload schema';