# Tokenized JSON enrollment — stage-only review candidate

IDIQ's partner team recommended the tokenized JSON Enrollment API on December 30, 2026. The partner guide (§§3–4) specifies partner token then enrollment, with `MembershipNo` returned on success. The direct response can be associated with the initiating, server-verified account without a webhook carrying a customer reference. `ExtCustomerRefNo` is documented as conditional; this candidate omits it unless IDIQ confirms it for this partner. Bureau verification is never bypassed. The current promotional enrollment link is unchanged.

## Current actual staging blocker (December 30)

A read-only status/count query on the existing hosted `creditpilot_preview_private.idiq_stage_run` ledger found one fixture in `reconciliation_required`. It did not read the fixture, member identifiers, ciphertext or customer records. The prior test request could have succeeded upstream without a usable local receipt. Do not retry, reset or bypass this state with a different fixture ID. Ask IDIQ to reconcile that attempt in Stage and confirm whether a membership was created. If one exists, obtain a securely provisioned, provider-confirmed fictional membership and approved recovery procedure; otherwise request explicit permission for a fresh fixture and test attempt. No new request was sent to IDIQ in this work.

## What this candidate does

- Requires stable, server-verified account and provider-approved **fictional Stage** fixture, with a positive prior-enrollment clearance from a trusted resolver. No browser-entered identity data, member numbers, offer/plan overrides, consent or provider credentials are accepted by an HTTP endpoint; there is no such endpoint yet.
- Obtains a partner token, commits a per-account/per-fixture claim before any enrollment request, and sends the single Stage enrollment request with fixed server-configured plan and offer. There are no automatic retries or redirects. A new attempt cannot be created for an already claimed account or fixture within the ledger.
- Associates a valid returned membership number only with that initiating account and attempt; stores an account/attempt-bound authenticated ciphertext and keyed membership digest. A second account cannot claim that membership. It never uses name/email matching. No raw personal details or tokens are persisted in this ledger.
- Marks ambiguous results or failures for reconciliation, including failure to save an externally created membership. If acknowledgement of a successful local commit is lost, the original binding remains. A crash before or after the provider request leaves the claimed row locked. There is no reset/retry implementation.
- Account status returns codes only. Membership association is **not** ShareView consent, bureau authentication, entitlement, or report access. No customer-facing enrollment, payments, report reads, refreshes, report ordering or AI processing is enabled.

## Test locally

From repository root:

```
cd tests/idiq-ledger-db
npm ci --ignore-scripts
node --test api-enrollment.test.mjs
```

The existing pinned PGlite package runs a local PostgreSQL database with fictional accounts. The provider HTTP transport is simulated; no real network calls or hosted DB writes. The 17 tests cover roles/RLS, stage isolation, actual SQL claims and binding, concurrent calls on the local connection, cross-account duplicate member and fixture checks, wrong attempt completion, authorization changes, optional external reference, and uncertain provider/storage outcomes. Single-connection PGlite is not a distributed concurrency or live-provider test.

## Release gates

1. Reconcile the actual prior Stage fixture with IDIQ, confirm new fixture/approved recovery path and exact provider contract, plus permitted use and consent requirements. Confirm if the conditional external reference field is enabled. Do not match by personal information alone.
2. Build and review a trusted session/fixture authorization resolver and a restricted runtime DB role with transaction-per-operation semantics. The SQL under `supabase/review/` is not an automatic migration and grants no public, authenticated or service_role access. The current resolver and query are explicit dependencies, not live wiring. Tie the new ledger to the old stage-run and pending/binding ledgers (or retire competing paths) so uniqueness and the existing unresolved attempt are enforced across **all** paths. The clearance boolean is not a user flag; the future server adapter must prove it and prevent racing paths. The candidate is intentionally not activated.
3. Review data lifecycle, key provisioning and rotation, account deletion policy (FK restricts deletion while an attempt exists), reconciliation access, stage environment isolation and real parallel-connection behavior. No retained SSN or contact data in this candidate's ledger; actual intake of real consumer data must receive a separate privacy/security review and explicit enrollment/terms consent. This candidate does not implement production intake or cancel/revoke workflows.
4. Test actual Stage enrollment, identity verification, ShareView, authorized existing-report read and revocation using only provider-confirmed fictional data. Section 5 returns TransUnion structured data; MFE is a three-bureau display, not proof of structured three-bureau analysis rights.
5. Webhook transport remains separately disabled pending exact wire-format/retry/deduplication and provisioning contract; the confirmed `x-api-key` header is implemented in the unwired verifier. Register only a tested HTTPS endpoint with separate secrets exchanged through a secure channel.
6. Complete partner approval, credential rotation where exposed, security and legal review before live customer activation. No change to production services or the current promotional link.
