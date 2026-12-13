import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('Docker Compose network exposure', () => {
  it('binds the preview API to host loopback by default', () => {
    const compose = readFileSync(new URL('../../docker-compose.yml', import.meta.url), 'utf8');
    expect(compose).toContain('"127.0.0.1:3000:3000"');
    expect(compose).not.toMatch(/^\s*-\s*"3000:3000"\s*$/m);
  });
});
