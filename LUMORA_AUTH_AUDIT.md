# BMAP22 and Lumora shared-auth architecture audit

## Decision recorded

Lumora will handle email events through its shared authentication system. BMAP22 Core therefore does not need to operate Gmail API, SMTP or another email-delivery service for authentication messages.

This document records the sole-provider decision and the current preparation status. The real Lumora authentication exchange is not enabled because Lumora’s technical endpoint and token contract have not been supplied. The database, deployment and Android application remain unchanged.

## Responsibility boundary

| Area | BMAP22 Core | Lumora shared authentication system |
|---|---|---|
| BMAP22 user record | Owns the local user record, profile, role, mode, status and application relationships | May provide an external subject and verified identity claims after contract approval |
| Password security | Owns local password hashing, password checks, password changes and local fallback access | Owns passwords only for Lumora accounts |
| BMAP22 permissions | Owns roles, client/expert mode, account activation, reports and resource authorization | Does not directly authorize BMAP22 jobs, projects or messages |
| Email verification | Consumes an authoritative Lumora event or result after the contract is confirmed | Sends and manages verification email and verification state |
| Password reset | Consumes an authoritative Lumora reset result or event | Sends reset email and manages the Lumora reset flow |
| BMAP22 data | Owns jobs, applications, projects, milestones, reports, conversations and messages | Does not store or become the system of record for BMAP22 application data |
| Session tokens | Validates Lumora tokens only under a confirmed OIDC/OAuth2 contract, then issues BMAP22 sessions | Issues Lumora identity tokens and manages Lumora sessions |

BMAP22 must never receive, store, log or forward a Lumora password. The platforms must not share password hashes, reset secrets or credential databases.

## Proposed integration model

The preferred design is standards-based federation using OpenID Connect over OAuth 2.0 Authorization Code with PKCE for interactive login. The exact protocol remains subject to Lumora confirmation. BMAP22 would act as an OIDC relying party and Lumora would act as the identity provider.

The Android application would open the approved Lumora authorization flow through the BMAP22 backend or the agreed provider flow. The callback would be handled by a BMAP22 backend endpoint. BMAP22 would exchange the authorization code at Lumora’s token endpoint, validate the returned ID token and obtain the stable external identity. BMAP22 would then find or link a local user and issue its own access and refresh tokens.

BMAP22 would not use a Lumora access token as a BMAP22 API token. BMAP22 sessions would remain local, with local expiry, revocation and authorization checks. Lumora availability would be needed during login or account-linking operations, but not for ordinary access to already-issued BMAP22 sessions unless the final security contract requires token introspection.

If Lumora instead exposes a shared authentication API rather than OIDC, the same boundary applies. BMAP22 should call only documented authentication operations over authenticated service-to-service channels, validate signed responses or mutually authenticated responses, map the external subject to a local account and issue local BMAP22 sessions.

## Proposed authentication flows

### Registration

1. The user starts registration from the agreed BMAP22 or Lumora entry point.
2. Lumora creates or identifies the shared-auth account and sends any email verification message.
3. Lumora returns an authorization result or emits a signed registration/verification event.
4. BMAP22 creates its own local user record only after validating the result.
5. BMAP22 stores the external issuer and subject in a future dedicated identity-link record, not as a password substitute.
6. BMAP22 applies its own default mode and local permission rules.

BMAP22 should not create a local password for a Lumora-only account. Existing standalone BMAP22 password accounts may continue to have a local password unless the user explicitly links the account and the approved policy defines how both methods coexist.

### Login

1. BMAP22 starts the approved Lumora authorization flow.
2. Lumora authenticates the user and returns a code or documented authentication result.
3. BMAP22 validates issuer, audience, signature, nonce, state, PKCE binding, expiry and the stable subject.
4. BMAP22 locates the linked local user.
5. BMAP22 checks local account status, role and application permissions.
6. BMAP22 issues its own access and refresh tokens.

A valid Lumora identity must not bypass BMAP22 account suspension, role checks or resource authorization.

### Email verification

Lumora remains responsible for sending the message. BMAP22 should accept only a documented, authenticated Lumora verification result or event. BMAP22 must not infer verification from an unverified email claim unless Lumora documents that claim’s assurance level and signing rules.

The local `is_email_verified` state should be updated idempotently. Replayed events must not create duplicate users or alter unrelated account data.

### Password reset

A password reset for a Lumora-managed account starts and finishes in Lumora’s shared authentication system. BMAP22 must not generate or send a reset email for that account. After a successful reset, BMAP22 may receive a documented result or simply observe the next successful federated login.

A standalone BMAP22 account may retain the existing local reset flow only if the final product policy deliberately keeps that fallback. Its reset token must remain local, one-time, short-lived, hashed at rest and independent of Lumora.

### Account linking

Account linking must be an authenticated, explicit user action. BMAP22 should require the user to prove control of the existing BMAP22 account and complete a fresh Lumora authentication in the same flow. BMAP22 should compare the confirmed external subject and the existing local account under a transaction.

Email address equality alone must not automatically link accounts. If the email is already associated with a different local user, linking must stop and require an account-recovery or support decision. Linking must preserve the existing local user ID, jobs, applications, projects, messages and permissions. It must add an identity association rather than merge or delete user records.

The linking operation must be idempotent. It must record who initiated it, when it occurred, which issuer and subject were linked, and whether the link was removed. The final schema and retention period require approval before implementation.

## Required BMAP22 interface categories

These are proposed categories, not implemented endpoints. Exact paths and payloads must be approved after Lumora supplies its contract.

### Browser or Android-facing BMAP22 endpoints

- `GET /api/v1/auth/lumora/start`: create state, nonce and PKCE values and start the approved flow.
- `GET /api/v1/auth/lumora/callback`: receive the authorization code and establish a BMAP22 session.
- `POST /api/v1/auth/lumora/link/start`: begin authenticated account linking.
- `POST /api/v1/auth/lumora/link/complete`: complete linking after fresh Lumora authentication.
- `DELETE /api/v1/auth/lumora/link`: remove an external identity only after local recovery and policy checks.
- `GET /api/v1/auth/providers`: report which sign-in methods are available without exposing provider secrets.

These endpoints must not be added until the contract, threat model, redirect policy and Android flow are approved.

### Lumora-to-BMAP22 event or callback categories

If Lumora uses events or webhooks, the required categories are:

- `identity.created` or equivalent registration event
- `identity.email_verified`
- `identity.password_reset_completed`
- `identity.disabled` or equivalent account-status event
- `identity.deleted` or privacy-deletion event, if applicable

Each event needs a stable event ID, event type, schema version, issued time, subject, issuer, delivery attempt metadata and a signed or authenticated transport. BMAP22 must process events idempotently, reject stale or invalid events and retain an audit record without storing passwords or raw credentials.

### BMAP22 service-to-service interface

If Lumora does not use webhooks, BMAP22 needs documented calls for token exchange, user identity lookup, verification-state lookup and account-status lookup. BMAP22 should use an allowlisted HTTPS endpoint, short-lived credentials or mTLS, least-privilege scopes, request IDs, timeouts, bounded retries and replay protection. Secrets belong in the deployment secret store, never in source code or logs.

## Token handling and security requirements

BMAP22 must confirm whether Lumora uses signed JWTs, opaque tokens, introspection or a combination. For signed JWTs, BMAP22 must validate the exact issuer, audience, algorithm allowlist, key ID, JWKS source, expiration, not-before, nonce and subject. For opaque tokens, BMAP22 must use the documented introspection contract and cache only within its approved lifetime.

BMAP22 must keep authorization-code state and PKCE verifier values server-side or in an authenticated, protected flow. Callback errors must not reveal authorization codes, tokens or provider details. Access tokens, refresh tokens, authorization codes, ID tokens and webhook secrets must never appear in logs, analytics, crash reports or user-visible errors.

The integration must define behavior for provider outage, clock skew, key rotation, revoked identities, disabled users, duplicate events, replayed callbacks, partial account linking and local account suspension. Existing local BMAP22 sessions should have an explicit policy when Lumora disables an account. The default proposal is to stop new federated logins while preserving local BMAP22 authorization and a documented recovery path.

## Partnership-period authentication policy

During the partnership, Lumora is the sole registration, login, password, verification and authentication-email provider. BMAP22 must not display or activate an independent password login, registration or reset flow.

BMAP22 may retain the old local authentication records temporarily for reversible migration and account-link ownership checks, but those records must not be used to create a competing normal login path after the Lumora flow is implemented. A future post-partnership recovery path may be designed, tested in staging and kept inactive until an authorized exit decision.

Existing BMAP22 sessions need an explicit migration and expiry policy. The implementation should preserve marketplace data while requiring users to authenticate through Lumora before a new BMAP22 session is issued.

## Public Lumora interface research

The official public site reviewed was [lumorapp.app](https://www.lumorapp.app/), not another product using the Lumora name. The homepage presents “One account for chat, AI, storage & cloud” and links to “Sign in” and “Create account.” It describes a shared purple-accent dark, light and AMOLED workspace across mobile, web and desktop.

The public login page at [lumorapp.app/login.html](https://lumorapp.app/login.html) exposes a compact “Continue” entry point, language selection and ecosystem messaging. The public pages do not expose an OIDC discovery document, authorization endpoint, token endpoint, client registration instructions, callback contract, JWKS endpoint or event schema. Authenticated dashboard screens were not treated as inspected.

The BMAP22 pages use the observed visual direction as a restrained reference while keeping the BMAP22 name, logo treatment and “Work smart not hard.” tagline. This is a design reference only. It is not evidence of Lumora’s technical protocol.

## Backend-served HTML preparation

The backend now serves these preparation routes:

- `GET /auth/login` — BMAP22-branded Lumora continuation page.
- `GET /auth/link-old` — explains verified old-account linking without changing an account.
- `GET /auth/lumora/start` — safe HTTP 503 placeholder until Lumora configuration exists.
- `GET /auth/lumora/callback` — safe HTTP 501 placeholder until the callback contract exists.
- `GET /auth/success` — post-authentication presentation page reserved for a verified session.
- `GET /auth/error` — generic error page that does not expose provider details.

The preparation pages do not send a guessed authorization request, accept tokens in browser JavaScript or validate tokens in HTML. The callback must be replaced with server-side validation after Lumora supplies the official contract.

## Information required from the Lumora developer

Before implementation, Lumora must provide:

- OIDC discovery URL or complete API documentation.
- Issuer URL, authorization endpoint, token endpoint and optional userinfo/introspection endpoint.
- Client registration rules, client authentication method and environment separation.
- Client ID ownership, redirect URI allowlist and Android/deep-link requirements.
- Required scopes and claims, including the stable subject claim.
- ID-token signing algorithms, JWKS URL, key-rotation behavior and cache guidance.
- Exact audience and issuer validation rules.
- Whether email and `email_verified` are authoritative, and their assurance level.
- Authorization-code lifetime, refresh-token behavior and revocation rules.
- Logout, session expiry and account-disabled semantics.
- Registration, email-verification and password-reset event names and schemas, if events exist.
- Webhook signing, delivery authentication, replay protection, retry schedule and ordering guarantees.
- Service-to-service authentication method, scopes and secret-rotation procedure.
- Rate limits, timeout expectations, outage behavior and support escalation path.
- Account deletion and privacy-event behavior.
- Test environment, test accounts and a safe way to exercise key rotation and duplicate delivery.
- Data-processing, retention and audit requirements for identity-link records.
- Confirmation that Lumora will never require BMAP22 to transfer or store user passwords.

## Decisions that must be made by BMAP22 owners

- Whether local BMAP22 accounts may always retain local login.
- Whether new registrations launch in Lumora, BMAP22 or both.
- Whether linked accounts can use both Lumora and local fallback login.
- The local permission behavior for an authenticated but suspended Lumora identity.
- The account-link recovery process when email addresses conflict.
- The retention period and access controls for identity-link audit records.
- The Android callback/deep-link experience after the protocol is approved.

## Current implementation audit

`src/services/sso.ts` is an unconfigured provider-neutral placeholder. It correctly avoids assuming Lumora endpoints, issuer details or password exchange. It does not implement the flows described above.

`src/routes/auth-pages.ts` contains the backend-served preparation pages and intentionally disabled start/callback placeholders. It does not represent completed Lumora authentication.

The current code also contains a legacy Gmail delivery boundary in `src/services/email.ts` and related configuration fields. Under the confirmed decision, that boundary must be removed or replaced during a later implementation change. This audit does not modify it. No Gmail credentials should be configured for the Lumora integration design.

The current database, Android application and production deployment remain unchanged. The current local authentication routes and Gmail service are still present in the codebase and must be removed or disabled in a later migration phase before the partnership-period Lumora-only flow is released. The Python backend should remain available for rollback until the approved integration is implemented and tested against a Lumora staging environment.
