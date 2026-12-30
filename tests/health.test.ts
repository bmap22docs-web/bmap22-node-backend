import { beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.fn();
vi.mock('../src/db/pool.js', () => ({ pool: { query, end: vi.fn() } }));

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/bmap22';
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
process.env.PUBLIC_BASE_URL = 'http://localhost:8000';

const { buildApp } = await import('../src/app.js');

describe('GET /healthz', () => {
  beforeEach(() => query.mockReset());

  it('reports connected only after SELECT 1 succeeds', async () => {
    query.mockResolvedValueOnce({ rows: [{ result: 1 }] });
    const app = await buildApp();
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', database: 'connected' });
    expect(query).toHaveBeenCalledWith('SELECT 1 AS result');
    await app.close();
  });

  it('returns a safe 503 response when PostgreSQL is unavailable', async () => {
    query.mockRejectedValueOnce(new Error('password=must-not-leak')); 
    const app = await buildApp();
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ status: 'unhealthy', database: 'unavailable' });
    expect(response.body).not.toContain('password');
    await app.close();
  });
});
