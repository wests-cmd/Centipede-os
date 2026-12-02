import { spawn, execFile as runFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, lstat, mkdtemp, open, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import type { ApiRequest, ApiResponse } from './routes';
import { cgroupV2AncestorPaths, effectiveCgroupAvailableBytes, appendBoundedOutput, parseProcessRssKiB } from './localInferenceBounds';

const PREFIX = '/api/v1/local-ai';
const MIN_AVAILABLE_BYTES = 1536 * 1024 * 1024;
const RESERVE_BYTES = 512 * 1024 * 1024;
const RSS_MAX_KIB = 1258291;
const OUTPUT_MAX = 12 * 1024;
const TIMEOUT_MS = 90_000;
const execFile = promisify(runFile);
let generating = false;

type Profile = { context: 512 | 1024; threads: 1 | 2 };
type Status = {
  state: 'disabled' | 'not_configured' | 'blocked' | 'ready' | 'busy';
  reason: string;
  enabled: boolean;
  loaded: false;
  profile?: Profile;
  model?: string;
  modelSha256?: string;
  version?: string;
  modelBytes?: number;
  measuredPeakRssKiB?: number;
  availableRamMiB?: number;
  deviceBinding?: typeof DEVICE_BINDING;
};
type Verified = {
  status: Status; cli: string; model: string; maxRssKiB: number;
  runtimeSha256: string; deviceIdSha256: string;
  modelBytes: number; modelMtimeMs: number; modelIno: number;
};

const DEVICE_ID_PATHS = ['/etc/machine-id', '/var/lib/dbus/machine-id'] as const;
const DEVICE_BINDING = 'linux-machine-id-sha256' as const;

/** Host-installation binding only; this is not hardware attestation. */
export async function deviceIdentitySha256(
  paths: readonly string[] = DEVICE_ID_PATHS,
): Promise<string | null> {
  for (const path of paths) {
    try {
      const machineId = (await readFile(path, 'utf8')).trim().toLowerCase();
      if (!/^[0-9a-f]{32}$/.test(machineId) || /^0+$/.test(machineId)) continue;
      return createHash('sha256')
        .update('centipede-local-inference-device-v1\\0')
        .update(machineId, 'utf8')
        .digest('hex');
    } catch { /* Try the conventional fallback path; never expose the raw ID. */ }
  }
  return null;
}

export function memAvailableBytes(raw: string): number | null {
  const result = raw.match(/^MemAvailable:\s*(\d+)\s+kB$/m);
  if (!result) return null;
  const kib = Number(result[1]);
  return Number.isSafeInteger(kib * 1024) && kib > 0 ? kib * 1024 : null;
}

export function memoryAdmitted(availableBytes: number | null, measuredKiB: number): boolean {
  return availableBytes !== null && Number.isSafeInteger(availableBytes) && Number.isSafeInteger(measuredKiB) &&
    measuredKiB > 0 && measuredKiB <= RSS_MAX_KIB &&
    availableBytes >= Math.max(MIN_AVAILABLE_BYTES, measuredKiB * 1024 + RESERVE_BYTES);
}

function chosenProfile(): Profile | null {
  const selected = process.env.CENTIPEDE_LOCAL_AI_PROFILE || 'low';
  return selected === 'low' ? { context: 512, threads: 1 } :
    selected === 'balanced' ? { context: 1024, threads: 2 } : null;
}

async function availableRam(): Promise<number | null> {
  try {
    const host = memAvailableBytes(await readFile('/proc/meminfo', 'utf8'));
    if (host === null) return null;
    const [procCgroup, mountInfo] = await Promise.all([
      readFile('/proc/self/cgroup', 'utf8'),
      readFile('/proc/self/mountinfo', 'utf8'),
    ]);
    const directories = cgroupV2AncestorPaths(procCgroup, mountInfo);
    if (directories === null) return null;
    const readings: Array<{ limit: string; usage: string }> = [];
    for (const directory of directories) {
      let limit: string;
      try { limit = await readFile(join(directory, 'memory.max'), 'utf8'); }
      catch (error: any) {
        if (error?.code === 'ENOENT') continue;
        return null;
      }
      if (limit.trim() === 'max') continue;
      let usage: string;
      try { usage = await readFile(join(directory, 'memory.current'), 'utf8'); }
      catch { return null; }
      readings.push({ limit, usage });
    }
    return effectiveCgroupAvailableBytes(host, readings);
  } catch { return null; }
}

async function checkFile(path: string, what: string): Promise<string> {
  if (!isAbsolute(path) || /[\x00-\x1f]/.test(path)) throw new Error('Invalid configured ' + what + ' path.');
  const full = resolve(path);
  const info = await lstat(full);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o022) !== 0 ||
    await realpath(full) !== full) throw new Error('Unsafe configured ' + what + ' file.');
  return full;
}

async function digestFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function verifiedPeakRss(
  receipt: any, digest: string, bytes: number, version: string, selected: Profile,
  runtimeSha256: string, deviceIdSha256: string,
): number | null {
  if (receipt?.schema !== 2 || receipt?.state !== 'completed' || receipt?.runtime !== 'llama-cli' ||
    receipt.device_binding !== DEVICE_BINDING ||
    receipt.model_sha256 !== digest || receipt.model_bytes !== bytes || receipt.runtime_version !== version ||
    receipt.runtime_sha256 !== runtimeSha256 || receipt.device_id_sha256 !== deviceIdSha256 ||
    !/^[0-9a-f]{64}$/.test(runtimeSha256) || !/^[0-9a-f]{64}$/.test(deviceIdSha256) ||
    !Array.isArray(receipt.results) || receipt.results.length !== 12) return null;
  const samples = new Set<string>();
  let peak = 0;
  for (const r of receipt.results) {
    const signature = [r.context, r.threads, r.repeat].join(':');
    if (![512, 1024].includes(r.context) || ![1, 2].includes(r.threads) ||
      ![1, 2, 3].includes(r.repeat) || samples.has(signature) ||
      !Number.isSafeInteger(r.rss_kib) || r.rss_kib < 1 || r.rss_kib > RSS_MAX_KIB ||
      !Number.isFinite(r.wall_seconds) || r.wall_seconds <= 0 ||
      r.swap_delta?.pswpin !== 0 || r.swap_delta?.pswpout !== 0) return null;
    samples.add(signature);
    if (r.context === selected.context && r.threads === selected.threads) {
      peak = Math.max(peak, r.rss_kib);
    }
  }
  return samples.size === 12 && peak > 0 ? peak : null;
}

async function verifiedConfiguration(): Promise<{ status: Status } | Verified> {
  const enabled = process.env.CENTIPEDE_LOCAL_AI_ENABLED === '1';
  const result: Status = {
    state: enabled ? 'not_configured' : 'disabled', enabled, loaded: false,
    reason: enabled ? 'Requires an installed model, runtime and a matching host-bound local benchmark receipt.' :
      'Offline AI has not been enabled by the owner.',
  };
  if (!enabled) return { status: result };
  const profile = chosenProfile();
  if (!profile) return { status: { ...result, state: 'blocked', reason: 'Unsupported local profile.' } };
  result.profile = profile;
  const rootConfig = process.env.CENTIPEDE_LOCAL_AI_MODELS_DIR;
  const modelConfig = process.env.CENTIPEDE_LOCAL_AI_MODEL;
  const cliConfig = process.env.CENTIPEDE_LOCAL_AI_CLI;
  const receiptConfig = process.env.CENTIPEDE_LOCAL_AI_RECEIPT;
  if (!rootConfig || !modelConfig || !cliConfig || !receiptConfig) return { status: result };
  const available = await availableRam();
  if (available !== null) result.availableRamMiB = Math.floor(available / 1048576);
  if (available === null || available < MIN_AVAILABLE_BYTES) return {
    status: { ...result, state: 'blocked', reason: 'Available RAM is unknown or below the 1.5 GiB admission floor.' },
  };
  try {
    if (!isAbsolute(rootConfig) || /[\x00-\x1f]/.test(rootConfig)) throw new Error('Invalid model directory.');
    const root = resolve(rootConfig);
    const rootInfo = await lstat(root);
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink() || (rootInfo.mode & 0o022) !== 0 ||
      await realpath(root) !== root) throw new Error('Model directory is not protected.');
    const model = await checkFile(modelConfig, 'model');
    if (!model.startsWith(root + sep)) throw new Error('Model is outside the approved directory.');
    const cli = await checkFile(cliConfig, 'runtime');
    const receiptFile = await checkFile(receiptConfig, 'receipt');
    const modelBefore = await stat(model);
    if (modelBefore.size < 1024 || modelBefore.size >= 1024 ** 3 ||
      (modelBefore.mode & 0o222) !== 0) throw new Error('Only read-only compact GGUF files are supported.');
    const handle = await open(model, 'r');
    try {
      const signature = Buffer.alloc(4);
      await handle.read(signature, 0, 4, 0);
      if (signature.toString('utf8') !== 'GGUF') throw new Error('Invalid GGUF signature.');
    } finally { await handle.close(); }
    const hash = await digestFile(model);
    const modelAfter = await stat(model);
    if (modelBefore.size !== modelAfter.size || modelBefore.mtimeMs !== modelAfter.mtimeMs ||
      modelBefore.ino !== modelAfter.ino) throw new Error('Model changed during validation.');
    await access(cli, constants.X_OK);
    const runtimeBefore = await stat(cli);
    const runtimeSha256 = await digestFile(cli);
    const runtime = await execFile(cli, ['--version'], {
      timeout: 4000, maxBuffer: 8192, env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' },
    });
    const runtimeAfter = await stat(cli);
    if (runtimeBefore.size !== runtimeAfter.size || runtimeBefore.mtimeMs !== runtimeAfter.mtimeMs ||
      runtimeBefore.ino !== runtimeAfter.ino) throw new Error('Runtime changed during validation.');
    const version = (runtime.stdout + runtime.stderr).trim().slice(0, 300);
    if (!version) throw new Error('Unknown runtime version.');
    const deviceIdSha256 = await deviceIdentitySha256();
    if (deviceIdSha256 === null) throw new Error('Linux machine identity is unavailable.');
    const receiptStat = await stat(receiptFile);
    if (receiptStat.size > 64 * 1024 || receiptStat.size <= 0)
      throw new Error('Invalid benchmark receipt size.');
    const receipt = JSON.parse(await readFile(receiptFile, 'utf8'));
    const peak = verifiedPeakRss(receipt, hash, modelBefore.size, version, profile, runtimeSha256, deviceIdSha256);
    if (peak === null) throw new Error('Missing matching model/runtime/host benchmark measurements.');
    if (!memoryAdmitted(available, peak)) throw new Error('Insufficient measured memory reserve.');
    return { cli, model, maxRssKiB: peak, runtimeSha256, deviceIdSha256,
      modelBytes: modelBefore.size, modelMtimeMs: modelBefore.mtimeMs, modelIno: modelBefore.ino,
      status: {
        state: generating ? 'busy' : 'ready',
        reason: generating ? 'A local response is currently generating.' :
          'Model and runtime match a host-bound local benchmark receipt. This is metadata, not hardware attestation.',
        enabled, loaded: false, profile, model: basename(model), modelSha256: hash,
        modelBytes: modelBefore.size, measuredPeakRssKiB: peak,
        availableRamMiB: result.availableRamMiB, version, deviceBinding: DEVICE_BINDING,
      } };
  } catch {
    return { status: { ...result, state: 'blocked',
      reason: 'Model/runtime path, permissions, model/runtime digest, host binding, benchmark or memory validation failed. Check local setup.' } };
  }
}

async function runModel(verified: Verified, prompt: string): Promise<{ text: string; durationMs: number; observedRssKiB: number }> {
  const folder = await mkdtemp(join(tmpdir(), 'centipede-offline-ai-'));
  const promptFile = join(folder, 'prompt.txt');
  try {
    await writeFile(promptFile,
      'Answer only this informational question. You cannot execute commands, approve actions or inspect real files.\nQuestion:\n' +
      prompt + '\nAnswer:\n', { mode: 0o600, flag: 'wx' });
    const profile = verified.status.profile!;
    const args = ['-m', verified.model, '-f', promptFile, '-c', String(profile.context),
      '-t', String(profile.threads), '-tb', String(profile.threads), '-ngl', '0',
      '-n', '128', '--single-turn', '--simple-io', '--no-display-prompt', '--fit', 'off'];
    // Validation hashes the model and can take time; sample again before load.
    const [currentRuntimeDigest, currentDeviceDigest, currentModelStat] = await Promise.all([
      digestFile(verified.cli), deviceIdentitySha256(), stat(verified.model),
    ]);
    if (currentRuntimeDigest !== verified.runtimeSha256 || currentDeviceDigest !== verified.deviceIdSha256 ||
      currentModelStat.size !== verified.modelBytes || currentModelStat.mtimeMs !== verified.modelMtimeMs ||
      currentModelStat.ino !== verified.modelIno) throw new Error('Local model, runtime or host identity changed before spawn.');
    if (!memoryAdmitted(await availableRam(), verified.maxRssKiB))
      throw new Error('Available memory fell below the model admission threshold.');
    const start = Date.now();
    const child = spawn(verified.cli, args, {
      detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', HOME: folder },
    });
    let output: Buffer = Buffer.alloc(0);
    let stderrLength = 0;
    let maxRss = 0;
    let rssSamples = 0;
    let failure = '';
    let monitoring = false;
    let finished = false;
    let killer: ReturnType<typeof setTimeout> | null = null;
    const abort = (reason: string) => {
      if (failure || finished || child.exitCode !== null || child.signalCode !== null) return;
      failure = reason;
      try { if (child.pid) process.kill(-child.pid, 'SIGTERM'); } catch { /* already stopped */ }
      killer = setTimeout(() => {
        try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { /* already stopped */ }
      }, 1200);
      killer.unref?.();
    };
    try {
      await new Promise<void>((done, fail) => {
        const timeout = setTimeout(() => abort('Offline AI exceeded the 90-second generation limit.'), TIMEOUT_MS);
        const sampleRss = () => {
          if (monitoring || finished || !child.pid || child.exitCode !== null || child.signalCode !== null) return;
          monitoring = true;
          void (async () => {
            const available = await availableRam();
            if (finished || child.exitCode !== null || child.signalCode !== null) return;
            if (available === null || available < RESERVE_BYTES) {
              abort('The OS is below its 512 MiB available-RAM safety floor.');
              return;
            }
            const childStatus = await readFile('/proc/' + child.pid + '/status', 'utf8').catch(() => null);
            if (finished || child.exitCode !== null || child.signalCode !== null) return;
            const rss = childStatus === null ? null : parseProcessRssKiB(childStatus);
            if (rss === null) {
              abort('Could not verify local model memory use.');
              return;
            }
            rssSamples += 1;
            maxRss = Math.max(maxRss, rss);
            if (maxRss > Math.min(RSS_MAX_KIB, Math.floor(verified.maxRssKiB * 1.25 + 65536)))
              abort('Local inference exceeded the measured RSS limit.');
          })().catch(() => abort('Could not monitor available memory.')).finally(() => { monitoring = false; });
        };
        const monitor = setInterval(sampleRss, 350);
        const finish = (error?: Error) => {
          if (finished) return;
          finished = true;
          clearTimeout(timeout);
          clearInterval(monitor);
          if (error) fail(error); else done();
        };
        child.stdout?.on('data', (chunk: Buffer) => {
          if (failure) return;
          const next = appendBoundedOutput(output, chunk, OUTPUT_MAX);
          if (next === null) abort('Local response was too large.');
          else output = next;
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          stderrLength += chunk.byteLength;
          if (stderrLength > 32 * 1024) abort('Local runtime diagnostics were too large.');
        });
        child.once('error', () => finish(new Error('Configured local model executable could not start.')));
        child.once('close', code => {
          if (failure) finish(new Error(failure));
          else if (code !== 0 || !output.toString('utf8').trim()) finish(new Error('Local model did not return a complete answer.'));
          else if (rssSamples === 0) finish(new Error('Could not verify local model memory use.'));
          else finish();
        });
        // Sample immediately as well as periodically; a short-lived child must
        // not report success with an invented zero-RSS measurement.
        sampleRss();
      });
      return { text: output.toString('utf8').trim(), durationMs: Date.now() - start, observedRssKiB: maxRss };
    } finally {
      if (killer) clearTimeout(killer);
    }
  } finally { await rm(folder, { recursive: true, force: true }); }
}

export async function handleLocalInference(req: ApiRequest): Promise<ApiResponse | null> {
  if (req.path !== PREFIX + '/status' && req.path !== PREFIX + '/generate') return null;
  if (!req.isLocalAdmin) return { status: 403, error: 'Offline inference is limited to the local desktop.' };
  if (req.path === PREFIX + '/status') {
    if (req.method !== 'GET') return { status: 405, error: 'Only GET is allowed for local model status.' };
    return { status: 200, data: (await verifiedConfiguration()).status };
  }
  if (req.method !== 'POST') return { status: 405, error: 'Only POST is allowed for local generation.' };
  if (!Object.entries(req.headers || {}).some(([k, v]) =>
    k.toLowerCase() === 'x-centipede-owner-intent' && v === '1'))
    return { status: 403, error: 'An explicit local user action is required.' };
  const data = req.body;
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
    Object.keys(data).length !== 1 || typeof data.prompt !== 'string' ||
    !data.prompt.trim() || data.prompt.length > 1000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(data.prompt))
    return { status: 422, error: 'Provide one informational question of no more than 1,000 characters.' };
  if (generating) return { status: 429, error: 'The local CPU model is already busy.' };
  generating = true;
  try {
    const verified = await verifiedConfiguration();
    if (!('cli' in verified)) return { status: 503, error: verified.status.reason };
    const generated = await runModel(verified, data.prompt.trim());
    return { status: 200, data: {
      ...generated, model: verified.status.model, modelSha256: verified.status.modelSha256,
      profile: verified.status.profile, version: verified.status.version, source: 'local-cpu-text-only',
      actionsExecuted: false, approvalGranted: false,
    } };
  } catch {
    return { status: 503, error: 'Local inference failed or exceeded safety limits; no actions were executed.' };
  } finally { generating = false; }
}
