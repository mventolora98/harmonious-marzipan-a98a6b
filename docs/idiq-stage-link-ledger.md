# Stage membership association ledger (review candidate)

This candidate implements the missing transactional storage interface of the
existing enrollment-link core. It is intentionally located in
`supabase/review/`, **not** in automatic migrations. No SQL was applied to
the hosted project. No routes use the adapter; the real webhook still rejects
POST while the provider's authentication and correlation contract is unresolved.

## Behavior

- A verified eligible account can receive a random opaque reference from the
  server. Only its digest is persisted; replacement cancels the prior reference.
- A stage callback must first pass a trusted provider-specific authentication
  adapter (not included here). The existing core encrypts the member identifier
  and computes keyed digests. The adapter stores a match only for a current
  unexpired reference in the expected stage/partner scope.
- The database serializes staging mutations, enforces unique account and member
  matches, and records a keyed event fingerprint for idempotency. A conflicting
  event cannot overwrite the original association. Match and event writes are
  one transaction; failure rolls back both.
- Future account-scoped status returns a state only; no member ID, token,
  ciphertext, reference digest or report information is exposed.
- Verified users can revoke their own matching state even if service eligibility
  has ended. Revocation cancels pending references, erases the encrypted member
  value, and reserves its keyed digest against automatic reassignment. A repeat
  event can be recognized as a duplicate but never reactivates a revoked link.
- No report authorization, consent, billing, live enrollment, or report access is
  granted by a match. All production inputs are rejected.

## Test locally

Run from repository root:

```
cd tests/idiq-ledger-db
npm ci --ignore-scripts
npm test
```

The pinned embedded PostgreSQL engine starts with fictional auth users and
mock roles. The test signature is intentionally fictional, not an IDIQ
signature implementation. Tests exercise the SQL and Node storage adapter
together, including grants, replay, ownership, expiry, status, revocation, and
transaction rollback. They do not use hosted databases or network calls.
The hosted auth.users column types were checked read-only for compatibility.
The single-connection local test does not simulate distributed concurrent load.

## Activation requirements

- Provider-confirmed webhook authentication, replay semantics, delivery payload
  and correlation reference round-trip for the approved enrollment workflow.
  A test event and staging membership must come from the provider.
- Authoritative server session verification and enrollment eligibility, plus
  support for account cancellation after eligibility ends.
- Design and review a restricted runtime database role, connection provisioning,
  and migrations in a separately authorized testing environment. Existing client
  roles, including service_role, cannot use these private tables/functions.
- Review key rotation/retention and deletion/re-link semantics: keyed digests
  remain reserved while a revoked record exists, and auth user deletion currently
  cascades the account's pending/binding rows; the event ledger needs a documented
  retention schedule. No production key or real member identifier is stored.
- Test real concurrent delivery, cross-session auth, staging provider callbacks,
  provider-managed ShareView consent and access revocation, and the report probe
  separately before any customer release.
- Final production security and attorney review, rotation of any exposed keys,
  and provider-approved access/processing terms.

No customer data, production credentials, changes to hosted schema, or real
enrollment callbacks are needed for this draft.
