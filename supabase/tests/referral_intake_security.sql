begin;
-- Transactional synthetic fixture, never retained.
do $test$ begin
  if (select rolcanlogin or rolbypassrls or rolsuper from pg_roles where rolname='creditpilot_referral_writer') then raise exception 'Writer has elevated rights'; end if;
  if has_table_privilege('creditpilot_referral_writer','public.creditpilot_referral_inquiries','SELECT,UPDATE,DELETE,TRUNCATE') then raise exception 'Writer may read/change records'; end if;
  if has_column_privilege('creditpilot_referral_writer','public.creditpilot_referral_inquiries','status','INSERT') then raise exception 'Writer may supply status'; end if;
  if has_schema_privilege('creditpilot_referral_writer','creditpilot_referral_private','CREATE') then raise exception 'Writer may create functions'; end if;
  if pg_has_role('anon','creditpilot_referral_writer','MEMBER') or pg_has_role('authenticated','creditpilot_referral_writer','MEMBER') then raise exception 'Caller can assume writer role'; end if;
  if (select prosecdef from pg_proc where oid='public.creditpilot_submit_referral(text,text,text,text,boolean)'::regprocedure) then raise exception 'Public wrapper is elevated'; end if;
end $test$;
set local role anon;
do $test$ declare new_id uuid; begin
  new_id:=public.creditpilot_submit_referral('QA_Preview','Synthetic Tester','CP-QA@example.invalid','fictional regression only',true);
  if new_id is null then raise exception 'Anonymous submission failed'; end if;
  begin perform public.creditpilot_submit_referral('qa_preview','Synthetic Tester','CP-QA@example.invalid',null,false); raise exception 'Missing consent accepted'; exception when raise_exception then if SQLERRM <> 'Consent is required' then raise; end if; end;
  begin perform public.creditpilot_submit_referral('qa_preview','Synthetic Tester','not-an-email',null,true); raise exception 'Invalid email accepted'; exception when raise_exception then if SQLERRM <> 'Invalid email' then raise; end if; end;
  begin perform 1 from public.creditpilot_referral_inquiries limit 1; raise exception 'Anon can read'; exception when insufficient_privilege then null; end;
  begin insert into public.creditpilot_referral_inquiries(referral_code,contact_name,contact_email,consent) values('qa_preview','Synthetic Tester','cp-qa@example.invalid',true); raise exception 'Anon can insert directly'; exception when insufficient_privilege then null; end;
  begin update public.creditpilot_referral_inquiries set status='closed' where id=new_id; raise exception 'Anon can edit'; exception when insufficient_privilege then null; end;
  begin delete from public.creditpilot_referral_inquiries where id=new_id; raise exception 'Anon can delete'; exception when insufficient_privilege then null; end;
end $test$;
reset role;
set local role authenticated;
do $test$ declare new_id uuid; begin
  new_id:=public.creditpilot_submit_referral('qa_preview','Synthetic Tester','CP-QA-2@example.invalid',null,true);
  if new_id is null then raise exception 'Authenticated submission failed'; end if;
  begin perform 1 from public.creditpilot_referral_inquiries limit 1; raise exception 'Authenticated can read'; exception when insufficient_privilege then null; end;
  begin update public.creditpilot_referral_inquiries set status='closed' where id=new_id; raise exception 'Authenticated can edit'; exception when insufficient_privilege then null; end;
  begin delete from public.creditpilot_referral_inquiries where id=new_id; raise exception 'Authenticated can delete'; exception when insufficient_privilege then null; end;
end $test$;
reset role;
do $test$ begin
  if not exists(select 1 from public.creditpilot_referral_inquiries where referral_code='qa_preview' and contact_email='cp-qa@example.invalid' and status='new' and consent) then raise exception 'Expected normalized referral not stored'; end if;
end $test$;
select 'PASS: limited writer privileges, public RPC compatibility, validation and isolation' as result;

rollback;
