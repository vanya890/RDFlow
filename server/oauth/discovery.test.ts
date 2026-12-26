import assert from 'node:assert/strict';
import test from 'node:test';
import { validateCimdClientIdUrl } from './cimd.ts';
import {
  buildAuthServerWellKnownCandidates,
  buildProtectedResourceWellKnownCandidates,
  parseWwwAuthenticateHeader,
  validateExternalHttpsUrl,
} from './discovery.ts';

test('validateExternalHttpsUrl blocks HTTP, loopback, private IPs, and metadata endpoints', () => {
  assert.throws(() => validateExternalHttpsUrl('http://rdexec.app/mcp'));
  assert.throws(() => validateExternalHttpsUrl('https://localhost:3000/mcp'));
  assert.throws(() => validateExternalHttpsUrl('https://127.0.0.1/mcp'));
  assert.throws(() => validateExternalHttpsUrl('https://169.254.169.254/latest/meta-data'));
  assert.throws(() => validateExternalHttpsUrl('https://10.0.0.5/mcp'));
  assert.throws(() => validateExternalHttpsUrl('https://192.168.1.1/mcp'));
  assert.throws(() => validateExternalHttpsUrl('https://user:pass@rdexec.app/mcp'));

  const valid = validateExternalHttpsUrl('https://app.rdexec.app/mcp');
  assert.equal(valid.toString(), 'https://app.rdexec.app/mcp');
});

test('parseWwwAuthenticateHeader extracts resource_metadata and scope', () => {
  const header =
    'Bearer resource_metadata="https://app.rdexec.app/.well-known/oauth-protected-resource/mcp", scope="devices:list files:read"';
  const parsed = parseWwwAuthenticateHeader(header);
  assert.equal(
    parsed.resourceMetadataUrl,
    'https://app.rdexec.app/.well-known/oauth-protected-resource/mcp',
  );
  assert.equal(parsed.scope, 'devices:list files:read');
});

test('buildProtectedResourceWellKnownCandidates orders path-specific URL first', () => {
  const candidates = buildProtectedResourceWellKnownCandidates(
    new URL('https://app.rdexec.app/mcp'),
  );
  assert.deepEqual(candidates, [
    'https://app.rdexec.app/.well-known/oauth-protected-resource/mcp',
    'https://app.rdexec.app/.well-known/oauth-protected-resource',
  ]);
});

test('buildAuthServerWellKnownCandidates handles issuer path /api/auth', () => {
  const candidates = buildAuthServerWellKnownCandidates(
    new URL('https://app.rdexec.app/api/auth'),
  );
  assert.deepEqual(candidates, [
    'https://app.rdexec.app/.well-known/oauth-authorization-server/api/auth',
    'https://app.rdexec.app/api/auth/.well-known/oauth-authorization-server',
    'https://app.rdexec.app/api/auth/.well-known/openid-configuration',
  ]);
});

test('validateCimdClientIdUrl requires https URL with non-root path and no fragment', () => {
  assert.throws(() => validateCimdClientIdUrl('https://example.com'));
  assert.throws(() => validateCimdClientIdUrl('https://example.com/client.json#frag'));
  assert.equal(
    validateCimdClientIdUrl('https://example.com/oauth/client-metadata.json'),
    'https://example.com/oauth/client-metadata.json',
  );
});
