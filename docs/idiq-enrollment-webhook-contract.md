# IdentityIQ enrollment callback readiness (development only)

The tokenized integration guide, section 10, describes membership notification after enrollment: first name, last name, email, membership number and optional partner ID. It does not specify how to verify the sender or how to associate hosted promotional enrollment with a particular signed-in CreditPilot account. Section 4.1 describes an external customer reference for eligible API enrollment integrations, but the guide does not document round-tripping that reference in the hosted promotional link.

## Required provider confirmation

- The supported process for registering separate staging and production webhook URLs, an exact example of the wire payload and content type, and which fields are mandatory.
- The sender authentication method, including signature/header format, algorithm, key provisioning/rotation, replay protection, event identifier, retry schedule and expected HTTP responses.
- Whether the existing hosted promotional enrollment link can carry an opaque, server-issued customer reference and return it in an authenticated event. If not, request an approved authenticated association flow (or confirmation that the eligible API enrollment external-reference flow is enabled for this partner).
- A fictional staging fixture and delivery test for enrollment, retries, failures and active/revoked ShareView authorization.

Never match accounts by name or email alone; a successful partner token does not establish the customer's identity or consent.

## Reserved callback

GET /api/idiq-stage-enrollment-webhook reports readiness on the development branch hostname only. POST always rejects with 503, never parses the request body, never writes data and does not initiate enrollment, report retrieval or charges. All other deploy contexts return 404. Do not register this endpoint for actual event delivery while it is disabled.

The accompanying core is transport-independent, not a purported provider signature verifier. It generates random opaque pending references and creates keyed event/membership indices and encrypted membership records *after* a trusted adapter authenticates and normalizes the event. The atomic storage adapter has not been implemented against the live database. It must transactionally check reference ownership, expiry, expected environment/partner, uniqueness, and idempotency before persisting a match. Pending references must be created only by an authenticated, authorized server flow. A per-account uniqueness and explicit re-link/revocation policy is required. Never log or return raw webhook bodies, membership IDs, or authorization credentials. The internal field names, limits and key management are provisional until the vendor contract and security review are complete.

Regression: node --test tests/idiq-enrollment-link-contract.test.mjs. Uses an invented mock signature and in-memory ledger rather than real IDIQ notifications or a transactional database. Does not verify provider delivery, consent, report access or deployment. Existing promotional link and production behavior remain unchanged.

## Activation gates

Implement and test the real authenticated transport and transactional persistence in staging; demonstrate duplicate/replayed events, expired refs, wrong partner, cross-account conflicts and revoked authorization. Verify provider-supported customer authorization, ShareView consent and revocation, and permitted report/AI usage separately. Section 5 describes TransUnion report API data; section 8 describes a three-bureau viewer, not a guarantee of structured three-bureau data for analysis. Production access is a separately reviewed release; production keys must be rotated if exposed and kept out of all previews. No real customer data should be sent to the readiness endpoint.
