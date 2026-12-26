import type {
  McpPromptDefinition,
  McpResourceDefinition,
  McpServerCapabilities,
  McpToolDefinition,
} from '../../shared/types.ts';
import type {
  AuditLogRepository,
  ConnectionRepository,
  SessionRepository,
  SigningKeyRepository,
  StoredConnection,
  StoredSession,
} from '../db/repositories.ts';
import { createPrivateKeyJwtAssertion, ensureSigningKey } from '../oauth/cimd.ts';

export interface JsonRpcResponse<T = unknown> {
  readonly jsonrpc: '2.0';
  readonly id?: string | number | null;
  readonly result?: T;
  readonly error?: {
    readonly code: number;
    readonly message: string;
    readonly data?: unknown;
  };
}

export function parseSsePayloads(rawText: string): JsonRpcResponse[] {
  const results: JsonRpcResponse[] = [];
  const blocks = rawText.split(/\r?\n\r?\n/);

  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) continue;
    const joined = dataLines.join('\n').trim();
    if (!joined || joined === '[DONE]') continue;
    try {
      const parsed = JSON.parse(joined) as JsonRpcResponse;
      if (parsed && typeof parsed === 'object') {
        results.push(parsed);
      }
    } catch {
      // Ignore non-JSON keepalive comments or malformed chunks
    }
  }

  return results;
}

export class McpStreamableHttpClient {
  private readonly connections: ConnectionRepository;
  private readonly sessions: SessionRepository;
  private readonly signingKeys: SigningKeyRepository;
  private readonly auditLogs: AuditLogRepository;

  constructor(deps: {
    connections: ConnectionRepository;
    sessions: SessionRepository;
    signingKeys: SigningKeyRepository;
    auditLogs: AuditLogRepository;
  }) {
    this.connections = deps.connections;
    this.sessions = deps.sessions;
    this.signingKeys = deps.signingKeys;
    this.auditLogs = deps.auditLogs;
  }

  async ensureFreshAccessToken(
    session: StoredSession,
    connection: StoredConnection,
  ): Promise<string> {
    if (session.expiresAt > Date.now() + 30_000) {
      return session.accessToken;
    }
    if (!session.refreshToken) {
      throw new Error('OAuth access token expired. Please sign in again.');
    }

    const startedAt = Date.now();
    const formParams = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
      resource: connection.resourceUrl,
    });

    if (session.authMethod === 'private_key_jwt') {
      const key = await ensureSigningKey(this.signingKeys);
      const assertion = await createPrivateKeyJwtAssertion({
        clientId: session.clientId,
        audience: connection.tokenEndpoint,
        signingKey: key,
      });
      formParams.set('client_id', session.clientId);
      formParams.set(
        'client_assertion_type',
        'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      );
      formParams.set('client_assertion', assertion);
    } else {
      formParams.set('client_id', session.clientId);
    }

    const response = await fetch(connection.tokenEndpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formParams,
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!response.ok || !data.access_token) {
      this.auditLogs.append({
        sessionId: session.id,
        method: 'oauth/refresh_token',
        direction: 'oauth',
        statusCode: response.status,
        durationMs: Date.now() - startedAt,
        errorMessage: data.error_description || data.error || 'Refresh failed',
      });
      throw new Error(
        data.error_description || data.error || 'Token refresh failed; please reconnect.',
      );
    }

    const nextExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
    this.sessions.updateTokens(
      session.id,
      data.access_token,
      data.refresh_token ?? null,
      nextExpiresAt,
    );

    this.auditLogs.append({
      sessionId: session.id,
      method: 'oauth/refresh_token',
      direction: 'oauth',
      statusCode: response.status,
      durationMs: Date.now() - startedAt,
      responseJson: { refreshed: true, expiresIn: data.expires_in ?? 3600 },
    });

    return data.access_token;
  }

  private async sendJsonRpc<T>(
    session: StoredSession,
    method: string,
    params: Record<string, unknown> = {},
    isNotification = false,
  ): Promise<T> {
    const connection = this.connections.getById(session.connectionId);
    if (!connection) {
      throw new Error('MCP connection metadata not found.');
    }

    const accessToken = await this.ensureFreshAccessToken(session, connection);
    const requestId = isNotification ? undefined : `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const payload = isNotification
      ? { jsonrpc: '2.0', method, params }
      : { jsonrpc: '2.0', id: requestId, method, params };

    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-03-26',
    };

    if (session.mcpSessionId) {
      headers['Mcp-Session-Id'] = session.mcpSessionId;
    }

    const startedAt = Date.now();
    const response = await fetch(connection.mcpUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });

    const returnedSessionId = response.headers.get('mcp-session-id');
    if (returnedSessionId && returnedSessionId !== session.mcpSessionId) {
      this.sessions.updateMcpSessionId(session.id, returnedSessionId);
      session = { ...session, mcpSessionId: returnedSessionId };
    }

    const durationMs = Date.now() - startedAt;

    if (response.status === 202 || isNotification) {
      this.auditLogs.append({
        sessionId: session.id,
        method,
        direction: 'mcp',
        statusCode: response.status,
        durationMs,
        requestJson: payload,
        responseJson: { accepted: true },
      });
      return undefined as T;
    }

    const contentType = response.headers.get('content-type') || '';
    const rawBody = await response.text();

    let rpcResponse: JsonRpcResponse<T> | null = null;
    if (contentType.includes('text/event-stream')) {
      const messages = parseSsePayloads(rawBody);
      rpcResponse =
        (messages.find((m) => m.id === requestId) as JsonRpcResponse<T> | undefined) ??
        (messages[messages.length - 1] as JsonRpcResponse<T> | undefined) ??
        null;
    } else if (rawBody.trim().length > 0) {
      try {
        rpcResponse = JSON.parse(rawBody) as JsonRpcResponse<T>;
      } catch {
        rpcResponse = null;
      }
    }

    if (!response.ok || !rpcResponse || rpcResponse.error) {
      const errorMessage =
        rpcResponse?.error?.message ||
        `MCP HTTP ${response.status}: ${rawBody.slice(0, 240)}`;
      this.auditLogs.append({
        sessionId: session.id,
        method,
        direction: 'mcp',
        statusCode: response.status,
        durationMs,
        requestJson: payload,
        responseJson: rpcResponse ?? rawBody.slice(0, 400),
        errorMessage,
      });
      throw new Error(errorMessage);
    }

    this.auditLogs.append({
      sessionId: session.id,
      method,
      direction: 'mcp',
      statusCode: response.status,
      durationMs,
      requestJson: payload,
      responseJson: rpcResponse.result,
    });

    return rpcResponse.result as T;
  }

  async initialize(session: StoredSession): Promise<McpServerCapabilities> {
    const result = await this.sendJsonRpc<McpServerCapabilities>(session, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {
        roots: { listChanged: false },
      },
      clientInfo: {
        name: 'rdexec-mcp-oauth-client',
        version: '1.0.0',
      },
    });

    const refreshedSession = this.sessions.getById(session.id) ?? session;
    await this.sendJsonRpc<void>(refreshedSession, 'notifications/initialized', {}, true);
    return result;
  }

  async listTools(session: StoredSession): Promise<McpToolDefinition[]> {
    const result = await this.sendJsonRpc<{ tools?: McpToolDefinition[] }>(
      session,
      'tools/list',
      {},
    );
    return result.tools ?? [];
  }

  async callTool(
    session: StoredSession,
    name: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    return await this.sendJsonRpc<unknown>(session, 'tools/call', {
      name,
      arguments: args,
    });
  }

  async listResources(session: StoredSession): Promise<McpResourceDefinition[]> {
    const result = await this.sendJsonRpc<{ resources?: McpResourceDefinition[] }>(
      session,
      'resources/list',
      {},
    );
    return result.resources ?? [];
  }

  async readResource(session: StoredSession, uri: string): Promise<unknown> {
    return await this.sendJsonRpc<unknown>(session, 'resources/read', { uri });
  }

  async listPrompts(session: StoredSession): Promise<McpPromptDefinition[]> {
    const result = await this.sendJsonRpc<{ prompts?: McpPromptDefinition[] }>(
      session,
      'prompts/list',
      {},
    );
    return result.prompts ?? [];
  }

  async getPrompt(
    session: StoredSession,
    name: string,
    args: Record<string, string>,
  ): Promise<unknown> {
    return await this.sendJsonRpc<unknown>(session, 'prompts/get', {
      name,
      arguments: args,
    });
  }
}
