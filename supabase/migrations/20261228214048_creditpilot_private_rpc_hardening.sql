-- Preserve existing API names, arguments, return types and owner/actor checks.
-- Privileged implementations move to the established non-exposed preview schema.
-- The intentionally public referral submission endpoint is unchanged.

alter function public.creditpilot_billing_preview_get() set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_billing_preview_get() from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_billing_preview_get() to authenticated, service_role;
create function public.creditpilot_billing_preview_get() returns TABLE(plan_code text, status text, updated_at timestamp with time zone)
 language sql volatile security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_billing_preview_get()
$wrapper$;
revoke all on function public.creditpilot_billing_preview_get() from public, anon;
grant execute on function public.creditpilot_billing_preview_get() to authenticated, service_role;

alter function public.creditpilot_billing_preview_set(p_action text) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_billing_preview_set(p_action text) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_billing_preview_set(p_action text) to authenticated, service_role;
create function public.creditpilot_billing_preview_set(p_action text) returns void
 language sql volatile security invoker set search_path='' as $wrapper$
 select creditpilot_preview_private.creditpilot_billing_preview_set($1)
$wrapper$;
revoke all on function public.creditpilot_billing_preview_set(p_action text) from public, anon;
grant execute on function public.creditpilot_billing_preview_set(p_action text) to authenticated, service_role;

alter function public.creditpilot_is_owner() set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_is_owner() from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_is_owner() to authenticated, service_role;
create function public.creditpilot_is_owner() returns boolean
 language sql stable security invoker set search_path='' as $wrapper$
 select creditpilot_preview_private.creditpilot_is_owner()
$wrapper$;
revoke all on function public.creditpilot_is_owner() from public, anon;
grant execute on function public.creditpilot_is_owner() to authenticated, service_role;

alter function public.creditpilot_owner_beta_feedback() set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_owner_beta_feedback() from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_owner_beta_feedback() to authenticated, service_role;
create function public.creditpilot_owner_beta_feedback() returns TABLE(id uuid, customer_email text, category text, area text, description text, created_at timestamp with time zone)
 language sql volatile security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_owner_beta_feedback()
$wrapper$;
revoke all on function public.creditpilot_owner_beta_feedback() from public, anon;
grant execute on function public.creditpilot_owner_beta_feedback() to authenticated, service_role;

alter function public.creditpilot_owner_customers() set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_owner_customers() from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_owner_customers() to authenticated, service_role;
create function public.creditpilot_owner_customers() returns TABLE(user_id uuid, email text, created_at timestamp with time zone, email_verified boolean, is_owner boolean)
 language sql stable security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_owner_customers()
$wrapper$;
revoke all on function public.creditpilot_owner_customers() from public, anon;
grant execute on function public.creditpilot_owner_customers() to authenticated, service_role;

alter function public.creditpilot_owner_marketing_leads() set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_owner_marketing_leads() from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_owner_marketing_leads() to authenticated, service_role;
create function public.creditpilot_owner_marketing_leads() returns SETOF public.creditpilot_marketing_leads
 language sql volatile security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_owner_marketing_leads()
$wrapper$;
revoke all on function public.creditpilot_owner_marketing_leads() from public, anon;
grant execute on function public.creditpilot_owner_marketing_leads() to authenticated, service_role;

alter function public.creditpilot_owner_referrals() set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_owner_referrals() from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_owner_referrals() to authenticated, service_role;
create function public.creditpilot_owner_referrals() returns TABLE(id uuid, created_at timestamp with time zone, referral_code text, contact_name text, contact_email text, message text, status text)
 language sql volatile security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_owner_referrals()
$wrapper$;
revoke all on function public.creditpilot_owner_referrals() from public, anon;
grant execute on function public.creditpilot_owner_referrals() to authenticated, service_role;

alter function public.creditpilot_owner_service_access_history(p_user_id uuid) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_owner_service_access_history(p_user_id uuid) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_owner_service_access_history(p_user_id uuid) to authenticated, service_role;
create function public.creditpilot_owner_service_access_history(p_user_id uuid) returns TABLE(actor_id uuid, old_suspended boolean, new_suspended boolean, changed_at timestamp with time zone)
 language sql volatile security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_owner_service_access_history($1)
$wrapper$;
revoke all on function public.creditpilot_owner_service_access_history(p_user_id uuid) from public, anon;
grant execute on function public.creditpilot_owner_service_access_history(p_user_id uuid) to authenticated, service_role;

alter function public.creditpilot_owner_service_access_list() set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_owner_service_access_list() from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_owner_service_access_list() to authenticated, service_role;
create function public.creditpilot_owner_service_access_list() returns TABLE(user_id uuid, email text, preview_status text, suspended boolean, internal_note text, updated_at timestamp with time zone)
 language sql volatile security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_owner_service_access_list()
$wrapper$;
revoke all on function public.creditpilot_owner_service_access_list() from public, anon;
grant execute on function public.creditpilot_owner_service_access_list() to authenticated, service_role;

alter function public.creditpilot_owner_service_access_set(p_user_id uuid, p_suspended boolean, p_note text) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_owner_service_access_set(p_user_id uuid, p_suspended boolean, p_note text) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_owner_service_access_set(p_user_id uuid, p_suspended boolean, p_note text) to authenticated, service_role;
create function public.creditpilot_owner_service_access_set(p_user_id uuid, p_suspended boolean, p_note text) returns void
 language sql volatile security invoker set search_path='' as $wrapper$
 select creditpilot_preview_private.creditpilot_owner_service_access_set($1,$2,$3)
$wrapper$;
revoke all on function public.creditpilot_owner_service_access_set(p_user_id uuid, p_suspended boolean, p_note text) from public, anon;
grant execute on function public.creditpilot_owner_service_access_set(p_user_id uuid, p_suspended boolean, p_note text) to authenticated, service_role;

alter function public.creditpilot_owner_update_marketing_lead(p_id uuid, p_status text, p_notes text, p_follow_up date, p_unsubscribe boolean) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_owner_update_marketing_lead(p_id uuid, p_status text, p_notes text, p_follow_up date, p_unsubscribe boolean) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_owner_update_marketing_lead(p_id uuid, p_status text, p_notes text, p_follow_up date, p_unsubscribe boolean) to authenticated, service_role;
create function public.creditpilot_owner_update_marketing_lead(p_id uuid, p_status text, p_notes text, p_follow_up date, p_unsubscribe boolean) returns void
 language sql volatile security invoker set search_path='' as $wrapper$
 select creditpilot_preview_private.creditpilot_owner_update_marketing_lead($1,$2,$3,$4,$5)
$wrapper$;
revoke all on function public.creditpilot_owner_update_marketing_lead(p_id uuid, p_status text, p_notes text, p_follow_up date, p_unsubscribe boolean) from public, anon;
grant execute on function public.creditpilot_owner_update_marketing_lead(p_id uuid, p_status text, p_notes text, p_follow_up date, p_unsubscribe boolean) to authenticated, service_role;

alter function public.creditpilot_owner_update_referral_status(p_id uuid, p_status text) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_owner_update_referral_status(p_id uuid, p_status text) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_owner_update_referral_status(p_id uuid, p_status text) to authenticated, service_role;
create function public.creditpilot_owner_update_referral_status(p_id uuid, p_status text) returns boolean
 language sql volatile security invoker set search_path='' as $wrapper$
 select creditpilot_preview_private.creditpilot_owner_update_referral_status($1,$2)
$wrapper$;
revoke all on function public.creditpilot_owner_update_referral_status(p_id uuid, p_status text) from public, anon;
grant execute on function public.creditpilot_owner_update_referral_status(p_id uuid, p_status text) to authenticated, service_role;

alter function public.creditpilot_service_access_get() set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_service_access_get() from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_service_access_get() to authenticated, service_role;
create function public.creditpilot_service_access_get() returns TABLE(preview_active boolean, owner_hold boolean, allowed boolean)
 language sql volatile security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_service_access_get()
$wrapper$;
revoke all on function public.creditpilot_service_access_get() from public, anon;
grant execute on function public.creditpilot_service_access_get() to authenticated, service_role;

alter function public.creditpilot_submit_beta_feedback(p_category text, p_area text, p_description text) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_submit_beta_feedback(p_category text, p_area text, p_description text) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_submit_beta_feedback(p_category text, p_area text, p_description text) to authenticated, service_role;
create function public.creditpilot_submit_beta_feedback(p_category text, p_area text, p_description text) returns uuid
 language sql volatile security invoker set search_path='' as $wrapper$
 select creditpilot_preview_private.creditpilot_submit_beta_feedback($1,$2,$3)
$wrapper$;
revoke all on function public.creditpilot_submit_beta_feedback(p_category text, p_area text, p_description text) from public, anon;
grant execute on function public.creditpilot_submit_beta_feedback(p_category text, p_area text, p_description text) to authenticated, service_role;

alter function public.creditpilot_support_create(p_category text, p_subject text, p_body text) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_support_create(p_category text, p_subject text, p_body text) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_support_create(p_category text, p_subject text, p_body text) to authenticated, service_role;
create function public.creditpilot_support_create(p_category text, p_subject text, p_body text) returns uuid
 language sql volatile security invoker set search_path='' as $wrapper$
 select creditpilot_preview_private.creditpilot_support_create($1,$2,$3)
$wrapper$;
revoke all on function public.creditpilot_support_create(p_category text, p_subject text, p_body text) from public, anon;
grant execute on function public.creditpilot_support_create(p_category text, p_subject text, p_body text) to authenticated, service_role;

alter function public.creditpilot_support_list(p_owner boolean) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_support_list(p_owner boolean) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_support_list(p_owner boolean) to authenticated, service_role;
create function public.creditpilot_support_list(p_owner boolean DEFAULT false) returns TABLE(id uuid, category text, subject text, status text, created_at timestamp with time zone, updated_at timestamp with time zone, customer_email text)
 language sql stable security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_support_list($1)
$wrapper$;
revoke all on function public.creditpilot_support_list(p_owner boolean) from public, anon;
grant execute on function public.creditpilot_support_list(p_owner boolean) to authenticated, service_role;

alter function public.creditpilot_support_reply(p_ticket_id uuid, p_body text, p_owner boolean, p_status text, p_expected_status text) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_support_reply(p_ticket_id uuid, p_body text, p_owner boolean, p_status text, p_expected_status text) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_support_reply(p_ticket_id uuid, p_body text, p_owner boolean, p_status text, p_expected_status text) to authenticated, service_role;
create function public.creditpilot_support_reply(p_ticket_id uuid, p_body text, p_owner boolean DEFAULT false, p_status text DEFAULT NULL::text, p_expected_status text DEFAULT NULL::text) returns void
 language sql volatile security invoker set search_path='' as $wrapper$
 select creditpilot_preview_private.creditpilot_support_reply($1,$2,$3,$4,$5)
$wrapper$;
revoke all on function public.creditpilot_support_reply(p_ticket_id uuid, p_body text, p_owner boolean, p_status text, p_expected_status text) from public, anon;
grant execute on function public.creditpilot_support_reply(p_ticket_id uuid, p_body text, p_owner boolean, p_status text, p_expected_status text) to authenticated, service_role;

alter function public.creditpilot_support_thread(p_ticket_id uuid, p_owner boolean) set schema creditpilot_preview_private;
revoke all on function creditpilot_preview_private.creditpilot_support_thread(p_ticket_id uuid, p_owner boolean) from public, anon;
grant execute on function creditpilot_preview_private.creditpilot_support_thread(p_ticket_id uuid, p_owner boolean) to authenticated, service_role;
create function public.creditpilot_support_thread(p_ticket_id uuid, p_owner boolean DEFAULT false) returns TABLE(author_role text, body text, new_status text, created_at timestamp with time zone)
 language sql stable security invoker set search_path='' as $wrapper$
 select * from creditpilot_preview_private.creditpilot_support_thread($1,$2)
$wrapper$;
revoke all on function public.creditpilot_support_thread(p_ticket_id uuid, p_owner boolean) from public, anon;
grant execute on function public.creditpilot_support_thread(p_ticket_id uuid, p_owner boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
