# IdentityIQ enrollment callback readiness (development only)

The tokenized integration guide, section 10, describes membership notification after enrollment: first name, last name, email, membership number and optional partner ID. It does not specify how to verify the sender or how to associate hosted promotional enrollment with a particular signed-in CreditPilot account. Section 4.1 describes an external customer reference for eligible API enrollment integrations, but the guide does not document round-tripping that reference in the hosted promotional link.

## Provider clarification (December 30, 2026)

The partner contact confirmed via email that Stage and Production callbacks carry a partner-generated shared secret in the `x-api-key` request header. CreditPilot AI must supply an HTTPS endpoint and a securely generated webhook secret. This is a shared bearer credential, **not** a documented per-message signature; the header by itself does not prevent replay or authenticate a specific body. Use separate independently generated secrets for each environment; our candidate accepts a 32-byte random base64url secret and compares it in constant time. Confirm the encoding and secure provisioning channel with IDIQ before exchanging keys. No real secret has been generated or provisioned for this draft.

The contact also confirmed the documented payload includes membership number, event type, first name, last name and email, but not a custom customer reference. Whether the promotional link can round-trip an opaque reference remains unanswered. The recommended alternative is the tokenized JSON enrollment API: partner token, enrollment response containing membership number, account association in the initiating authenticated session, member token and ShareView authorization before report retrieval. This is a recommendation, not verified enrollment, permission to process payment, or permission to retrieve a report without current customer consent. No switch from the existing promotional link has been made.

The new `netlify/lib/idiq-stage-webhook-auth.mjs` is a standalone, unregistered header verifier for Stage; test with `node --test tests/idiq-stage-webhook-auth.test.mjs`. It has no body parser, database, network calls, route registration or production mode. The existing reserved callback remains disabled. The existing ledger tests use the older fictional signature fixture; those tests do not establish that IDIQ uses signatures.

## Remaining provider confirmation

- The supported process for registering separate staging and production webhook URLs, an exact example of the wire payload and content type, and which fields are mandatory.
- Secure provisioning/rotation of the confirmed shared header key, replay semantics, stable event identifier (or documented deduplication semantics), retry schedule and expected HTTP responses.
- Whether the existing hosted promotional enrollment link can carry an opaque, server-issued customer reference and return it in an authenticated event. If not, request an approved authenticated association flow (or confirmation that the eligible API enrollment external-reference flow is enabled for this partner).
- A fictional staging fixture and delivery test for enrollment, retries, failures and active/revoked ShareView authorization.

Never match accounts by name or email alone; a successful partner token does not establish the customer's identity or consent.

## Reserved callback

GET /api/idiq-stage-enrollment-webhook reports readiness on the development branch hostname only. POST always rejects with 503, never parses the request body, never writes data and does not initiate enrollment, report retrieval or charges. All other deploy contexts return 404. Do not register this endpoint for actual event delivery while it is disabled.

The accompanying core is transport-independent, not a purported provider wire-format verifier. It generates random opaque pending references and creates keyed event/membership indices and encrypted membership records *after* a trusted adapter authenticates and normalizes the event. The atomic storage adapter has not been implemented against the live database. It must transactionally check reference ownership, expiry, expected environment/partner, uniqueness, and idempotency before persisting a match. Pending references must be created only by an authenticated, authorized server flow. A per-account uniqueness and explicit re-link/revocation policy is required. Never log or return raw webhook bodies, membership IDs, or authorization credentials. The internal field names, limits and key management are provisional until the vendor contract and security review are complete.

Regression: node --test tests/idiq-enrollment-link-contract.test.mjs. Uses an invented mock signature and in-memory ledger rather than real IDIQ notifications or a transactional database. Does not verify provider delivery, consent, report access or deployment. Existing promotional link and production behavior remain unchanged.

## Activation gates

Implement and test the real authenticated transport and transactional persistence in staging; demonstrate duplicate/replayed events, expired refs, wrong partner, cross-account conflicts and revoked authorization. Verify provider-supported customer authorization, ShareView consent and revocation, and permitted report/AI usage separately. Section 5 describes TransUnion report API data; section 8 describes a three-bureau viewer, not a guarantee of structured three-bureau data for analysis. Production access is a separately reviewed release; production keys must be rotated if exposed and kept out of all previews. No real customer data should be sent to the readiness endpoint.
