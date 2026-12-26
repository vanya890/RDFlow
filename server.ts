import 'dotenv/config';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  AuditLogRepository,
  ConnectionRepository,
  PendingStateRepository,
  SessionRepository,
  SigningKeyRepository,
} from './server/db/repositories.ts';
import { getDatabase } from './server/db/schema.ts';
import { McpStreamableHttpClient } from './server/mcp/streamableClient.ts';
import { createMcpRouter } from './server/routes/mcpRoutes.ts';
import { createOAuthRouter } from './server/routes/oauthRoutes.ts';

export async function createApp() {
  const app = express();
  // Trust Nginx TLS termination so Secure cookies work behind reverse proxy
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const db = getDatabase();
  const connections = new ConnectionRepository(db);
  const signingKeys = new SigningKeyRepository(db);
  const pendingStates = new PendingStateRepository(db);
  const sessions = new SessionRepository(db);
  const auditLogs = new AuditLogRepository(db);

  const mcpClient = new McpStreamableHttpClient({
    connections,
    sessions,
    signingKeys,
    auditLogs,
  });

  app.use(
    createOAuthRouter({
      connections,
      signingKeys,
      pendingStates,
      sessions,
      auditLogs,
    }),
  );

  app.use(
    createMcpRouter({
      connections,
      sessions,
      auditLogs,
      mcpClient,
    }),
  );

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

const port = Number(process.env['PORT'] || 3000);
createApp()
  .then((app) => {
    app.listen(port, '0.0.0.0', () => {
      console.log(`RDexec MCP OAuth server listening on http://0.0.0.0:${port}`);
    });
  })
  .catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
