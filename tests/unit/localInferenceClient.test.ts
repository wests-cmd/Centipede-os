import { afterEach, describe, expect, it } from 'bun:test';
import { localInference } from '../../src/api/localInference';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

describe('local inference client', () => {
  it('reports unavailable without claiming a model is ready when the host API is absent', async () => {
    globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
    await expect(localInference.status()).resolves.toMatchObject({
      state: 'unavailable', enabled: false, loaded: false,
    });
  });

  it('sends explicit local owner intent and accepts only a no-action receipt', async () => {
    const payload = {
      text: 'Unverified local answer',
      durationMs: 20,
      observedRssKiB: 50_000,
      model: 'fixture.gguf',
      modelSha256: 'a'.repeat(64),
      version: 'fixture-runtime',
      profile: { context: 512, threads: 1 },
      source: 'local-cpu-text-only',
      actionsExecuted: false,
      approvalGranted: false,
    };
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ input, init });
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    await expect(localInference.ask('What is a file?')).resolves.toMatchObject({
      text: 'Unverified local answer', actionsExecuted: false, approvalGranted: false,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].input).toBe('/api/v1/local-ai/generate');
    expect(calls[0].init).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Centipede-Owner-Intent': '1' },
      body: JSON.stringify({ prompt: 'What is a file?' }),
    });
  });

  it('rejects a response that claims actions or approval', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({
      text: 'unsafe', source: 'local-cpu-text-only', actionsExecuted: true, approvalGranted: false,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
    await expect(localInference.ask('Explain a folder')).rejects.toThrow('Untrusted local model response was rejected.');
  });
});

  it('rejects a ready status without host binding and measured identity', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({
      state: 'ready', enabled: true, loaded: false, reason: 'ready',
      model: 'fixture.gguf', modelSha256: 'a'.repeat(64), modelBytes: 4096,
      version: 'fixture-runtime', profile: { context: 512, threads: 1 },
      measuredPeakRssKiB: 50000, availableRamMiB: 2048,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
    await expect(localInference.status()).resolves.toMatchObject({ state: 'unavailable', enabled: false });
  });

  it('rejects malformed or oversized model answer receipts', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({
      text: 'x'.repeat(12 * 1024 + 1), durationMs: 20, observedRssKiB: 50000,
      model: 'fixture.gguf', modelSha256: 'a'.repeat(64), version: 'fixture-runtime',
      profile: { context: 512, threads: 1 }, source: 'local-cpu-text-only',
      actionsExecuted: false, approvalGranted: false,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
    await expect(localInference.ask('Explain a folder')).rejects.toThrow('Untrusted local model response was rejected.');
  });
