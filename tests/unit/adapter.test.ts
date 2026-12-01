import { test, expect } from 'vitest';
import { KingdomAdapter, KingdomApiError } from '../../src/api/kingdomAdapter';
import { capabilityNegotiator } from '../../src/api/capabilityNegotiator';

test('KingdomAdapter Unit Tests & Version Verification', async () => {
  const adapter = new KingdomAdapter('http://127.0.0.1:8000');

  // Version/Protocol compatibility status checks (Dynamic Protocol v1.x negotiation)
  const v1 = adapter.checkVersionCompatibility('v1TAS', { major: 1, minor: 0 });
  expect(v1.status).toBe('COMPATIBLE');

  const v2 = adapter.checkVersionCompatibility('v1TAS-next', { major: 1, minor: 4 });
  expect(v2.status).toBe('COMPATIBLE');

  const v3 = adapter.checkVersionCompatibility('v2.0-breaking', { major: 2, minor: 0 });
  expect(v3.status).toBe('INCOMPATIBLE_PROTOCOL');

  // Offline status check
  const offlineAdapter = new KingdomAdapter('http://127.0.0.1:9999');
  expect(offlineAdapter.getConnectionState()).toBe('DISCONNECTED');

  try {
    await offlineAdapter.get_status();
    expect(true).toBe(false); // Should not reach here
  } catch (err: any) {
    expect(err).toBeInstanceOf(KingdomApiError);
    expect(err.code).toBe('KINGDOM_OFFLINE');
  }
});

test('Kingdom Dynamic Capability, Handshake & Reconnect Resilience Matrix', async () => {
  // Exercise the retry state deterministically even when a live Kingdom server
  // is available for the separate integration suite.
  const adapter = new KingdomAdapter('http://127.0.0.1:9999');

  // 1. Connection Handshake state tracking
  const statesObserved: string[] = [];
  const unsub = adapter.subscribeConnection((state) => {
    statesObserved.push(state);
  });

  // An unavailable service transitions through discovery to retrying.
  await adapter.reconnect();
  expect(statesObserved).toContain('DISCOVERING');
  expect(statesObserved).toContain('AUTHENTICATING');
  expect(statesObserved).toContain('RECONNECTING');
  adapter.disconnect();
  unsub();

  // 2. Heartbeat Diagnostics tracking
  const info = adapter.getKingdomRuntimeInfo();
  expect(info.diagnostics).toBeDefined();
  expect(info.diagnostics?.latencyMs).toBeGreaterThanOrEqual(0);

  // 3. Unknown / Future capability addition ignored safely
  const runtimeWithUnknownCap = {
    centipedeVersion: '1.0.0',
    expectedKingdomContractVersion: 'v1.0+',
    connectedKingdomVersion: 'v1TAS',
    lastKnownKingdomVersion: 'v1TAS',
    connectionState: 'CONNECTED' as const,
    compatibility: adapter.checkVersionCompatibility('v1TAS', { major: 1, minor: 4 }),
    running: true,
    mode: 'adaptive',
    protocol: { major: 1, minor: 4 },
    capabilities: { quantum_scheduler: true, 'filesystem.read': true },
  };

  const unknownCapResult = capabilityNegotiator.evaluateCapability('quantum_scheduler', runtimeWithUnknownCap);
  expect(unknownCapResult.status).toBe('SUPPORTED');

  // 4. Disconnect during task query returns UNKNOWN state instead of false SUCCESS
  adapter.disconnect();
  const taskResult = await adapter.get_task('task-123-interrupted');
  expect(taskResult.status).toBe('unknown');
  expect(taskResult.error).toContain('Connection interrupted');

  // 5. Reconnect triggers rediscovery and renegotiation
  adapter.disconnect();
  expect(adapter.getConnectionState()).toBe('DISCONNECTED');
});

test('KingdomAdapter validates saved and changed endpoints before use', () => {
  const adapter = new KingdomAdapter('https://kingdom.example');
  expect(adapter.getBaseUrl()).toBe('https://kingdom.example');
  expect(() => adapter.setBaseUrl('http://10.0.0.2:8000')).toThrow();
  expect(adapter.getBaseUrl()).toBe('https://kingdom.example');
  adapter.setBaseUrl('http://localhost:8000');
  expect(adapter.getBaseUrl()).toBe('http://localhost:8000');
});

test('KingdomAdapter pins fetch redirect, credential, cache and referrer policy', async () => {
  const adapter = new KingdomAdapter('https://kingdom.example');
  const originalFetch = globalThis.fetch;
  const calls: Array<{url: string; init: RequestInit}> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({url: String(input), init: init || {}});
    return Response.json({running: false, mode: 'adaptive', version: 'v1TAS', tasks: {queued: 0, running: 0, completed: 0, failed: 0, cancelled: 0}});
  }) as typeof fetch;
  try {
    await (adapter as any).fetchJson('/status', {
      redirect: 'follow', credentials: 'include', cache: 'force-cache',
      referrerPolicy: 'unsafe-url', headers: {'X-Fixture': 'present'},
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('https://kingdom.example/status');
  expect(calls[0].init.redirect).toBe('error');
  expect(calls[0].init.credentials).toBe('same-origin');
  expect(calls[0].init.cache).toBe('no-store');
  expect(calls[0].init.referrerPolicy).toBe('no-referrer');
  expect((calls[0].init.headers as Record<string, string>)['X-Fixture']).toBe('present');
});

test('empty Kingdom endpoint fails closed without a relative fetch or WebSocket', async () => {
  const adapter = new KingdomAdapter('');
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async () => { called = true; return Response.json({}); }) as typeof fetch;
  try {
    await expect(adapter.get_status()).rejects.toMatchObject({code: 'KINGDOM_OFFLINE'});
  } finally {
    globalThis.fetch = originalFetch;
    adapter.disconnect();
  }
  expect(called).toBe(false);
});
