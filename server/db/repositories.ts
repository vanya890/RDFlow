import type { DatabaseSync } from 'node:sqlite';
import type {
  AuditLogEntry,
  AuthorizationServerMetadata,
  CimdAuthMethod,
  DiscoveryResult,
  ProtectedResourceMetadata,
} from '../../shared/types.ts';

export interface StoredConnection {
  readonly id: number;
  readonly mcpUrl: string;
  readonly resourceUrl: string;
  readonly resourceMetadataUrl: string;
  readonly authServerIssuer: string;
  readonly authServerMetadataUrl: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly revocationEndpoint: string | null;
  readonly userinfoEndpoint: string | null;
  readonly endSessionEndpoint: string | null;
  readonly scopesSupported: readonly string[];
  readonly discovery: DiscoveryResult;
}

export interface StoredSigningKey {
  readonly kid: string;
  readonly alg: 'ES256';
  readonly publicJwk: Record<string, unknown>;
  readonly privateJwk: Record<string, unknown>;
}

export interface PendingStateRecord {
  readonly state: string;
  readonly nonceHash: string;
  readonly codeVerifier: string;
  readonly clientId: string;
  readonly authMethod: CimdAuthMethod;
  readonly mcpUrl: string;
  readonly resourceUrl: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly issuer: string;
  readonly redirectUri: string;
  readonly scope: string;
  readonly expiresAt: number;
}

export interface StoredSession {
  readonly id: string;
  readonly connectionId: number;
  readonly clientId: string;
  readonly authMethod: CimdAuthMethod;
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly tokenType: string;
  readonly scope: string | null;
  readonly mcpSessionId: string | null;
  readonly userSub: string | null;
  readonly userEmail: string | null;
  readonly userName: string | null;
  readonly expiresAt: number;
}

const MAX_PENDING_STATES = 1000;
const MAX_SESSIONS = 5000;
const MAX_AUDIT_LOGS = 500;

export class ConnectionRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  upsert(discovery: DiscoveryResult): StoredConnection {
    const now = Date.now();
    const scopes = discovery.authorizationServer.scopes_supported ??
      discovery.protectedResource.scopes_supported ?? [];
    const metadataPayload = JSON.stringify({
      protectedResource: discovery.protectedResource,
      authorizationServer: discovery.authorizationServer,
    });

    const stmt = this.db.prepare(`
      INSERT INTO mcp_connections (
        mcp_url, resource_url, resource_metadata_url,
        auth_server_issuer, auth_server_metadata_url,
        authorization_endpoint, token_endpoint,
        revocation_endpoint, userinfo_endpoint, end_session_endpoint,
        scopes_supported_json, metadata_json, discovered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(mcp_url) DO UPDATE SET
        resource_url = excluded.resource_url,
        resource_metadata_url = excluded.resource_metadata_url,
        auth_server_issuer = excluded.auth_server_issuer,
        auth_server_metadata_url = excluded.auth_server_metadata_url,
        authorization_endpoint = excluded.authorization_endpoint,
        token_endpoint = excluded.token_endpoint,
        revocation_endpoint = excluded.revocation_endpoint,
        userinfo_endpoint = excluded.userinfo_endpoint,
        end_session_endpoint = excluded.end_session_endpoint,
        scopes_supported_json = excluded.scopes_supported_json,
        metadata_json = excluded.metadata_json,
        discovered_at = excluded.discovered_at
    `);

    stmt.run(
      discovery.mcpEndpoint,
      discovery.protectedResource.resource,
      discovery.resourceMetadataUrl,
      discovery.authorizationServer.issuer,
      discovery.authorizationServerMetadataUrl,
      discovery.authorizationServer.authorization_endpoint,
      discovery.authorizationServer.token_endpoint,
      discovery.authorizationServer.revocation_endpoint ?? null,
      discovery.authorizationServer.userinfo_endpoint ?? null,
      discovery.authorizationServer.end_session_endpoint ?? null,
      JSON.stringify(scopes),
      metadataPayload,
      now,
    );

    const record = this.getByMcpUrl(discovery.mcpEndpoint);
    if (!record) {
      throw new Error('Failed to persist MCP connection metadata');
    }
    return record;
  }

  getById(id: number): StoredConnection | null {
    const row = this.db
      .prepare('SELECT * FROM mcp_connections WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  getByMcpUrl(mcpUrl: string): StoredConnection | null {
    const row = this.db
      .prepare('SELECT * FROM mcp_connections WHERE mcp_url = ?')
      .get(mcpUrl) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  getLatest(): StoredConnection | null {
    const row = this.db
      .prepare('SELECT * FROM mcp_connections ORDER BY discovered_at DESC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  private mapRow(row: Record<string, unknown>): StoredConnection {
    const metadata = JSON.parse(String(row['metadata_json'])) as {
      protectedResource: ProtectedResourceMetadata;
      authorizationServer: AuthorizationServerMetadata;
    };
    const scopes = JSON.parse(String(row['scopes_supported_json'])) as string[];
    return {
      id: Number(row['id']),
      mcpUrl: String(row['mcp_url']),
      resourceUrl: String(row['resource_url']),
      resourceMetadataUrl: String(row['resource_metadata_url']),
      authServerIssuer: String(row['auth_server_issuer']),
      authServerMetadataUrl: String(row['auth_server_metadata_url']),
      authorizationEndpoint: String(row['authorization_endpoint']),
      tokenEndpoint: String(row['token_endpoint']),
      revocationEndpoint: row['revocation_endpoint']
        ? String(row['revocation_endpoint'])
        : null,
      userinfoEndpoint: row['userinfo_endpoint']
        ? String(row['userinfo_endpoint'])
        : null,
      endSessionEndpoint: row['end_session_endpoint']
        ? String(row['end_session_endpoint'])
        : null,
      scopesSupported: scopes,
      discovery: {
        mcpEndpoint: String(row['mcp_url']),
        resourceMetadataUrl: String(row['resource_metadata_url']),
        protectedResource: metadata.protectedResource,
        authorizationServerMetadataUrl: String(row['auth_server_metadata_url']),
        authorizationServer: metadata.authorizationServer,
        discoveredAt: new Date(Number(row['discovered_at'])).toISOString(),
      },
    };
  }
}

export class SigningKeyRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  getActiveKey(): StoredSigningKey | null {
    const row = this.db
      .prepare('SELECT * FROM oauth_signing_keys ORDER BY created_at DESC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      kid: String(row['kid']),
      alg: 'ES256',
      publicJwk: JSON.parse(String(row['public_jwk_json'])) as Record<string, unknown>,
      privateJwk: JSON.parse(String(row['private_jwk_json'])) as Record<string, unknown>,
    };
  }

  saveKey(key: StoredSigningKey): void {
    this.db
      .prepare(`
        INSERT OR REPLACE INTO oauth_signing_keys (
          kid, alg, public_jwk_json, private_jwk_json, created_at
        ) VALUES (?, ?, ?, ?, ?)
      `)
      .run(
        key.kid,
        key.alg,
        JSON.stringify(key.publicJwk),
        JSON.stringify(key.privateJwk),
        Date.now(),
      );
  }
}

export class PendingStateRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  create(record: PendingStateRecord): void {
    const now = Date.now();
    this.db
      .prepare('DELETE FROM oauth_pending_states WHERE expires_at <= ?')
      .run(now);

    const countRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM oauth_pending_states')
      .get() as { cnt: number };

    if (countRow.cnt >= MAX_PENDING_STATES) {
      this.db
        .prepare(`
          DELETE FROM oauth_pending_states
          WHERE state IN (
            SELECT state FROM oauth_pending_states ORDER BY created_at ASC LIMIT ?
          )
        `)
        .run(countRow.cnt - MAX_PENDING_STATES + 1);
    }

    this.db
      .prepare(`
        INSERT INTO oauth_pending_states (
          state, nonce_hash, code_verifier, client_id, auth_method,
          mcp_url, resource_url, authorization_endpoint, token_endpoint,
          issuer, redirect_uri, scope, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        record.state,
        record.nonceHash,
        record.codeVerifier,
        record.clientId,
        record.authMethod,
        record.mcpUrl,
        record.resourceUrl,
        record.authorizationEndpoint,
        record.tokenEndpoint,
        record.issuer,
        record.redirectUri,
        record.scope,
        record.expiresAt,
        now,
      );
  }

  consume(state: string): PendingStateRecord | null {
    const row = this.db
      .prepare('SELECT * FROM oauth_pending_states WHERE state = ?')
      .get(state) as Record<string, unknown> | undefined;

    if (!row) return null;

    // Single-use: always delete immediately upon lookup
    this.db
      .prepare('DELETE FROM oauth_pending_states WHERE state = ?')
      .run(state);

    const expiresAt = Number(row['expires_at']);
    if (expiresAt <= Date.now()) {
      return null;
    }

    return {
      state: String(row['state']),
      nonceHash: String(row['nonce_hash']),
      codeVerifier: String(row['code_verifier']),
      clientId: String(row['client_id']),
      authMethod: String(row['auth_method']) as CimdAuthMethod,
      mcpUrl: String(row['mcp_url']),
      resourceUrl: String(row['resource_url']),
      authorizationEndpoint: String(row['authorization_endpoint']),
      tokenEndpoint: String(row['token_endpoint']),
      issuer: String(row['issuer']),
      redirectUri: String(row['redirect_uri']),
      scope: String(row['scope']),
      expiresAt,
    };
  }
}

export class SessionRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  save(session: StoredSession): void {
    const now = Date.now();
    this.db
      .prepare('DELETE FROM oauth_sessions WHERE expires_at <= ?')
      .run(now);

    const countRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM oauth_sessions')
      .get() as { cnt: number };

    if (countRow.cnt >= MAX_SESSIONS) {
      this.db
        .prepare(`
          DELETE FROM oauth_sessions
          WHERE id IN (
            SELECT id FROM oauth_sessions ORDER BY updated_at ASC LIMIT ?
          )
        `)
        .run(countRow.cnt - MAX_SESSIONS + 1);
    }

    this.db
      .prepare(`
        INSERT INTO oauth_sessions (
          id, connection_id, client_id, auth_method,
          access_token, refresh_token, token_type, scope, mcp_session_id,
          user_sub, user_email, user_name, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          access_token = excluded.access_token,
          refresh_token = excluded.refresh_token,
          token_type = excluded.token_type,
          scope = excluded.scope,
          mcp_session_id = excluded.mcp_session_id,
          user_sub = excluded.user_sub,
          user_email = excluded.user_email,
          user_name = excluded.user_name,
          expires_at = excluded.expires_at,
          updated_at = excluded.updated_at
      `)
      .run(
        session.id,
        session.connectionId,
        session.clientId,
        session.authMethod,
        session.accessToken,
        session.refreshToken,
        session.tokenType,
        session.scope,
        session.mcpSessionId,
        session.userSub,
        session.userEmail,
        session.userName,
        session.expiresAt,
        now,
        now,
      );
  }

  getById(id: string | undefined): StoredSession | null {
    if (!id) return null;
    const row = this.db
      .prepare('SELECT * FROM oauth_sessions WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;

    const expiresAt = Number(row['expires_at']);
    if (expiresAt <= Date.now() && !row['refresh_token']) {
      this.delete(id);
      return null;
    }

    return {
      id: String(row['id']),
      connectionId: Number(row['connection_id']),
      clientId: String(row['client_id']),
      authMethod: String(row['auth_method']) as CimdAuthMethod,
      accessToken: String(row['access_token']),
      refreshToken: row['refresh_token'] ? String(row['refresh_token']) : null,
      tokenType: String(row['token_type']),
      scope: row['scope'] ? String(row['scope']) : null,
      mcpSessionId: row['mcp_session_id'] ? String(row['mcp_session_id']) : null,
      userSub: row['user_sub'] ? String(row['user_sub']) : null,
      userEmail: row['user_email'] ? String(row['user_email']) : null,
      userName: row['user_name'] ? String(row['user_name']) : null,
      expiresAt,
    };
  }

  updateMcpSessionId(sessionId: string, mcpSessionId: string): void {
    this.db
      .prepare('UPDATE oauth_sessions SET mcp_session_id = ?, updated_at = ? WHERE id = ?')
      .run(mcpSessionId, Date.now(), sessionId);
  }

  updateTokens(
    sessionId: string,
    accessToken: string,
    refreshToken: string | null,
    expiresAt: number,
  ): void {
    this.db
      .prepare(`
        UPDATE oauth_sessions
        SET access_token = ?, refresh_token = COALESCE(?, refresh_token),
            expires_at = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(accessToken, refreshToken, expiresAt, Date.now(), sessionId);
  }

  delete(sessionId: string | undefined): void {
    if (!sessionId) return;
    this.db.prepare('DELETE FROM oauth_sessions WHERE id = ?').run(sessionId);
  }
}

export class AuditLogRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  append(entry: {
    sessionId?: string | null;
    method: string;
    direction: 'oauth' | 'mcp';
    statusCode: number;
    durationMs: number;
    requestJson?: unknown;
    responseJson?: unknown;
    errorMessage?: string | null;
  }): void {
    const now = Date.now();
    this.db
      .prepare(`
        INSERT INTO mcp_audit_logs (
          session_id, method, direction, status_code, duration_ms,
          request_json, response_json, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        entry.sessionId ?? null,
        entry.method,
        entry.direction,
        entry.statusCode,
        entry.durationMs,
        entry.requestJson !== undefined ? JSON.stringify(entry.requestJson) : null,
        entry.responseJson !== undefined ? JSON.stringify(entry.responseJson) : null,
        entry.errorMessage ?? null,
        now,
      );

    // Keep bounded table size
    this.db
      .prepare(`
        DELETE FROM mcp_audit_logs
        WHERE id NOT IN (
          SELECT id FROM mcp_audit_logs ORDER BY id DESC LIMIT ?
        )
      `)
      .run(MAX_AUDIT_LOGS);
  }

  listRecent(limit = 50): AuditLogEntry[] {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT * FROM mcp_audit_logs ORDER BY id DESC LIMIT ?')
      .all(safeLimit) as Record<string, unknown>[];

    return rows.map((row) => ({
      id: Number(row['id']),
      method: String(row['method']),
      direction: String(row['direction']) as 'oauth' | 'mcp',
      statusCode: Number(row['status_code']),
      durationMs: Number(row['duration_ms']),
      requestJson: row['request_json'] ? String(row['request_json']) : null,
      responseJson: row['response_json'] ? String(row['response_json']) : null,
      errorMessage: row['error_message'] ? String(row['error_message']) : null,
      createdAt: new Date(Number(row['created_at'])).toISOString(),
    }));
  }
}
