import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().default('bmap22-api'),
  ACCESS_TOKEN_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().default(30),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  PUBLIC_BASE_URL: z.string().url().default('http://localhost:8000'),
  ANDROID_MAGIC_LINK_BASE_URL: z.string().default('bmap22://auth/magic-link'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GMAIL_SENDER_EMAIL: z.string().optional(),
  GMAIL_OAUTH_CLIENT_ID: z.string().optional(),
  GMAIL_OAUTH_CLIENT_SECRET: z.string().optional(),
  GMAIL_OAUTH_REFRESH_TOKEN: z.string().optional(),
  STORAGE_PROVIDER: z.string().default('unconfigured'),
  PAYMENT_PROVIDER: z.string().default('unconfigured'),
  COMMISSION_BPS: z.coerce.number().int().nonnegative().default(300),
  FOUNDING_USER_LIMIT: z.coerce.number().int().nonnegative().default(500),
});

const env = schema.parse(process.env);
if (env.NODE_ENV === 'production' && !env.DATABASE_URL.startsWith('postgres')) {
  throw new Error('Production DATABASE_URL must use PostgreSQL');
}

export const config = {
  nodeEnv: env.NODE_ENV,
  port: env.PORT,
  databaseUrl: env.DATABASE_URL,
  jwtSecret: new TextEncoder().encode(env.JWT_SECRET),
  jwtIssuer: env.JWT_ISSUER,
  accessTokenMinutes: env.ACCESS_TOKEN_MINUTES,
  refreshTokenDays: env.REFRESH_TOKEN_DAYS,
  corsOrigins: env.CORS_ORIGINS.split(',').map((value) => value.trim()).filter(Boolean),
  publicBaseUrl: env.PUBLIC_BASE_URL,
  androidMagicLinkBaseUrl: env.ANDROID_MAGIC_LINK_BASE_URL,
  googleClientId: env.GOOGLE_CLIENT_ID,
  gmail: {
    senderEmail: env.GMAIL_SENDER_EMAIL,
    clientId: env.GMAIL_OAUTH_CLIENT_ID,
    clientSecret: env.GMAIL_OAUTH_CLIENT_SECRET,
    refreshToken: env.GMAIL_OAUTH_REFRESH_TOKEN,
  },
  storageProvider: env.STORAGE_PROVIDER,
  paymentProvider: env.PAYMENT_PROVIDER,
  commissionBps: env.COMMISSION_BPS,
  foundingUserLimit: env.FOUNDING_USER_LIMIT,
};
