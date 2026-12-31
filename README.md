# BMAP22 Node.js backend

A TypeScript/Fastify replacement for the supplied BMAP22 Python/FastAPI backend. It preserves the Python reference API’s core authentication, marketplace, project, reporting and messaging behavior while keeping PostgreSQL table names and relationships compatible with existing data.

## Status and scope

This project is a standalone backend replacement. The Android application has not been modified. Lumora is the agreed sole authentication provider during the partnership, but its technical authentication contract has not yet been supplied. Payment and object-storage providers remain explicit configuration boundaries (`unconfigured` by default); no unsupported provider behavior is invented.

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

The backend also serves the preparation interface at `/auth/login`, `/auth/link-old`, `/auth/success` and `/auth/error`. `/auth/lumora/start` and `/auth/lumora/callback` are safe configuration placeholders; they do not guess Lumora endpoints or process tokens.

## Environment variables

`DATABASE_URL` is required. `JWT_SECRET` must be a random secret with at least 32 characters and must not be committed. `NODE_ENV` is `development`, `test` or `production`; production requires a PostgreSQL URL. `PORT`, `JWT_ISSUER`, `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS`, `CORS_ORIGINS`, `PUBLIC_BASE_URL` and `ANDROID_MAGIC_LINK_BASE_URL` control runtime behavior.

Lumora is the planned owner of shared authentication email events. BMAP22 must not add Gmail API, SMTP or other authentication-email infrastructure for that integration. The existing Gmail variables are legacy configuration from the reference implementation and must not be configured for the Lumora architecture; their later removal or replacement requires a separate implementation authorization. `GOOGLE_CLIENT_ID`, `STORAGE_PROVIDER`, `PAYMENT_PROVIDER`, `COMMISSION_BPS` and `FOUNDING_USER_LIMIT` remain explicit configuration boundaries until their contracts are approved.

## API inventory

### Current legacy authentication surface

- `POST /api/v1/auth/register`
- `GET /api/v1/auth/verify-email`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh` (rotates and revokes the prior refresh token)
- `POST /api/v1/auth/logout`
- `POST /api/v1/auth/logout-all`
- `GET /api/v1/auth/me`
- `POST /api/v1/auth/password-reset/request`
- `POST /api/v1/auth/password-reset/confirm`

These routes are the current reference-compatible implementation. They must be removed or disabled before the partnership-period Lumora-only authentication flow is released. No new Lumora integration should use BMAP22 password fields or Gmail delivery.

### Lumora preparation routes

- `GET /auth/login`
- `GET /auth/link-old`
- `GET /auth/lumora/start` (placeholder; returns 503 until configured)
- `GET /auth/lumora/callback` (placeholder; returns 501 until configured)
- `GET /auth/success`
- `GET /auth/error`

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

## Lumora shared authentication decision

Lumora will handle registration, login, logout, passwords, verification, password resets and authentication email events through its shared authentication system. BMAP22 Core remains responsible for local user records, account permissions and all BMAP22-specific data. Passwords and password hashes must never cross the platform boundary.

The proposed integration is provider-neutral OIDC/OAuth2 Authorization Code with PKCE, subject to Lumora’s documented contract. BMAP22 would validate the Lumora identity, map its stable issuer and subject to a local user, then issue independent BMAP22 access and refresh tokens. Lumora tokens would not be accepted as BMAP22 API tokens unless a later approved contract explicitly defines that behavior.

During the partnership, BMAP22 must not expose a competing local password login. Existing local accounts must be linked through explicit verified ownership while preserving the existing local user ID and all jobs, applications, projects, messages and permissions. Email equality alone must not link accounts. A future independent-authentication exit path remains inactive.

The full proposed architecture, public-site research, endpoint categories, event contracts, token rules, service-to-service requirements, account-linking strategy and Lumora information checklist are documented in [`LUMORA_AUTH_AUDIT.md`](LUMORA_AUTH_AUDIT.md). No Lumora endpoint, issuer, client ID, redirect URI, scope or token-validation contract has been assumed. The current `src/services/sso.ts` remains an unconfigured placeholder, and the legacy Gmail boundary remains unchanged until the provider contract and a separately authorized migration phase are available.

## Tests and verification

```bash
npm test
npm run build
npm run lint
```

The current automated tests cover successful and failed real-query health behavior, including safe error responses. Database-backed integration tests for registration verification gating, refresh rotation, duplicate applications/project creation, participant authorization, messaging idempotency and unread/read state require a disposable PostgreSQL database or an explicitly provisioned staging database; they are not run against production by this project.

## Security and operations notes

Do not commit `.env`, JWT secrets, Gmail credentials or database URLs. Do not configure Gmail credentials for the Lumora architecture. Review `npm audit` before production release; dependency advisories must be resolved or documented by the release owner. The migration command is not a destructive reset. Keep the Python backend available for rollback until API, data and shared-auth compatibility testing is complete.
