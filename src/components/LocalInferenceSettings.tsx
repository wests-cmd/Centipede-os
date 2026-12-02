import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Cpu, RefreshCw, ShieldCheck } from 'lucide-react';
import { localInference, type LocalModelAnswer, type LocalModelStatus } from '../api/localInference';

const statusLabels: Record<LocalModelStatus['state'], string> = {
  disabled: 'Disabled',
  not_configured: 'Not configured',
  blocked: 'Blocked',
  ready: 'Ready',
  busy: 'Busy',
  unavailable: 'Unavailable',
};

function formatMiB(value?: number): string {
  return Number.isFinite(value) ? `${Math.round(value!)} MiB` : 'Not measured';
}

export const LocalInferenceSettings: React.FC = () => {
  const [status, setStatus] = useState<LocalModelStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<LocalModelAnswer | null>(null);
  const [error, setError] = useState('');
  const mobileNative = Capacitor.isNativePlatform();

  const checkStatus = async () => {
    setChecking(true);
    setError('');
    setAnswer(null);
    try {
      setStatus(await localInference.status());
    } finally {
      setChecking(false);
    }
  };

  const ask = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!status || status.state !== 'ready' || !question.trim() || asking) return;
    setAsking(true);
    setError('');
    setAnswer(null);
    try {
      const result = await localInference.ask(question.trim());
      if (result.model !== status.model || result.modelSha256 !== status.modelSha256 ||
        result.version !== status.version || result.profile.context !== status.profile?.context ||
        result.profile.threads !== status.profile?.threads) {
        throw Error('The local model or runtime changed since the last check. Check the model again before asking.');
      }
      setAnswer(result);
      setQuestion('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Local inference failed; no actions were executed.');
    } finally {
      setAsking(false);
    }
  };

  return (
    <section aria-labelledby="local-inference-heading" className="rounded-2xl border border-slate-700 bg-slate-800/60 p-6 space-y-4 shadow-xl">
      <div className="flex items-center gap-3">
        <Cpu aria-hidden="true" className="h-6 w-6 text-cyan-300" />
        <div>
          <h3 id="local-inference-heading" className="text-lg font-bold text-white">Local CPU inference</h3>
          <p className="text-xs text-slate-400">Optional, host-only, offline and read-only. Separate from Kingdom.</p>
        </div>
      </div>
      <p className="text-sm text-slate-300">
        Uses only a model and llama.cpp runtime already installed by the host administrator. This screen never downloads models,
        changes executable paths, sends prompts to a cloud provider, creates Kingdom tasks, or grants action authority.
      </p>

      {mobileNative ? (
        <p className="rounded-xl border border-slate-700 bg-slate-900/70 p-4 text-sm text-slate-300" role="status">
          Mobile inference workers are not enabled. This local CPU service is available only to the Centipede desktop host; no request was sent.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={checkStatus} disabled={checking || asking}
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/50 bg-cyan-950/60 px-4 py-2 text-sm font-semibold text-cyan-100 disabled:opacity-50">
              <RefreshCw aria-hidden="true" className={checking ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              {checking ? 'Checking model files…' : 'Check local model'}
            </button>
            <span aria-live="polite" className="text-sm text-slate-300">
              {status ? `Status: ${statusLabels[status.state]}` : 'Status: Not checked'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Checking reads the host configuration, benchmark receipt and model file hash. It does not load the model or run inference.
            A missing or stale measurement stays blocked.
          </p>

          {status && (
            <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-4 space-y-2" aria-live="polite">
              <p className="text-sm text-slate-200">{status.reason}</p>
              {status.model && <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <div><dt className="text-slate-500">Installed model</dt><dd className="break-all text-slate-200">{status.model}</dd></div>
                <div><dt className="text-slate-500">Runtime</dt><dd className="break-all text-slate-200">{status.version || 'Unknown'}</dd></div>
                <div><dt className="text-slate-500">Model SHA-256</dt><dd className="break-all font-mono text-slate-300">{status.modelSha256 || 'Not available'}</dd></div>
                <div><dt className="text-slate-500">Model size</dt><dd className="text-slate-200">{status.modelBytes ? formatMiB(status.modelBytes / 1048576) : 'Not measured'}</dd></div>
                <div><dt className="text-slate-500">Context / CPU threads</dt><dd className="text-slate-200">{status.profile ? `${status.profile.context} / ${status.profile.threads}` : 'Not configured'}</dd></div>
                <div><dt className="text-slate-500">Measured peak RSS</dt><dd className="text-slate-200">{status.measuredPeakRssKiB ? formatMiB(status.measuredPeakRssKiB / 1024) : 'Not measured'}</dd></div>
                <div><dt className="text-slate-500">Available host RAM</dt><dd className="text-slate-200">{formatMiB(status.availableRamMiB)}</dd></div>
                <div><dt className="text-slate-500">Host binding</dt><dd className="text-slate-200">{status.deviceBinding === 'linux-machine-id-sha256' ? 'OS installation ID matched; not hardware attestation' : 'Not available'}</dd></div>
                <div><dt className="text-slate-500">Model residency</dt><dd className="text-slate-200">{status.loaded ? 'Loaded' : 'Not loaded; on demand'}</dd></div>
              </dl>}
            </div>
          )}

          {status?.state === 'ready' && (
            <form onSubmit={ask} className="space-y-3">
              <label htmlFor="local-model-question" className="block text-sm font-semibold text-slate-200">Informational question</label>
              <textarea id="local-model-question" value={question} onChange={event => setQuestion(event.target.value)}
                maxLength={1000} rows={3} placeholder="Ask one short offline question"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white focus:border-cyan-400 focus:outline-none" />
              <button type="submit" disabled={!question.trim() || asking}
                className="rounded-xl bg-cyan-700 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-600 disabled:opacity-50">
                {asking ? 'Asking local model…' : 'Ask local model'}
              </button>
            </form>
          )}

          {error && <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-200">{error}</p>}
          {answer && (
            <article className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 space-y-2" aria-live="polite">
              <p className="flex items-center gap-2 text-sm font-semibold text-amber-200">
                <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                Unverified local model text — no actions executed or approvals granted.
              </p>
              <pre className="whitespace-pre-wrap break-words text-sm text-slate-100">{answer.text}</pre>
              <p className="text-xs text-slate-400">
                {answer.model} · {answer.profile.context} context · {answer.profile.threads} threads · {Math.round(answer.durationMs)} ms · observed RSS {formatMiB(answer.observedRssKiB / 1024)}
              </p>
            </article>
          )}
        </>
      )}
    </section>
  );
};
