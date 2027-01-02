-- Development-only transactional notification outbox. No historical backfill.
create table creditpilot_preview_private.email_preview_settings (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  customer_id uuid references auth.users(id) on delete set null
);
insert into creditpilot_preview_private.email_preview_settings(singleton) values(true);
create table creditpilot_preview_private.email_preview_outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null check(kind in ('letter_submitted','letter_reviewed','changes_requested','draft_ready','customer_authorized','letter_approved','mail_test_recorded')),
  source_id uuid not null,
  customer_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  state text not null default 'pending' check(state in ('pending','sending','sent','failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease uuid,
  provider_id text,
  unique(kind,source_id,recipient_id)
);
alter table creditpilot_preview_private.email_preview_settings enable row level security;
alter table creditpilot_preview_private.email_preview_outbox enable row level security;
revoke all on creditpilot_preview_private.email_preview_settings,creditpilot_preview_private.email_preview_outbox from public,anon,authenticated;
create index email_preview_outbox_pending on creditpilot_preview_private.email_preview_outbox(next_attempt_at) where state in ('pending','sending');

create function creditpilot_preview_private.enqueue_preview_email(p_kind text,p_source uuid,p_customer uuid,p_owners boolean)
returns void language sql security definer set search_path='' as $$
  insert into creditpilot_preview_private.email_preview_outbox(kind,source_id,customer_id,recipient_id)
  select p_kind,p_source,p_customer,u.id
  from auth.users u
  where exists(select 1 from creditpilot_preview_private.email_preview_settings s where s.enabled and s.customer_id=p_customer)
  and exists(select 1 from auth.users c where c.id=p_customer and c.email_confirmed_at is not null and not exists(select 1 from private.owner_members o where o.user_id=c.id))
  and u.email_confirmed_at is not null and u.email is not null
  and ((p_owners and exists(select 1 from private.owner_members o where o.user_id=u.id)) or (not p_owners and u.id=p_customer))
  on conflict(kind,source_id,recipient_id) do nothing;
$$;
revoke all on function creditpilot_preview_private.enqueue_preview_email(text,uuid,uuid,boolean) from public,anon,authenticated;
create function creditpilot_preview_private.preview_email_event()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if TG_TABLE_NAME='letter_review_requests' then
    if TG_OP='INSERT' then
      perform creditpilot_preview_private.enqueue_preview_email('letter_submitted',new.id,new.customer_id,true);
    elsif old.status='pending' and new.status in ('reviewed','needs_changes') then
      perform creditpilot_preview_private.enqueue_preview_email(case when new.status='reviewed' then 'letter_reviewed' else 'changes_requested' end,new.id,new.customer_id,false);
    end if;
  elsif TG_TABLE_NAME='mailing_previews' then
    if TG_OP='INSERT' then
      if new.status='draft' then perform creditpilot_preview_private.enqueue_preview_email('draft_ready',new.id,new.customer_id,false); end if;
    else
      if old.customer_preview_authorized_at is null and new.customer_preview_authorized_at is not null then
        perform creditpilot_preview_private.enqueue_preview_email('customer_authorized',new.id,new.customer_id,true);
      end if;
      if old.status='draft' and new.status='approved' then
        perform creditpilot_preview_private.enqueue_preview_email('letter_approved',new.id,new.customer_id,false);
      end if;
      if old.lob_letter_id is null and new.lob_letter_id is not null then
        perform creditpilot_preview_private.enqueue_preview_email('mail_test_recorded',new.id,new.customer_id,false);
      end if;
    end if;
  end if;
  return new;
end; $$;
revoke all on function creditpilot_preview_private.preview_email_event() from public,anon,authenticated;
create trigger preview_email_letter_review after insert or update on creditpilot_preview_private.letter_review_requests for each row execute function creditpilot_preview_private.preview_email_event();
create trigger preview_email_mailing after insert or update on creditpilot_preview_private.mailing_previews for each row execute function creditpilot_preview_private.preview_email_event();

-- Only the server can claim or complete sends. Actor is validated by the server against Auth.
create function public.creditpilot_preview_email_claim(p_actor uuid)
returns table(id uuid,kind text,email text,lease uuid) language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from auth.users u where u.id=p_actor and u.email_confirmed_at is not null) then return; end if;
  update creditpilot_preview_private.email_preview_outbox q set state='failed',lease=null
  where q.state in ('pending','sending') and q.created_at<now()-interval '23 hours';
  return query
  with eligible as (
     select q.id from creditpilot_preview_private.email_preview_outbox q
     join creditpilot_preview_private.email_preview_settings s on s.enabled and s.customer_id=q.customer_id
     join auth.users u on u.id=q.recipient_id and u.email_confirmed_at is not null and u.email is not null
     join auth.users c on c.id=q.customer_id and c.email_confirmed_at is not null
     where q.state in ('pending','sending') and q.next_attempt_at<=now() and q.created_at>=now()-interval '23 hours'
     and q.attempts<8 and not exists(select 1 from private.owner_members o where o.user_id=c.id)
     and (p_actor=q.customer_id or exists(select 1 from private.owner_members o where o.user_id=p_actor))
     and ((q.kind in ('letter_submitted','customer_authorized') and exists(select 1 from private.owner_members o where o.user_id=q.recipient_id))
       or (q.kind not in ('letter_submitted','customer_authorized') and q.recipient_id=q.customer_id))
     order by q.created_at limit 5 for update of q skip locked
  ), claimed as (
     update creditpilot_preview_private.email_preview_outbox q set state='sending', attempts=q.attempts+1,next_attempt_at=now()+interval '2 minutes',lease=gen_random_uuid()
     from eligible e where q.id=e.id returning q.id,q.kind,q.recipient_id,q.lease
  )
  select c.id,c.kind,u.email::text,c.lease from claimed c join auth.users u on u.id=c.recipient_id;
end; $$;
revoke all on function public.creditpilot_preview_email_claim(uuid) from public,anon,authenticated;
grant execute on function public.creditpilot_preview_email_claim(uuid) to service_role;
create function public.creditpilot_preview_email_finish(p_id uuid,p_lease uuid,p_provider_id text,p_retry boolean)
returns void language sql security definer set search_path='' as $$
  update creditpilot_preview_private.email_preview_outbox q
  set state=case when p_provider_id is not null then 'sent' when p_retry and q.attempts<8 then 'pending' else 'failed' end,
      next_attempt_at=now()+interval '2 minutes',lease=null,provider_id=left(p_provider_id,128)
  where q.id=p_id and q.lease=p_lease and q.state='sending';
$$;
revoke all on function public.creditpilot_preview_email_finish(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.creditpilot_preview_email_finish(uuid,uuid,text,boolean) to service_role;
