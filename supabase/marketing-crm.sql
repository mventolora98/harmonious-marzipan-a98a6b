begin;
alter table public.creditpilot_marketing_leads
 add column if not exists lead_status text not null default 'new' check (lead_status in ('new','contacted','interested','converted','closed')),
 add column if not exists internal_notes text not null default '' check (char_length(internal_notes)<=2000),
 add column if not exists follow_up_date date,
 add column if not exists updated_at timestamptz;
create or replace function public.creditpilot_owner_update_marketing_lead(p_id uuid,p_status text,p_notes text,p_follow_up date,p_unsubscribe boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
 if not coalesce(public.creditpilot_is_owner(),false) then raise exception 'Not authorized' using errcode='42501'; end if;
 if p_status is null or p_status not in ('new','contacted','interested','converted','closed') or p_notes is null or char_length(p_notes)>2000 or p_unsubscribe is null then raise exception 'Invalid input' using errcode='22023'; end if;
 update public.creditpilot_marketing_leads set lead_status=p_status,internal_notes=p_notes,follow_up_date=p_follow_up,updated_at=now(),unsubscribed_at=case when p_unsubscribe then coalesce(unsubscribed_at,now()) else unsubscribed_at end where id=p_id;
 if not found then raise exception 'Lead not found'; end if;
end;
$$;
revoke all on function public.creditpilot_owner_update_marketing_lead(uuid,text,text,date,boolean) from public,anon,authenticated;
grant execute on function public.creditpilot_owner_update_marketing_lead(uuid,text,text,date,boolean) to authenticated;
commit;
notify pgrst, 'reload schema';