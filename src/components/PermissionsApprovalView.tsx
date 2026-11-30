import React, { useEffect, useRef, useState } from 'react';
import { KingdomActionUnlock } from './KingdomActionUnlock';
import { kingdomActions } from '../api/kingdomActions';
import { KingdomAdapter } from '../api/kingdomAdapter';
import { ApprovalRequest, AuditLogEntry, SecurityNode } from '../types';
import { Shield, Check, X, ShieldAlert, Key, FileText, RefreshCw } from 'lucide-react';

interface PermissionsApprovalViewProps {
  adapter: KingdomAdapter;
}

export const PermissionsApprovalView: React.FC<PermissionsApprovalViewProps> = ({ adapter }) => {
  const [nodes, setNodes] = useState<SecurityNode[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  const [unlocked, setUnlocked] = useState(kingdomActions.isUnlocked());
  const [readError, setReadError] = useState('Approvals have not been read yet.');
  const [observed, setObserved] = useState(false);
  const localChannel = () => { try { return adapter.isReadOnlyConnection() && new URL(adapter.getBaseUrl()).origin === window.location.origin; } catch { return false; } };
  const [deciding, setDeciding] = useState(false);
  const [review, setReview] = useState<{ id: string; decision: 'approve' | 'deny'; snapshot: string } | null>(null);
  const inFlight = useRef(false);
  const reading = useRef(false);
  const fingerprint = (a: ApprovalRequest) => JSON.stringify([a.id,a.status,a.capability,a.operation,a.requesting_actor,a.parameters]);
  const refreshData = async () => {
    if (reading.current) return;
    reading.current = true;
    setLoading(true);
    try {
      const [pRes, aRes, auditRes] = await Promise.allSettled([
        adapter.get_permissions(), adapter.list_approvals(), adapter.get_audit(20)
      ]);
      if (pRes.status === 'fulfilled') setNodes(pRes.value.nodes || []);
      if (auditRes.status === 'fulfilled') setAuditLogs(Array.isArray(auditRes.value) ? auditRes.value : auditRes.value?.audit_logs || []);
      if (aRes.status === 'fulfilled' && Array.isArray(aRes.value)) {
        setObserved(true);
        setApprovals(aRes.value || []);
        setReadError('');
      } else {
        setReadError('Cannot refresh approvals. Previously loaded requests may be stale; decisions are disabled.');
      }
    } finally {
      reading.current = false;
      setLoading(false);
    }
  };
  useEffect(() => {
    const unsubscribe = kingdomActions.subscribe(setUnlocked);
    void refreshData();
    const interval = setInterval(() => { setUnlocked(kingdomActions.isUnlocked()); void refreshData(); }, 3000);
    return () => { clearInterval(interval); unsubscribe(); };
  }, [adapter]);
  useEffect(() => { if (!unlocked) setReview(null); }, [unlocked]);
  const confirmDecision = async () => {
    if (!review || inFlight.current || !localChannel() || !kingdomActions.isUnlocked() || readError) return;
    inFlight.current = true;
    setDeciding(true);
    setMessage('');
    try {
      const fresh = await adapter.list_approvals('pending');
      const item = fresh.find(a => a.id === review.id);
      if (!item || item.status !== 'pending' || fingerprint(item) !== review.snapshot)
        throw new Error('The reviewed request changed or expired. Refresh and review again.');
      if (!localChannel()) throw new Error('Kingdom connection changed during review.');
      const result = await kingdomActions.decideApproval(review.id, review.decision);
      setMessage(`Kingdom confirmed approval ${result.id}: ${result.status}. This does not confirm task execution.`);
      setApprovals(old => old.filter(a => a.id !== result.id));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Decision outcome unknown. Refresh approvals before retrying.');
    } finally {
      setReview(null);
      inFlight.current = false;
      setDeciding(false);
      void refreshData();
    }
  };

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <Shield className="w-8 h-8 text-amber-400" />
          <div>
            <h2 className="text-2xl font-bold text-white">ZeroTrust Permissions & Approvals</h2>
            <p className="text-slate-400 text-sm">Kingdom capability restrictions & human approval governance</p>
          </div>
        </div>

        <button
          onClick={refreshData}
          className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl border border-slate-700"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {localChannel() ? <KingdomActionUnlock /> : <p role="status">Approval decisions require the configured same-origin Kingdom connection. Direct connections are inspection only here.</p>}
      {!unlocked && <p role="status" className="text-sm text-slate-300">Read-only until owner actions are unlocked on this computer. Approve and Deny require explicit review.</p>}
      {readError && <p role="alert" className="text-sm text-red-300">{readError}</p>}
      {message && (
        <div className="bg-blue-950/60 border border-blue-500/40 text-blue-300 px-4 py-3 rounded-xl text-sm">
          {message}
        </div>
      )}

      {/* Pending Approvals Panel */}
      <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <ShieldAlert className="w-5 h-5 text-amber-400" />
            <h3 className="text-lg font-bold text-white">Pending Security Approvals ({readError || !observed ? 'unknown' : pendingApprovals.length})</h3>
          </div>
        </div>

        {pendingApprovals.length === 0 ? (
          <p className="text-slate-400 text-sm italic">{readError || !observed ? 'Pending approval count unavailable.' : 'No pending approval requests were returned. This does not establish overall security readiness.'}</p>
        ) : (
          <div className="space-y-3">
            {pendingApprovals.map((appr) => (
              <div
                key={appr.id}
                className="bg-slate-900/90 border border-amber-500/40 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <span className="font-mono text-amber-400 font-bold text-xs">{appr.id}</span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] uppercase font-bold">
                      Risk: {appr.risk_level || 'unknown'}
                    </span>
                  </div>
                  <div className="text-white text-sm font-semibold">
                    Capability: <span className="font-mono text-purple-300">{appr.capability}</span> ({appr.operation})
                  </div>
                  <div className="text-slate-400 text-xs">
                    Reason: {appr.reason} • Requesting Actor: <span className="text-slate-200 font-mono">{appr.requesting_actor}</span>
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    disabled={!localChannel() || !unlocked || !!readError || deciding || !!review}
                    onClick={() => setReview({id: appr.id, decision: 'approve', snapshot: fingerprint(appr)})}
                    className="disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs transition-colors shadow-lg shadow-emerald-600/20"
                  >
                    <Check className="w-4 h-4" />
                    <span>Approve</span>
                  </button>

                  <button
                    disabled={!localChannel() || !unlocked || !!readError || deciding || !!review}
                    onClick={() => setReview({id: appr.id, decision: 'deny', snapshot: fingerprint(appr)})}
                    className="disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1 bg-red-600 hover:bg-red-500 text-white font-bold px-4 py-2 rounded-xl text-xs transition-colors shadow-lg shadow-red-600/20"
                  >
                    <X className="w-4 h-4" />
                    <span>Deny</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {review && <section aria-label="Review exact Kingdom approval" className="border border-slate-600 bg-slate-900 rounded-xl p-4 space-y-3">
        <h3 className="font-semibold text-white">Review {review.decision} decision</h3>
        <p className="text-sm text-slate-300">Request {review.id}. Inspect the exact operation and parameters below. Approval grants the request, not proof of task success.</p>
        <pre className="text-xs whitespace-pre-wrap break-all max-h-64 overflow-auto text-slate-200">{JSON.stringify(JSON.parse(review.snapshot), null, 2)}</pre>
        <div className="flex gap-3">
          <button type="button" disabled={deciding || !localChannel() || !unlocked || !!readError} onClick={() => void confirmDecision()} className="rounded-lg border border-blue-600 px-4 py-2 disabled:opacity-40">Confirm {review.decision}</button>
          <button type="button" disabled={deciding} onClick={() => setReview(null)} className="rounded-lg border border-slate-600 px-4 py-2">Back</button>
        </div>
      </section>}

      {/* Registered Security Nodes */}
      <div className="bg-slate-800/60 border border-slate-700 rounded-2xl p-6">
        <div className="flex items-center space-x-2 mb-4">
          <Key className="w-5 h-5 text-purple-400" />
          <h3 className="text-lg font-bold text-white">Registered Swarm Node Capabilities ({nodes.length})</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {nodes.map((n) => (
            <div key={n.node_id} className="bg-slate-900/60 border border-slate-700/80 rounded-xl p-4 space-y-2">
              <div className="flex justify-between items-center">
                <span className="font-bold text-white text-sm">{n.name}</span>
                <span className="text-xs font-mono text-slate-400">{n.node_id}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {n.capabilities.map((c) => (
                  <span key={c} className="px-2 py-0.5 rounded bg-purple-950/60 border border-purple-700/50 text-[10px] font-mono text-purple-300">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ZeroTrust Security Audit Log */}
      <div className="bg-slate-800/60 border border-slate-700 rounded-2xl p-6 space-y-3">
        <div className="flex items-center space-x-2 mb-2">
          <FileText className="w-5 h-5 text-blue-400" />
          <h3 className="text-lg font-bold text-white">Kingdom Security Audit Records</h3>
        </div>

        <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 font-mono text-xs max-h-60 overflow-y-auto space-y-2">
          {auditLogs.length === 0 ? (
            <p className="text-slate-500 italic">No audit records available in this view.</p>
          ) : (
            auditLogs.map((log, idx) => (
              <div key={idx} className="flex justify-between items-center py-1 border-b border-slate-900 text-slate-300">
                <div className="flex items-center space-x-2">
                  <span className={`font-bold px-1.5 py-0.2 rounded text-[10px] ${
                    log.decision === 'ALLOWED' ? 'bg-emerald-900 text-emerald-300' : 'bg-red-900 text-red-300'
                  }`}>
                    {log.decision}
                  </span>
                  <span>Actor: <span className="text-white font-semibold">{log.actor}</span></span>
                  <span>Cap: <span className="text-purple-300">{log.capability}</span></span>
                </div>
                <span className="text-slate-500 text-[10px]">{log.reason || 'N/A'}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
