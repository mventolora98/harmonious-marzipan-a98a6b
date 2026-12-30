import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createStageWebhookAuthenticator } from '../netlify/lib/idiq-stage-webhook-auth.mjs';

const key = () => randomBytes(32).toString('base64url');
const fixture = () => {
  const secret = key();
  return { secret, auth: createStageWebhookAuthenticator({ secret, environment: 'stage' }) };
};

test('accepts the exact shared key in the provider-confirmed header, case insensitive header name', () => {
  const { secret, auth } = fixture();
  assert.equal(auth(new Headers({ 'X-API-Key': secret })), true);
});
test('missing or unrelated authentication headers fail closed', () => {
  const { secret, auth } = fixture();
  for (const headers of [new Headers(), new Headers({ Authorization: `Bearer ${secret}` }), new Headers({ 'x-partner-secret': secret }), null, { 'x-api-key': secret }]) {
    assert.equal(auth(headers), false);
  }
});
test('a different valid key cannot authenticate the callback', () => {
  const { auth } = fixture();
  assert.equal(auth(new Headers({ 'x-api-key': key() })), false);
});
test('malformed and duplicate values are rejected', () => {
  const { secret, auth } = fixture();
  for (const value of ['', 'x', `Bearer ${secret}`, `${secret}=`, `${secret},${secret}`, `${secret}x`]) {
    assert.equal(auth(new Headers({ 'x-api-key': value })), false);
  }
  const duplicated = new Headers();
  duplicated.append('x-api-key', secret);
  duplicated.append('x-api-key', secret);
  assert.equal(auth(duplicated), false);
});
test('configuration requires stage and a canonical 256-bit secret with no fallback', () => {
  for (const cfg of [{}, {secret:key()}, {environment:'production',secret:key()}, {environment:'stage'}, {environment:'stage',secret:'short'}, {environment:'stage',secret:'A'.repeat(42)+'B'}]) {
    assert.throws(() => createStageWebhookAuthenticator(cfg), /^Error: invalid_stage_webhook_configuration$/);
  }
});
test('separate configured secrets stay isolated; rotating the stage key rejects the old one', () => {
  const old = fixture(), current = fixture();
  assert.equal(current.auth(new Headers({'x-api-key':old.secret})),false);
  assert.equal(current.auth(new Headers({'x-api-key':current.secret})),true);
});
test('matching a key authenticates the sender only; it never parses or authorizes report or member data', () => {
  const {secret,auth}=fixture();
  const req=new Request('https://example.invalid/webhook',{method:'POST',headers:{'x-api-key':secret},body:'fictional payload, deliberately not JSON'});
  assert.equal(auth(req.headers),true);
  assert.equal(req.bodyUsed,false);
});
