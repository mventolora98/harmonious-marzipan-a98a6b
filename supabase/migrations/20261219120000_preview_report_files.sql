-- Private, fictional report assignments. No real files, arbitrary filenames or report bytes are accepted.
begin;
create table creditpilot_preview_private.report_files (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references auth.users(id) on delete cascade,
 sample_key text not null check(sample_key='creditpilot-demo-2026-11-01-v1'),
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 status text not null default 'imported' check(status in ('imported','analyzed','published')),
 guidance jsonb,
 analyzed_at timestamptz,
 analyzed_by uuid references auth.users(id) on delete set null,
 published_at timestamptz,
 published_by uuid references auth.users(id) on delete set null,
 unique(customer_id,sample_key),
 check ((status='imported' and guidance is null and analyzed_at is null and published_at is null)
     or (status='analyzed' and guidance is not null and analyzed_at is not null and published_at is null)
     or (status='published' and guidance is not null and analyzed_at is not null and published_at is not null))
);
alter table creditpilot_preview_private.report_files enable row level security;
revoke all on creditpilot_preview_private.report_files from public,anon,authenticated;
-- Only known fictional account IDs and bounded model guidance are permitted.
create function creditpilot_preview_private.valid_report_guidance(g jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare item jsonb; val jsonb; k text; seen text[] := '{}'; aid text;
begin
 if g is null or jsonb_typeof(g) is distinct from 'array' or octet_length(g::text)>18000 then return false; end if;
 if jsonb_array_length(g)<>3 then return false; end if;
 for item in select value from jsonb_array_elements(g) loop
  if jsonb_typeof(item) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(item))<>4 then return false; end if;
  aid:=item->>'id';
  if aid is null or not (aid=any(array['DEMO-1042','DEMO-2077','DEMO-4055'])) or aid=any(seen) then return false; end if;
  seen:=array_append(seen,aid);
  if jsonb_typeof(item->'next_step') is distinct from 'string' or length(btrim(item->>'next_step')) not between 1 and 1400 then return false; end if;
  foreach k in array array['possible_explanations','evidence_to_review'] loop
   if jsonb_typeof(item->k) is distinct from 'array' then return false; end if;
   if jsonb_array_length(item->k) not between 1 and 6 then return false; end if;
   for val in select value from jsonb_array_elements(item->k) loop
    if jsonb_typeof(val) is distinct from 'string' or length(btrim(val#>>'{}')) not between 1 and 1400 then return false; end if;
   end loop;
  end loop;
 end loop;
 return true;
end; $$;

-- All writes require the existing verified owner role and current onboarding acknowledgement.
-- All customer reads are scoped to the authenticated user; unpublished guidance stays owner-only.
create function creditpilot_preview_private.report_files_action(
 p_action text,p_customer_id uuid default null,p_file_id uuid default null,
 p_sample_key text default null,p_guidance jsonb default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=creditpilot_preview_private.verified_actor(); f creditpilot_preview_private.report_files%rowtype; out_data jsonb;
begin
 if not exists(select 1 from creditpilot_preview_private.acknowledgements a where a.user_id=u and a.version='dev-2026-12-19-v1') then
   raise exception 'Current preview acknowledgement required' using errcode='42501';
 end if;
 if p_action='mine' then
  if p_customer_id is not null or p_file_id is not null or p_sample_key is not null or p_guidance is not null then raise exception 'Invalid request' using errcode='22023';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'sample_key',r.sample_key,'created_at',r.created_at,'status',r.status,
   'published_at',r.published_at,'guidance',case when r.status='published' then r.guidance else null end) order by r.created_at desc),'[]'::jsonb)
  into out_data from creditpilot_preview_private.report_files r where r.customer_id=u;
  return out_data;
 end if;
 if public.creditpilot_is_owner() is distinct from true then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 if p_action='owner_list' then
  if p_customer_id is null or p_file_id is not null or p_sample_key is not null or p_guidance is not null then raise exception 'Invalid request' using errcode='22023';end if;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc),'[]'::jsonb) into out_data
  from creditpilot_preview_private.report_files r where r.customer_id=p_customer_id;
  return out_data;
 end if;
 if p_action='import' then
  if p_customer_id is null or p_file_id is not null or p_guidance is not null or p_sample_key is distinct from 'creditpilot-demo-2026-11-01-v1' then raise exception 'Only the supplied fictional sample is permitted' using errcode='22023';end if;
  if not exists(select 1 from auth.users a join creditpilot_preview_private.acknowledgements d on d.user_id=a.id
    where a.id=p_customer_id and a.email_confirmed_at is not null and d.version='dev-2026-12-19-v1') then
   raise exception 'Customer must verify email and finish onboarding' using errcode='42501';
  end if;
  insert into creditpilot_preview_private.report_files(customer_id,sample_key,created_by)
   values(p_customer_id,p_sample_key,u) on conflict(customer_id,sample_key) do nothing;
  select * into f from creditpilot_preview_private.report_files where customer_id=p_customer_id and sample_key=p_sample_key;
  return to_jsonb(f);
 end if;
 if p_file_id is null or p_customer_id is not null or p_sample_key is not null then raise exception 'Invalid request' using errcode='22023';end if;
 select * into f from creditpilot_preview_private.report_files where id=p_file_id;
 if not found then raise exception 'Report file unavailable' using errcode='42501';end if;
 if p_action='check_analysis' then
  if p_guidance is not null or f.status<>'imported' then raise exception 'Report is not ready for analysis' using errcode='22023';end if;
  if not coalesce((select allowed from public.creditpilot_service_access_get()),false) then raise exception 'Activate owner free preview' using errcode='42501'; end if;
  return jsonb_build_object('id',f.id,'sample_key',f.sample_key,'status',f.status);
 elsif p_action='save_analysis' then
  if not coalesce((select allowed from public.creditpilot_service_access_get()),false) then raise exception 'Activate owner free preview' using errcode='42501'; end if;
  if not creditpilot_preview_private.valid_report_guidance(p_guidance) then raise exception 'Invalid fictional guidance' using errcode='22023';end if;
  update creditpilot_preview_private.report_files set status='analyzed',guidance=p_guidance,analyzed_at=now(),analyzed_by=u
   where id=p_file_id and status='imported' returning * into f;
 elsif p_action='publish' then
  if p_guidance is not null then raise exception 'Invalid request' using errcode='22023';end if;
  update creditpilot_preview_private.report_files set status='published',published_at=now(),published_by=u
   where id=p_file_id and status='analyzed' returning * into f;
 else
  raise exception 'Unsupported action; live report upload is disabled' using errcode='22023';
 end if;
 if not found then raise exception 'Report status changed; refresh' using errcode='22023';end if;
 return to_jsonb(f);
end; $$;
create function public.creditpilot_preview_report_files(
 p_action text,p_customer_id uuid default null,p_file_id uuid default null,
 p_sample_key text default null,p_guidance jsonb default null
) returns jsonb language sql security invoker set search_path='' as $$
 select creditpilot_preview_private.report_files_action(p_action,p_customer_id,p_file_id,p_sample_key,p_guidance);
$$;
revoke all on function creditpilot_preview_private.valid_report_guidance(jsonb) from public,anon,authenticated;
revoke all on function creditpilot_preview_private.report_files_action(text,uuid,uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.creditpilot_preview_report_files(text,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function creditpilot_preview_private.report_files_action(text,uuid,uuid,text,jsonb) to authenticated;
grant execute on function public.creditpilot_preview_report_files(text,uuid,uuid,text,jsonb) to authenticated;
commit;
