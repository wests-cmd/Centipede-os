import { test, expect } from '@playwright/test';

test('local inference settings require explicit status check and explicit question', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('centipede_first_run_completed', 'true'));
  let statusCalls = 0;
  let generationCalls = 0;
  const digest = 'a'.repeat(64);

  await page.route('**/api/v1/local-ai/status', async route => {
    statusCalls++;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      state: 'ready', enabled: true, loaded: false,
      reason: 'Model and runtime match a host-bound local benchmark receipt. This is metadata, not hardware attestation.',
      model: 'tiny-fixture.gguf', modelSha256: digest, modelBytes: 4096,
      version: 'fixture-runtime', profile: { context: 512, threads: 1 },
      measuredPeakRssKiB: 50000, availableRamMiB: 2048,
      deviceBinding: 'linux-machine-id-sha256',
    }) });
  });

  await page.route('**/api/v1/local-ai/generate', async route => {
    generationCalls++;
    expect(route.request().headers()['x-centipede-owner-intent']).toBe('1');
    expect(route.request().postDataJSON()).toEqual({ prompt: 'What is a file?' });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      text: 'Local answer', durationMs: 20, observedRssKiB: 51000,
      model: 'tiny-fixture.gguf', modelSha256: digest,
      profile: { context: 512, threads: 1 }, version: 'fixture-runtime', source: 'local-cpu-text-only',
      actionsExecuted: false, approvalGranted: false,
    }) });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /Settings.*Change connection/ }).click();
  const panel = page.getByRole('region', { name: 'Local CPU inference' });
  await expect(panel).toBeVisible();
  expect(statusCalls).toBe(0);

  await panel.getByRole('button', { name: 'Check local model' }).click();
  await expect(panel.getByText('Status: Ready')).toBeVisible();
  expect(statusCalls).toBe(1);

  await panel.getByLabel('Informational question').fill('What is a file?');
  await panel.getByRole('button', { name: 'Ask local model' }).click();
  await expect(panel.getByText('Local answer')).toBeVisible();
  await expect(panel.getByText(/Unverified local model text/)).toBeVisible();
  expect(generationCalls).toBe(1);
});

test('does not show an answer from a model different from the last checked receipt', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('centipede_first_run_completed', 'true'));
  await page.route('**/api/v1/local-ai/status', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      state: 'ready', enabled: true, loaded: false,
      reason: 'Host-bound local benchmark metadata matches this OS installation.',
      model: 'tiny-fixture.gguf', modelSha256: 'a'.repeat(64), modelBytes: 4096,
      version: 'fixture-runtime', profile: { context: 512, threads: 1 },
      measuredPeakRssKiB: 50000, availableRamMiB: 2048,
      deviceBinding: 'linux-machine-id-sha256',
    }) });
  });
  await page.route('**/api/v1/local-ai/generate', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      text: 'Wrong model answer', durationMs: 20, observedRssKiB: 51000,
      model: 'tiny-fixture.gguf', modelSha256: 'b'.repeat(64),
      version: 'fixture-runtime', profile: { context: 512, threads: 1 },
      source: 'local-cpu-text-only', actionsExecuted: false, approvalGranted: false,
    }) });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Settings.*Change connection/ }).click();
  const panel = page.getByRole('region', { name: 'Local CPU inference' });
  await panel.getByRole('button', { name: 'Check local model' }).click();
  await expect(panel.getByText('Status: Ready')).toBeVisible();
  await panel.getByLabel('Informational question').fill('What is a file?');
  await panel.getByRole('button', { name: 'Ask local model' }).click();
  await expect(panel.getByRole('alert')).toContainText('changed since the last check');
  await expect(panel.getByText('Wrong model answer')).toHaveCount(0);
});
