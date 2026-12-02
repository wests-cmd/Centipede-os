import { expect, test } from '@playwright/test';

test('invalid remote HTTP endpoint shows an accessible error and never reconnects to that host', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('centipede_first_run_completed', 'true'));
  let remoteRequests = 0;
  page.on('request', request => {
    try {
      if (new URL(request.url()).hostname === '192.0.2.10') remoteRequests += 1;
    } catch {
      // Ignore non-HTTP requests such as the local WebSocket.
    }
  });
  await page.route('**/api/v1/kingdom/**', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'ok', version: '1.0.0', protocol: '1.0', tasks: [], events: [] }),
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /Settings.*Change connection/ }).click();
  const endpoint = page.getByLabel('Kingdom API Endpoint Base URL');
  await expect(endpoint).not.toHaveValue('');
  await endpoint.fill('http://192.0.2.10:8000');
  await page.getByRole('button', { name: 'Save Settings' }).click();

  await expect(page.getByRole('alert')).toContainText(/HTTPS/);
  await expect(endpoint).toHaveValue('http://192.0.2.10:8000');
  expect(remoteRequests).toBe(0);
});

test('invalid saved remote HTTP endpoint fails closed and reset explains recovery', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('centipede_first_run_completed', 'true');
    localStorage.setItem('centipede_kingdom_url', 'http://192.0.2.10:8000');
  });
  let remoteRequests = 0;
  page.on('request', request => {
    try {
      if (new URL(request.url()).hostname === '192.0.2.10') remoteRequests += 1;
    } catch {
      // Ignore non-HTTP requests such as the local WebSocket.
    }
  });

  await page.goto('/');
  await page.getByRole('button', { name: /Settings.*Change connection/ }).click();
  const endpoint = page.getByLabel('Kingdom API Endpoint Base URL');
  await expect(endpoint).toHaveValue('');
  await expect(page.getByRole('alert')).toContainText(/HTTPS/);
  expect(remoteRequests).toBe(0);

  await page.getByRole('button', { name: 'Reset Defaults' }).click();
  await expect(page.getByRole('alert')).toContainText(/No valid default Kingdom endpoint/);
  expect(remoteRequests).toBe(0);
});
