-- Development only: run as a single privileged transaction. All invented fixtures are rolled back.
-- No provider calls, real credit reports, payments, or physical mail; AI and Lob receipts are simulated.
begin;
do $test$
<<rehearsal>>
declare o uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); n uuid:=gen_random_uuid(); last_event bigint:=0; report_id uuid; case_id uuid; letter_id uuid; sandbox_id uuid; operation_id uuid; event text; finding text; destination record; data jsonb; journey jsonb; 
 guidance jsonb:='[{"id":"DEMO-1042","possible_explanations":["timing"],"evidence_to_review":["statement"],"next_step":"verify balance"},{"id":"DEMO-2077","possible_explanations":["posting"],"evidence_to_review":["receipt"],"next_step":"verify dates"},{"id":"DEMO-4055","possible_explanations":["report timing"],"evidence_to_review":["closure notice"],"next_step":"verify status"}]';
begin
 insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,aud,role)
 select id,'e2e-'||id||'@example.invalid',now(),now(),now(),'{}','{}','authenticated','authenticated' from unnest(array[o,a,b,n]) id;
 insert into private.owner_members(user_id) values(o);
 -- Prepare real preview acknowledgements using authenticated RPC, not direct fixture rows.
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 begin perform public.creditpilot_preview_journey();raise exception 'ack missing accepted' using errcode='ZX001';exception when insufficient_privilege then null;end;
 perform public.creditpilot_preview_onboarding_acknowledge('dev-2026-12-19-v1',true,true,true,true);
 if (public.creditpilot_preview_journey()->>'enrollment')<>'not_started' then raise exception 'initial enrollment status';end if;
 -- Verify out-of-order signing is rejected and cancellation stays in the example.
 begin insert into public.creditpilot_contract_demo_events(event_code,prior_event_id) values('simulated_signature',0);raise exception 'out-of-order signature allowed' using errcode='ZX001';exception when check_violation then null;end;
 insert into public.creditpilot_contract_demo_events(event_code,prior_event_id) values('started',0) returning id into last_event;
 insert into public.creditpilot_contract_demo_events(event_code,prior_event_id) values('cancelled',last_event) returning id into last_event;
 if (public.creditpilot_preview_journey()->>'enrollment')<>'cancelled' then raise exception 'cancellation not reflected';end if;
 foreach event in array array['started','rights_reviewed','terms_reviewed','simulated_signature','copies_reviewed','simulated_authorization','window_elapsed'] loop
 insert into public.creditpilot_contract_demo_events(event_code,prior_event_id) values(event,last_event) returning id into last_event;
 if (public.creditpilot_preview_journey()->>'enrollment')<>event then raise exception 'enrollment transition not reflected: %',event;end if;
 end loop;
 perform public.creditpilot_preview_idiq_customer_request(true);
 perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
 perform public.creditpilot_preview_onboarding_acknowledge('dev-2026-12-19-v1',true,true,true,true);
 perform public.creditpilot_billing_preview_set('start');
 perform public.creditpilot_preview_idiq_owner_requests(a);
 data:=public.creditpilot_preview_report_files('import',a,null,'creditpilot-demo-2026-11-01-v1');report_id:=(data->>'id')::uuid;
 if data->>'status'<>'imported' then raise exception 'report attach';end if;
 begin perform public.creditpilot_preview_report_files('publish',null,report_id);raise exception 'premature report release allowed' using errcode='ZX001';exception when invalid_parameter_value then null;end;
 perform public.creditpilot_preview_report_files('check_analysis',null,report_id);
 perform public.creditpilot_preview_report_files('save_analysis',null,report_id,null,guidance);
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 data:=public.creditpilot_preview_report_files('mine');
 if data->0->'guidance'<>'null'::jsonb or public.creditpilot_preview_journey()->>'report_status'<>'analyzed' then raise exception 'draft report leaked';end if;
 perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
 perform public.creditpilot_preview_report_files('publish',null,report_id);
 -- Review every fixed fictional finding with the owner; customer doesn't have to request the case.
 foreach finding in array array['DEMO-1042','DEMO-2077','DEMO-4055'] loop
   data:=public.creditpilot_preview_dispute_cases('owner_prepare',report_id,finding);
   select (c->>'id')::uuid into case_id from jsonb_array_elements(data) c where c->>'report_id'=report_id::text and c->>'finding_id'=finding;
   if case_id is null then raise exception 'owner case missing %',finding;end if;
   perform public.creditpilot_preview_dispute_cases('owner_review',null,null,case_id);
 end loop;
 -- Seven freeze, three personal-information, and three first-round fixed sample destinations.
 for destination in select * from (values ('freeze','innovis'),('freeze','lexis'),('freeze','sage'),('freeze','chex'),('freeze','nctue'),('freeze','factor'),('freeze','clarity'),('correction','equifax'),('correction','experian'),('correction','transunion'),('dispute','equifax'),('dispute','experian'),('dispute','transunion')) x(kind,recipient) loop
   data:=public.creditpilot_preview_mailings('create',a,null,destination.kind,destination.recipient);letter_id:=(data->>'id')::uuid;
   if data->>'status'<>'draft' then raise exception 'draft not created';end if;
   perform set_config('request.jwt.claim.sub',b::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
   perform public.creditpilot_preview_onboarding_acknowledge('dev-2026-12-19-v1',true,true,true,true);
   if public.creditpilot_preview_mailings('review_list')<>'[]'::jsonb then raise exception 'other customer saw draft';end if;
   begin perform public.creditpilot_preview_mailings('authorize_preview',null,letter_id);raise exception 'other customer authorized draft' using errcode='ZX001';exception when insufficient_privilege then null;end;
   perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
   begin perform public.creditpilot_preview_mailings('deliver',null,letter_id);raise exception 'unapproved delivery allowed' using errcode='ZX001';exception when invalid_parameter_value then null;end;
   begin perform public.creditpilot_preview_mailings('create',a,null,destination.kind,destination.recipient);raise exception 'duplicate sample allowed' using errcode='ZX001';exception when invalid_parameter_value then null;end;
   perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
   if exists(select 1 from jsonb_array_elements(public.creditpilot_preview_mailings('mine')) m where m->>'id'=letter_id::text) or exists(select 1 from jsonb_array_elements(public.creditpilot_preview_notifications('list')->'notifications') e where e->>'source_id'=letter_id::text) then raise exception 'draft visible to customer';end if;
   begin perform public.creditpilot_preview_mailings('approve',null,letter_id);raise exception 'customer approval allowed' using errcode='ZX001';exception when insufficient_privilege then null;end;
   perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
   begin perform public.creditpilot_preview_mailings('approve',null,letter_id);raise exception 'owner approved without customer preview authorization' using errcode='ZX001';exception when insufficient_privilege then null;end;
   perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
   if not exists(select 1 from jsonb_array_elements(public.creditpilot_preview_mailings('review_list')) m where m->>'id'=letter_id::text) then raise exception 'customer cannot review assigned draft';end if;
   data:=public.creditpilot_preview_mailings('authorize_preview',null,letter_id);
   if data->>'customer_preview_authorized_at' is null then raise exception 'customer preview authorization missing';end if;
   if public.creditpilot_preview_mailings('authorize_preview',null,letter_id)<>data then raise exception 'authorization retry changed';end if;
   perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
   perform public.creditpilot_preview_mailings('approve',null,letter_id);
   if destination.kind='dispute' and destination.recipient='equifax' then sandbox_id:=letter_id;
   else
     perform public.creditpilot_preview_mailings('queue',null,letter_id);
     perform public.creditpilot_preview_mailings('transit',null,letter_id);
     perform public.creditpilot_preview_mailings('deliver',null,letter_id);
   end if;
 end loop;
 -- Rehearse the service-only Lob receipt path using a fabricated response, without calling Lob.
 begin perform public.creditpilot_preview_lob_mailings_server('reserve_submit',o,sandbox_id);raise exception 'authenticated server endpoint allowed' using errcode='ZX001';exception when insufficient_privilege then null;end;
 execute 'reset role';execute 'set local role service_role';
 data:=public.creditpilot_preview_lob_mailings_server('reserve_submit',o,sandbox_id);operation_id:=(data->>'operation_id')::uuid;
 if operation_id is null then raise exception 'reservation missing';end if;
 perform public.creditpilot_preview_lob_mailings_server('record',o,sandbox_id,operation_id,'ltr_'||replace(gen_random_uuid()::text,'-',''),'created',0);
 execute 'reset role';execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 journey:=public.creditpilot_preview_journey();
 if journey->>'enrollment'<>'window_elapsed' or journey->>'report_status'<>'published' or journey->'report_id'<>'null'::jsonb or (select count(*) from jsonb_array_elements(journey->'cases') c where c->>'status'='reviewed' and c->>'initiator'='owner')<>3 or (select count(*) from jsonb_array_elements(journey->'correspondence') m where m->>'status'='delivered')<>12 or (select count(*) from jsonb_array_elements(journey->'correspondence') m where m->>'status'='test_created')<>1 then raise exception 'complete journey snapshot wrong: %',journey;end if;
 if jsonb_array_length(public.creditpilot_preview_mailings('mine'))<>13 then raise exception 'approved correspondence missing';end if;
 data:=public.creditpilot_preview_notifications('list')->'notifications';
 if not exists(select 1 from jsonb_array_elements(data) e where e->>'event_kind'='report_released') or not exists(select 1 from jsonb_array_elements(data) e where e->>'event_kind'='enrollment_reviewed') or (select count(*) from jsonb_array_elements(data) e where e->>'event_kind'='case_reviewed')<>3 then raise exception 'notification events missing: %',data;end if;
 if (select count(*) from jsonb_array_elements(data) e where e->>'event_kind'='mail_approved')<>13 or (select count(*) from jsonb_array_elements(data) e where e->>'event_kind'='mail_simulated_delivered')<>12 or (select count(*) from jsonb_array_elements(data) e where e->>'event_kind'='mail_sandbox_recorded' and e->>'source_id'=sandbox_id::text and e->>'letter_type'='dispute' and e->>'recipient'='equifax')<>1 then raise exception 'mail milestones missing';end if;
 data:=public.creditpilot_preview_notifications('mark_read','mail_sandbox_recorded',sandbox_id);
 if not exists(select 1 from jsonb_array_elements(data->'notifications') e where e->>'source_id'=sandbox_id::text and e->>'event_kind'='mail_sandbox_recorded' and e->>'read_at' is not null) then raise exception 'mark-read missing';end if;
 data:=public.creditpilot_preview_notifications('mark_all');
 if (data->>'unread_count')::integer<>0 then raise exception 'mark-all failed';end if;
 -- A draft cancellation must not notify the customer; approval followed by cancellation must.
 perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
 data:=public.creditpilot_preview_mailings('create',a,null,'freeze','clarity');letter_id:=(data->>'id')::uuid;
 perform public.creditpilot_preview_mailings('cancel',null,letter_id);
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 if exists(select 1 from jsonb_array_elements(public.creditpilot_preview_notifications('list')->'notifications') e where e->>'source_id'=letter_id::text) then raise exception 'draft cancellation leaked';end if;
 perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
 data:=public.creditpilot_preview_mailings('create',a,null,'freeze','clarity');letter_id:=(data->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 perform public.creditpilot_preview_mailings('authorize_preview',null,letter_id);
 perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
 perform public.creditpilot_preview_mailings('approve',null,letter_id);perform public.creditpilot_preview_mailings('cancel',null,letter_id);
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 data:=public.creditpilot_preview_notifications('list');
 if (data->>'unread_count')::int<>2 or not exists(select 1 from jsonb_array_elements(data->'notifications') e where e->>'source_id'=letter_id::text and e->>'event_kind'='mail_cancelled' and e->>'recipient'='clarity') then raise exception 'approved cancellation not notified';end if;
 perform set_config('request.jwt.claim.sub',b::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 perform public.creditpilot_preview_onboarding_acknowledge('dev-2026-12-19-v1',true,true,true,true);
 if public.creditpilot_preview_mailings('review_list')<>'[]'::jsonb then raise exception 'other account saw pending drafts';end if;
 begin perform public.creditpilot_preview_mailings('authorize_preview',null,letter_id);raise exception 'other account authorized letter' using errcode='ZX001';exception when insufficient_privilege then null;end;
 if public.creditpilot_preview_mailings('mine')<>'[]'::jsonb or public.creditpilot_preview_report_files('mine')<>'[]'::jsonb or public.creditpilot_preview_notifications('list')->'notifications'<>'[]'::jsonb or public.creditpilot_preview_journey()->>'report_status'<>'not_attached' then raise exception 'other account saw records';end if;
 begin perform public.creditpilot_preview_notifications('mark_read','mail_approved',letter_id);raise exception 'cross account notification allowed' using errcode='ZX001';exception when insufficient_privilege then null;end;
 begin perform public.creditpilot_preview_journey(a);raise exception 'cross account journey allowed' using errcode='ZX001';exception when insufficient_privilege then null;end;
 execute 'reset role';
end $test$;
rollback;
select 'PASS: onboarding, cancellation, seven contract stages, IDIQ preview, report attach/analysis/approval, 3 owner cases, 13 mail items, simulated sandbox receipt, customer correspondence notifications, read markers, cancellation privacy, permissions and isolation; all fixtures rolled back' as outcome;