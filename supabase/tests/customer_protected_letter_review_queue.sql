-- Roll back every invented account and review. No external services called.
begin;
do $test$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();o uuid:=gen_random_uuid();r uuid;d jsonb;repeat_data jsonb;
begin
 insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,aud,role)
 select id,'letter-review-'||id||'@example.invalid',now(),now(),now(),'{}','{}','authenticated','authenticated' from unnest(array[a,b,o]) id;
 insert into private.owner_members(user_id) values(o);
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 begin perform public.creditpilot_preview_letter_review('submit','examples',array['ex1']);raise exception 'missing acknowledgement accepted' using errcode='ZX001';exception when insufficient_privilege then null;end;
 perform public.creditpilot_preview_onboarding_acknowledge('dev-2026-12-19-v1',true,true,true,true);
 begin perform public.creditpilot_preview_letter_review('submit','examples',array['ex1']);raise exception 'inactive preview accepted' using errcode='ZX001';exception when insufficient_privilege then null;end;
 perform public.creditpilot_billing_preview_set('start');
 begin perform public.creditpilot_preview_letter_review('submit','examples',array['arbitrary-text']);raise exception 'arbitrary input accepted' using errcode='ZX001';exception when invalid_parameter_value then null;end;
 begin perform public.creditpilot_preview_letter_review('submit','analysis',array['ex1']);raise exception 'cross source accepted' using errcode='ZX001';exception when invalid_parameter_value then null;end;
 d:=public.creditpilot_preview_letter_review('submit','examples',array['ex2','ex1']);r:=(d->>'id')::uuid;
 repeat_data:=public.creditpilot_preview_letter_review('submit','examples',array['ex1','ex2']);
 if r is null or d<>repeat_data or d->>'status'<>'pending' then raise exception 'duplicate or bad submission';end if;
 if jsonb_array_length(public.creditpilot_preview_letter_review('mine'))<>1 then raise exception 'customer history missing';end if;
 begin perform public.creditpilot_preview_letter_review('owner_get',null,null,r);raise exception 'customer accessed owner preview' using errcode='ZX001';exception when insufficient_privilege then null;end;
 begin perform public.creditpilot_preview_letter_review('reviewed',null,null,r);raise exception 'customer marked reviewed' using errcode='ZX001';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',b::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 perform public.creditpilot_preview_onboarding_acknowledge('dev-2026-12-19-v1',true,true,true,true);
 if public.creditpilot_preview_letter_review('mine')<>'[]'::jsonb then raise exception 'other customer saw review';end if;
 begin perform public.creditpilot_preview_letter_review('owner_list');raise exception 'owner list exposed' using errcode='ZX001';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
 perform public.creditpilot_preview_onboarding_acknowledge('dev-2026-12-19-v1',true,true,true,true);
 d:=public.creditpilot_preview_letter_review('owner_get',null,null,r);
 if d->'selection_ids'<>'["ex1","ex2"]'::jsonb then raise exception 'exact selection lost';end if;
 if not exists(select 1 from jsonb_array_elements(public.creditpilot_preview_letter_review('owner_list')) e where e->>'id'=r::text) then raise exception 'missing owner queue row';end if;
 d:=public.creditpilot_preview_letter_review('reviewed',null,null,r);
 if d->>'status'<>'reviewed' then raise exception 'review not saved';end if;
 begin perform public.creditpilot_preview_letter_review('needs_changes',null,null,r);raise exception 'decision overwritten' using errcode='ZX001';exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 if public.creditpilot_preview_letter_review('mine')->0->>'status'<>'reviewed' then raise exception 'customer state not reflected';end if;
 execute 'reset role';
end $test$;
select 'PASS: preview gate, fixed IDs, deduplication, owner-only review, account isolation, status persistence; rollback' as outcome;
rollback;
