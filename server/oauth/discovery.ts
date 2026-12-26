import net from 'node:net';
import type {
  AuthorizationServerMetadata,
  DiscoveryResult,
  ProtectedResourceMetadata,
} from '../../shared/types.ts';

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal') ||
    normalized === '::1' ||
    normalized === '::'
  ) {
    return true;
  }

  const ipVersion = net.isIP(normalized);
  if (ipVersion === 4) {
    const parts = normalized.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true;
  } else if (ipVersion === 6) {
    if (
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80')
    ) {
      return true;
    }
  }

  return false;
}

export function validateExternalHttpsUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) {
    throw new Error('URL is required and must start with https://.');
  }
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    throw new Error('URL must start with https:// (for example, https://example.com/client-metadata.json).');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Enter a valid https:// URL without spaces.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS endpoints are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URLs are not permitted.');
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error('Loopback, private, and link-local hosts are blocked.');
  }
  return parsed;
}

export interface WwwAuthenticateChallenge {
  readonly resourceMetadataUrl: string | null;
  readonly scope: string | null;
}

export function parseWwwAuthenticateHeader(
  headerValue: string | null,
): WwwAuthenticateChallenge {
  if (!headerValue) {
    return { resourceMetadataUrl: null, scope: null };
  }

  const resourceMatch = /resource_metadata="([^"]+)"/i.exec(headerValue);
  const scopeMatch = /scope="([^"]+)"/i.exec(headerValue);

  return {
    resourceMetadataUrl: resourceMatch?.[1] ?? null,
    scope: scopeMatch?.[1] ?? null,
  };
}

export function buildProtectedResourceWellKnownCandidates(mcpUrl: URL): string[] {
  const origin = mcpUrl.origin;
  const pathname = mcpUrl.pathname.replace(/\/+$/, '');
  const candidates: string[] = [];

  if (pathname && pathname !== '/') {
    candidates.push(`${origin}/.well-known/oauth-protected-resource${pathname}`);
  }
  candidates.push(`${origin}/.well-known/oauth-protected-resource`);
  return candidates;
}

export function buildAuthServerWellKnownCandidates(issuerUrl: URL): string[] {
  const origin = issuerUrl.origin;
  const pathname = issuerUrl.pathname.replace(/\/+$/, '');
  const candidates: string[] = [];

  if (pathname && pathname !== '/') {
    candidates.push(`${origin}/.well-known/oauth-authorization-server${pathname}`);
    candidates.push(`${origin}${pathname}/.well-known/oauth-authorization-server`);
    candidates.push(`${origin}${pathname}/.well-known/openid-configuration`);
  } else {
    candidates.push(`${origin}/.well-known/oauth-authorization-server`);
    candidates.push(`${origin}/.well-known/openid-configuration`);
  }
  return candidates;
}

async function fetchJsonSafely<T>(url: string): Promise<T | null> {
  validateExternalHttpsUrl(url);
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    return null;
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('json')) {
    return null;
  }

  return (await response.json()) as T;
}

export async function discoverMcpOAuth(mcpEndpointRaw: string): Promise<DiscoveryResult> {
  const mcpUrl = validateExternalHttpsUrl(mcpEndpointRaw);
  const normalizedMcpUrl = mcpUrl.toString();

  // Step 1: Probe MCP endpoint to inspect 401 WWW-Authenticate resource_metadata hint
  let hintedResourceMetadataUrl: string | null = null;
  try {
    const probeResp = await fetch(normalizedMcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'discovery-probe',
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'rdexec-mcp-oauth-client', version: '1.0.0' },
        },
      }),
      signal: AbortSignal.timeout(8000),
    });

    const wwwAuth = probeResp.headers.get('www-authenticate');
    const parsedChallenge = parseWwwAuthenticateHeader(wwwAuth);
    if (parsedChallenge.resourceMetadataUrl) {
      validateExternalHttpsUrl(parsedChallenge.resourceMetadataUrl);
      hintedResourceMetadataUrl = parsedChallenge.resourceMetadataUrl;
    }
  } catch {
    // Continue to RFC 9728 well-known discovery candidates
  }

  // Step 2: Fetch Protected Resource Metadata (RFC 9728)
  const resourceCandidates = [
    ...(hintedResourceMetadataUrl ? [hintedResourceMetadataUrl] : []),
    ...buildProtectedResourceWellKnownCandidates(mcpUrl),
  ];

  let protectedResource: ProtectedResourceMetadata | null = null;
  let resourceMetadataUrl = '';

  for (const candidate of new Set(resourceCandidates)) {
    const doc = await fetchJsonSafely<ProtectedResourceMetadata>(candidate);
    if (doc && typeof doc.resource === 'string' && Array.isArray(doc.authorization_servers)) {
      protectedResource = doc;
      resourceMetadataUrl = candidate;
      break;
    }
  }

  if (!protectedResource || protectedResource.authorization_servers.length === 0) {
    throw new Error(
      'Could not discover OAuth Protected Resource Metadata (RFC 9728) for this MCP endpoint.',
    );
  }

  // Step 3: Fetch Authorization Server Metadata (RFC 8414)
  const issuerRaw = protectedResource.authorization_servers[0];
  if (!issuerRaw) {
    throw new Error('Protected Resource Metadata did not specify an authorization server.');
  }
  const issuerUrl = validateExternalHttpsUrl(issuerRaw);
  const authCandidates = buildAuthServerWellKnownCandidates(issuerUrl);

  let authorizationServer: AuthorizationServerMetadata | null = null;
  let authorizationServerMetadataUrl = '';

  for (const candidate of new Set(authCandidates)) {
    const doc = await fetchJsonSafely<AuthorizationServerMetadata>(candidate);
    if (
      doc &&
      typeof doc.authorization_endpoint === 'string' &&
      typeof doc.token_endpoint === 'string'
    ) {
      validateExternalHttpsUrl(doc.authorization_endpoint);
      validateExternalHttpsUrl(doc.token_endpoint);
      authorizationServer = doc;
      authorizationServerMetadataUrl = candidate;
      break;
    }
  }

  if (!authorizationServer) {
    throw new Error(
      'Could not discover OAuth Authorization Server Metadata (RFC 8414).',
    );
  }

  return {
    mcpEndpoint: normalizedMcpUrl,
    resourceMetadataUrl,
    protectedResource,
    authorizationServerMetadataUrl,
    authorizationServer,
    discoveredAt: new Date().toISOString(),
  };
}
