import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { config } from '../config.js';
import { createAccessToken, hashPassword, hashToken, newId, newOpaqueToken, verifyPassword } from '../security.js';
import { requireAuth } from '../auth.js';
import { emailService } from '../services/email.js';

const registerSchema = z.object({ email: z.string().email(), password: z.string().min(8).max(128), full_name: z.string().min(2).max(160), mode: z.enum(['client', 'expert']).default('client') });
const loginSchema = z.object({ email: z.string().email(), password: z.string() });
const emailSchema = z.object({ email: z.string().email() });
const resetSchema = z.object({ token: z.string().min(32), new_password: z.string().min(8).max(128) });

async function issueTokens(user: { id: string; role: string }) {
  const accessToken = await createAccessToken(user.id, user.role);
  const refreshToken = newOpaqueToken();
  await pool.query('INSERT INTO refresh_tokens(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+($4 || \' days\')::interval)', [newId(), user.id, hashToken(refreshToken), config.refreshTokenDays]);
  return { access_token: accessToken, refresh_token: refreshToken, token_type: 'bearer' };
}

async function createAuthToken(userId: string, purpose: string, minutes: number) {
  const raw = newOpaqueToken();
  await pool.query('INSERT INTO auth_tokens(id,user_id,token_hash,purpose,expires_at) VALUES($1,$2,$3,$4,now()+($5 || \' minutes\')::interval)', [newId(), userId, hashToken(raw), purpose, minutes]);
  return raw;
}

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/v1/auth/register', async (request, reply) => {
    const input = registerSchema.parse(request.body);
    const email = input.email.toLowerCase();
    const passwordHash = await hashPassword(input.password);
    const userId = newId();
    try {
      await withTransaction(async (client) => {
        await client.query('INSERT INTO users(id,email,password_hash,mode,is_email_verified) VALUES($1,$2,$3,$4,false)', [userId, email, passwordHash, input.mode]);
        await client.query('INSERT INTO user_profiles(id,user_id,full_name) VALUES($1,$2,$3)', [newId(), userId, input.full_name]);
      });
    } catch (error: any) {
      if (error?.code === '23505') return reply.code(409).send({ detail: 'An account with these credentials already exists' });
      throw error;
    }
    const token = await createAuthToken(userId, 'email_verification', 24 * 60);
    const link = `${config.publicBaseUrl}/api/v1/auth/verify-email?token=${token}`;
    const sent = await emailService.send(email, 'Verify your BMAP22 account', `Open this link to verify your account:\n\n${link}`);
    return reply.code(201).send({ user_id: userId, email, email_verification_required: true, verification_email_sent: sent });
  });

  app.get('/api/v1/auth/verify-email', async (request, reply) => {
    const query = z.object({ token: z.string().min(32) }).parse(request.query);
    const result = await pool.query(`UPDATE auth_tokens SET used_at=now() WHERE token_hash=$1 AND purpose='email_verification' AND used_at IS NULL AND expires_at>now() RETURNING user_id`, [hashToken(query.token)]);
    if (!result.rowCount) return reply.code(400).send({ detail: 'Invalid or expired token' });
    await pool.query('UPDATE users SET is_email_verified=true WHERE id=$1', [result.rows[0].user_id]);
    return { message: 'Email verified successfully' };
  });

  app.post('/api/v1/auth/login', async (request, reply) => {
    const input = loginSchema.parse(request.body);
    const result = await pool.query('SELECT id,password_hash,role,is_active,is_email_verified FROM users WHERE email=$1', [input.email.toLowerCase()]);
    const user = result.rows[0] as { id: string; password_hash: string; role: string; is_active: boolean; is_email_verified: boolean } | undefined;
    if (!user || !(await verifyPassword(input.password, user.password_hash))) return reply.code(401).send({ detail: 'Invalid credentials' });
    if (!user.is_email_verified) return reply.code(403).send({ detail: 'Email verification is required' });
    if (!user.is_active) return reply.code(401).send({ detail: 'Account is unavailable' });
    return issueTokens(user);
  });

  app.post('/api/v1/auth/refresh', async (request, reply) => {
    const input = z.object({ refresh_token: z.string().min(32) }).parse(request.body);
    const result = await pool.query('SELECT id,user_id FROM refresh_tokens WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now()', [hashToken(input.refresh_token)]);
    const record = result.rows[0] as { id: string; user_id: string } | undefined;
    if (!record) return reply.code(401).send({ detail: 'Invalid refresh token' });
    const user = (await pool.query('SELECT id,role,is_active,is_email_verified FROM users WHERE id=$1', [record.user_id])).rows[0] as { id: string; role: string; is_active: boolean; is_email_verified: boolean } | undefined;
    if (!user?.is_active || !user.is_email_verified) return reply.code(401).send({ detail: 'Account is unavailable' });
    await pool.query('UPDATE refresh_tokens SET revoked_at=now() WHERE id=$1', [record.id]);
    return issueTokens(user);
  });

  app.post('/api/v1/auth/logout', async (request) => {
    const input = z.object({ refresh_token: z.string().min(32) }).parse(request.body);
    await pool.query('UPDATE refresh_tokens SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL', [hashToken(input.refresh_token)]);
    return { message: 'Session revoked' };
  });

  app.post('/api/v1/auth/logout-all', { preHandler: requireAuth }, async (request) => {
    await pool.query('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [request.authUser!.id]);
    return { message: 'All sessions revoked' };
  });

  app.get('/api/v1/auth/me', { preHandler: requireAuth }, async (request) => {
    const result = await pool.query(`SELECT u.id,u.email,u.role,u.mode,u.is_email_verified,p.full_name,p.username,p.headline,p.bio,p.location,p.skills,p.avatar_url FROM users u JOIN user_profiles p ON p.user_id=u.id WHERE u.id=$1`, [request.authUser!.id]);
    return result.rows[0];
  });

  app.post('/api/v1/auth/password-reset/request', async (request) => {
    const input = emailSchema.parse(request.body);
    const user = (await pool.query('SELECT id,email,is_active FROM users WHERE email=$1', [input.email.toLowerCase()])).rows[0] as { id: string; email: string; is_active: boolean } | undefined;
    let delivered: boolean | null = null;
    if (user?.is_active) {
      const token = await createAuthToken(user.id, 'password_reset', 30);
      delivered = await emailService.send(user.email, 'Reset your BMAP22 password', `Use this token in the BMAP22 app: ${token}`);
    }
    return { message: 'If the account exists, password-reset instructions will be sent.', delivered };
  });

  app.post('/api/v1/auth/password-reset/confirm', async (request, reply) => {
    const input = resetSchema.parse(request.body);
    const result = await pool.query(`UPDATE auth_tokens SET used_at=now() WHERE token_hash=$1 AND purpose='password_reset' AND used_at IS NULL AND expires_at>now() RETURNING user_id`, [hashToken(input.token)]);
    if (!result.rowCount) return reply.code(400).send({ detail: 'Invalid or expired token' });
    await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await hashPassword(input.new_password), result.rows[0].user_id]);
    await pool.query('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [result.rows[0].user_id]);
    return { message: 'Password reset successfully' };
  });
}
