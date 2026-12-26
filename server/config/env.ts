export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  return originHeader === getExpectedOrigin();
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export function getDefaultMcpEndpoint(): string {
  return (process.env['MCP_ENDPOINT_URL'] || 'https://app.rdexec.app/mcp').trim();
}

export function getConfiguredCimdClientId(): string {
  return (process.env['MCP_CIMD_CLIENT_ID'] || '').trim();
}

export function getDefaultCimdClientId(authMethod: 'none' | 'private_key_jwt' = 'none'): string {
  const base = `${getAppUrl()}/oauth/client-metadata.json`;
  return authMethod === 'private_key_jwt' ? `${base}?auth_method=private_key_jwt` : base;
}

export function getJwksUri(): string {
  return `${getAppUrl()}/oauth/jwks.json`;
}
