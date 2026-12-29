# Production partner authentication diagnostic

This isolated production route at `/owner-identityiq-test` is for verified CreditPilot AI owners only. It uses the existing owner access RPC and public Supabase anon key (no service-role key). Sign-in tokens are memory-only. Credentials must be supplied via `IDIQ_PROD_PARTNER_ID` and `IDIQ_PROD_PARTNER_SECRET` in the production Functions environment. Configuration checks do not call IDIQ. The single test calls the production partner-token endpoint, discards the token, and returns only a bounded status code. No consumer enrollments, membership tokens, credit reports, report orders, refreshes, payments, or customer access are enabled. The public landing page is unchanged. Staging enrollment reconciliation and authorized membership/report tests remain separate launch gates.

Run tests with `node --test tests/idiq-production-partner-auth.test.mjs`.
