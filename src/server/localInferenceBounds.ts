/** Pure memory and response bounds for the owner-approved CPU runtime. */
import { posix } from 'node:path';
export function cgroupAvailableBytes(host: number | null, limit: string, usage: string): number | null {
  if (!Number.isSafeInteger(host) || host === null || host < 0) return null;
  if (limit.trim() === 'max') return host;
  if (!/^\d+$/.test(limit.trim()) || !/^\d+$/.test(usage.trim())) return null;
  const maximum = Number(limit.trim());
  const current = Number(usage.trim());
  if (!Number.isSafeInteger(maximum) || !Number.isSafeInteger(current)) return null;
  return Math.min(host, Math.max(0, maximum - current));
}

function unescapeMountField(value: string): string | null {
  const decoded = value.replace(/\\(040|011|012|134)/g, (_match, octal: string) =>
    String.fromCharCode(parseInt(octal, 8)));
  if (/\\[0-7]{3}/.test(decoded)) return null;
  return decoded;
}

function safeAbsolutePath(value: string): boolean {
  return posix.isAbsolute(value) && !value.includes('\0') && !value.split('/').includes('..');
}

/** Resolve the process cgroup to its visible cgroup-v2 leaf and ancestors. */
export function cgroupV2AncestorPaths(procCgroup: string, mountInfo: string): string[] | null {
  if (typeof procCgroup !== 'string' || typeof mountInfo !== 'string') return null;
  const rows = procCgroup.split(/\r?\n/).filter(Boolean);
  if (rows.length === 0) return null;
  const v1Memory = rows.some((row) => {
    const fields = row.split(':');
    return fields.length === 3 && fields[1].split(',').includes('memory');
  });
  if (v1Memory) return null;
  const unified = rows.filter((row) => row.startsWith('0::'));
  if (unified.length === 0) return [];
  if (unified.length !== 1) return null;
  const groupPath = unified[0].slice(3);
  if (!safeAbsolutePath(groupPath)) return null;

  const mounts: Array<{ root: string; mountPoint: string; base: string }> = [];
  for (const line of mountInfo.split(/\r?\n/)) {
    const separator = line.indexOf(' - ');
    if (separator < 0) continue;
    const left = line.slice(0, separator).split(' ');
    const right = line.slice(separator + 3).split(' ');
    if (right[0] !== 'cgroup2' || left.length < 5) continue;
    const decodedRoot = unescapeMountField(left[3]);
    const decodedMount = unescapeMountField(left[4]);
    if (decodedRoot === null || decodedMount === null ||
        !safeAbsolutePath(decodedRoot) || !safeAbsolutePath(decodedMount)) continue;
    const root = posix.normalize(decodedRoot);
    const mountPoint = posix.normalize(decodedMount);
    if (root !== '/' && groupPath !== root &&
        !groupPath.startsWith(root + '/')) continue;
    const relative = posix.relative(root, groupPath);
    if (relative === '..' || relative.startsWith('../') || posix.isAbsolute(relative)) continue;
    const base = posix.resolve(mountPoint, relative || '.');
    if (base !== mountPoint &&
        !base.startsWith(mountPoint.endsWith('/') ? mountPoint : mountPoint + '/')) continue;
    mounts.push({ root, mountPoint, base });
  }
  if (mounts.length === 0) return null;
  const longestRoot = Math.max(...mounts.map((mount) => mount.root.length));
  const selected = mounts.filter((mount) => mount.root.length === longestRoot);
  if (selected.length !== 1) return null;
  const { mountPoint, base } = selected[0];
  const directories: string[] = [];
  let current = base;
  for (let depth = 0; depth < 64; depth += 1) {
    directories.push(current);
    if (current === mountPoint) return directories;
    const parent = posix.dirname(current);
    const withinMount = parent === mountPoint ||
      parent.startsWith(mountPoint.endsWith('/') ? mountPoint : mountPoint + '/');
    if (parent === current || !withinMount) return null;
    current = parent;
  }
  return null;
}

export function effectiveCgroupAvailableBytes(
  host: number | null,
  readings: Array<{ limit: string; usage: string }>,
): number | null {
  if (!Number.isSafeInteger(host) || host === null || host < 0 || !Array.isArray(readings)) return null;
  let available = host;
  for (const reading of readings) {
    if (!reading || typeof reading.limit !== 'string' || typeof reading.usage !== 'string') return null;
    if (reading.limit.trim() === 'max') continue;
    const remaining = cgroupAvailableBytes(host, reading.limit, reading.usage);
    if (remaining === null) return null;
    available = Math.min(available, remaining);
  }
  return available;
}

export function appendBoundedOutput(previous: Buffer, chunk: Buffer, maximum: number): Buffer | null {
  if (previous.length > maximum || chunk.length > maximum - previous.length) return null;
  return Buffer.concat([previous, chunk]);
}

export function parseProcessRssKiB(status: string): number | null {
  if (typeof status !== 'string') return null;
  const rows = status.split(/\r?\n/).filter(line => line.startsWith('VmRSS:'));
  if (rows.length !== 1) return null;
  const match = /^VmRSS:\s*(\d+)\s+kB$/.exec(rows[0]);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}
