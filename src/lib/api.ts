import type {
  AuditLogEntry,
  AuthStatusResponse,
  CimdAuthMethod,
  CimdReachabilityResult,
  ClientIdMetadataDocument,
  DiscoveryResult,
  McpPromptDefinition,
  McpResourceDefinition,
  McpServerCapabilities,
  McpToolDefinition,
  OAuthAuthUrlRequest,
  OAuthAuthUrlResponse,
} from '../../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`Unexpected response (HTTP ${response.status})`);
    }
  }

  if (!response.ok) {
    const errMsg =
      typeof parsed['error'] === 'string'
        ? parsed['error']
        : `Request failed (HTTP ${response.status})`;
    throw new Error(errMsg);
  }

  return parsed as unknown as T;
}

export const api = {
  getAuthStatus: () => requestJson<AuthStatusResponse>('/api/auth/status'),

  discoverMcp: (mcpEndpoint?: string) =>
    requestJson<DiscoveryResult>('/api/mcp/discover', {
      method: 'POST',
      body: JSON.stringify({ mcpEndpoint }),
    }),

  generateAuthUrl: (payload: OAuthAuthUrlRequest) =>
    requestJson<OAuthAuthUrlResponse>('/api/auth/url', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getCimdPreview: (authMethod: CimdAuthMethod, customClientId?: string) => {
    const params = new URLSearchParams({ auth_method: authMethod });
    if (customClientId?.trim()) {
      params.set('custom_client_id', customClientId.trim());
    }
    return requestJson<{
      clientId: string;
      redirectUri: string;
      authMethod: CimdAuthMethod;
      document: ClientIdMetadataDocument;
    }>(`/api/auth/cimd-preview?${params.toString()}`);
  },

  checkCimdReachability: (authMethod: CimdAuthMethod, customClientId?: string) =>
    requestJson<CimdReachabilityResult>('/api/auth/cimd-check', {
      method: 'POST',
      body: JSON.stringify({ authMethod, customClientId }),
    }),

  logout: () =>
    requestJson<{ ok: boolean; revokedUpstream: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  initializeMcp: () =>
    requestJson<McpServerCapabilities>('/api/mcp/initialize', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  listTools: () => requestJson<{ tools: McpToolDefinition[] }>('/api/mcp/tools'),

  callTool: (name: string, args: Record<string, unknown>) =>
    requestJson<{ result: unknown }>('/api/mcp/tools/call', {
      method: 'POST',
      body: JSON.stringify({ name, arguments: args }),
    }),

  listResources: () =>
    requestJson<{ resources: McpResourceDefinition[] }>('/api/mcp/resources'),

  readResource: (uri: string) =>
    requestJson<{ result: unknown }>('/api/mcp/resources/read', {
      method: 'POST',
      body: JSON.stringify({ uri }),
    }),

  listPrompts: () =>
    requestJson<{ prompts: McpPromptDefinition[] }>('/api/mcp/prompts'),

  getPrompt: (name: string, args: Record<string, string>) =>
    requestJson<{ result: unknown }>('/api/mcp/prompts/get', {
      method: 'POST',
      body: JSON.stringify({ name, arguments: args }),
    }),

  listLogs: (limit = 50) =>
    requestJson<{ logs: AuditLogEntry[] }>(`/api/mcp/logs?limit=${limit}`),
};
