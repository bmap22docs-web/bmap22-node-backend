import { FastifyReply, FastifyRequest } from 'fastify';
import { pool } from './db/pool.js';
import { verifyAccessToken } from './security.js';

declare module 'fastify' {
  interface FastifyRequest { authUser?: { id: string; role: string; mode: string; email: string; isActive: boolean; isEmailVerified: boolean }; }
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) return reply.code(401).send({ detail: 'Authentication required' });
  try {
    const claims = await verifyAccessToken(header.slice(7));
    const result = await pool.query('SELECT id, email, role, mode, is_active, is_email_verified FROM users WHERE id = $1', [claims.userId]);
    const row = result.rows[0] as { id: string; email: string; role: string; mode: string; is_active: boolean; is_email_verified: boolean } | undefined;
    if (!row || !row.is_active) return reply.code(401).send({ detail: 'Account is inactive or unavailable' });
    request.authUser = { id: row.id, email: row.email, role: row.role, mode: row.mode, isActive: row.is_active, isEmailVerified: row.is_email_verified };
  } catch { return reply.code(401).send({ detail: 'Invalid or expired access token' }); }
}

export function requireMode(mode: 'client' | 'expert') {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    await requireAuth(request, reply);
    if (reply.sent) return;
    if (request.authUser?.mode !== mode) return reply.code(403).send({ detail: `${mode} mode is required` });
  };
}

export function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  if (request.authUser?.role !== 'admin') return reply.code(403).send({ detail: 'Administrator permission required' });
}
