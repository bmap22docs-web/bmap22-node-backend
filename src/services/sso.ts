export type ExternalIdentity = { issuer: string; subject: string; email?: string; emailVerified?: boolean };

/**
 * Lumora integration is intentionally not enabled until its issuer, client ID,
 * redirect URIs, scopes and token-validation contract are supplied. Passwords
 * remain local to BMAP22 and are never exchanged with an external platform.
 */
export interface SsoProvider {
  verifyIdToken(idToken: string): Promise<ExternalIdentity>;
}

export class UnconfiguredSsoProvider implements SsoProvider {
  async verifyIdToken(_idToken: string): Promise<ExternalIdentity> {
    throw new Error('External SSO provider is not configured');
  }
}
export const lumoraSsoProvider: SsoProvider = new UnconfiguredSsoProvider();
