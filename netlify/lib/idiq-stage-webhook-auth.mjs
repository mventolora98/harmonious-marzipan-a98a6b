// Stage-only, unwired review candidate. IDIQ confirmed the x-api-key header
// for a partner-generated webhook secret. This is NOT a body signature.
import { timingSafeEqual } from 'node:crypto';

// Our chosen secret encoding: 32 independently generated random bytes, base64url.
// This is a local provisioning choice, not a claimed IDIQ format requirement.
function isCanonicalSecret(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === 32 && decoded.toString('base64url') === value;
}

export function createStageWebhookAuthenticator({ secret, environment } = {}) {
  if (environment !== 'stage' || !isCanonicalSecret(secret)) {
    throw new Error('invalid_stage_webhook_configuration');
  }
  const expected = Buffer.from(secret, 'ascii');
  // Only accept native server Request headers. Multiple values combined by the
  // Headers API contain a comma and are rejected by the canonical format check.
  // Do not log, echo, persist, or return the supplied header or expected secret.
  return function authenticate(headers) {
    if (!(headers instanceof Headers)) return false;
    const supplied = headers.get('x-api-key');
    if (!isCanonicalSecret(supplied)) return false;
    return timingSafeEqual(expected, Buffer.from(supplied, 'ascii'));
  };
}
