import argon2 from 'argon2';
import { SignJWT, jwtVerify } from 'jose';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { config } from './config.js';

export async function hashPassword(password: string) {
  return argon2.hash(password, { type: argon2.argon2id });
}

export async function verifyPassword(password: string, hash: string) {
  try { return await argon2.verify(hash, password); } catch { return false; }
}

export async function createAccessToken(userId: string, role: string) {
  return new SignJWT({ sub: userId, role, type: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(config.jwtIssuer)
    .setIssuedAt()
    .setExpirationTime(`${config.accessTokenMinutes}m`)
    .sign(config.jwtSecret);
}

export async function verifyAccessToken(token: string) {
  const { payload } = await jwtVerify(token, config.jwtSecret, { issuer: config.jwtIssuer });
  if (payload.type !== 'access' || typeof payload.sub !== 'string') throw new Error('invalid access token');
  return { userId: payload.sub, role: typeof payload.role === 'string' ? payload.role : 'user' };
}

export function newOpaqueToken() { return randomBytes(48).toString('base64url'); }
export function hashToken(value: string) { return createHash('sha256').update(value).digest('hex'); }
export function newId() { return randomUUID(); }
