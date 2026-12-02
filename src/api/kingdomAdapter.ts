import { Capacitor } from '@capacitor/core';
import { validateKingdomEndpoint, validateMobileEndpoint } from '../platform/mobileEndpoint';
import { OBSERVATION_READ_PATHS, ObservationSummary, unavailableObservation } from './kingdomObservations';
import {
  ApprovalRequest,
  AuditLogEntry,
  AuditLogResponse,
  ConnectionState,
  HeartbeatDiagnostics,
  KnightItem,
  KnightsResponse,
  KingdomErrorCode,
  KingdomRuntimeInfo,
  KingdomSkillItem,
  MemoryEntry,
  ModelHealth,
  ProtocolVersion,
  RuntimeStatus,
  SecurityPermissionsResponse,
  SecurityStatus,
  SystemEvent,
  TaskItem,
  VersionCompatibility,
  VersionCompatibilityStatus,
} from '../types';
import { capabilityNegotiator, CapabilityNegotiationResult } from './capabilityNegotiator';
import { KINGDOM_CONTRACT_SPEC, KINGDOM_COMPATIBILITY_MANIFEST } from './contractSpec';
import {
  CENTIPEDE_VERSION,
  CENTIPEDE_SUPPORTED_KINGDOM_PROTOCOL,
  KINGDOM_PROTOCOL_MAJOR,
} from '../version';

export class KingdomApiError extends Error {
  public code: KingdomErrorCode;
  public httpStatus?: number;
  public userMessage: string;
  public diagnosticDetails?: string;

  constructor(code: KingdomErrorCode, userMessage: string, httpStatus?: number, diagnosticDetails?: string) {
    super(userMessage);
    this.name = 'KingdomApiError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.userMessage = userMessage;
    this.diagnosticDetails = diagnosticDetails;
  }
}

export function getDefaultKingdomApiUrl(): string {
  const native = Capacitor.isNativePlatform();
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage?.getItem('centipede_kingdom_url');
      if (saved) {
        try { return native ? validateMobileEndpoint(saved) : validateKingdomEndpoint(saved); }
        catch { return ''; } // Never reuse an invalid saved endpoint.
      }
    } catch { /* Ignore unavailable storage or an invalid old mobile endpoint. */ }
  }
  if (native) return '';
  if (typeof window !== 'undefined' && window.location?.origin) {
    try { return validateKingdomEndpoint(`${window.location.origin}/api/v1/kingdom`); }
    catch { return ''; }
  }
  return 'http://localhost:8000';
}

export class KingdomAdapter {
  private baseUrl: string;
  private wsUrl: string;
  private connectionState: ConnectionState = 'DISCONNECTED';
  private heartbeatTimer: any = null;
  private reconnectTimer: any = null;
  private ws: WebSocket | null = null;
  private consecutiveFailures = 0;
  private maxConsecutiveFailures = 2;
  private currentBackoffDelay = 2000;
  private maxBackoffDelay = 16000;
  private isReconnecting = false;
  private observationGeneration = 0;

  private diagnostics: HeartbeatDiagnostics = {
    lastHeartbeat: null,
    latencyMs: 0,
    reconnectAttempt: 0,
    nextReconnectMs: null,
  };

  private compatibilityInfo: VersionCompatibility = {
    detectedVersion: null,
    protocol: null,
    minSupportedVersion: `Protocol v${KINGDOM_PROTOCOL_MAJOR}.0`,
    maxTestedVersion: `Protocol v${KINGDOM_PROTOCOL_MAJOR}.x`,
    status: 'UNKNOWN',
    message: 'Kingdom version and protocol not yet discovered.',
  };

  private statusListeners: Set<(status: RuntimeStatus | null) => void> = new Set();
  private connectionListeners: Set<(state: ConnectionState) => void> = new Set();
  private eventListeners: Set<(event: SystemEvent) => void> = new Set();
  private compatibilityListeners: Set<(info: VersionCompatibility) => void> = new Set();

  private lastKnownStatus: RuntimeStatus | null = null;
  private lastKnownKingdomVersion: string | null = null;
  private discoveredCapabilities: Record<string, boolean> = {};
  private endpointRegexCache: Map<string, RegExp> = new Map();
  private staticEndpointsIndex: Map<string, string> = new Map();
  private dynamicEndpointsList: Array<{ key: string; method: string; pattern: string }> = [];
  private cachedUsesReadProxy: boolean = false;

  constructor(baseUrl: string = getDefaultKingdomApiUrl()) {
    this.baseUrl = Capacitor.isNativePlatform() ? validateMobileEndpoint(baseUrl) : validateKingdomEndpoint(baseUrl);
    this.wsUrl = this.baseUrl ? this.baseUrl.replace(/^http/, 'ws') + '/ws' : '';
    this.updateCachedReadProxy();
    this.initEndpointIndices();
  }

  private initEndpointIndices(): void {
    this.staticEndpointsIndex.clear();
    this.dynamicEndpointsList = [];
    for (const [key, spec] of Object.entries(KINGDOM_CONTRACT_SPEC.endpoints)) {
      const method = spec.method || 'GET';
      if (spec.path.includes('{')) {
        this.dynamicEndpointsList.push({
          key,
          method,
          pattern: spec.path,
        });
      } else {
        this.staticEndpointsIndex.set(`${method}:${spec.path}`, key);
      }
    }
  }

  private updateCachedReadProxy(): void {
    try {
      this.cachedUsesReadProxy = new URL(this.baseUrl).pathname.replace(/\/$/, '') === '/api/v1/kingdom';
    } catch {
      this.cachedUsesReadProxy = false;
    }
  }

  public setBaseUrl(url: string): void {
    url = Capacitor.isNativePlatform() ? validateMobileEndpoint(url) : validateKingdomEndpoint(url);
    this.disconnect();
    this.endpointRegexCache.clear();
    this.baseUrl = url.replace(/\/$/, '');
    this.wsUrl = this.baseUrl ? this.baseUrl.replace(/^http/, 'ws') + '/ws' : '';
    this.updateCachedReadProxy();
  }

  public clearEndpointRegexCache(): void {
    this.endpointRegexCache.clear();
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public getDefaultBaseUrl(): string {
    return getDefaultKingdomApiUrl();
  }

  private usesCentipedeReadProxy(): boolean {
    return this.cachedUsesReadProxy;
  }

  /** Transport capability only: read-only does not imply Kingdom authorization. */
  public isReadOnlyConnection(): boolean {
    return this.usesCentipedeReadProxy();
  }

  public getConnectionState(): ConnectionState {
    return this.connectionState;
  }

  public async get_read_observations(): Promise<ObservationSummary[]> {
    // These projected summaries are available only through the local-admin proxy.
    // A direct backend/mobile connection must not acquire a broader read contract.
    if (!this.usesCentipedeReadProxy()) return Array.from({ length: 3 }, unavailableObservation);
    const generation = this.observationGeneration;
    return Promise.all(OBSERVATION_READ_PATHS.map(async path => {
      try {
        const value = await this.fetchJson<ObservationSummary>(path, {}, false);
        if (generation !== this.observationGeneration) return unavailableObservation();
        // Browser receipt time is the sole UI age clock; upstream/server clock
        // offsets must neither prolong nor prematurely expire this read.
        return { ...value, receivedAt: Date.now() / 1000 };
      }
      catch { return unavailableObservation(); } // Older Kingdom releases may return 404.
    }));
  }

  public getCompatibilityInfo(): VersionCompatibility {
    return { ...this.compatibilityInfo };
  }

  public getKingdomRuntimeInfo(): KingdomRuntimeInfo {
    const isOnline = this.connectionState === 'CONNECTED';
    return {
      centipedeVersion: CENTIPEDE_VERSION,
      expectedKingdomContractVersion: CENTIPEDE_SUPPORTED_KINGDOM_PROTOCOL,
      connectedKingdomVersion: isOnline && this.lastKnownStatus ? this.lastKnownStatus.version : null,
      lastKnownKingdomVersion: this.lastKnownKingdomVersion,
      connectionState: this.connectionState,
      compatibility: { ...this.compatibilityInfo },
      diagnostics: { ...this.diagnostics },
      running: this.lastKnownStatus?.running || false,
      mode: this.lastKnownStatus?.mode || 'OFFLINE',
      protocol: this.compatibilityInfo.protocol || this.lastKnownStatus?.protocol || null,
      capabilities: { ...this.discoveredCapabilities },
    };
  }

  public negotiateCapability(capability: string): CapabilityNegotiationResult {
    return capabilityNegotiator.evaluateCapability(capability, this.getKingdomRuntimeInfo());
  }

  public subscribeConnection(listener: (state: ConnectionState) => void): () => void {
    this.connectionListeners.add(listener);
    listener(this.connectionState);
    return () => this.connectionListeners.delete(listener);
  }

  public subscribeStatus(listener: (status: RuntimeStatus | null) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.lastKnownStatus);
    return () => this.statusListeners.delete(listener);
  }

  public subscribeEvents(listener: (event: SystemEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  public subscribeCompatibility(listener: (info: VersionCompatibility) => void): () => void {
    this.compatibilityListeners.add(listener);
    listener(this.compatibilityInfo);
    return () => this.compatibilityListeners.delete(listener);
  }

  private notifyConnection(state: ConnectionState): void {
    if (state !== this.connectionState) this.observationGeneration++;
    this.connectionState = state;
    this.connectionListeners.forEach((l) => l(state));
  }

  private notifyStatus(status: RuntimeStatus | null): void {
    this.lastKnownStatus = status;
    if (status?.version) {
      this.lastKnownKingdomVersion = status.version;
    }
    this.discoveredCapabilities = {};
    if (Array.isArray(status?.capabilities)) {
      const capsMap: Record<string, boolean> = {};
      status.capabilities.forEach((cap) => {
        if (typeof cap === 'string') capsMap[cap] = true;
      });
      this.discoveredCapabilities = capsMap;
    }
    this.statusListeners.forEach((l) => l(status));
  }

  private notifyEvent(event: SystemEvent): void {
    this.eventListeners.forEach((l) => l(event));
  }

  private notifyCompatibility(info: VersionCompatibility): void {
    this.compatibilityInfo = info;
    this.compatibilityListeners.forEach((l) => l(info));
  }

  public checkVersionCompatibility(rawVersion: string, protocolHeader?: ProtocolVersion): VersionCompatibility {
    if (!rawVersion && !protocolHeader) {
      const info: VersionCompatibility = {
        detectedVersion: null,
        protocol: null,
        minSupportedVersion: `Protocol v${KINGDOM_PROTOCOL_MAJOR}.0`,
        maxTestedVersion: `Protocol v${KINGDOM_PROTOCOL_MAJOR}.x`,
        status: 'UNKNOWN',
        message: 'No version or protocol header received from Kingdom server.',
      };
      this.notifyCompatibility(info);
      return info;
    }

    const clean = (rawVersion || '').trim().replace(/^v/i, '');
    let status: VersionCompatibilityStatus = protocolHeader ? 'COMPATIBLE' : 'UNKNOWN';
    const protMajor = protocolHeader ? protocolHeader.major : KINGDOM_PROTOCOL_MAJOR;
    const protMinor = protocolHeader ? protocolHeader.minor : 0;
    let message = `Kingdom v${clean || 'unknown'} (Protocol v${protMajor}.${protMinor}) is compatible.`;
    if (!protocolHeader) message = 'Kingdom version received, but protocol compatibility has not been verified.';

    // Protocol major negotiation
    if (protMajor !== KINGDOM_PROTOCOL_MAJOR) {
      status = 'INCOMPATIBLE_PROTOCOL';
      message = `Kingdom Protocol major v${protMajor} is incompatible with Centipede OS supported Protocol v${KINGDOM_PROTOCOL_MAJOR}.x. Update required.`;
    }

    const info: VersionCompatibility = {
      detectedVersion: clean || null,
      protocol: protocolHeader || null,
      minSupportedVersion: `Protocol v${KINGDOM_PROTOCOL_MAJOR}.0`,
      maxTestedVersion: `Protocol v${KINGDOM_PROTOCOL_MAJOR}.x`,
      status,
      message,
    };

    this.notifyCompatibility(info);

    if (status === 'INCOMPATIBLE_PROTOCOL') {
      this.notifyConnection('INCOMPATIBLE');
    }

    return info;
  }

  private maskSensitiveError(message: string): string {
    if (!message) return 'An error occurred during Kingdom API communication.';
    let safeMsg = message
      .replace(/Traceback \(most recent call last\):[\s\S]*/g, 'Internal Kingdom Execution Exception.')
      .replace(/(bearer|token|secret|password|key)\s*[:=]\s*[^\s,]+/gi, '$1=[REDACTED]');
    return safeMsg.substring(0, 300);
  }

  private async fetchJson<T>(path: string, options: RequestInit = {}, trackConnection = true): Promise<T> {
    // The local-admin read proxy is never an execution or approval channel.
    if (this.isReadOnlyConnection() && (options.method || 'GET').toUpperCase() !== 'GET') {
      throw new KingdomApiError('AUTHORIZATION_DENIED',
        'This Centipede connection is read-only. Kingdom actions require a separate authenticated, owner-authorized action channel.');
    }
    if (!this.baseUrl) throw new KingdomApiError('KINGDOM_OFFLINE', 'Configure a valid Kingdom HTTPS address before connecting.');
    const url = `${this.baseUrl}${path}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    const startMs = Date.now();

    try {
      const { headers: requestHeaders, ...requestOptions } = options;
      const res = await fetch(url, {
        ...requestOptions,
        headers: {
          'Content-Type': 'application/json',
          ...(requestHeaders || {}),
        },
        signal: controller.signal,
        redirect: 'error',
        credentials: 'same-origin',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });

      clearTimeout(timeoutId);
      if (trackConnection) {
        this.diagnostics.latencyMs = Date.now() - startMs;
        this.diagnostics.lastHeartbeat = Date.now();
      }

      if (res.status === 400 || res.status === 422) {
        const errText = await res.text();
        throw new KingdomApiError('INVALID_REQUEST', `Invalid Request: ${this.maskSensitiveError(errText)}`, res.status, errText);
      }

      if (res.status === 401) {
        if (trackConnection) this.notifyConnection('AUTHENTICATION_FAILED');
        throw new KingdomApiError('AUTHENTICATION_FAILED', 'Authentication failed on Kingdom server.', 401);
      }

      if (res.status === 403) {
        throw new KingdomApiError('AUTHORIZATION_DENIED', 'Capability authorization denied by ZeroTrust policy.', 403);
      }

      if (res.status === 404) {
        throw new KingdomApiError('NOT_FOUND', `Requested endpoint or resource not found (${path}).`, 404);
      }

      if (res.status === 503) {
        throw new KingdomApiError('ENDPOINT_UNAVAILABLE', 'Kingdom backend or model service is temporarily unavailable.', 503);
      }

      if (!res.ok) {
        const errorText = await res.text();
        const safeText = this.maskSensitiveError(errorText);
        throw new KingdomApiError('SERVER_ERROR', `HTTP ${res.status}: ${safeText || res.statusText}`, res.status, errorText);
      }

      if (trackConnection) this.recordSuccess();
      const json = (await res.json()) as T;

      // Schema drift validation with fast-path static route index and cached regexes
      const cleanPath = path.split('?')[0];
      const reqMethod = options.method || 'GET';
      // Match both method and route. Static paths are indexed; dynamic
      // patterns are cached from the declared contract specification.
      let matchingSpecKey = this.staticEndpointsIndex.get(`${reqMethod.toUpperCase()}:${cleanPath}`);
      if (!matchingSpecKey) {
        for (const item of this.dynamicEndpointsList) {
          if (item.method !== reqMethod.toUpperCase()) continue;
          let routeRegex = this.endpointRegexCache.get(item.key);
          if (!routeRegex) {
            routeRegex = new RegExp('^' + item.pattern.replace(/\{[^}]+\}/g, '[^/]+') + '$');
            this.endpointRegexCache.set(item.key, routeRegex);
          }
          if (routeRegex.test(cleanPath)) {
            matchingSpecKey = item.key;
            break;
          }
        }
      }

      if (matchingSpecKey && json && typeof json === 'object') {
        const validation = capabilityNegotiator.validateResponseSchema(matchingSpecKey, json as Record<string, any>);
        if (!validation.valid) {
          console.warn(`[CONTRACT DRIFT DETECTED] Endpoint "${path}" missing required fields: ${validation.missingFields.join(', ')}`);
        }
      }

      return json;
    } catch (err: any) {
      clearTimeout(timeoutId);

      if (err instanceof KingdomApiError) {
        throw err;
      }

      if (trackConnection) this.recordFailure();

      if (err.name === 'AbortError') {
        throw new KingdomApiError('TIMEOUT', 'Request to Kingdom backend timed out after 10000ms.');
      }

      throw new KingdomApiError('KINGDOM_OFFLINE', `Kingdom backend is offline or unreachable: ${this.maskSensitiveError(err.message)}`);
    }
  }

  private recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.currentBackoffDelay = 2000;
    this.isReconnecting = false;
    this.diagnostics.reconnectAttempt = 0;
    this.diagnostics.nextReconnectMs = null;

    if (this.compatibilityInfo.status !== 'INCOMPATIBLE_PROTOCOL') {
      if (this.connectionState !== 'CONNECTED' && this.connectionState !== 'NEGOTIATING' && this.connectionState !== 'VALIDATING') {
        this.notifyConnection('CONNECTED');
        if (!this.usesCentipedeReadProxy()) this.initWebSocket();
      }
    }
  }

  private recordFailure(): void {
    this.consecutiveFailures++;
    if (this.consecutiveFailures >= this.maxConsecutiveFailures && this.connectionState !== 'DISCONNECTED') {
      this.notifyConnection('DISCONNECTED');
      this.notifyStatus(null);
      this.closeWebSocket();
    }
  }

  public startHeartbeat(intervalMs = 3000): void {
    this.stopHeartbeat();
    const poll = async () => {
      if (this.isReconnecting) return;
      try {
        const status = await this.get_status();
        this.notifyStatus(status);
        this.checkVersionCompatibility(status.version, status.protocol);
      } catch (e) {
        // Handled in recordFailure()
      }
    };
    poll();
    this.heartbeatTimer = setInterval(poll, intervalMs);
  }

  public stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * Explicit Connection Handshake:
   * DISCOVERING -> AUTHENTICATING -> NEGOTIATING -> VALIDATING -> CONNECTED / DEGRADED / INCOMPATIBLE
   */
  public async reconnect(): Promise<boolean> {
    if (this.isReconnecting) return false;
    this.isReconnecting = true;
    this.diagnostics.reconnectAttempt++;
    this.notifyConnection('DISCOVERING');

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    try {
      // Step 1: DISCOVERING & Step 2: AUTHENTICATING
      this.notifyConnection('AUTHENTICATING');
      const status = await this.get_status();
      this.notifyStatus(status);

      // Step 3: NEGOTIATING
      this.notifyConnection('NEGOTIATING');
      const compat = this.checkVersionCompatibility(status.version, status.protocol);
      if (compat.status === 'INCOMPATIBLE_PROTOCOL') {
        this.notifyConnection('INCOMPATIBLE');
        this.isReconnecting = false;
        return false;
      }

      // Step 4: VALIDATING Required Capabilities
      this.notifyConnection('VALIDATING');
      const runtimeInfo = this.getKingdomRuntimeInfo();
      let missingRequired = false;
      for (const reqCap of KINGDOM_COMPATIBILITY_MANIFEST.requiredCapabilities) {
        const evalRes = capabilityNegotiator.evaluateCapability(reqCap, runtimeInfo);
        if (evalRes.status === 'INCOMPATIBLE' || evalRes.status === 'UNSUPPORTED') {
          missingRequired = true;
          break;
        }
      }

      if (missingRequired) {
        this.notifyConnection('DEGRADED');
        this.isReconnecting = false;
        return false;
      }

      // Step 5: CONNECTED
      this.recordSuccess();
      this.notifyConnection('CONNECTED');
      return true;
    } catch (e) {
      this.recordFailure();
      this.diagnostics.nextReconnectMs = Date.now() + this.currentBackoffDelay;
      this.notifyConnection('RECONNECTING');
      this.reconnectTimer = setTimeout(() => {
        this.currentBackoffDelay = Math.min(this.currentBackoffDelay * 2, this.maxBackoffDelay);
        this.isReconnecting = false;
        this.reconnect();
      }, this.currentBackoffDelay);
      return false;
    }
  }

  public disconnect(): void {
    this.observationGeneration++;
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeWebSocket();
    this.isReconnecting = false;
    this.notifyConnection('DISCONNECTED');
  }

  private initWebSocket(): void {
    if (!this.wsUrl || typeof WebSocket === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          this.notifyEvent(parsed);
          if (parsed.type === 'runtime.snapshot' || parsed.type === 'heartbeat') {
            if (parsed.data) {
              const statusData = parsed.data as RuntimeStatus;
              this.notifyStatus(statusData);
              this.checkVersionCompatibility(statusData.version, statusData.protocol);
            }
          }
        } catch (err) {
          console.warn('Failed to parse WebSocket frame', err);
        }
      };

      this.ws.onerror = () => {
        // Handled in onclose
      };

      this.ws.onclose = () => {
        this.ws = null;
        // Events are optional; an unavailable WebSocket must not invalidate a
        // healthy authenticated HTTP control/status connection. The heartbeat
        // owns transport liveness and will mark the connection offline after
        // confirmed HTTP failures.
      };
    } catch (e) {
      // WS unavailable
    }
  }

  private closeWebSocket(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  // --- Complete Kingdom API Methods ---

  public async get_status(): Promise<RuntimeStatus> {
    return this.fetchJson<RuntimeStatus>('/status');
  }

  public async start_runtime(): Promise<{ status: string; timestamp?: number }> {
    return this.fetchJson<{ status: string }>('/start', { method: 'POST' });
  }

  public async stop_runtime(): Promise<{ status: string; timestamp?: number }> {
    return this.fetchJson<{ status: string }>('/stop', { method: 'POST' });
  }

  public async get_mode(): Promise<{ mode: string }> {
    return this.fetchJson<{ mode: string }>('/mode');
  }

  public async set_mode(mode: string): Promise<any> {
    return this.fetchJson<any>('/mode', {
      method: 'PUT',
      body: JSON.stringify({ mode }),
    });
  }

  public async submit_task(prompt: string, metadata: Record<string, any> = {}): Promise<TaskItem> {
    return this.fetchJson<TaskItem>('/tasks', {
      method: 'POST',
      body: JSON.stringify({ prompt, metadata }),
    });
  }

  public async get_task(task_id: string): Promise<TaskItem> {
    try {
      return await this.fetchJson<TaskItem>(`/tasks/${encodeURIComponent(task_id)}`);
    } catch (err) {
      if (this.connectionState === 'DISCONNECTED' || this.connectionState === 'RECONNECTING') {
        return {
          id: task_id,
          prompt: '',
          status: 'unknown',
          error: 'Connection interrupted while retrieving task status.',
        };
      }
      throw err;
    }
  }

  public async list_tasks(status?: string): Promise<TaskItem[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.fetchJson<TaskItem[]>(`/tasks${query}`);
  }

  public async cancel_task(task_id: string): Promise<TaskItem> {
    return this.fetchJson<TaskItem>(`/tasks/${encodeURIComponent(task_id)}/cancel`, {
      method: 'POST',
    });
  }

  public async get_events(limit = 50): Promise<SystemEvent[]> {
    return this.fetchJson<SystemEvent[]>(`/events?limit=${limit}`);
  }

  public async get_knights(): Promise<KnightsResponse> {
    return this.fetchJson<KnightsResponse>('/knights');
  }

  public async get_models(): Promise<ModelHealth> {
    return this.fetchJson<ModelHealth>('/models');
  }

  public async generate_model(prompt: string, model?: string, provider?: string): Promise<any> {
    return this.fetchJson<any>('/models/generate', {
      method: 'POST',
      body: JSON.stringify({ prompt, model, provider }),
    });
  }

  public async get_skills(): Promise<KingdomSkillItem[]> {
    const response = await this.fetchJson<unknown>('/skills');
    if (!Array.isArray(response)) throw new KingdomApiError('SERVER_ERROR', 'Kingdom returned a malformed skill list.');
    return response as KingdomSkillItem[];
  }

  public async get_memory(limit = 100): Promise<MemoryEntry[]> {
    return this.fetchJson<MemoryEntry[]>(`/memory?limit=${limit}`);
  }

  public async add_memory(content: string, metadata: Record<string, any> = {}, weight = 1.0): Promise<MemoryEntry> {
    return this.fetchJson<MemoryEntry>('/memory', {
      method: 'POST',
      body: JSON.stringify({ content, metadata, weight }),
    });
  }

  public async search_memory(query: string, limit = 5): Promise<any[]> {
    return this.fetchJson<any[]>(`/memory/search?query=${encodeURIComponent(query)}&limit=${limit}`);
  }

  public async get_maps(): Promise<string[]> {
    return this.fetchJson<string[]>('/maps');
  }

  public async get_map(name: string): Promise<any> {
    return this.fetchJson<any>(`/maps/${encodeURIComponent(name)}`);
  }

  public async save_map(name: string, graph: Record<string, any>): Promise<{ path: string }> {
    return this.fetchJson<{ path: string }>(`/maps/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify({ graph }),
    });
  }

  public async get_security_status(): Promise<SecurityStatus> {
    return this.fetchJson<SecurityStatus>('/security/status');
  }

  public async get_permissions(): Promise<SecurityPermissionsResponse> {
    return this.fetchJson<SecurityPermissionsResponse>('/security/permissions');
  }

  public async authorize_capability(
    actor_id: string,
    capability: string,
    operation: string,
    prompt?: string,
    token?: string,
    approval_id?: string,
    parameters: Record<string, any> = {}
  ): Promise<any> {
    return this.fetchJson<any>('/security/authorize', {
      method: 'POST',
      body: JSON.stringify({ actor_id, capability, operation, prompt, token, approval_id, parameters }),
    });
  }

  public async create_approval(
    capability: string,
    operation: string,
    reason = '',
    requesting_actor = 'system',
    risk_level = 'HIGH',
    parameters: Record<string, any> = {}
  ): Promise<ApprovalRequest> {
    return this.fetchJson<ApprovalRequest>('/security/approvals', {
      method: 'POST',
      body: JSON.stringify({
        capability,
        operation,
        reason,
        requesting_actor,
        risk_level,
        parameters,
      }),
    });
  }

  public async list_approvals(status?: string): Promise<ApprovalRequest[]> {
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.fetchJson<ApprovalRequest[]>(`/security/approvals${q}`);
  }

  public async approve(approval_id: string, approver = 'admin', reason = 'Human approved in Centipede OS'): Promise<ApprovalRequest> {
    return this.fetchJson<ApprovalRequest>(`/security/approvals/${encodeURIComponent(approval_id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approver, reason }),
    });
  }

  public async deny(approval_id: string, denier = 'admin', reason = 'Denied in Centipede OS'): Promise<ApprovalRequest> {
    return this.fetchJson<ApprovalRequest>(`/security/approvals/${encodeURIComponent(approval_id)}/deny`, {
      method: 'POST',
      body: JSON.stringify({ approver: denier, reason }),
    });
  }

  public async get_audit(limit = 100, actor?: string, decision?: string, capability?: string): Promise<AuditLogResponse> {
    const params = new URLSearchParams();
    params.set('limit', limit.toString());
    if (actor) params.set('actor', actor);
    if (decision) params.set('decision', decision);
    if (capability) params.set('capability', capability);

    return this.fetchJson<AuditLogResponse>(`/security/audit?${params.toString()}`);
  }
}

export const kingdomAdapter = new KingdomAdapter();
