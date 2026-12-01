/** Pure memory and response bounds for the owner-approved CPU runtime. */
export function cgroupAvailableBytes(host: number | null, limit: string, usage: string): number | null {
  if (!Number.isSafeInteger(host) || host === null || host < 0) return null;
  if (limit.trim() === 'max') return host;
  if (!/^\d+$/.test(limit.trim()) || !/^\d+$/.test(usage.trim())) return null;
  const maximum = Number(limit.trim());
  const current = Number(usage.trim());
  if (!Number.isSafeInteger(maximum) || !Number.isSafeInteger(current)) return null;
  return Math.min(host, Math.max(0, maximum - current));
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

/** Parse one authoritative Linux MemAvailable sample; unknown input remains unknown. */
export function parseMemAvailableBytes(meminfo: string): number | null {
  if (typeof meminfo !== 'string') return null;
  const rows = meminfo.split(/\r?\n/).filter(line => line.startsWith('MemAvailable:'));
  if (rows.length !== 1) return null;
  const match = /^MemAvailable:\s*(\d+)\s+kB$/.exec(rows[0]);
  if (!match) return null;
  const kib = Number(match[1]);
  const bytes = kib * 1024;
  return kib > 0 && Number.isSafeInteger(bytes) ? bytes : null;
}
