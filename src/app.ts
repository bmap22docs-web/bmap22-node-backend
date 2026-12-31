import Fastify from 'fastify';
import { readFile } from 'node:fs/promises';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { authRoutes } from './routes/auth.js';
import { marketplaceRoutes } from './routes/marketplace.js';
import { projectRoutes } from './routes/projects.js';
import { messagingRoutes, registerMessagingWebSocket } from './routes/messaging.js';
import { authPageRoutes } from './routes/auth-pages.js';

export async function buildApp() {
  const app = Fastify({ logger: true });
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  await app.register(cors, { origin: config.corsOrigins, credentials: true });
  await app.register(swagger, { openapi: { info: { title: 'BMAP22 Node API', version: '0.1.0' }, servers: [{ url: config.publicBaseUrl }] } });
  await app.register(swaggerUi, { routePrefix: '/docs' });
  app.get('/', async (_request, reply) => reply.type('text/html').send(indexHtml));
  app.get('/healthz', async (_request, reply) => {
    try { const result = await pool.query('SELECT 1 AS result'); if (result.rows[0]?.result !== 1) throw new Error('unexpected result'); return { status: 'ok', environment: config.nodeEnv, database: 'connected', payments: config.paymentProvider, storage: config.storageProvider }; }
    catch { return reply.code(503).send({ status: 'unhealthy', environment: config.nodeEnv, database: 'unavailable', payments: config.paymentProvider, storage: config.storageProvider }); }
  });
  app.get('/legal/:slug', async (request, reply) => {
    const slug = String((request.params as { slug: string }).slug);
    const pages: Record<string, string> = { 'privacy-policy': 'BMAP22 Privacy Policy', 'terms-and-conditions': 'BMAP22 Terms and Conditions', 'community-guidelines': 'BMAP22 Community Guidelines', 'safety-and-reporting': 'BMAP22 Safety and Reporting', 'payments-and-refunds': 'BMAP22 Payments and Refunds', 'account-deletion': 'BMAP22 Account Deletion' };
    if (!pages[slug]) return reply.code(404).type('text/html').send('<h1>Not found</h1>');
    return reply.type('text/html').send(`<!doctype html><html><head><title>${pages[slug]}</title></head><body><main><h1>${pages[slug]}</h1><p>This public policy page is part of BMAP22. Review the complete service terms before production launch.</p></main></body></html>`);
  });
  await authPageRoutes(app); await authRoutes(app); await marketplaceRoutes(app); await projectRoutes(app); await messagingRoutes(app);
  app.setErrorHandler((error, _request, reply) => {
    const err = error as Error;
    if (err.name === 'ZodError') return reply.code(400).send({ detail: 'Invalid request data' });
    app.log.error(error); return reply.code(500).send({ detail: 'Internal server error' });
  });
  registerMessagingWebSocket(app.server);
  return app;
}
