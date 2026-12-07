begin;
create table if not exists public.creditpilot_service_access_preview (
 user_id uuid primary key references auth.users(id) on delete cascade,
 suspended boolean not null default false,
 internal_note text not null default '' check(char_length(internal_note)<=500),
 updated_at timestamptz not null default now(),
 updated_by uuid
);
create table if not exists public.creditpilot_service_access_audit (
 id bigint generated always as identity primary key,
 user_id uuid not null, actor_id uuid not null,
 old_suspended boolean not null, new_suspended boolean not null,
 changed_at timestamptz not null default now()
);
alter table public.creditpilot_service_access_preview enable row level security;
alter table public.creditpilot_service_access_audit enable row level security;
revoke all on public.creditpilot_service_access_preview,public.creditpilot_service_access_audit from public,anon,authenticated;
create or replace function public.creditpilot_service_access_get()
returns table(preview_active boolean,owner_hold boolean,allowed boolean)
language sql security definer set search_path='' as $$
 select coalesce(b.status='preview',false),coalesce(s.suspended,false),
 coalesce(b.status='preview',false) and not coalesce(s.suspended,false)
 from auth.users u left join public.creditpilot_billing_preview b on b.user_id=u.id
 left join public.creditpilot_service_access_preview s on s.user_id=u.id
 where u.id=auth.uid() and u.email_confirmed_at is not null;
$$;
create or replace function public.creditpilot_owner_service_access_list()
returns table(user_id uuid,email text,preview_status text,suspended boolean,internal_note text,updated_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.creditpilot_is_owner(),false) or not exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null) then raise exception 'Owner access required' using errcode='42501'; end if;
 return query select u.id,u.email::text,coalesce(b.status,'not_started'),coalesce(s.suspended,false),coalesce(s.internal_note,''),s.updated_at
 from auth.users u left join public.creditpilot_billing_preview b on b.user_id=u.id
 left join public.creditpilot_service_access_preview s on s.user_id=u.id order by u.created_at desc limit 500;
end;
$$;
create or replace function public.creditpilot_owner_service_access_set(p_user_id uuid,p_suspended boolean,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare previous boolean;
begin
 if auth.uid() is null or not coalesce(public.creditpilot_is_owner(),false) or not exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null) then raise exception 'Owner access required' using errcode='42501'; end if;
 if p_user_id is null or p_suspended is null or char_length(coalesce(p_note,''))>500 then raise exception 'Invalid input'; end if;
 insert into public.creditpilot_service_access_preview(user_id) values(p_user_id) on conflict(user_id) do nothing;
 select s.suspended into previous from public.creditpilot_service_access_preview s where s.user_id=p_user_id for update;
 update public.creditpilot_service_access_preview set suspended=p_suspended,internal_note=coalesce(p_note,''),updated_at=now(),updated_by=auth.uid() where user_id=p_user_id;
 insert into public.creditpilot_service_access_audit(user_id,actor_id,old_suspended,new_suspended) values(p_user_id,auth.uid(),previous,p_suspended);
end;
$$;
create or replace function public.creditpilot_owner_service_access_history(p_user_id uuid)
returns table(actor_id uuid,old_suspended boolean,new_suspended boolean,changed_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.creditpilot_is_owner(),false) or not exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null) then raise exception 'Owner access required' using errcode='42501'; end if;
 return query select a.actor_id,a.old_suspended,a.new_suspended,a.changed_at from public.creditpilot_service_access_audit a where a.user_id=p_user_id order by a.id desc limit 100;
end;
$$;
revoke all on function public.creditpilot_service_access_get(),public.creditpilot_owner_service_access_list(),public.creditpilot_owner_service_access_set(uuid,boolean,text),public.creditpilot_owner_service_access_history(uuid) from public,anon,authenticated;
grant execute on function public.creditpilot_service_access_get(),public.creditpilot_owner_service_access_list(),public.creditpilot_owner_service_access_set(uuid,boolean,text),public.creditpilot_owner_service_access_history(uuid) to authenticated;
commit;
notify pgrst,'reload schema';