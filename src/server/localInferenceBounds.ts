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
