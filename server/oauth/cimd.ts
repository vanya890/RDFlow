import { exportJWK, generateKeyPair, importJWK, SignJWT } from 'jose';
import type {
  CimdAuthMethod,
  CimdReachabilityResult,
  ClientIdMetadataDocument,
} from '../../shared/types.ts';
import {
  getAppUrl,
  getDefaultCimdClientId,
  getJwksUri,
  getRedirectUri,
} from '../config/env.ts';
import type { SigningKeyRepository, StoredSigningKey } from '../db/repositories.ts';
import { validateExternalHttpsUrl } from './discovery.ts';
import { generateRandomHex } from './pkce.ts';

export function validateCimdClientIdUrl(rawUrl: string): string {
  const parsed = validateExternalHttpsUrl(rawUrl);
  if (parsed.hash) {
    throw new Error('CIMD client_id URL must not contain a URL fragment.');
  }
  if (!parsed.pathname || parsed.pathname === '/') {
    throw new Error('CIMD client_id URL must include a non-root path.');
  }
  return parsed.toString();
}

export async function ensureSigningKey(
  repo: SigningKeyRepository,
): Promise<StoredSigningKey> {
  const existing = repo.getActiveKey();
  if (existing) return existing;

  const { publicKey, privateKey } = await generateKeyPair('ES256', {
    extractable: true,
  });
  const kid = `rdexec-client-${generateRandomHex(8)}`;
  const publicJwk = (await exportJWK(publicKey)) as Record<string, unknown>;
  const privateJwk = (await exportJWK(privateKey)) as Record<string, unknown>;

  publicJwk['kid'] = kid;
  publicJwk['alg'] = 'ES256';
  publicJwk['use'] = 'sig';

  privateJwk['kid'] = kid;
  privateJwk['alg'] = 'ES256';
  privateJwk['use'] = 'sig';

  const stored: StoredSigningKey = {
    kid,
    alg: 'ES256',
    publicJwk,
    privateJwk,
  };
  repo.saveKey(stored);
  return stored;
}

export async function buildCimdDocument(options: {
  clientId?: string;
  authMethod: CimdAuthMethod;
  scopes: readonly string[];
  signingKeyRepo: SigningKeyRepository;
  inlineJwks?: boolean;
}): Promise<ClientIdMetadataDocument> {
  const appUrl = getAppUrl();
  const redirectUri = getRedirectUri('/auth/callback');
  const clientId = options.clientId || getDefaultCimdClientId(options.authMethod);

  const base: ClientIdMetadataDocument = {
    client_id: clientId,
    client_name: 'RDexec MCP OAuth Client',
    client_uri: appUrl,
    redirect_uris: [redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: options.authMethod,
    scope: options.scopes.join(' '),
  };

  if (options.authMethod === 'private_key_jwt') {
    const key = await ensureSigningKey(options.signingKeyRepo);
    if (options.inlineJwks) {
      return {
        ...base,
        jwks: { keys: [key.publicJwk] },
      };
    }
    return {
      ...base,
      jwks_uri: getJwksUri(),
    };
  }

  return base;
}

export async function createPrivateKeyJwtAssertion(options: {
  clientId: string;
  audience: string;
  signingKey: StoredSigningKey;
}): Promise<string> {
  const keyLike = await importJWK(options.signingKey.privateJwk, 'ES256');
  return await new SignJWT({})
    .setProtectedHeader({
      alg: 'ES256',
      kid: options.signingKey.kid,
      typ: 'JWT',
    })
    .setIssuer(options.clientId)
    .setSubject(options.clientId)
    .setAudience(options.audience)
    .setJti(generateRandomHex(16))
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(keyLike);
}

export async function checkCimdReachability(
  clientIdRaw: string,
  expectedRedirectUri: string,
): Promise<CimdReachabilityResult> {
  let clientId: string;
  try {
    clientId = validateCimdClientIdUrl(clientIdRaw);
  } catch (err) {
    return {
      clientId: clientIdRaw,
      reachable: false,
      httpStatus: null,
      isValidJson: false,
      clientIdMatches: false,
      redirectUriIncluded: false,
      message: err instanceof Error ? err.message : 'Invalid CIMD client_id URL',
    };
  }

  try {
    const response = await fetch(clientId, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(7000),
    });

    if (response.status >= 300 && response.status < 400) {
      return {
        clientId,
        reachable: false,
        httpStatus: response.status,
        isValidJson: false,
        clientIdMatches: false,
        redirectUriIncluded: false,
        message: `Returned HTTP ${response.status} redirect (private AI Studio preview requires authentication; publish the app or use a public HTTPS CIMD URL).`,
      };
    }

    if (!response.ok) {
      return {
        clientId,
        reachable: false,
        httpStatus: response.status,
        isValidJson: false,
        clientIdMatches: false,
        redirectUriIncluded: false,
        message: `HTTP ${response.status} when fetching CIMD document.`,
      };
    }

    const contentType = response.headers.get('content-type') || '';
    const isJsonContentType = contentType.toLowerCase().includes('json');
    if (!isJsonContentType) {
      return {
        clientId,
        reachable: false,
        httpStatus: response.status,
        isValidJson: false,
        clientIdMatches: false,
        redirectUriIncluded: false,
        message: `RDexec requires Content-Type: application/json (this host returned "${contentType || 'unknown'}"). Use jsDelivr (cdn.jsdelivr.net), GitHub Pages, Netlify Drop, or Cloudflare Pages instead of raw Gist.`,
      };
    }

    const bodyText = await response.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(bodyText) as Record<string, unknown>;
    } catch {
      return {
        clientId,
        reachable: false,
        httpStatus: response.status,
        isValidJson: false,
        clientIdMatches: false,
        redirectUriIncluded: false,
        message: 'Response was not valid JSON.',
      };
    }

    const docClientId = typeof parsed['client_id'] === 'string' ? parsed['client_id'] : '';
    const redirectUris = Array.isArray(parsed['redirect_uris'])
      ? parsed['redirect_uris'].filter((u): u is string => typeof u === 'string')
      : [];

    const clientIdMatches = docClientId === clientId;
    const redirectUriIncluded = redirectUris.includes(expectedRedirectUri);

    let message = 'CIMD metadata document is publicly reachable and valid.';
    if (!clientIdMatches) {
      message = `Document client_id (${docClientId || 'missing'}) does not match URL (${clientId}).`;
    } else if (!redirectUriIncluded) {
      message = `Document redirect_uris does not include ${expectedRedirectUri}.`;
    }

    return {
      clientId,
      reachable: clientIdMatches && redirectUriIncluded,
      httpStatus: response.status,
      isValidJson: true,
      clientIdMatches,
      redirectUriIncluded,
      message,
    };
  } catch (err) {
    return {
      clientId,
      reachable: false,
      httpStatus: null,
      isValidJson: false,
      clientIdMatches: false,
      redirectUriIncluded: false,
      message: err instanceof Error ? err.message : 'Failed to fetch CIMD URL.',
    };
  }
}
