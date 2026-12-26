import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

let activeDb: DatabaseSync | null = null;

export function createDatabase(dbPath?: string): DatabaseSync {
  const resolvedPath =
    dbPath ?? path.resolve(process.cwd(), 'data', 'rdexec_mcp.db');

  if (resolvedPath !== ':memory:') {
    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (resolvedPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');

  initializeSchema(db);
  return db;
}

export function getDatabase(): DatabaseSync {
  if (!activeDb) {
    activeDb = createDatabase();
  }
  return activeDb;
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mcp_connections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mcp_url TEXT NOT NULL UNIQUE,
      resource_url TEXT NOT NULL,
      resource_metadata_url TEXT NOT NULL,
      auth_server_issuer TEXT NOT NULL,
      auth_server_metadata_url TEXT NOT NULL,
      authorization_endpoint TEXT NOT NULL,
      token_endpoint TEXT NOT NULL,
      revocation_endpoint TEXT,
      userinfo_endpoint TEXT,
      end_session_endpoint TEXT,
      scopes_supported_json TEXT NOT NULL,
      metadata_json TEXT NOT NULL,
      discovered_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_signing_keys (
      kid TEXT PRIMARY KEY,
      alg TEXT NOT NULL CHECK (alg IN ('ES256')),
      public_jwk_json TEXT NOT NULL,
      private_jwk_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_pending_states (
      state TEXT PRIMARY KEY,
      nonce_hash TEXT NOT NULL,
      code_verifier TEXT NOT NULL,
      client_id TEXT NOT NULL,
      auth_method TEXT NOT NULL CHECK (auth_method IN ('none', 'private_key_jwt')),
      mcp_url TEXT NOT NULL,
      resource_url TEXT NOT NULL,
      authorization_endpoint TEXT NOT NULL,
      token_endpoint TEXT NOT NULL,
      issuer TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      scope TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pending_states_expires
      ON oauth_pending_states (expires_at);

    CREATE TABLE IF NOT EXISTS oauth_sessions (
      id TEXT PRIMARY KEY,
      connection_id INTEGER NOT NULL REFERENCES mcp_connections(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL,
      auth_method TEXT NOT NULL CHECK (auth_method IN ('none', 'private_key_jwt')),
      access_token TEXT NOT NULL,
      refresh_token TEXT,
      token_type TEXT NOT NULL DEFAULT 'Bearer',
      scope TEXT,
      mcp_session_id TEXT,
      user_sub TEXT,
      user_email TEXT,
      user_name TEXT,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_expires
      ON oauth_sessions (expires_at);

    CREATE TABLE IF NOT EXISTS mcp_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT REFERENCES oauth_sessions(id) ON DELETE SET NULL,
      method TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('oauth', 'mcp')),
      status_code INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL,
      request_json TEXT,
      response_json TEXT,
      error_message TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_created
      ON mcp_audit_logs (created_at DESC);
  `);
}
