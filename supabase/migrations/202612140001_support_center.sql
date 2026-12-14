-- DEVELOPMENT SUPABASE ONLY. Apply after confirming the existing owner RPC
-- creditpilot_is_owner() is present. This migration does not enable paid services.
begin;

create table public.creditpilot_support_tickets (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('Technical issue','Account and login','Billing question','Service concern','Other')),
  subject text not null check (char_length(subject) between 5 and 100),
  status text not null default 'open' check (status in ('open','in_progress','waiting_on_customer','resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index creditpilot_support_customer_updated on public.creditpilot_support_tickets(customer_id, updated_at desc);
create index creditpilot_support_queue_updated on public.creditpilot_support_tickets(updated_at desc);

create table public.creditpilot_support_messages (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.creditpilot_support_tickets(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  author_role text not null check (author_role in ('customer','support')),
  body text check (body is null or char_length(body) between 1 and 2000),
  new_status text check (new_status is null or new_status in ('open','in_progress','waiting_on_customer','resolved')),
  created_at timestamptz not null default now(),
  check (body is not null or new_status is not null)
);
create index creditpilot_support_message_thread on public.creditpilot_support_messages(ticket_id,id);

-- Deliberately no direct API table policies. Only the scoped, audited-by-thread
-- RPCs below can access the data. No customer-supplied role or identity is trusted.
alter table public.creditpilot_support_tickets enable row level security;
alter table public.creditpilot_support_messages enable row level security;
revoke all on public.creditpilot_support_tickets, public.creditpilot_support_messages from public, anon, authenticated;
revoke all on sequence public.creditpilot_support_messages_id_seq from public, anon, authenticated;

create function public.creditpilot_support_actor(p_owner boolean)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null or not exists(select 1 from auth.users u where u.id=v_user and u.email_confirmed_at is not null) then
    raise exception 'Verified login required' using errcode='42501';
  end if;
  if coalesce(p_owner,false) and public.creditpilot_is_owner() is distinct from true then
    raise exception 'Owner access required' using errcode='42501';
  end if;
  return v_user;
end;
$$;
revoke all on function public.creditpilot_support_actor(boolean) from public, anon, authenticated;

create function public.creditpilot_support_create(p_category text,p_subject text,p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public.creditpilot_support_actor(false);
  v_ticket uuid;
  v_subject text := btrim(p_subject);
  v_body text := btrim(p_body);
begin
  if p_category is null or p_category not in ('Technical issue','Account and login','Billing question','Service concern','Other')
    or v_subject is null or char_length(v_subject) not between 5 and 100
    or v_body is null or char_length(v_body) not between 10 and 2000 then
    raise exception 'Invalid ticket fields' using errcode='22023';
  end if;
  -- Serialize submissions by this account; prevent burst duplication/abuse.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 85731));
  if (select count(*) from public.creditpilot_support_tickets t
      where t.customer_id=v_user and t.created_at >= now()-interval '1 day') >= 10 then
    raise exception 'Daily ticket limit reached; reply to an existing request' using errcode='22023';
  end if;
  insert into public.creditpilot_support_tickets(customer_id,category,subject)
    values(v_user,p_category,v_subject) returning id into v_ticket;
  insert into public.creditpilot_support_messages(ticket_id,author_id,author_role,body,new_status)
    values(v_ticket,v_user,'customer',v_body,'open');
  return v_ticket;
end;
$$;

create function public.creditpilot_support_list(p_owner boolean default false)
returns table(id uuid,category text,subject text,status text,created_at timestamptz,updated_at timestamptz,customer_email text)
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := public.creditpilot_support_actor(p_owner);
begin
  return query select t.id,t.category,t.subject,t.status,t.created_at,t.updated_at,
    case when coalesce(p_owner,false) then u.email::text else null::text end
    from public.creditpilot_support_tickets t join auth.users u on u.id=t.customer_id
    where coalesce(p_owner,false) or t.customer_id=v_user
    order by t.updated_at desc,t.id limit 100;
end;
$$;

create function public.creditpilot_support_thread(p_ticket_id uuid,p_owner boolean default false)
returns table(author_role text,body text,new_status text,created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := public.creditpilot_support_actor(p_owner);
begin
  if not exists(select 1 from public.creditpilot_support_tickets t
    where t.id=p_ticket_id and (coalesce(p_owner,false) or t.customer_id=v_user)) then
    raise exception 'Ticket unavailable' using errcode='42501';
  end if;
  return query select m.author_role,m.body,m.new_status,m.created_at
    from public.creditpilot_support_messages m where m.ticket_id=p_ticket_id order by m.id;
end;
$$;

create function public.creditpilot_support_reply(p_ticket_id uuid,p_body text,p_owner boolean default false,p_status text default null,p_expected_status text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public.creditpilot_support_actor(p_owner);
  v_current text;
  v_next text;
  v_body text := nullif(btrim(p_body),'');
  v_is_owner boolean := coalesce(p_owner,false);
begin
  select t.status into v_current from public.creditpilot_support_tickets t
    where t.id=p_ticket_id and (v_is_owner or t.customer_id=v_user) for update;
  if not found then raise exception 'Ticket unavailable' using errcode='42501'; end if;
  if v_body is not null and char_length(v_body)>2000 then
    raise exception 'Reply exceeds 2000 characters' using errcode='22023';
  end if;
  if not v_is_owner then
    if p_status is not null or v_current='resolved' or v_body is null then
      raise exception 'This reply is not allowed' using errcode='42501';
    end if;
    v_next := case when v_current='waiting_on_customer' then 'in_progress' else v_current end;
  else
    if p_status is not null and p_status not in ('open','in_progress','waiting_on_customer','resolved') then
      raise exception 'Invalid status' using errcode='22023';
    end if;
    if p_status is not null and p_expected_status is distinct from v_current then
      raise exception 'Ticket status changed; refresh before updating' using errcode='40001';
    end if;
    v_next := coalesce(p_status,v_current);
    if v_body is null and v_next=v_current then
      raise exception 'Enter a reply or change the status' using errcode='22023';
    end if;
  end if;
  -- Bound thread size; owners may still close a full thread.
  if v_body is not null and (select count(*) from public.creditpilot_support_messages m
      where m.ticket_id=p_ticket_id and m.body is not null)>=100 then
    raise exception 'Conversation limit reached; open another request' using errcode='22023';
  end if;
  -- Bound status-only activity as well.
  if (select count(*) from public.creditpilot_support_messages m where m.ticket_id=p_ticket_id)>=150 and not (v_is_owner and v_body is null and v_next='resolved' and v_current<>'resolved') then
    raise exception 'Ticket activity limit reached; open another request' using errcode='22023';
  end if;
  insert into public.creditpilot_support_messages(ticket_id,author_id,author_role,body,new_status)
    values(p_ticket_id,v_user,case when v_is_owner then 'support' else 'customer' end,
      v_body,case when v_next<>v_current then v_next else null end);
  update public.creditpilot_support_tickets set status=v_next,updated_at=clock_timestamp() where id=p_ticket_id;
end;
$$;

revoke all on function public.creditpilot_support_create(text,text,text) from public, anon, authenticated;
revoke all on function public.creditpilot_support_list(boolean) from public, anon, authenticated;
revoke all on function public.creditpilot_support_thread(uuid,boolean) from public, anon, authenticated;
revoke all on function public.creditpilot_support_reply(uuid,text,boolean,text,text) from public, anon, authenticated;
grant execute on function public.creditpilot_support_create(text,text,text) to authenticated;
grant execute on function public.creditpilot_support_list(boolean) to authenticated;
grant execute on function public.creditpilot_support_thread(uuid,boolean) to authenticated;
grant execute on function public.creditpilot_support_reply(uuid,text,boolean,text,text) to authenticated;
commit;
