-- Development database regression test only. Requires an existing confirmed owner.
-- All fictional database rows and changes are rolled back. Do not run against production.
begin;
do $test$
declare owner_id uuid; customer_a uuid:=gen_random_uuid(); customer_b uuid:=gen_random_uuid(); unverified_id uuid:=gen_random_uuid(); ticket_id uuid; feedback_id uuid; referral_id uuid; x text; n int; allowed boolean;
begin
 select o.user_id into owner_id from private.owner_members o join auth.users u on u.id=o.user_id where u.email_confirmed_at is not null limit 1;
 if owner_id is null then raise exception 'Missing eligible owner'; end if;
 insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data) values(customer_a,'rpc-test-'||customer_a||'@example.invalid',now(),now(),now(),'{"is_owner":true,"role":"owner"}'),(customer_b,'rpc-test-'||customer_b||'@example.invalid',now(),now(),now(),'{}'),(unverified_id,'rpc-test-'||unverified_id||'@example.invalid',null,now(),now(),'{}');
 insert into public.creditpilot_referral_inquiries(referral_code,contact_name,contact_email,consent) values('security-test','Fictional fixture','rpc-test-'||customer_a||'@example.invalid',true) returning id into referral_id;
 perform set_config('request.jwt.claim.sub','',true);
 perform set_config('request.jwt.claims','{"role":"anon"}',true);
 execute 'set local role anon';
 foreach x in array array['select * from public.creditpilot_owner_referrals()','select public.creditpilot_owner_update_referral_status(null,null)','select public.creditpilot_is_owner()','select * from public.creditpilot_support_list()','select * from public.creditpilot_billing_preview_get()'] loop
  begin execute x; raise exception 'Unexpected anonymous access: %',x using errcode='ZX001'; exception when insufficient_privilege then null; end;
 end loop;
 if not has_function_privilege('anon','public.creditpilot_submit_referral(text,text,text,text,boolean)','EXECUTE') then raise exception 'Public referral submission disabled unexpectedly'; end if;
 -- No anonymous referral submission, to avoid sending an external inquiry.
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',customer_a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',customer_a,'role','authenticated','user_metadata',jsonb_build_object('is_owner',true,'role','owner'))::text,true);
 execute 'set local role authenticated';
 if public.creditpilot_is_owner() then raise exception 'Metadata escalated owner role'; end if;
 foreach x in array array['select * from public.creditpilot_owner_referrals()','select public.creditpilot_owner_update_referral_status(null,null)','select * from public.creditpilot_owner_customers()','select * from public.creditpilot_owner_beta_feedback()','select * from public.creditpilot_owner_marketing_leads()','select public.creditpilot_owner_update_marketing_lead(null,null,null,null,null)','select * from public.creditpilot_owner_service_access_history(null)','select * from public.creditpilot_owner_service_access_list()','select public.creditpilot_owner_service_access_set(null,null,null)','select * from public.creditpilot_support_list(true)'] loop
  begin execute x; raise exception 'Unexpected customer owner access: %',x using errcode='ZX001'; exception when insufficient_privilege or raise_exception then null; end;
 end loop;
 perform public.creditpilot_billing_preview_set('start');
 if not exists(select 1 from public.creditpilot_billing_preview_get() where status='preview') then raise exception 'Customer billing start failed'; end if;
 select s.allowed into allowed from public.creditpilot_service_access_get() s;
 if allowed is distinct from true then raise exception 'Customer preview access failed'; end if;
 select public.creditpilot_support_create('Technical issue','Fictional test request','Fictional support test') into ticket_id;
 if not exists(select 1 from public.creditpilot_support_list() where id=ticket_id) then raise exception 'Customer ticket missing'; end if;
 perform public.creditpilot_support_reply(ticket_id,'Fictional follow-up');
 select count(*) into n from public.creditpilot_support_thread(ticket_id); if n<>2 then raise exception 'Customer thread mismatch'; end if;
 select public.creditpilot_submit_beta_feedback('Bug report','Overview','Fictional testing feedback') into feedback_id;
 if feedback_id is null then raise exception 'Feedback failed'; end if;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',customer_b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',customer_b,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if exists(select 1 from public.creditpilot_billing_preview_get()) then raise exception 'Cross customer billing leak'; end if;
 if exists(select 1 from public.creditpilot_support_list() where id=ticket_id) then raise exception 'Cross customer support list leak'; end if;
 begin perform * from public.creditpilot_support_thread(ticket_id); raise exception 'Cross customer support thread accessible' using errcode='ZX001'; exception when insufficient_privilege then null; end;
 begin perform public.creditpilot_support_reply(ticket_id,'Unauthorized'); raise exception 'Cross customer reply allowed' using errcode='ZX001'; exception when insufficient_privilege then null; end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',unverified_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',unverified_id,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform public.creditpilot_billing_preview_set('start'); raise exception 'Unverified billing accepted' using errcode='ZX001'; exception when insufficient_privilege then null; end;
 begin perform public.creditpilot_support_create('Technical issue','Fictional issue','Fictional text'); raise exception 'Unverified support accepted' using errcode='ZX001'; exception when insufficient_privilege then null; end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if not public.creditpilot_is_owner() then raise exception 'Verified owner denied'; end if;
 if not exists(select 1 from public.creditpilot_owner_customers() where user_id=customer_a) then raise exception 'Owner customer list failed'; end if;
 if not exists(select 1 from public.creditpilot_owner_referrals() where id=referral_id) then raise exception 'Owner referral list failed'; end if;
 if not public.creditpilot_owner_update_referral_status(referral_id,'contacted') then raise exception 'Owner referral update failed'; end if;
 if not exists(select 1 from public.creditpilot_owner_beta_feedback() where id=feedback_id) then raise exception 'Owner feedback list failed'; end if;
 if not exists(select 1 from public.creditpilot_support_list(true) where id=ticket_id) then raise exception 'Owner support list failed'; end if;
 perform public.creditpilot_support_reply(ticket_id,'Fictional owner response',true,'resolved','open');
 perform public.creditpilot_owner_service_access_set(customer_a,true,'Fictional security test hold');
 if not exists(select 1 from public.creditpilot_owner_service_access_list() where user_id=customer_a and suspended) then raise exception 'Owner service hold failed'; end if;
 if not exists(select 1 from public.creditpilot_owner_service_access_history(customer_a) where new_suspended) then raise exception 'Owner service audit failed'; end if;
 perform count(*) from public.creditpilot_owner_marketing_leads();
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',customer_a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',customer_a,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if exists(select 1 from public.creditpilot_service_access_get() as s where s.allowed) then raise exception 'Suspended customer still allowed'; end if;
 if not exists(select 1 from public.creditpilot_support_list() where id=ticket_id and status='resolved') then raise exception 'Owner support status not visible to customer'; end if;
 perform public.creditpilot_billing_preview_set('cancel');
 if not exists(select 1 from public.creditpilot_billing_preview_get() where status='cancelled') then raise exception 'Preview cancel failed'; end if;
 execute 'reset role';
end $test$;
rollback;
select 'PASS: private RPC regression tests' as result;
