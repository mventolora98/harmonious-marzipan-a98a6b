-- Keep voluntary public referral intake functional without a postgres-owned public RPC.
-- Dedicated non-login, non-bypass-RLS writer receives INSERT only on the six necessary columns.
create role creditpilot_referral_writer nologin noinherit nobypassrls nosuperuser nocreatedb nocreaterole noreplication;
grant creditpilot_referral_writer to postgres;
create schema creditpilot_referral_private;
revoke all on schema creditpilot_referral_private from public, anon, authenticated;
grant usage on schema creditpilot_referral_private to anon, authenticated, service_role;
grant usage, create on schema creditpilot_referral_private to creditpilot_referral_writer;
grant usage on schema public to creditpilot_referral_writer;
grant insert (id,referral_code,contact_name,contact_email,message,consent) on public.creditpilot_referral_inquiries to creditpilot_referral_writer;
create policy creditpilot_referral_writer_insert on public.creditpilot_referral_inquiries
  for insert to creditpilot_referral_writer
  with check (status = 'new' and consent is true
    and contact_email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    and lower(contact_email) = contact_email and trim(contact_name) = contact_name);
create function creditpilot_referral_private.submit_referral(p_referral_code text, p_contact_name text, p_contact_email text, p_message text, p_consent boolean)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare new_id uuid := pg_catalog.gen_random_uuid();
begin
  if p_consent is distinct from true then raise exception 'Consent is required'; end if;
  if p_referral_code is null or length(p_referral_code) > 40 or lower(p_referral_code) !~ '^[a-z0-9_-]{1,40}$' then raise exception 'Invalid referral code'; end if;
  if length(trim(coalesce(p_contact_name,''))) not between 2 and 100 then raise exception 'Invalid name'; end if;
  if length(trim(coalesce(p_contact_email,''))) not between 5 and 254
     or trim(p_contact_email) !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'Invalid email'; end if;
  if length(coalesce(p_message,'')) > 500 then raise exception 'Message too long'; end if;
  insert into public.creditpilot_referral_inquiries(id,referral_code,contact_name,contact_email,message,consent)
    values(new_id,lower(p_referral_code),trim(p_contact_name),lower(trim(p_contact_email)),nullif(trim(coalesce(p_message,'')),''),true);
  return new_id;
end $function$;
revoke all on function creditpilot_referral_private.submit_referral(text,text,text,text,boolean) from public, anon, authenticated, service_role;
grant execute on function creditpilot_referral_private.submit_referral(text,text,text,text,boolean) to anon, authenticated, service_role;
alter function creditpilot_referral_private.submit_referral(text,text,text,text,boolean) owner to creditpilot_referral_writer;
revoke create on schema creditpilot_referral_private from creditpilot_referral_writer;
create or replace function public.creditpilot_submit_referral(p_referral_code text,p_contact_name text,p_contact_email text,p_message text,p_consent boolean)
returns uuid language sql security invoker set search_path = '' as $function$
  select creditpilot_referral_private.submit_referral($1,$2,$3,$4,$5)
$function$;
revoke all on function public.creditpilot_submit_referral(text,text,text,text,boolean) from public, anon, authenticated, service_role;
grant execute on function public.creditpilot_submit_referral(text,text,text,text,boolean) to anon, authenticated, service_role;
