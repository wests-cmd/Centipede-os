/** Bounded projection of live API-reported identity. Not image attestation. */
export const IDENTITY_READ_PATHS = ['/api/system/version','/api/system/compatibility'] as const;
const label = (v: unknown): string | null => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._+-]{0,79}$/.test(v) ? v : null;
const revision = (v: unknown): string | null => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v) ? v : null;
export interface KingdomIdentity {
  source: string;
  targetOrigin: string;
  receivedAt: number;
  runtimeVersion: string | null;
  productVersion: string | null;
  contractVersion: string | null;
  reportedRevision: string | null;
  releaseChannel: string | null;
}
export function projectKingdomIdentity(path: string, raw: unknown, targetOrigin: string): KingdomIdentity {
  const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string,unknown> : {};
  const compatibility = path === '/api/system/compatibility';
  return {
    source: path, targetOrigin, receivedAt: Date.now(),
    runtimeVersion: label(compatibility ? v.kingdom_version : v.version),
    productVersion: compatibility ? label(v.version) : null,
    contractVersion: compatibility ? label(v.contract_version) : null,
    reportedRevision: revision(v.build_revision),
    releaseChannel: compatibility ? null : label(v.release_channel),
  };
}
