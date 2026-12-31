# Existing-report readiness probe (development candidate)
 
The partner authentication diagnostic has returned success in production. This
does not authorize access to any consumer account. This candidate adds a
standalone server library for the *next* integration test and is deliberately
not registered as a function, webhook, browser endpoint or scheduled process.
 
The test sequence checks a server-verified account and an authorized binding,
acquires fresh partner and member tokens, checks the member status and expected
partner effort, reads existing report metadata and (only if an existing report
is present) probes the existing report read-only. It revalidates the binding
between calls and before returning. The provider must enforce its own bureau
verification and current report-sharing authorization on report retrieval.
 
The library returns only a status code and, for a successful probe, the
single-bureau source. It does not persist or return report contents,
membership IDs, tokens or metadata; it does not order, refresh, enroll, charge,
send any data to AI, or display a consumer report. A nonempty JSON result is not
validation of a production report schema. No integration credentials or real
membership numbers are in the candidate.
 
## Test
 
Run from the repository root:
 
`node --test tests/idiq-member-readiness.test.mjs`
 
Tests use an injected fictional transport and fictional account binding.
No live requests are made, even when testing the production host route.
 
## Remaining release gates
 
- Integrate a real authenticated, server-only binding resolver. A provider
  supported account-linking mechanism must durably associate the correct
  customer and membership. The existing promotional link cannot be correlated
  by name/email alone. Validate sender authenticity and anti-replay before
  accepting an enrollment callback; exact wire contract still required.
- Confirm authorized test membership, bureau verification and ShareView
  requirements with the provider and exercise the full sequence in staging.
- Confirm permitted use, access, revocation and data processing with the
  provider; separately verify three-bureau viewer and structured report scope.
- Implement and audit access control, encrypted storage, retention, rate
  limits, authorization invalidation and a release gate before exposure.
- Rotate previously exposed partner credentials and verify production
  authentication again. Do not reuse production keys in preview environments.
- Have counsel review actual customer workflows and disclosures before launch.
 
This is not a live report-access implementation. Existing pages, production
diagnostic, database, promotional link and service flags remain unchanged.
