import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { newId } from '../security.js';
import { requireAuth } from '../auth.js';

const params = z.object({ id: z.string().uuid() });
async function projectFor(userId: string, role: string, id: string) {
  const result = await pool.query('SELECT * FROM projects WHERE id=$1', [id]);
  const project = result.rows[0];
  if (!project) return { project: null, forbidden: false };
  return { project, forbidden: role !== 'admin' && project.client_id !== userId && project.expert_id !== userId };
}

export async function projectRoutes(app: FastifyInstance) {
  app.patch('/api/v1/projects/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = params.parse(request.params); const { project, forbidden } = await projectFor(request.authUser!.id, request.authUser!.role, id);
    if (!project) return reply.code(404).send({ detail: 'Project not found' }); if (forbidden) return reply.code(403).send({ detail: 'Project access is restricted' });
    const input = z.object({ status: z.enum(['active','paused','completed','cancelled']).optional(), progress_percent: z.number().int().min(0).max(100).optional(), due_at: z.string().datetime().nullable().optional() }).parse(request.body);
    if (input.status && ['completed','cancelled'].includes(input.status) && request.authUser!.id !== project.client_id && request.authUser!.role !== 'admin') return reply.code(403).send({ detail: 'Only the client can close or cancel a project' });
    const updates: string[] = []; const values: unknown[] = [];
    if (input.status) { values.push(input.status); updates.push(`status=$${values.length}`); }
    if (input.progress_percent !== undefined) { values.push(input.progress_percent); updates.push(`progress_percent=$${values.length}`); }
    if (input.due_at !== undefined) { values.push(input.due_at); updates.push(`due_at=$${values.length}`); }
    if (!updates.length) return project;
    values.push(id); const result = await pool.query(`UPDATE projects SET ${updates.join(',')},updated_at=now() WHERE id=$${values.length} RETURNING *`, values);
    if (input.status) await pool.query('INSERT INTO project_activities(id,project_id,actor_id,event_type,detail) VALUES($1,$2,$3,$4,$5)', [newId(),id,request.authUser!.id,'status_changed',input.status]);
    if (input.progress_percent !== undefined) await pool.query('INSERT INTO project_activities(id,project_id,actor_id,event_type,detail) VALUES($1,$2,$3,$4,$5)', [newId(),id,request.authUser!.id,'progress_updated',String(input.progress_percent)]);
    return result.rows[0];
  });

  app.get('/api/v1/projects/:id/milestones', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = params.parse(request.params); const { project, forbidden } = await projectFor(request.authUser!.id, request.authUser!.role, id);
    if (!project) return reply.code(404).send({ detail: 'Project not found' }); if (forbidden) return reply.code(403).send({ detail: 'Project access is restricted' });
    return (await pool.query('SELECT * FROM project_milestones WHERE project_id=$1 ORDER BY created_at', [id])).rows;
  });

  app.post('/api/v1/projects/:id/milestones', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = params.parse(request.params); const { project, forbidden } = await projectFor(request.authUser!.id, request.authUser!.role, id);
    if (!project) return reply.code(404).send({ detail: 'Project not found' }); if (forbidden) return reply.code(403).send({ detail: 'Project access is restricted' });
    const input = z.object({ title: z.string().min(2).max(200), description: z.string().max(5000).nullable().optional(), due_at: z.string().datetime().nullable().optional() }).parse(request.body);
    const result = await pool.query('INSERT INTO project_milestones(id,project_id,title,description,due_at) VALUES($1,$2,$3,$4,$5) RETURNING *', [newId(),id,input.title,input.description ?? null,input.due_at ?? null]);
    return reply.code(201).send(result.rows[0]);
  });

  app.patch('/api/v1/projects/:id/milestones/:milestoneId', { preHandler: requireAuth }, async (request, reply) => {
    const route = z.object({ id: z.string().uuid(), milestoneId: z.string().uuid() }).parse(request.params); const { project, forbidden } = await projectFor(request.authUser!.id, request.authUser!.role, route.id);
    if (!project) return reply.code(404).send({ detail: 'Project not found' }); if (forbidden) return reply.code(403).send({ detail: 'Project access is restricted' });
    const input = z.object({ title: z.string().min(2).max(200).optional(), description: z.string().max(5000).nullable().optional(), due_at: z.string().datetime().nullable().optional(), status: z.enum(['pending','in_progress','completed','cancelled']).optional() }).parse(request.body);
    const result = await pool.query('UPDATE project_milestones SET title=COALESCE($1,title),description=COALESCE($2,description),due_at=COALESCE($3,due_at),status=COALESCE($4,status),completed_at=CASE WHEN $4=\'completed\' THEN now() WHEN $4 IS NOT NULL THEN NULL ELSE completed_at END WHERE id=$5 AND project_id=$6 RETURNING *', [input.title ?? null,input.description ?? null,input.due_at ?? null,input.status ?? null,route.milestoneId,route.id]);
    if (!result.rowCount) return reply.code(404).send({ detail: 'Milestone not found' }); return result.rows[0];
  });

  app.get('/api/v1/projects/:id/activity', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = params.parse(request.params); const { project, forbidden } = await projectFor(request.authUser!.id, request.authUser!.role, id);
    if (!project) return reply.code(404).send({ detail: 'Project not found' }); if (forbidden) return reply.code(403).send({ detail: 'Project access is restricted' });
    return (await pool.query('SELECT * FROM project_activities WHERE project_id=$1 ORDER BY created_at DESC', [id])).rows;
  });
}
