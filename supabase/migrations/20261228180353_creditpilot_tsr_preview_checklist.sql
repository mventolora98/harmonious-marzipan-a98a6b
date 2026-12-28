alter table public.creditpilot_compliance_preview_events
 drop constraint creditpilot_compliance_preview_events_task_key_check,
 add constraint creditpilot_compliance_preview_events_task_key_check
 check (task_key in ('bond','state_scope','consumer_rights','contract','cancellation','authorization','privacy_security','dispute_quality','billing','vendor_review','marketing','legal_review','tsr_channels','tsr_calls','tsr_disclosures','tsr_recordkeeping','tsr_billing','tsr_referrals'));
