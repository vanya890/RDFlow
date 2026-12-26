import { Router } from 'express';
import type { Request, Response } from 'express';
import { getDefaultMcpEndpoint, isAllowedRequestOrigin } from '../config/env.ts';
import type {
  AuditLogRepository,
  ConnectionRepository,
  SessionRepository,
  StoredSession,
} from '../db/repositories.ts';
import type { McpStreamableHttpClient } from '../mcp/streamableClient.ts';
import { discoverMcpOAuth } from '../oauth/discovery.ts';
import { SESSION_COOKIE_NAME } from './oauthRoutes.ts';

export interface McpRouterDeps {
  connections: ConnectionRepository;
  sessions: SessionRepository;
  auditLogs: AuditLogRepository;
  mcpClient: McpStreamableHttpClient;
}

export function createMcpRouter(deps: McpRouterDeps): Router {
  const router = Router();

  const requireAuthenticatedSession = (
    req: Request,
    res: Response,
    checkOrigin: boolean,
  ): StoredSession | null => {
    if (checkOrigin && !isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return null;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = deps.sessions.getById(sid);
    if (!session) {
      res.status(401).json({
        error: 'Not authenticated with RDexec OAuth. Complete OAuth login first.',
      });
      return null;
    }
    return session;
  };

  // Discover RFC 9728 & RFC 8414 metadata for an MCP endpoint
  const handleDiscover = async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const rawEndpoint =
        req.method === 'POST'
          ? req.body?.['mcpEndpoint']
          : req.query['mcpEndpoint'];
      const mcpEndpoint =
        typeof rawEndpoint === 'string' && rawEndpoint.trim()
          ? rawEndpoint.trim()
          : getDefaultMcpEndpoint();

      const discovery = await discoverMcpOAuth(mcpEndpoint);
      deps.connections.upsert(discovery);

      deps.auditLogs.append({
        method: 'mcp/discover',
        direction: 'oauth',
        statusCode: 200,
        durationMs: Date.now() - startedAt,
        requestJson: { mcpEndpoint },
        responseJson: {
          resource: discovery.protectedResource.resource,
          issuer: discovery.authorizationServer.issuer,
          cimdSupported:
            discovery.authorizationServer.client_id_metadata_document_supported,
        },
      });

      res.json(discovery);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to discover MCP OAuth metadata';
      deps.auditLogs.append({
        method: 'mcp/discover',
        direction: 'oauth',
        statusCode: 400,
        durationMs: Date.now() - startedAt,
        errorMessage: message,
      });
      res.status(400).json({ error: message });
    }
  };

  router.get('/api/mcp/discover', handleDiscover);
  router.post('/api/mcp/discover', handleDiscover);

  // Initialize MCP Streamable HTTP session
  router.post('/api/mcp/initialize', async (req: Request, res: Response) => {
    const session = requireAuthenticatedSession(req, res, true);
    if (!session) return;
    try {
      const capabilities = await deps.mcpClient.initialize(session);
      res.json(capabilities);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MCP initialize failed',
      });
    }
  });

  // List MCP Tools
  router.get('/api/mcp/tools', async (req: Request, res: Response) => {
    const session = requireAuthenticatedSession(req, res, false);
    if (!session) return;
    try {
      const tools = await deps.mcpClient.listTools(session);
      res.json({ tools });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list tools',
      });
    }
  });

  // Execute MCP Tool
  router.post('/api/mcp/tools/call', async (req: Request, res: Response) => {
    const session = requireAuthenticatedSession(req, res, true);
    if (!session) return;

    const name = typeof req.body?.['name'] === 'string' ? req.body['name'].trim() : '';
    const args =
      req.body?.['arguments'] &&
      typeof req.body['arguments'] === 'object' &&
      !Array.isArray(req.body['arguments'])
        ? (req.body['arguments'] as Record<string, unknown>)
        : {};

    if (!name) {
      res.status(400).json({ error: 'Tool name is required.' });
      return;
    }

    try {
      const result = await deps.mcpClient.callTool(session, name, args);
      res.json({ result });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Tool invocation failed',
      });
    }
  });

  // List MCP Resources
  router.get('/api/mcp/resources', async (req: Request, res: Response) => {
    const session = requireAuthenticatedSession(req, res, false);
    if (!session) return;
    try {
      const resources = await deps.mcpClient.listResources(session);
      res.json({ resources });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list resources',
      });
    }
  });

  // Read MCP Resource
  router.post('/api/mcp/resources/read', async (req: Request, res: Response) => {
    const session = requireAuthenticatedSession(req, res, true);
    if (!session) return;
    const uri = typeof req.body?.['uri'] === 'string' ? req.body['uri'].trim() : '';
    if (!uri) {
      res.status(400).json({ error: 'Resource URI is required.' });
      return;
    }
    try {
      const result = await deps.mcpClient.readResource(session, uri);
      res.json({ result });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to read resource',
      });
    }
  });

  // List MCP Prompts
  router.get('/api/mcp/prompts', async (req: Request, res: Response) => {
    const session = requireAuthenticatedSession(req, res, false);
    if (!session) return;
    try {
      const prompts = await deps.mcpClient.listPrompts(session);
      res.json({ prompts });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list prompts',
      });
    }
  });

  // Get MCP Prompt
  router.post('/api/mcp/prompts/get', async (req: Request, res: Response) => {
    const session = requireAuthenticatedSession(req, res, true);
    if (!session) return;
    const name = typeof req.body?.['name'] === 'string' ? req.body['name'].trim() : '';
    const args =
      req.body?.['arguments'] &&
      typeof req.body['arguments'] === 'object' &&
      !Array.isArray(req.body['arguments'])
        ? (req.body['arguments'] as Record<string, string>)
        : {};
    if (!name) {
      res.status(400).json({ error: 'Prompt name is required.' });
      return;
    }
    try {
      const result = await deps.mcpClient.getPrompt(session, name, args);
      res.json({ result });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to get prompt',
      });
    }
  });

  // Audit logs endpoint
  router.get('/api/mcp/logs', (req: Request, res: Response) => {
    const limitParam = Number(req.query['limit'] ?? 50);
    const logs = deps.auditLogs.listRecent(Number.isNaN(limitParam) ? 50 : limitParam);
    res.json({ logs });
  });

  return router;
}
