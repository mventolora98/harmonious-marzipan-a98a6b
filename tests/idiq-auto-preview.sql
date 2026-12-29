-- Run only in a transaction; synthetic auth records never persist.
begin;
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); o uuid:=gen_random_uuid();
begin
 perform set_config('cp_test.auto_a',a::text,true);
 perform set_config('cp_test.auto_b',b::text,true);
 perform set_config('cp_test.auto_c',c::text,true);
 perform set_config('cp_test.auto_o',o::text,true);
 insert into auth.users(id,email,email_confirmed_at,aud,role)
 values (a,a||'@example.invalid',now(),'authenticated','authenticated'),
 (b,b||'@example.invalid',now(),'authenticated','authenticated'),
 (c,c||'@example.invalid',now(),'authenticated','authenticated'),
 (o,o||'@example.invalid',now(),'authenticated','authenticated');
 insert into creditpilot_preview_private.acknowledgements(user_id,version,document_hashes)
 values(a,'dev-2026-12-19-v1','{}'::jsonb),(b,'dev-2026-12-19-v1','{}'::jsonb),(o,'dev-2026-12-19-v1','{}'::jsonb);
 insert into private.owner_members(user_id) values(o);
 if has_function_privilege('anon','public.creditpilot_preview_idiq_auto_customer(text)','execute')
    or has_function_privilege('authenticated','creditpilot_preview_private.idiq_auto_apply_fixture(uuid,uuid,uuid,uuid)','execute')
    or has_table_privilege('authenticated','creditpilot_preview_private.idiq_auto_preview_links','select')
    or has_table_privilege('authenticated','creditpilot_preview_private.idiq_auto_preview_events','insert') then
   raise exception 'Unexpected privilege';
 end if;
end $$;
set local role authenticated;
do $$
declare s jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('cp_test.auto_a'),true);
 s:=public.creditpilot_preview_idiq_auto_customer('status');
 if s->>'state'<>'not_started' then raise exception 'initial state'; end if;
 s:=public.creditpilot_preview_idiq_auto_customer('start');
 if s->>'state'<>'waiting' then raise exception 'start'; end if;
 s:=public.creditpilot_preview_idiq_auto_customer('start');
 if s->>'state'<>'waiting' then raise exception 'duplicate start'; end if;
 s:=public.creditpilot_preview_idiq_auto_customer('unmatched');
 if s->>'state'<>'waiting' or s->>'last_outcome'<>'unmatched' or (s->>'exception_count')::int<>1 then raise exception 'unmatched event'; end if;
 s:=public.creditpilot_preview_idiq_auto_customer('match');
 if s->>'state'<>'matched' or s->>'last_outcome'<>'matched' or s->>'matched_at' is null then raise exception 'automatic link'; end if;
 s:=public.creditpilot_preview_idiq_auto_customer('match');
 if s->>'state'<>'matched' or s->>'last_outcome'<>'duplicate' or (s->>'replay_count')::int<>1 then raise exception 'idempotent replay'; end if;
 begin perform public.creditpilot_preview_idiq_auto_owner(); raise exception 'customer accessed owner summary'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',current_setting('cp_test.auto_b'),true);
 s:=public.creditpilot_preview_idiq_auto_customer('status');
 if s->>'state'<>'not_started' then raise exception 'cross account leak'; end if;
 s:=public.creditpilot_preview_idiq_auto_customer('start');
 if s->>'state'<>'waiting' then raise exception 'other customer start'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('cp_test.auto_c'),true);
 begin perform public.creditpilot_preview_idiq_auto_customer('start'); raise exception 'missing acknowledgement accepted'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',current_setting('cp_test.auto_o'),true);
 s:=public.creditpilot_preview_idiq_auto_owner();
 if (s->>'waiting')::bigint<1 or (s->>'matched')::bigint<1 or (s->>'exceptions')::bigint<1 or (s->>'replays')::bigint<1 then raise exception 'owner aggregates'; end if;
end $$;
reset role;
do $$
declare a uuid:=current_setting('cp_test.auto_a')::uuid;
 b uuid:=current_setting('cp_test.auto_b')::uuid;
 l1 creditpilot_preview_private.idiq_auto_preview_links%rowtype;
 l2 creditpilot_preview_private.idiq_auto_preview_links%rowtype;
 result text;
begin
 select * into l1 from creditpilot_preview_private.idiq_auto_preview_links where user_id=a;
 select * into l2 from creditpilot_preview_private.idiq_auto_preview_links where user_id=b;
 result:=creditpilot_preview_private.idiq_auto_apply_fixture(b,gen_random_uuid(),l1.correlation_ref,gen_random_uuid());
 if result<>'unmatched' then raise exception 'cross-user correlation accepted'; end if;
 result:=creditpilot_preview_private.idiq_auto_apply_fixture(b,gen_random_uuid(),l2.correlation_ref,l1.linked_fixture);
 if result<>'conflict' then raise exception 'duplicate membership accepted'; end if;
 result:=creditpilot_preview_private.idiq_auto_apply_fixture(a,l1.fixture_event,l1.correlation_ref,gen_random_uuid());
 if result<>'conflict' then raise exception 'altered replay accepted'; end if;
 if exists(select 1 from creditpilot_preview_private.idiq_auto_preview_links where user_id=b and linked_fixture is not null) then raise exception 'incorrect mapping'; end if;
 if not exists(select 1 from creditpilot_preview_private.idiq_auto_preview_links where user_id=a and linked_fixture=l1.linked_fixture) then raise exception 'existing match overwritten'; end if;
end $$;
select 'All synthetic database checks passed; rolling back fixtures' as result;
rollback;
