import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const compose = readFileSync(new URL('../../docker-compose.yml', import.meta.url), 'utf8');

test('Docker Compose keeps the web/API listener on host loopback by default', () => {
  expect(compose).toContain('"127.0.0.1:3000:3000"');
  expect(compose).not.toMatch(/^\s*-\s*"3000:3000"\s*$/m);
});
