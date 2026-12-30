import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { WebSocket, WebSocketServer } from 'ws';
import { pool } from '../db/pool.js';
import { newId, verifyAccessToken } from '../security.js';
import { requireAuth } from '../auth.js';

const params = z.object({ id: z.string().uuid() });
const messageSchema = z.object({ body: z.string().max(10000).nullable().optional(), message_type: z.enum(['text','attachment','voice_note']).default('text'), attachment_url: z.string().max(1000).nullable().optional(), voice_note_url: z.string().max(1000).nullable().optional(), client_message_id: z.string().max(100).nullable().optional() });
const sockets = new Map<string, Set<WebSocket>>();

function isMember(conversationId: string, userId: string) { return pool.query('SELECT 1 FROM conversation_participants WHERE conversation_id=$1 AND user_id=$2', [conversationId, userId]).then((result) => Boolean(result.rowCount)); }
function broadcast(conversationId: string, payload: unknown, exclude?: WebSocket) { for (const socket of sockets.get(conversationId) ?? []) if (socket !== exclude && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload)); }

export async function messagingRoutes(app: FastifyInstance) {
  app.post('/api/v1/conversations', { preHandler: requireAuth }, async (request, reply) => {
    const input = z.object({ participant_id: z.string().uuid(), project_id: z.string().uuid().nullable().optional() }).parse(request.body);
    if (input.participant_id === request.authUser!.id) return reply.code(400).send({ detail: 'A conversation requires another participant' });
    const other = (await pool.query('SELECT id,is_active FROM users WHERE id=$1', [input.participant_id])).rows[0];
    if (!other?.is_active) return reply.code(404).send({ detail: 'Participant not found' });
    const conversationId = newId();
    await pool.query('INSERT INTO conversations(id,project_id) VALUES($1,$2)', [conversationId,input.project_id ?? null]);
    await pool.query('INSERT INTO conversation_participants(id,conversation_id,user_id) VALUES($1,$2,$3),($4,$2,$5)', [newId(),conversationId,request.authUser!.id,newId(),input.participant_id]);
    return reply.code(201).send((await pool.query('SELECT * FROM conversations WHERE id=$1', [conversationId])).rows[0]);
  });

  app.get('/api/v1/conversations', { preHandler: requireAuth }, async (request) => (await pool.query('SELECT c.* FROM conversations c JOIN conversation_participants cp ON cp.conversation_id=c.id WHERE cp.user_id=$1 ORDER BY c.updated_at DESC', [request.authUser!.id])).rows);

  app.get('/api/v1/conversations/:id/messages', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = params.parse(request.params); if (!(await isMember(id, request.authUser!.id))) return reply.code(403).send({ detail: 'Conversation access is restricted' });
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) }).parse(request.query);
    return (await pool.query('SELECT * FROM messages WHERE conversation_id=$1 ORDER BY created_at DESC LIMIT $2', [id,query.limit])).rows.reverse();
  });

  app.post('/api/v1/conversations/:id/messages', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = params.parse(request.params); if (!(await isMember(id, request.authUser!.id))) return reply.code(403).send({ detail: 'Conversation access is restricted' });
    const input = messageSchema.parse(request.body); if (!input.body && !input.attachment_url && !input.voice_note_url) return reply.code(422).send({ detail: 'A message requires text or a media reference' });
    if (input.client_message_id) { const existing = (await pool.query('SELECT * FROM messages WHERE conversation_id=$1 AND sender_id=$2 AND client_message_id=$3', [id,request.authUser!.id,input.client_message_id])).rows[0]; if (existing) return existing; }
    const result = await pool.query('INSERT INTO messages(id,conversation_id,sender_id,body,message_type,attachment_url,voice_note_url,client_message_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *', [newId(),id,request.authUser!.id,input.body ?? null,input.message_type,input.attachment_url ?? null,input.voice_note_url ?? null,input.client_message_id ?? null]);
    await pool.query('UPDATE conversations SET updated_at=now() WHERE id=$1', [id]); const message = result.rows[0]; broadcast(id, { type: 'message', message }); return reply.code(201).send(message);
  });

  app.post('/api/v1/conversations/:id/read', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = params.parse(request.params); if (!(await isMember(id, request.authUser!.id))) return reply.code(403).send({ detail: 'Conversation access is restricted' });
    await pool.query('UPDATE conversation_participants SET last_read_at=now() WHERE conversation_id=$1 AND user_id=$2', [id,request.authUser!.id]); return { conversation_id: id, unread_count: 0 };
  });

  app.get('/api/v1/conversations/:id/unread', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = params.parse(request.params); if (!(await isMember(id, request.authUser!.id))) return reply.code(403).send({ detail: 'Conversation access is restricted' });
    const result = await pool.query(`SELECT count(*)::int AS unread_count FROM messages m JOIN conversation_participants cp ON cp.conversation_id=m.conversation_id AND cp.user_id=$2 WHERE m.conversation_id=$1 AND m.sender_id<>$2 AND (cp.last_read_at IS NULL OR m.created_at>cp.last_read_at)`, [id,request.authUser!.id]); return { conversation_id: id, unread_count: result.rows[0].unread_count };
  });
}

export function registerMessagingWebSocket(server: any) {
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', async (request: any, socket: any, head: any) => {
    const url = new URL(request.url, 'http://localhost'); const match = url.pathname.match(/^\/api\/v1\/ws\/conversations\/([^/]+)$/); const token = url.searchParams.get('token');
    if (!match || !token) return;
    try {
      const conversationId = match[1]!;
      const claims = await verifyAccessToken(token); if (!(await isMember(conversationId, claims.userId))) throw new Error('not member');
      wss.handleUpgrade(request, socket, head, (ws) => {
        const members = sockets.get(conversationId) ?? new Set<WebSocket>(); members.add(ws); sockets.set(conversationId, members);
        ws.send(JSON.stringify({ type: 'connected', conversation_id: conversationId }));
        ws.on('message', async (raw) => {
          try {
            const event = JSON.parse(raw.toString()) as { type?: string; message?: unknown };
            if (event.type === 'read') { await pool.query('UPDATE conversation_participants SET last_read_at=now() WHERE conversation_id=$1 AND user_id=$2', [conversationId, claims.userId]); return; }
            if (event.type !== 'message') return ws.send(JSON.stringify({ type: 'error', detail: 'Unsupported event type' }));
            const input = messageSchema.parse(event.message); if (!input.body && !input.attachment_url && !input.voice_note_url) return ws.send(JSON.stringify({ type: 'error', detail: 'A message requires text or media' }));
            const result = await pool.query('INSERT INTO messages(id,conversation_id,sender_id,body,message_type,attachment_url,voice_note_url,client_message_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *', [newId(),conversationId,claims.userId,input.body ?? null,input.message_type,input.attachment_url ?? null,input.voice_note_url ?? null,input.client_message_id ?? null]);
            await pool.query('UPDATE conversations SET updated_at=now() WHERE id=$1', [conversationId]); const message = result.rows[0]; broadcast(conversationId, { type: 'message', message }, ws); ws.send(JSON.stringify({ type: 'accepted', message_id: message.id }));
          } catch { ws.send(JSON.stringify({ type: 'error', detail: 'Invalid message' })); }
        });
        ws.on('close', () => { members.delete(ws); if (!members.size) sockets.delete(conversationId); });
      });
    } catch { socket.destroy(); }
  });
}
