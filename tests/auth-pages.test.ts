import { describe, expect, it, vi } from 'vitest';

const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
vi.mock('../src/db/pool.js', () => ({ pool: { query, end: vi.fn() } }));

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/bmap22';
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
process.env.PUBLIC_BASE_URL = 'http://localhost:8000';

const { buildApp } = await import('../src/app.js');

describe('BMAP22 authentication pages', () => {
  it('serves the repository-root index.html at the backend root', async () => {
    const app = await buildApp();
    const response = await app.inject({ method: 'GET', url: '/' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.body).toContain('Welcome to BMAP22');
    await app.close();
  });

  it('serves the branded Lumora continuation page without password fields', async () => {
    const app = await buildApp();
    const response = await app.inject({ method: 'GET', url: '/auth/login' });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('Continue with Lumora');
    expect(response.body).toContain('Work smart not hard.');
    expect(response.body).not.toContain('type="password"');
    await app.close();
  });

  it('does not send a guessed Lumora request before configuration exists', async () => {
    const app = await buildApp();
    const start = await app.inject({ method: 'GET', url: '/auth/lumora/start' });
    const callback = await app.inject({ method: 'GET', url: '/auth/lumora/callback?code=example' });
    expect(start.statusCode).toBe(503);
    expect(callback.statusCode).toBe(501);
    expect(start.body).not.toContain('client_secret');
    expect(callback.body).not.toContain('example');
    await app.close();
  });
});
