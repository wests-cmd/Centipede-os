// @ts-expect-error Bun provides this built-in module at test runtime; the project TS config intentionally targets Node/browser types.
import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const packageJson = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const bunLock = readFileSync(new URL('../../bun.lock', import.meta.url), 'utf8');

describe('known dependency security pins', () => {
  it('keeps node-tar on the reviewed patched 8.0.4 release', () => {
    const parsedLock = JSON.parse(bunLock.replace(/,\\s*([}\\]])/g, '$1'));
    expect(packageJson.overrides?.tar).toBe('8.0.4');
    expect(parsedLock.overrides?.tar).toBe('8.0.4');
    expect(bunLock).toContain('"tar": ["tar@8.0.4"');
    expect(bunLock).not.toMatch(/tar@7\\.5\\.(?:2[2-9]|[3-9]\\d)/);
  });
});
