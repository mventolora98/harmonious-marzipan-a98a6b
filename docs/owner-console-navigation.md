# Owner console navigation and session lifecycle

Development draft only. No production deployment or database migration is part of this change.

- Fifteen shortcuts are available when their matching panels are visible to a verified owner. Navigation does not trigger integration actions. Leaving the report-viewer section closes the staging MFE.
- Directory, feedback and referral reads are scoped to the current owner's console lifecycle; late responses are ignored after leaving that lifecycle. Account changes and exit clear the affected UI. Failed directory refresh closes the owner workspace rather than retaining stale data.
- These are additional client-side guards; server-side owner authorization is still required and unchanged. No roles are granted here.
- No IdentityIQ credentials, real consumer enrollments, credit report retrieval, automated dispute delivery or production service flags are changed.

Verification: `node --test tests/owner-console-navigation.test.mjs tests/signup-verification.test.mjs tests/password-reset-feedback.test.mjs` passed 30 tests locally using mocked DOM and authentication/provider calls. Inline module syntax check passed. Actual browser/mobile rendering and end-to-end authenticated operation remain to be verified; Chromium was unavailable locally. Provider reconciliation of the earlier staging enrollment remains outstanding. Do not treat this as a production authorization, provider acceptance test, or comprehensive security audit.
