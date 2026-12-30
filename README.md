# BMAP22 Node.js backend

A TypeScript/Fastify replacement for the supplied BMAP22 Python/FastAPI backend. It preserves the Python reference API’s core authentication, marketplace, project, reporting and messaging behavior while keeping PostgreSQL table names and relationships compatible with existing data.

## Status and scope

This project is a standalone backend replacement. The Android application has not been modified. Payment and object-storage providers remain explicit configuration boundaries (`unconfigured` by default); no unsupported provider behavior is invented.

The Python reference was compared against the Node route modules for authentication, profiles, jobs, job applications, projects, milestones, activity, reports, conversations, messages and legal pages. The generated OpenAPI document is available at `/docs` when the service is running.

## Run locally

Requirements: Node.js 20 or later and PostgreSQL/Supabase PostgreSQL.

```bash
cp .env.example .env
# Set DATABASE_URL and a random JWT_SECRET of at least 32 characters.
npm ci
npm run migrate
npm run dev
```

The API listens on `0.0.0.0:$PORT` (default `8000`). Health: `GET /healthz`; Swagger UI: `/docs`.

## Environment variables

`DATABASE_URL` is required. `JWT_SECRET` must be a random secret with at least 32 characters and must not be committed. `NODE_ENV` is `development`, `test` or `production`; production requires a PostgreSQL URL. `PORT`, `JWT_ISSUER`, `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS`, `CORS_ORIGINS`, `PUBLIC_BASE_URL` and `ANDROID_MAGIC_LINK_BASE_URL` control runtime behavior.

`GOOGLE_CLIENT_ID` is reserved for future Google/OIDC identity flows. Gmail delivery requires all four Gmail settings (`GMAIL_SENDER_EMAIL`, `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_OAUTH_REFRESH_TOKEN`); otherwise registration/reset email delivery reports that delivery is unavailable without exposing secrets. `STORAGE_PROVIDER`, `PAYMENT_PROVIDER`, `COMMISSION_BPS` and `FOUNDING_USER_LIMIT` are configuration boundaries carried forward from the reference deployment.

## API inventory

### Authentication

- `POST /api/v1/auth/register`
- `GET /api/v1/auth/verify-email`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh` (rotates and revokes the prior refresh token)
- `POST /api/v1/auth/logout`
- `POST /api/v1/auth/logout-all`
- `GET /api/v1/auth/me`
- `POST /api/v1/auth/password-reset/request`
- `POST /api/v1/auth/password-reset/confirm`

Passwords use Argon2id. Access tokens are short-lived JWTs; refresh tokens are opaque, hashed at rest and revocable. Unverified accounts cannot log in.

### Profiles, jobs and applications

- `GET/PATCH /api/v1/profiles/me`
- `GET /api/v1/jobs`
- `POST /api/v1/jobs` (client mode)
- `GET /api/v1/jobs/:id`
- `POST /api/v1/applications/jobs/:id` (expert mode; duplicate applications are rejected)
- `GET /api/v1/applications/me`
- `GET /api/v1/applications/jobs/:id`
- `PATCH /api/v1/applications/:id/decision`
- `POST /api/v1/reports`

Accepting an application creates the project and creation activity within a PostgreSQL transaction and marks the job filled. The decision handler rolls back before all not-found or unauthorized exits.

### Projects and messaging

- `GET /api/v1/projects`
- `GET/PATCH /api/v1/projects/:id`
- `GET /api/v1/projects/:id/milestones`
- `POST /api/v1/projects/:id/milestones`
- `PATCH /api/v1/projects/:id/milestones/:milestoneId`
- `GET /api/v1/projects/:id/activity`
- `POST /api/v1/conversations`
- `GET /api/v1/conversations`
- `GET/POST /api/v1/conversations/:id/messages`
- `POST /api/v1/conversations/:id/read`
- `GET /api/v1/conversations/:id/unread`
- WebSocket: `/api/v1/ws/conversations/:conversationId?token=<access-token>`

Conversation membership is checked for REST and WebSocket access. Messages persist in PostgreSQL, support client IDs for idempotency, broadcast to connected members and maintain read/unread state.

### Legal pages

- `/legal/privacy-policy`
- `/legal/terms-and-conditions`
- `/legal/community-guidelines`
- `/legal/safety-and-reporting`
- `/legal/payments-and-refunds`
- `/legal/account-deletion`

These are public route placeholders matching the reference route surface. Product/legal owners should replace the placeholder text with approved final policy content before launch.

## Database and safe migration strategy

The baseline migration creates `schema_migrations` plus the 13 application tables: `users`, `user_profiles`, `jobs`, `job_applications`, `refresh_tokens`, `auth_tokens`, `user_reports`, `projects`, `project_milestones`, `project_activities`, `conversations`, `conversation_participants` and `messages`. It preserves the Python names, UUID relationships, foreign-key deletion rules, unique constraints and indexes.

Run migrations only against the intended database:

```bash
DATABASE_URL='postgresql://...' npm run migrate
```

The runner sorts SQL files, records versions in `schema_migrations`, skips already-recorded versions, wraps each new migration in a transaction and rolls back a failed migration. The baseline uses `CREATE TABLE IF NOT EXISTS` and does not delete or reset application rows. Review a backup and compare the target schema before first production application. Do not run it against production merely to test the service; use a disposable database for validation.

For an existing Supabase database, first inspect whether its existing Alembic migration history and tables already match the reference. Do not mark a migration as applied or run a second competing baseline until the database owner has approved a reconciliation plan. Existing user data should be preserved by additive, reviewed migrations only.

## Supabase setup

Create or select the existing Supabase PostgreSQL project, obtain its pooled or direct PostgreSQL connection URL, and set it as the Render `DATABASE_URL` secret. Take a database backup, inspect current tables and migration history, then run `npm run migrate` once from a controlled deployment or one-off job. The service uses TLS in production and never returns connection strings or database errors from `/healthz`.

## Render deployment

`render.yaml` defines a Node web service:

```text
Build: npm ci && npm run build
Start: npm run migrate && npm start
Health: /healthz
```

Set `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS` and `PUBLIC_BASE_URL` as Render secrets/environment variables. Set the remaining optional variables as required. Verify `/healthz` returns HTTP 200 and `database: connected` before testing login. A failed `SELECT 1` returns HTTP 503 with only `database: unavailable`.

## Android integration notes

No Android source was changed. The app should point its existing HTTP client at the deployed Node base URL and retain its current request/response handling after endpoint compatibility testing. Verify bearer-token refresh, email-verification gating, job/application/project flows, and WebSocket URL handling in a staging environment before changing production configuration. The Android deep-link base URL is configurable and does not require an Android code change in this backend stage.

## Lumora SSO readiness

`src/services/sso.ts` defines an intentionally unconfigured OIDC/OAuth2 boundary. No issuer, client ID, redirect URI, scopes, token contract or Lumora endpoint has been assumed. BMAP22 retains independent email/password login, and passwords are never shared with Lumora. A future integration should validate Lumora-issued tokens against its documented issuer/JWKS, map a stable external subject to a BMAP22 user, and keep BMAP22 refresh/session records separate. Configuration and routes should be added only after Lumora provides its contract and the integration is authorized.

## Tests and verification

```bash
npm test
npm run build
npm run lint
```

The current automated tests cover successful and failed real-query health behavior, including safe error responses. Database-backed integration tests for registration verification gating, refresh rotation, duplicate applications/project creation, participant authorization, messaging idempotency and unread/read state require a disposable PostgreSQL database or an explicitly provisioned staging database; they are not run against production by this project.

## Security and operations notes

Do not commit `.env`, JWT secrets, Gmail credentials or database URLs. Review `npm audit` before production release; dependency advisories must be resolved or documented by the release owner. The migration command is not a destructive reset. Keep the Python backend available for rollback until API and data compatibility testing is complete.
