import type { TaskItem } from '../types';
import { KINGDOM_TEXT_ANALYSIS_MAX_UTF8_BYTES } from './contractSpec';

type Listener = (unlocked: boolean) => void;
export interface HostFileItem { name: string; kind: 'file' | 'directory'; size: number; }
export interface HostFileList { directory: string; entries: HostFileItem[]; truncated: boolean; }
export interface HostFileRead { path: string; content: string; size: number; }

/** Owner code is sent once to localhost and never retained in web storage or this class. */
export class KingdomActions {
  private token: string | null = null;
  private expiresAt = 0;
  private listeners = new Set<Listener>();

  public isUnlocked(): boolean {
    return Boolean(this.token && Date.now() < this.expiresAt);
  }
  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.isUnlocked());
    return () => { this.listeners.delete(listener); };
  }
  private notify(): void {
    for (const fn of this.listeners) fn(this.isUnlocked());
  }
  private async request(path: string, payload: object, scope: 'kingdom' | 'files' | 'harness' = 'kingdom'): Promise<any> {
    const base = scope === 'files' ? '/api/v1/host-files' : scope === 'harness' ? '/api/v1/harness' : '/api/v1/kingdom/actions';
    const response = await fetch(`${base}/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Centipede-Owner-Intent': '1',
        ...(this.token ? { 'X-Centipede-Action-Session': this.token } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12_000),
    });
    let data: any;
    try { data = await response.json(); } catch { data = {}; }
    if (!response.ok) {
      if (response.status === 401 && path !== 'unlock') {
        this.token = null;
        this.expiresAt = 0;
        this.notify();
      }
      throw new Error(typeof data.error === 'string' ? data.error : `Kingdom action failed (HTTP ${response.status}).`);
    }
    return data;
  }
  public async unlock(ownerCode: string): Promise<void> {
    const result = await this.request('unlock', { ownerCode });
    if (typeof result.sessionToken !== 'string' || !/^[a-f0-9]{64}$/.test(result.sessionToken) ||
      typeof result.expiresAt !== 'number' || result.expiresAt <= Date.now()) {
      throw new Error('Centipede did not return a valid, expiring owner session.');
    }
    this.token = result.sessionToken;
    this.expiresAt = result.expiresAt;
    this.notify();
  }
  public async lock(): Promise<void> {
    const token = this.token;
    this.token = null;
    this.expiresAt = 0;
    this.notify();
    if (token) {
      try { await fetch('/api/v1/kingdom/actions/lock', {
        method: 'POST', headers: {
          'Content-Type': 'application/json', 'X-Centipede-Owner-Intent': '1',
          'X-Centipede-Action-Session': token,
        }, body: '{}', signal: AbortSignal.timeout(5000),
      }); } catch { /* Memory-only credential was already discarded. */ }
    }
  }
  /** Owner-gated local mobile administration. Pair confirmation stays a separate code-only endpoint. */
  private async mobileOwnerRequest(path: 'devices' | 'pair/initiate' | 'revoke',
                                   method: 'GET' | 'POST', payload?: object): Promise<any> {
    if (!this.isUnlocked()) throw new Error('Unlock the local owner session on this computer to manage mobile devices.');
    const response = await fetch('/api/v1/mobile/' + path, {
      method,
      headers: {
        'X-Centipede-Owner-Intent': '1',
        'X-Centipede-Action-Session': this.token!,
        ...(payload ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
      signal: AbortSignal.timeout(10_000),
    });
    let data: any;
    try { data = await response.json(); } catch { data = {}; }
    if (!response.ok) {
      if (response.status === 401) { this.token = null; this.expiresAt = 0; this.notify(); }
      throw new Error(typeof data.error === 'string' ? data.error : `Device administration was rejected (HTTP ${response.status}).`);
    }
    return data;
  }
  public async listPairedDevices(): Promise<{ devices: any[] }> {
    const data = await this.mobileOwnerRequest('devices', 'GET');
    if (!Array.isArray(data?.devices)) throw new Error('Device list response was invalid.');
    return data;
  }
  public async createMobilePairingCode(): Promise<{ deviceId: string; pairingCode: string; qrData: string }> {
    const data = await this.mobileOwnerRequest('pair/initiate', 'POST', { deviceName: 'Mobile Companion' });
    if (typeof data?.deviceId !== 'string' || !/^\d{6}$/.test(data.pairingCode) ||
        typeof data?.qrData !== 'string') throw new Error('Pairing service returned an invalid code.');
    return data;
  }
  public async revokeMobileDevice(deviceId: string): Promise<boolean> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(deviceId)) throw new Error('Invalid device ID.');
    const data = await this.mobileOwnerRequest('revoke', 'POST', { deviceId });
    if (typeof data?.revoked !== 'boolean') throw new Error('Device revocation was not confirmed.');
    return data.revoked;
  }
  public async submitTask(prompt: string): Promise<TaskItem> {
    if (!this.isUnlocked()) throw new Error('Unlock the Kingdom owner session on this computer before submitting tasks.');
    const task = await this.request('tasks', { prompt });
    if (!task || typeof task.id !== 'string' || typeof task.status !== 'string') {
      throw new Error('Kingdom did not return a confirmed task ID. Inspect Tasks before retrying.');
    }
    return task as TaskItem;
  }
  /** Submit the fixed model-free native analysis tool through Kingdom's durable task authority. */
  public async analyzeText(text: string): Promise<TaskItem> {
    if (!this.isUnlocked()) throw new Error('Unlock the Kingdom owner session on this computer before analyzing text.');
    if (typeof text !== 'string' || !text.trim()) throw new TypeError('Enter text before requesting built-in analysis.');
    if (new TextEncoder().encode(text).byteLength > KINGDOM_TEXT_ANALYSIS_MAX_UTF8_BYTES) {
      throw new RangeError('Built-in Kingdom text analysis accepts at most 2,000,000 UTF-8 bytes.');
    }
    const task = await this.request('text-analysis', { text });
    if (!task || typeof task.id !== 'string' || typeof task.status !== 'string') {
      throw new Error('Kingdom did not return a confirmed analysis task ID. Inspect Tasks before retrying.');
    }
    return task as TaskItem;
  }
  public async listHostFiles(directory: string): Promise<HostFileList> {
    if (!this.isUnlocked()) throw new Error('Unlock owner actions to browse local Files.');
    return this.request('list', { directory }, 'files');
  }
  public async readHostFile(path: string): Promise<HostFileRead> {
    if (!this.isUnlocked()) throw new Error('Unlock owner actions to preview local Files.');
    return this.request('read', { path }, 'files');
  }
  public async createHostFile(directory: string, name: string, content: string): Promise<void> {
    if (!this.isUnlocked()) throw new Error('Unlock owner actions to create local Files.');
    await this.request('create', { directory, name, content }, 'files');
  }
  public async createHostDirectory(directory: string, name: string): Promise<void> {
    if (!this.isUnlocked()) throw new Error('Unlock owner actions to create local folders.');
    await this.request('mkdir', { directory, name }, 'files');
  }
  /** Existing expiring host-owner authorization gates every background action. */
  public async harnessControl(action: 'enable' | 'disable' | 'pause' | 'resume'): Promise<void> {
    if (!this.isUnlocked()) throw new Error('Unlock the local owner session before enabling background work.');
    await this.request('control', { action }, 'harness');
  }
  public async harnessAddRoutine(routine: {
    name: string; url: string; intervalSeconds: number;
    steps: Array<{ action: 'click_link' | 'fill' | 'screenshot'; selector?: string; value?: string }>;
  }): Promise<void> {
    if (!this.isUnlocked()) throw new Error('Unlock the local owner session before adding a recurring browser routine.');
    await this.request('routines', routine, 'harness');
  }
  public async harnessDeleteRoutine(id: string): Promise<void> {
    if (!this.isUnlocked()) throw new Error('Unlock the local owner session before deleting browser routines.');
    if (!/^web_[a-f0-9]{16}$/.test(id)) throw new Error('Invalid browser routine ID.');
    await this.request('routines/delete', { id }, 'harness');
  }
  /** Copies an existing regular file inside the confined, owner-only workspace. */
  public async copyHostFile(path: string, directory: string, name: string): Promise<{ path: string; size: number }> {
    if (!this.isUnlocked()) throw new Error('Unlock owner actions to copy local files.');
    const result = await this.request('copy', { path, directory, name }, 'files');
    if (result?.copied !== true || typeof result.path !== 'string' ||
        typeof result.size !== 'number' || !Number.isSafeInteger(result.size))
      throw new Error('File copy did not return a verified copy receipt.');
    return { path: result.path, size: result.size };
  }
  /** Acknowledge one verified hash-change alert; never starts another task. */
  public async harnessAcknowledgeAlert(runId: string): Promise<void> {
    if (!this.isUnlocked()) throw new Error('Unlock the local owner session to acknowledge background alerts.');
    if (!/^run_[0-9a-f]{24}$/.test(runId)) throw new Error('Invalid background alert run ID.');
    const data = await this.request('alerts/ack', { runId }, 'harness');
    if (data?.acknowledged !== true || data?.runId !== runId)
      throw new Error('Background worker did not confirm alert acknowledgement.');
  }
  public async cancelTask(id: string): Promise<TaskItem> {
    if (!this.isUnlocked()) throw new Error('Unlock the Kingdom owner session to cancel a task.');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid Kingdom task ID.');
    return this.request(`tasks/${id}/cancel`, {}) as Promise<TaskItem>;
  }
}
export const kingdomActions = new KingdomActions();
