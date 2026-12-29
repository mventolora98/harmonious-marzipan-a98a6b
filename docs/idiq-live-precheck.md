# IdentityIQ owner production connection precheck

This development-branch change is an implementation and synthetic test, not a production launch. It does not enable live report retrieval or AI analysis.

## What the endpoint does

An authenticated POST to `/api/idiq-live-precheck` (no body or query parameters) verifies the signed-in user, requires the exact authorized owner account and owner role, authenticates the partner, requests the mapped member token, and checks existing report metadata. It returns only a coarse availability/denial status, not provider response data, IDs or tokens. No report is ordered, refreshed, downloaded or stored, and no new membership is created. A metadata result alone does not prove current ShareView consent or complete report access.

## Release prerequisites (do not enable until all are verified)

- IdentityIQ confirms production access, the existing membership's association with the partner, bureau verification, and active ShareView authorization.
- Complete the applicable provider stage testing, legal review and security review; preview acknowledgements do not constitute real consumer authorization.
- Obtain and document authorization for the one specified owner test account; disable the precheck immediately if authorization is withdrawn.
- On the approved production deployment only, configure the following as server-only Netlify Functions environment variables. Never commit or publish actual values:
  - `IDIQ_PRODUCTION_HOST`: approved production hostname.
  - `IDIQ_PROD_PARTNER_ID` and `IDIQ_PROD_PARTNER_SECRET`: production credentials, never staging credentials.
  - `IDIQ_LIVE_OWNER_USER_ID`: verified Supabase owner user ID.
  - `IDIQ_LIVE_OWNER_MEMBERSHIP_NO`: provider-confirmed existing membership, associated with that authenticated owner.
  - `IDIQ_LIVE_OWNER_AUTHORIZATION_CONFIRMED`: set true only after documenting current specific authorization.
  - `IDIQ_LIVE_PRECHECK_APPROVED`: set true only following approval of this specific production precheck.
  - Existing server-side Supabase settings must also be present.
- Redeploy only after these steps. Do not copy production credentials to previews.
- A production portal control is intentionally not added during the development review. Test access should be wired to verified owner UI only when the production review permits it. A denial is not a reason to retry against a different member or environment.

## Tests

`node --test tests/idiq-live-precheck.test.mjs`

The tests inject mock responses. They do not contact IdentityIQ or access real consumer information.

## Subsequent implementation

After precheck and provider approval, implement the authorized report viewer and consent lifecycle, securely associate each permitted membership with the correct customer, and verify cross-account denial, revocation, report handling/retention and provider permission for any AI processing before enabling live services.
