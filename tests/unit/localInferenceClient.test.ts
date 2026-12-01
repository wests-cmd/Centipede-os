import { afterEach, describe, expect, it, vi } from 'vitest';
import { localInference } from '../../src/api/localInference';

afterEach(() => vi.unstubAllGlobals());

describe('local inference client', () => {
  it('reports unavailable without claiming a model is ready when the host API is absent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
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
      profile: { context: 512, threads: 1 },
      source: 'local-cpu-text-only',
      actionsExecuted: false,
      approvalGranted: false,
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(localInference.ask('What is a file?')).resolves.toMatchObject({
      text: 'Unverified local answer', actionsExecuted: false, approvalGranted: false,
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/local-ai/generate', expect.objectContaining({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Centipede-Owner-Intent': '1',
      },
      body: JSON.stringify({ prompt: 'What is a file?' }),
    }));
  });

  it('rejects a response that claims actions or approval', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      text: 'unsafe', source: 'local-cpu-text-only', actionsExecuted: true, approvalGranted: false,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(localInference.ask('Explain a folder')).rejects.toThrow('Untrusted local model response was rejected.');
  });
});
