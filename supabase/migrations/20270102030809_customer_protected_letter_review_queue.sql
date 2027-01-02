-- Fixed fictional letter review queue. No consumer reports, letter images,
-- arbitrary text, mailing authorization, provider calls, or billing.
create table creditpilot_preview_private.letter_review_requests (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references auth.users(id) on delete cascade,
 source text not null check(source in ('examples','analysis')),
 selection_ids text[] not null check(cardinality(selection_ids) between 1 and 5),
 template_version text not null default 'protected-v1' check(template_version='protected-v1'),
 status text not null default 'pending' check(status in ('pending','reviewed','needs_changes')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid,
 unique(customer_id,source,selection_ids,template_version),
 check((status='pending')=(reviewed_at is null)),
 check((reviewed_at is null)=(reviewed_by is null))
);
alter table creditpilot_preview_private.letter_review_requests enable row level security;
revoke all on table creditpilot_preview_private.letter_review_requests from public,anon,authenticated,service_role;

create function creditpilot_preview_private.letter_review_action(p_action text,p_source text default null,p_ids text[] default null,p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=creditpilot_preview_private.verified_actor(); is_owner boolean:=public.creditpilot_is_owner(); canonical text[]; row_data creditpilot_preview_private.letter_review_requests%rowtype; result jsonb;
begin
 if not exists(select 1 from creditpilot_preview_private.acknowledgements a where a.user_id=actor and a.version='dev-2026-12-19-v1') then raise exception 'Current preview acknowledgement required' using errcode='42501'; end if;
 if p_action='submit' then
  if is_owner is distinct from false or not exists(select 1 from public.creditpilot_service_access_get() where allowed=true) then raise exception 'Active customer preview required' using errcode='42501';end if;
  if p_request_id is not null or p_source is null or p_source not in ('examples','analysis') or p_ids is null or cardinality(p_ids) not between 1 and 5 or array_position(p_ids,null) is not null then raise exception 'Invalid sample selection' using errcode='22023';end if;
  if (p_source='examples' and not (p_ids <@ array['ex1','ex2','tu1','eq1','eq2']::text[])) or (p_source='analysis' and not (p_ids <@ array['analysis-balance-1042','analysis-payment-2077','analysis-status-4055']::text[])) then raise exception 'Only fixed sample IDs allowed' using errcode='22023';end if;
  select array_agg(distinct x order by x) into canonical from unnest(p_ids) x;
  if cardinality(canonical)<>cardinality(p_ids) then raise exception 'Duplicate sample IDs' using errcode='22023';end if;
  insert into creditpilot_preview_private.letter_review_requests(customer_id,source,selection_ids) values(actor,p_source,canonical)
   on conflict(customer_id,source,selection_ids,template_version) do nothing;
  select * into row_data from creditpilot_preview_private.letter_review_requests r where r.customer_id=actor and r.source=p_source and r.selection_ids=canonical and r.template_version='protected-v1';
  return jsonb_build_object('id',row_data.id,'status',row_data.status,'created_at',row_data.created_at);
 elsif p_action='mine' then
  if p_source is not null or p_ids is not null or p_request_id is not null then raise exception 'Invalid request' using errcode='22023';end if;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]'::jsonb) into result from
  (select id,source,selection_ids,template_version,status,created_at,reviewed_at from creditpilot_preview_private.letter_review_requests where customer_id=actor order by created_at desc limit 100) q;
  return result;
 end if;
 if is_owner is distinct from true then raise exception 'Owner access required' using errcode='42501';end if;
 if p_source is not null or p_ids is not null then raise exception 'Invalid request' using errcode='22023';end if;
 if p_action='owner_list' then
  if p_request_id is not null then raise exception 'Invalid request' using errcode='22023';end if;
  select coalesce(jsonb_agg(to_jsonb(q) order by (q.status<>'pending'),q.created_at desc),'[]'::jsonb) into result from
   (select r.id,a.email as customer_email,r.source,r.selection_ids,r.template_version,r.status,r.created_at,r.reviewed_at from creditpilot_preview_private.letter_review_requests r join auth.users a on a.id=r.customer_id where a.email_confirmed_at is not null order by (r.status<>'pending'),r.created_at desc limit 250) q;
  return result;
 elsif p_action in ('owner_get','reviewed','needs_changes') and p_request_id is not null then
  select * into row_data from creditpilot_preview_private.letter_review_requests r where r.id=p_request_id for update;
  if not found then raise exception 'Review unavailable' using errcode='42501';end if;
  if p_action<>'owner_get' then
   if row_data.status<>'pending' then raise exception 'Review already completed' using errcode='22023';end if;
   update creditpilot_preview_private.letter_review_requests set status=p_action,reviewed_at=now(),reviewed_by=actor where id=p_request_id returning * into row_data;
  end if;
  return jsonb_build_object('id',row_data.id,'source',row_data.source,'selection_ids',row_data.selection_ids,'template_version',row_data.template_version,'status',row_data.status);
 else raise exception 'Invalid review action' using errcode='22023';end if;
end $$;
revoke all on function creditpilot_preview_private.letter_review_action(text,text,text[],uuid) from public,anon,authenticated,service_role;
grant execute on function creditpilot_preview_private.letter_review_action(text,text,text[],uuid) to authenticated;
create function public.creditpilot_preview_letter_review(p_action text,p_source text default null,p_ids text[] default null,p_request_id uuid default null)
returns jsonb language sql security invoker set search_path='' as $$ select creditpilot_preview_private.letter_review_action(p_action,p_source,p_ids,p_request_id); $$;
revoke all on function public.creditpilot_preview_letter_review(text,text,text[],uuid) from public,anon,authenticated,service_role;
grant execute on function public.creditpilot_preview_letter_review(text,text,text[],uuid) to authenticated;
