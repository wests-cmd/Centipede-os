// @ts-expect-error Bun provides this built-in module at test runtime; the project TS config intentionally targets Node/browser types.
import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const packageJson = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const bunLock = readFileSync(new URL('../../bun.lock', import.meta.url), 'utf8');
const parsedLock = JSON.parse(bunLock.replace(/,\s*([}\]])/g, '$1'));

const dependencyPins = {
  'cross-spawn': '7.1.2',
  '@isaacs/nonrecursive-glob-match': '1.1.13',
  glob: '15.0.14',
  minimatch: '11.0.25',
  tar: '8.2.4',
} as const;

describe('known dependency security pins', () => {
  for (const [packageName, version] of Object.entries(dependencyPins)) {
    it('keeps ' + packageName + ' on reviewed patched version ' + version, () => {
      expect(packageJson.overrides?.[packageName]).toBe(version);
      expect(parsedLock.overrides?.[packageName]).toBe(version);
      expect(parsedLock.packages?.[packageName]?.[0]).toBe(packageName + '@' + version);
    });
  }

  it('does not retain the previously vulnerable cross-spawn or minimatch resolutions', () => {
    expect(bunLock).not.toContain('"cross-spawn@7.1.0"');
    expect(bunLock).not.toContain('"minimatch@11.0.9"');
  });
});
