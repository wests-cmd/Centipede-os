import React, { useEffect, useState } from 'react';
import { KingdomConnectorPanel } from './KingdomConnectorPanel';
import { IDENTITY_READ_PATHS, type KingdomIdentity } from '../api/kingdomIdentity';
import { KingdomRuntimeInfo } from '../types';
import { AlertTriangle, ExternalLink, Shield } from 'lucide-react';

interface KingdomUpdateCenterProps {
  runtimeInfo: KingdomRuntimeInfo;
  sameOriginProxy: boolean;
}

const connectionLabel = (state: KingdomRuntimeInfo['connectionState']): string => {
  switch (state) {
    case 'CONNECTED':
      return 'Connected';
    case 'DEGRADED':
      return 'Degraded';
    case 'CONNECTING':
    case 'DISCOVERING':
    case 'AUTHENTICATING':
    case 'NEGOTIATING':
    case 'VALIDATING':
    case 'RECONNECTING':
      return 'Connecting';
    case 'AUTHENTICATION_FAILED':
      return 'Authentication failed';
    case 'INCOMPATIBLE':
    case 'VERSION_INCOMPATIBLE':
      return 'Version incompatible';
    case 'ERROR':
      return 'Error';
    default:
      return 'Offline';
  }
};

export const KingdomUpdateCenter: React.FC<KingdomUpdateCenterProps> = ({ runtimeInfo, sameOriginProxy }) => {
  const currentVersion = runtimeInfo.connectedKingdomVersion || runtimeInfo.lastKnownKingdomVersion;
  const connected = runtimeInfo.connectionState === 'CONNECTED';
  const [identity, setIdentity] = useState<KingdomIdentity[]>([]);
  const [identityState, setIdentityState] = useState('Not read');
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setIdentity([]);
    if (!connected || !sameOriginProxy) { setIdentityState('Unavailable'); return () => controller.abort(); }
    let busy = false;
    const refresh = async () => {
      if (busy) return;
      busy = true;
      try {
        const rows = await Promise.all(IDENTITY_READ_PATHS.map(async path => {
          try {
            const result = await fetch('/api/v1/kingdom'+path, {cache:'no-store',signal:controller.signal});
            if (!result.ok) return null;
            const data = await result.json() as KingdomIdentity;
            return data.source === path && typeof data.targetOrigin === 'string' && Number.isFinite(data.receivedAt) ? data : null;
          } catch { return null; }
        }));
        if (!cancelled) {
          const current = rows.filter((row): row is KingdomIdentity => row !== null);
          setIdentity(current);
          setIdentityState(current.length === 2 ? 'API reported' : current.length ? 'Partial API response' : 'Unavailable');
        }
      } finally { busy = false; }
    };
    void refresh();
    const timer = setInterval(refresh, 15000);
    return () => {cancelled=true;controller.abort();clearInterval(timer);};
  }, [connected,sameOriginProxy]);
  const current = connected && sameOriginProxy ? identity.filter(row => Date.now()-row.receivedAt >= -5000 && Date.now()-row.receivedAt < 30000) : [];
  const version = current.find(row => row.source === '/api/system/version');
  const compatibility = current.find(row => row.source === '/api/system/compatibility');
  const consistent = !version || !compatibility || version.targetOrigin === compatibility.targetOrigin;

  return (
    <section
      aria-labelledby="kingdom-update-status-title"
      className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 space-y-4 text-slate-100 shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
        <div className="p-3 bg-blue-500/10 border border-blue-500/30 rounded-xl text-blue-400">
          <Shield className="w-6 h-6" />
        </div>
        <div>
          <h3 id="kingdom-update-status-title" className="text-lg font-bold text-white">Kingdom software updates</h3>
          <p className="text-xs text-slate-400">Kingdom is a separately operated service.</p>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-amber-700/60 bg-amber-950/40 p-3 text-xs text-amber-100">
        <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-300" />
        <p>
          Centipede does not currently download, verify, or install Kingdom updates. No update check or rollback has run.
          Use Kingdom&apos;s release page to review published updates.
        </p>
      </div>

      <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div className="rounded-xl border border-slate-700 bg-slate-800/60 p-3">
          <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Kingdom connection</dt>
          <dd className={`mt-1 font-semibold ${connected ? 'text-emerald-300' : 'text-amber-200'}`}>
            {connectionLabel(runtimeInfo.connectionState)}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-700 bg-slate-800/60 p-3">
          <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            {connected ? 'Connected Kingdom version' : 'Last known Kingdom version'}
          </dt>
          <dd className="mt-1 font-mono text-slate-100">
            {currentVersion ? (currentVersion.startsWith('v') ? currentVersion : `v${currentVersion}`) : 'Unknown'}
          </dd>
        </div>
      </dl>

      <section aria-label="Kingdom runtime identity" className="rounded-xl border border-slate-700 p-3 space-y-2">
        <h4 className="font-semibold">Connected runtime identity</h4>
        <p className="text-xs text-slate-400">{current.length && consistent ? identityState : 'Unavailable or stale'} — API metadata, not Docker image attestation.</p>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {[
            ['Configured upstream origin', consistent ? (version?.targetOrigin || compatibility?.targetOrigin) : null],
            ['Runtime API version', consistent ? (version?.runtimeVersion || compatibility?.runtimeVersion) : null],
            ['Product version', consistent ? compatibility?.productVersion : null],
            ['Contract version', consistent ? compatibility?.contractVersion : null],
            ['API-reported source revision', consistent ? (version?.reportedRevision || compatibility?.reportedRevision) : null],
            ['Reported release channel', consistent ? version?.releaseChannel : null],
            ['Installed container/image identity', null],
            ['Verified available update', null],
            ['Kingdom resource usage', null],
          ].map(([name,value]) => <div key={name}><dt className="text-xs text-slate-400">{name}</dt><dd className="break-all">{value || 'Unknown — not verified'}</dd></div>)}
        </dl>
        <p className="text-xs text-slate-400">Host/container identity, signed update availability, resource attribution and rollback need a separate trusted host broker. A version label does not identify the deployed image.</p>
      </section>
      <KingdomConnectorPanel available={connected && sameOriginProxy} />
      <a
        href="https://github.com/wests-cmd/kingdom/releases"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
      >
        View Kingdom releases
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
    </section>
  );
};
