import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCodeChallengeS256,
  constantTimeEqualHex,
  generateCodeVerifier,
  sha256Hex,
} from './pkce.ts';

test('RFC 7636 Appendix B S256 code_challenge test vector matches', () => {
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const expected = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
  assert.equal(computeCodeChallengeS256(verifier), expected);
});

test('generateCodeVerifier produces RFC 7636 compliant base64url string >= 43 chars', () => {
  const v1 = generateCodeVerifier();
  const v2 = generateCodeVerifier();
  assert.ok(v1.length >= 43 && v1.length <= 128);
  assert.match(v1, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(v1, v2);
});

test('constantTimeEqualHex compares SHA-256 digests safely', () => {
  const h1 = sha256Hex('nonce-123');
  const h2 = sha256Hex('nonce-123');
  const h3 = sha256Hex('nonce-456');
  assert.equal(constantTimeEqualHex(h1, h2), true);
  assert.equal(constantTimeEqualHex(h1, h3), false);
});
