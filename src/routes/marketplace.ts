import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { newId } from '../security.js';
import { requireAuth, requireMode } from '../auth.js';

const idParams = z.object({ id: z.string().uuid() });
const jobSchema = z.object({ title: z.string().min(3).max(200), description: z.string().min(10), category: z.string().max(100).optional(), skills: z.string().optional(), location: z.string().max(160).optional(), work_mode: z.enum(['remote', 'hybrid', 'onsite']).default('remote'), job_type: z.enum(['freelance', 'employment', 'service']).default('freelance'), budget_minor: z.number().int().nonnegative().optional(), currency: z.string().length(3).default('USD') });
const profileSchema = z.object({ full_name: z.string().min(2).max(160).optional(), username: z.string().max(80).nullable().optional(), headline: z.string().max(160).nullable().optional(), bio: z.string().nullable().optional(), location: z.string().max(160).nullable().optional(), skills: z.string().nullable().optional(), avatar_url: z.string().max(500).nullable().optional() });

export async function marketplaceRoutes(app: FastifyInstance) {
  app.get('/api/v1/profiles/me', { preHandler: requireAuth }, async (request, reply) => {
    const result = await pool.query('SELECT full_name,username,headline,bio,location,skills,avatar_url FROM user_profiles WHERE user_id=$1', [request.authUser!.id]);
    if (!result.rowCount) return reply.code(404).send({ detail: 'Profile not found' });
    return result.rows[0];
  });

  app.patch('/api/v1/profiles/me', { preHandler: requireAuth }, async (request, reply) => {
    const input = profileSchema.parse(request.body);
    const keys = Object.keys(input) as (keyof typeof input)[];
    if (!keys.length) return reply.code(400).send({ detail: 'No profile fields supplied' });
    const assignments = keys.map((key, index) => `${key}=$${index + 2}`).join(', ');
    const values = keys.map((key) => input[key]);
    const result = await pool.query(`UPDATE user_profiles SET ${assignments} WHERE user_id=$1 RETURNING full_name,username,headline,bio,location,skills,avatar_url`, [request.authUser!.id, ...values]);
    return result.rows[0];
  });

  app.get('/api/v1/jobs', async (request) => {
    const query = z.object({ search: z.string().optional(), category: z.string().optional(), location: z.string().optional(), work_mode: z.string().optional(), job_type: z.string().optional(), status: z.string().default('open'), limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).default(0) }).parse(request.query);
    const values: unknown[] = [];
    const conditions = ['status=$1']; values.push(query.status);
    for (const [column, value] of [['category', query.category], ['location', query.location], ['work_mode', query.work_mode], ['job_type', query.job_type]] as const) {
      if (value) { values.push(value); conditions.push(`${column}=$${values.length}`); }
    }
    if (query.search) { values.push(`%${query.search}%`); conditions.push(`(title ILIKE $${values.length} OR description ILIKE $${values.length})`); }
    values.push(query.limit, query.offset);
    const result = await pool.query(`SELECT * FROM jobs WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT $${values.length - 1} OFFSET $${values.length}`, values);
    return result.rows;
  });

  app.post('/api/v1/jobs', { preHandler: requireMode('client') }, async (request, reply) => {
    const input = jobSchema.parse(request.body); const id = newId();
    const result = await pool.query(`INSERT INTO jobs(id,client_id,title,description,category,skills,location,work_mode,job_type,budget_minor,currency) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [id, request.authUser!.id, input.title, input.description, input.category ?? null, input.skills ?? null, input.location ?? null, input.work_mode, input.job_type, input.budget_minor ?? null, input.currency.toUpperCase()]);
    return reply.code(201).send(result.rows[0]);
  });

  app.get('/api/v1/jobs/:id', async (request, reply) => {
    const { id } = idParams.parse(request.params); const result = await pool.query('SELECT * FROM jobs WHERE id=$1', [id]);
    if (!result.rowCount) return reply.code(404).send({ detail: 'Job not found' }); return result.rows[0];
  });

  app.post('/api/v1/applications/jobs/:id', { preHandler: requireMode('expert') }, async (request, reply) => {
    const { id } = idParams.parse(request.params); const input = z.object({ cover_note: z.string().max(4000).nullable().optional() }).parse(request.body);
    const job = (await pool.query('SELECT id,client_id,status FROM jobs WHERE id=$1', [id])).rows[0] as { id: string; client_id: string; status: string } | undefined;
    if (!job || job.status !== 'open') return reply.code(404).send({ detail: 'Open job not found' });
    if (job.client_id === request.authUser!.id) return reply.code(400).send({ detail: 'You cannot apply to your own job' });
    try { const result = await pool.query('INSERT INTO job_applications(id,job_id,expert_id,cover_note) VALUES($1,$2,$3,$4) RETURNING *', [newId(), id, request.authUser!.id, input.cover_note ?? null]); return reply.code(201).send(result.rows[0]); }
    catch (error: any) { if (error?.code === '23505') return reply.code(409).send({ detail: 'You have already applied to this job' }); throw error; }
  });

  app.get('/api/v1/applications/me', { preHandler: requireAuth }, async (request) => (await pool.query('SELECT * FROM job_applications WHERE expert_id=$1 ORDER BY created_at DESC', [request.authUser!.id])).rows);

  app.get('/api/v1/applications/jobs/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = idParams.parse(request.params); const job = (await pool.query('SELECT client_id FROM jobs WHERE id=$1', [id])).rows[0];
    if (!job) return reply.code(404).send({ detail: 'Job not found' }); if (job.client_id !== request.authUser!.id && request.authUser!.role !== 'admin') return reply.code(403).send({ detail: 'Only the job owner can view applications' });
    return (await pool.query('SELECT * FROM job_applications WHERE job_id=$1 ORDER BY created_at DESC', [id])).rows;
  });

  app.patch('/api/v1/applications/:id/decision', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = idParams.parse(request.params); const input = z.object({ status: z.enum(['accepted', 'rejected']) }).parse(request.body);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const application = (await client.query('SELECT a.*,j.client_id,j.title,j.description FROM job_applications a JOIN jobs j ON j.id=a.job_id WHERE a.id=$1 FOR UPDATE', [id])).rows[0];
      if (!application) { await client.query('ROLLBACK'); return reply.code(404).send({ detail: 'Application not found' }); }
      if (application.client_id !== request.authUser!.id && request.authUser!.role !== 'admin') { await client.query('ROLLBACK'); return reply.code(403).send({ detail: 'Only the job owner can decide applications' }); }
      await client.query('UPDATE job_applications SET status=$1 WHERE id=$2', [input.status, id]);
      let projectId: string | null = null;
      if (input.status === 'accepted') {
        const existing = (await client.query('SELECT id FROM projects WHERE application_id=$1', [id])).rows[0];
        if (existing) projectId = existing.id;
        else { projectId = newId(); await client.query('INSERT INTO projects(id,application_id,job_id,client_id,expert_id,title,description) VALUES($1,$2,$3,$4,$5,$6,$7)', [projectId,id,application.job_id,application.client_id,application.expert_id,application.title,application.description]); await client.query('INSERT INTO project_activities(id,project_id,actor_id,event_type,detail) VALUES($1,$2,$3,$4,$5)', [newId(),projectId,request.authUser!.id,'created','Project created from accepted application']); }
        await client.query("UPDATE jobs SET status='filled',updated_at=now() WHERE id=$1", [application.job_id]);
      }
      await client.query('COMMIT');
      return { application: { ...application, status: input.status }, project_id: projectId };
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  });

  app.get('/api/v1/projects', { preHandler: requireAuth }, async (request) => {
    if (request.authUser!.role === 'admin') return (await pool.query('SELECT * FROM projects ORDER BY updated_at DESC')).rows;
    return (await pool.query('SELECT * FROM projects WHERE client_id=$1 OR expert_id=$1 ORDER BY updated_at DESC', [request.authUser!.id])).rows;
  });

  app.get('/api/v1/projects/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = idParams.parse(request.params); const result = await pool.query('SELECT * FROM projects WHERE id=$1', [id]); const project = result.rows[0];
    if (!project) return reply.code(404).send({ detail: 'Project not found' }); if (request.authUser!.role !== 'admin' && ![project.client_id, project.expert_id].includes(request.authUser!.id)) return reply.code(403).send({ detail: 'Project access is restricted' }); return project;
  });

  app.post('/api/v1/reports', { preHandler: requireAuth }, async (request, reply) => {
    const input = z.object({ target_type: z.enum(['job','user','post','comment','message','application']), target_id: z.string(), category: z.string().min(3).max(80), description: z.string().max(4000).nullable().optional() }).parse(request.body);
    const result = await pool.query('INSERT INTO user_reports(id,reporter_id,target_type,target_id,category,description) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [newId(),request.authUser!.id,input.target_type,input.target_id,input.category,input.description ?? null]); return reply.code(201).send(result.rows[0]);
  });
}
