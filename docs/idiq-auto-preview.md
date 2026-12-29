# IdentityIQ automatic enrollment matching — development preview

This change demonstrates the automated path with server-generated **fictional** event IDs, correlation references and membership fixtures. It does not send anything to IdentityIQ, accept real webhooks, create memberships, access reports, charge customers or modify existing real accounts.

## Try it
1. Sign in to the development portal with a verified account and acknowledge the current development agreement.
2. On the overview, choose **Run automatic link test**. The server generates a per-account reference, then simulates a matching event. The fictional association is saved without an owner review.
3. Choose **Replay test webhook** to verify that duplicate delivery cannot create another association.
4. Choose **Test unmatched webhook** to verify that a bogus correlation never creates a link.
5. In the restricted Owner Console, **Automatic enrollment monitoring** shows aggregate waiting, matched, exception and replay counts. The existing manual enrollment preview remains a fallback.

The private ledger stores only database-generated synthetic IDs. Customers can see their own status, not any reference or fixture identifier. Owners see aggregate counts. No browser can submit its own reference or member ID to the simulator. The database private processor checks the exact account/reference combination, serializes low-volume preview writes and prevents cross-account member reassignment. Neither a fictional match nor a preview acknowledgement is real permission to access a report.

## Validation
- Migration: `supabase/migrations/20261229014711_creditpilot_preview_idiq_auto_matching.sql`.
- Database regression: `tests/idiq-auto-preview.sql` creates temporary synthetic accounts only inside a transaction, exercises customer/owner permissions, missing acknowledgement, cross-account matching, replay and conflict handling, then rolls back. Run only in an authorized test environment.
- Frontend regression: `node --test tests/idiq-auto-preview.test.mjs`.

## What is still needed for the actual integration
Obtain the provider's supported webhook setup and signed sender-authentication specification, exact wire format, unique event identifier or deduplication contract, and retry semantics. Confirm whether hosted promotional enrollment can round-trip an opaque server-issued account correlation reference; if it cannot, use a provider-approved authenticated association mechanism or the documented enrollment API's external-reference option if enabled for this partnership. Never link accounts on email/name alone. Do not guess webhook authentication or accept a real callback until the contract is verified.

Before actual account linking, separately implement a production-only intake adapter, verified and replay-resistant event handling, secure membership storage, authorization/consent and revocation tracking, an exception workflow, and authenticated customer status lookup. Verify report access and explicit provider permission for AI processing separately. Do not use real account details or production credentials in this preview. Production fees, orders and report refresh are not part of enrollment matching.
