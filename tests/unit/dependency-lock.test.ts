import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const packageJson = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const bunLock = readFileSync(new URL('../../bun.lock', import.meta.url), 'utf8');

describe('known dependency security pins', () => {
  it('keeps node-tar outside the GHSA-25mm-r35j-6hgm affected range', () => {
    expect(packageJson.overrides?.tar).toBe('7.5.21');
    const parsedLock = JSON.parse(bunLock.replace(/,\s*([}\]])/g, '$1'));
    expect(parsedLock.overrides?.tar).toBe('7.5.21');
    expect(bunLock).toContain('"tar": ["tar@7.5.21"');
    expect(bunLock).not.toContain('"tar": ["tar@7.5.23"');
  });
});
