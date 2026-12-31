# IdentityIQ dependency — planned live credit repair services

An active, verified, authorized IdentityIQ membership and an available authorized report are prerequisites for the planned automated credit repair workflow. Merely clicking the promotional enrollment link or signing into the provider is not proof of connection. The free development preview, account access and support must remain available without purchase.

## Implementation and launch gates (pending)

- Verify membership association server-side using the provider-approved tokenized enrollment/linking workflow. Do not rely on email-only matching or identity assertions from the client.
- If IDIQ permits linking an existing active membership, use that path without duplicate purchase.
- Confirm active membership, current explicit ShareView consent, authorized report availability and applicable service eligibility before activating the workflow; pause report access when consent or membership lapses, and preserve consumer cancellation and support access.
- Complete fictional stage cases and receive provider production approval for the specific operations. Partner authentication alone is not customer report authorization.
- The standard API returns TransUnion data; the MFE displays three-bureau reports. Do not assume MFE display authorizes extracting or processing all three bureaus' data.
- Have counsel review the required paid third-party subscription, affiliate compensation, all contract payment disclosures, service and cancellation timing, and applicable advance-fee restrictions (including CROA, applicable TSR and state law). Do not make a purchase a condition of signing up for a free preview or enable paid live enrollment before review. Confirm any provider restrictions on existing membership coverage and the required plan.

References for attorney review:
- 15 USC 1679b: https://www.law.cornell.edu/uscode/text/15/1679b
- NC General Statutes, Chapter 66 Article 30: https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/ByArticle/Chapter_66/Article_30.html

This change is customer-facing messaging and planning only. Existing versioned preview terms, authentication and live-service guards are unchanged. This document is not legal clearance.
