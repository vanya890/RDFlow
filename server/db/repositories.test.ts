import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AuditLogRepository,
  ConnectionRepository,
  PendingStateRepository,
  SessionRepository,
} from './repositories.ts';
import { createDatabase } from './schema.ts';

test('relational SQLite repositories enforce single-use state and foreign keys', () => {
  const db = createDatabase(':memory:');
  const connections = new ConnectionRepository(db);
  const pendingStates = new PendingStateRepository(db);
  const sessions = new SessionRepository(db);
  const logs = new AuditLogRepository(db);

  const conn = connections.upsert({
    mcpEndpoint: 'https://app.rdexec.app/mcp',
    resourceMetadataUrl:
      'https://app.rdexec.app/.well-known/oauth-protected-resource/mcp',
    protectedResource: {
      resource: 'https://app.rdexec.app/mcp',
      authorization_servers: ['https://app.rdexec.app/api/auth'],
      scopes_supported: ['devices:list'],
    },
    authorizationServerMetadataUrl:
      'https://app.rdexec.app/.well-known/oauth-authorization-server/api/auth',
    authorizationServer: {
      issuer: 'https://app.rdexec.app/api/auth',
      authorization_endpoint: 'https://app.rdexec.app/api/auth/oauth2/authorize',
      token_endpoint: 'https://app.rdexec.app/api/auth/oauth2/token',
      client_id_metadata_document_supported: true,
    },
    discoveredAt: new Date().toISOString(),
  });

  pendingStates.create({
    state: 'state-1',
    nonceHash: 'hash-1',
    codeVerifier: 'verifier-1',
    clientId: 'https://example.com/oauth/client-metadata.json',
    authMethod: 'none',
    mcpUrl: conn.mcpUrl,
    resourceUrl: conn.resourceUrl,
    authorizationEndpoint: conn.authorizationEndpoint,
    tokenEndpoint: conn.tokenEndpoint,
    issuer: conn.authServerIssuer,
    redirectUri: 'https://example.com/auth/callback',
    scope: 'devices:list',
    expiresAt: Date.now() + 60_000,
  });

  const consumed = pendingStates.consume('state-1');
  assert.ok(consumed);
  assert.equal(consumed.codeVerifier, 'verifier-1');
  // Single-use: second consume must return null
  assert.equal(pendingStates.consume('state-1'), null);

  sessions.save({
    id: 'sess-1',
    connectionId: conn.id,
    clientId: 'https://example.com/oauth/client-metadata.json',
    authMethod: 'none',
    accessToken: 'tok-abc',
    refreshToken: 'ref-xyz',
    tokenType: 'Bearer',
    scope: 'devices:list',
    mcpSessionId: null,
    userSub: 'user-1',
    userEmail: 'dev@example.com',
    userName: 'Dev User',
    expiresAt: Date.now() + 60_000,
  });

  sessions.updateMcpSessionId('sess-1', 'mcp-123');
  const loaded = sessions.getById('sess-1');
  assert.equal(loaded?.mcpSessionId, 'mcp-123');

  logs.append({
    sessionId: 'sess-1',
    method: 'tools/list',
    direction: 'mcp',
    statusCode: 200,
    durationMs: 42,
    requestJson: { jsonrpc: '2.0', method: 'tools/list' },
    responseJson: { tools: [] },
  });

  const recent = logs.listRecent(10);
  assert.equal(recent.length, 1);
  assert.equal(recent[0]?.method, 'tools/list');

  // Deleting session sets session_id to NULL on audit logs rather than failing FK
  sessions.delete('sess-1');
  assert.equal(sessions.getById('sess-1'), null);
  assert.equal(logs.listRecent(10).length, 1);

  db.close();
});
