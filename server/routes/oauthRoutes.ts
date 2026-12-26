import { Router } from 'express';
import type { Request, Response } from 'express';
import type {
  AuthStatusResponse,
  CimdAuthMethod,
  OAuthAuthUrlResponse,
} from '../../shared/types.ts';
import {
  getConfiguredCimdClientId,
  getDefaultCimdClientId,
  getDefaultMcpEndpoint,
  getRedirectUri,
  isAllowedRequestOrigin,
} from '../config/env.ts';
import type {
  AuditLogRepository,
  ConnectionRepository,
  PendingStateRepository,
  SessionRepository,
  SigningKeyRepository,
} from '../db/repositories.ts';
import { renderOAuthCallbackHtml } from '../oauth/callbackHtml.ts';
import {
  buildCimdDocument,
  checkCimdReachability,
  createPrivateKeyJwtAssertion,
  ensureSigningKey,
  validateCimdClientIdUrl,
} from '../oauth/cimd.ts';
import { discoverMcpOAuth } from '../oauth/discovery.ts';
import {
  computeCodeChallengeS256,
  constantTimeEqualHex,
  generateCodeVerifier,
  generateRandomHex,
  sha256Hex,
} from '../oauth/pkce.ts';

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_FALLBACK_MS = 7 * 24 * 60 * 60 * 1000;

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

export interface OAuthRouterDeps {
  connections: ConnectionRepository;
  signingKeys: SigningKeyRepository;
  pendingStates: PendingStateRepository;
  sessions: SessionRepository;
  auditLogs: AuditLogRepository;
}

function parseAuthMethod(raw: unknown): CimdAuthMethod {
  return raw === 'private_key_jwt' ? 'private_key_jwt' : 'none';
}

function resolveRequestedScopes(
  requested: unknown,
  supported: readonly string[],
): string[] {
  if (Array.isArray(requested)) {
    const cleaned = requested
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  if (supported.length > 0) {
    return [...supported];
  }
  return ['devices:list', 'devices:read', 'files:read', 'identity:read'];
}

export function createOAuthRouter(deps: OAuthRouterDeps): Router {
  const router = Router();

  // 1. HTTPS Client ID Metadata Document (CIMD) endpoint
  router.get('/oauth/client-metadata.json', async (req: Request, res: Response) => {
    try {
      const authMethod = parseAuthMethod(req.query['auth_method']);
      const latestConn = deps.connections.getLatest();
      const scopes = latestConn?.scopesSupported.length
        ? latestConn.scopesSupported
        : ['devices:list', 'devices:read', 'files:read', 'identity:read'];

      const doc = await buildCimdDocument({
        authMethod,
        scopes,
        signingKeyRepo: deps.signingKeys,
      });

      res
        .status(200)
        .set('Cache-Control', 'public, max-age=300')
        .set('Access-Control-Allow-Origin', '*')
        .json(doc);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to build CIMD document',
      });
    }
  });

  // 2. Public JWKS endpoint for private_key_jwt confidential CIMD client
  router.get('/oauth/jwks.json', async (_req: Request, res: Response) => {
    try {
      const key = await ensureSigningKey(deps.signingKeys);
      res
        .status(200)
        .set('Cache-Control', 'public, max-age=300')
        .set('Access-Control-Allow-Origin', '*')
        .json({ keys: [key.publicJwk] });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export JWKS',
      });
    }
  });

  // 3. Preview CIMD metadata (both server-hosted and inline-JWKS snippet for external hosting)
  router.get('/api/auth/cimd-preview', async (req: Request, res: Response) => {
    try {
      const authMethod = parseAuthMethod(req.query['auth_method']);
      const customClientId =
        typeof req.query['custom_client_id'] === 'string'
          ? req.query['custom_client_id'].trim()
          : getConfiguredCimdClientId();

      const clientId = customClientId
        ? validateCimdClientIdUrl(customClientId)
        : getDefaultCimdClientId(authMethod);

      const latestConn = deps.connections.getLatest();
      const scopes = latestConn?.scopesSupported.length
        ? latestConn.scopesSupported
        : ['devices:list', 'devices:read', 'files:read', 'identity:read'];

      const doc = await buildCimdDocument({
        clientId,
        authMethod,
        scopes,
        signingKeyRepo: deps.signingKeys,
        inlineJwks: Boolean(customClientId && authMethod === 'private_key_jwt'),
      });

      res.json({
        clientId,
        redirectUri: getRedirectUri('/auth/callback'),
        authMethod,
        document: doc,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid CIMD configuration',
      });
    }
  });

  // 4. Pre-flight CIMD public reachability check
  router.post('/api/auth/cimd-check', async (req: Request, res: Response) => {
    try {
      const authMethod = parseAuthMethod(req.body?.['authMethod']);
      const customClientId =
        typeof req.body?.['customClientId'] === 'string'
          ? req.body['customClientId'].trim()
          : getConfiguredCimdClientId();

      const targetClientId = customClientId || getDefaultCimdClientId(authMethod);
      const result = await checkCimdReachability(
        targetClientId,
        getRedirectUri('/auth/callback'),
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Reachability check failed',
      });
    }
  });

  // 5. Generate OAuth 2.1 Authorization URL with S256 PKCE, Resource Indicator, and browser-bound state
  const handleBuildAuthUrl = async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const source = req.method === 'POST' ? req.body ?? {} : req.query;
      const mcpEndpoint =
        typeof source['mcpEndpoint'] === 'string' && source['mcpEndpoint'].trim()
          ? source['mcpEndpoint'].trim()
          : getDefaultMcpEndpoint();

      const authMethod = parseAuthMethod(source['authMethod']);
      const customClientIdRaw =
        typeof source['customClientId'] === 'string'
          ? source['customClientId'].trim()
          : getConfiguredCimdClientId();

      const clientId = customClientIdRaw
        ? validateCimdClientIdUrl(customClientIdRaw)
        : getDefaultCimdClientId(authMethod);

      let connection = deps.connections.getByMcpUrl(mcpEndpoint);
      if (!connection) {
        const discovery = await discoverMcpOAuth(mcpEndpoint);
        connection = deps.connections.upsert(discovery);
      }

      if (!connection.discovery.authorizationServer.client_id_metadata_document_supported) {
        throw new Error(
          'Target authorization server does not advertise client_id_metadata_document_supported.',
        );
      }

      const scopes = resolveRequestedScopes(
        source['scopes'],
        connection.scopesSupported,
      );
      const scopeString = scopes.join(' ');
      const redirectUri = getRedirectUri('/auth/callback');

      const state = generateRandomHex(32);
      const nonce = generateRandomHex(32);
      const codeVerifier = generateCodeVerifier();
      const codeChallenge = computeCodeChallengeS256(codeVerifier);

      deps.pendingStates.create({
        state,
        nonceHash: sha256Hex(nonce),
        codeVerifier,
        clientId,
        authMethod,
        mcpUrl: connection.mcpUrl,
        resourceUrl: connection.resourceUrl,
        authorizationEndpoint: connection.authorizationEndpoint,
        tokenEndpoint: connection.tokenEndpoint,
        issuer: connection.authServerIssuer,
        redirectUri,
        scope: scopeString,
        expiresAt: Date.now() + STATE_TTL_MS,
      });

      res.cookie(STATE_COOKIE_NAME, nonce, {
        ...STATE_COOKIE_OPTIONS,
        maxAge: STATE_TTL_MS,
      });

      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: scopeString,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        resource: connection.resourceUrl,
      });

      const authorizationUrl = `${connection.authorizationEndpoint}?${params.toString()}`;

      deps.auditLogs.append({
        method: 'oauth/authorize_url',
        direction: 'oauth',
        statusCode: 200,
        durationMs: Date.now() - startedAt,
        requestJson: {
          mcpEndpoint: connection.mcpUrl,
          clientId,
          authMethod,
          redirectUri,
          resource: connection.resourceUrl,
          codeChallengeMethod: 'S256',
        },
        responseJson: { authorizationEndpoint: connection.authorizationEndpoint },
      });

      const responsePayload: OAuthAuthUrlResponse = {
        url: authorizationUrl,
        state,
        clientId,
        redirectUri,
        resource: connection.resourceUrl,
        scope: scopeString,
        authMethod,
        codeChallengeMethod: 'S256',
        authorizationEndpoint: connection.authorizationEndpoint,
      };

      res.json(responsePayload);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to build OAuth authorization URL';
      deps.auditLogs.append({
        method: 'oauth/authorize_url',
        direction: 'oauth',
        statusCode: 400,
        durationMs: Date.now() - startedAt,
        errorMessage: message,
      });
      res.status(400).json({ error: message });
    }
  };

  router.get('/api/auth/url', handleBuildAuthUrl);
  router.post('/api/auth/url', handleBuildAuthUrl);

  // 6. OAuth Callback Handler (both with and without trailing slash)
  router.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const errorDescription =
      typeof req.query['error_description'] === 'string'
        ? req.query['error_description']
        : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const iss = typeof req.query['iss'] === 'string' ? req.query['iss'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

    if (error) {
      const msg = errorDescription || error;
      deps.auditLogs.append({
        method: 'oauth/callback',
        direction: 'oauth',
        statusCode: 400,
        durationMs: Date.now() - startedAt,
        errorMessage: msg,
      });
      res.status(400).type('html').send(renderOAuthCallbackHtml(false, msg));
      return;
    }

    if (!code || !state || !stateNonce) {
      deps.auditLogs.append({
        method: 'oauth/callback',
        direction: 'oauth',
        statusCode: 400,
        durationMs: Date.now() - startedAt,
        errorMessage: 'Missing authorization code, state, or browser state cookie.',
      });
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'Invalid or missing OAuth state cookie. Ensure third-party cookies are enabled in your browser.',
          ),
        );
      return;
    }

    const pending = deps.pendingStates.consume(state);
    if (!pending || !constantTimeEqualHex(pending.nonceHash, sha256Hex(stateNonce))) {
      deps.auditLogs.append({
        method: 'oauth/callback',
        direction: 'oauth',
        statusCode: 400,
        durationMs: Date.now() - startedAt,
        errorMessage: 'OAuth state validation failed or expired.',
      });
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'OAuth state mismatch or expired.'));
      return;
    }

    // RFC 9207 Authorization Server Issuer Identification check
    if (iss && iss !== pending.issuer) {
      deps.auditLogs.append({
        method: 'oauth/callback',
        direction: 'oauth',
        statusCode: 400,
        durationMs: Date.now() - startedAt,
        errorMessage: `Issuer mismatch: expected ${pending.issuer}, received ${iss}`,
      });
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Authorization server issuer mismatch.'));
      return;
    }

    try {
      const formBody = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: pending.redirectUri,
        code_verifier: pending.codeVerifier,
        client_id: pending.clientId,
        resource: pending.resourceUrl,
      });

      if (pending.authMethod === 'private_key_jwt') {
        const key = await ensureSigningKey(deps.signingKeys);
        const assertion = await createPrivateKeyJwtAssertion({
          clientId: pending.clientId,
          audience: pending.tokenEndpoint,
          signingKey: key,
        });
        formBody.set(
          'client_assertion_type',
          'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        );
        formBody.set('client_assertion', assertion);
      }

      const tokenResponse = await fetch(pending.tokenEndpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formBody,
        signal: AbortSignal.timeout(12_000),
      });

      const tokenText = await tokenResponse.text();
      let tokenData: {
        access_token?: string;
        refresh_token?: string;
        token_type?: string;
        scope?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };
      try {
        tokenData = JSON.parse(tokenText) as typeof tokenData;
      } catch {
        throw new Error(`Token endpoint returned non-JSON HTTP ${tokenResponse.status}`);
      }

      if (!tokenResponse.ok || !tokenData.access_token) {
        throw new Error(
          tokenData.error_description || tokenData.error || 'Token exchange failed',
        );
      }

      const connection = deps.connections.getByMcpUrl(pending.mcpUrl);
      if (!connection) {
        throw new Error('Associated MCP connection metadata no longer exists.');
      }

      let userSub: string | null = null;
      let userEmail: string | null = null;
      let userName: string | null = null;

      if (connection.userinfoEndpoint) {
        try {
          const userResp = await fetch(connection.userinfoEndpoint, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${tokenData.access_token}`,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(6000),
          });
          if (userResp.ok) {
            const profile = (await userResp.json()) as Record<string, unknown>;
            userSub = typeof profile['sub'] === 'string' ? profile['sub'] : null;
            userEmail = typeof profile['email'] === 'string' ? profile['email'] : null;
            userName = typeof profile['name'] === 'string' ? profile['name'] : null;
          }
        } catch {
          // Userinfo is optional enrichment
        }
      }

      const sessionId = generateRandomHex(32);
      const expiresInMs = tokenData.expires_in
        ? Number(tokenData.expires_in) * 1000
        : SESSION_TTL_FALLBACK_MS;

      deps.sessions.save({
        id: sessionId,
        connectionId: connection.id,
        clientId: pending.clientId,
        authMethod: pending.authMethod,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token ?? null,
        tokenType: tokenData.token_type || 'Bearer',
        scope: tokenData.scope || pending.scope,
        mcpSessionId: null,
        userSub,
        userEmail,
        userName,
        expiresAt: Date.now() + expiresInMs,
      });

      deps.auditLogs.append({
        sessionId,
        method: 'oauth/token',
        direction: 'oauth',
        statusCode: 200,
        durationMs: Date.now() - startedAt,
        responseJson: {
          tokenType: tokenData.token_type || 'Bearer',
          scope: tokenData.scope || pending.scope,
          hasRefreshToken: Boolean(tokenData.refresh_token),
        },
      });

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: SESSION_TTL_FALLBACK_MS,
      });
      res.status(200).type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Token exchange failed';
      deps.auditLogs.append({
        method: 'oauth/token',
        direction: 'oauth',
        statusCode: 500,
        durationMs: Date.now() - startedAt,
        errorMessage: message,
      });
      // Avoid 502/503/504 because AI Studio Nginx intercepts them with warmup.html
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, message));
    }
  });

  // 7. Auth status endpoint
  router.get('/api/auth/status', (req: Request, res: Response) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = deps.sessions.getById(sid);
    const latestConn = session
      ? deps.connections.getById(session.connectionId)
      : deps.connections.getLatest();

    const defaultClientId =
      getConfiguredCimdClientId() || getDefaultCimdClientId('none');

    const payload: AuthStatusResponse = session
      ? {
          connected: true,
          mcpEndpoint: latestConn?.mcpUrl ?? getDefaultMcpEndpoint(),
          resourceUrl: latestConn?.resourceUrl ?? null,
          clientId: session.clientId,
          redirectUri: getRedirectUri('/auth/callback'),
          authMethod: session.authMethod,
          scope: session.scope,
          expiresAt: new Date(session.expiresAt).toISOString(),
          mcpSessionId: session.mcpSessionId,
          user:
            session.userSub || session.userEmail || session.userName
              ? {
                  sub: session.userSub,
                  email: session.userEmail,
                  name: session.userName,
                }
              : null,
          revocationSupported: Boolean(latestConn?.revocationEndpoint),
          endSessionEndpoint: latestConn?.endSessionEndpoint ?? null,
        }
      : {
          connected: false,
          mcpEndpoint: latestConn?.mcpUrl ?? getDefaultMcpEndpoint(),
          resourceUrl: latestConn?.resourceUrl ?? null,
          clientId: defaultClientId,
          redirectUri: getRedirectUri('/auth/callback'),
          authMethod: 'none',
          scope: null,
          expiresAt: null,
          mcpSessionId: null,
          user: null,
          revocationSupported: Boolean(latestConn?.revocationEndpoint),
          endSessionEndpoint: latestConn?.endSessionEndpoint ?? null,
        };

    res.json(payload);
  });

  // 8. Logout & RFC 7009 Token Revocation (CSRF Origin checked)
  router.post('/api/auth/logout', async (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const startedAt = Date.now();
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = deps.sessions.getById(sid);

    let revokedUpstream = false;
    if (session) {
      const connection = deps.connections.getById(session.connectionId);
      if (connection?.revocationEndpoint) {
        try {
          const tokenToRevoke = session.refreshToken || session.accessToken;
          const form = new URLSearchParams({
            token: tokenToRevoke,
            client_id: session.clientId,
          });
          if (session.authMethod === 'private_key_jwt') {
            const key = await ensureSigningKey(deps.signingKeys);
            const assertion = await createPrivateKeyJwtAssertion({
              clientId: session.clientId,
              audience: connection.revocationEndpoint,
              signingKey: key,
            });
            form.set(
              'client_assertion_type',
              'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
            );
            form.set('client_assertion', assertion);
          }

          const revokeResp = await fetch(connection.revocationEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form,
            signal: AbortSignal.timeout(6000),
          });
          revokedUpstream = revokeResp.ok;
        } catch {
          revokedUpstream = false;
        }
      }

      deps.auditLogs.append({
        sessionId: session.id,
        method: 'oauth/logout',
        direction: 'oauth',
        statusCode: 200,
        durationMs: Date.now() - startedAt,
        responseJson: { revokedUpstream },
      });
    }

    deps.sessions.delete(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ ok: true, revokedUpstream });
  });

  return router;
}
