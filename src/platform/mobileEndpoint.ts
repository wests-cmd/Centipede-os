/** Shared Kingdom endpoint policy for web, desktop and native clients. */
function isLoopbackHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1') return true;
  const octets = host.split('.');
  if (octets.length !== 4 || !octets.every(part => /^\d{1,3}$/.test(part))) return false;
  const values = octets.map(Number);
  return values.every(value => Number.isInteger(value) && value >= 0 && value <= 255) && values[0] === 127;
}

/**
 * A remote Kingdom endpoint must use HTTPS. Plain HTTP is restricted to
 * numeric loopback or the special-use localhost name. Credentials, query
 * strings, fragments and ambiguous URL syntax are never accepted.
 */
export function validateKingdomEndpoint(raw: string): string {
  if (!raw.trim()) return '';
  if (/\s|[\\\x00-\x1f]/.test(raw) || raw.includes('?') || raw.includes('#') || raw.includes('@')) {
    throw new Error('Use a Kingdom URL without whitespace, backslashes, query parameters or fragments.');
  }
  const url = new URL(raw.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname || url.port === '0') {
    throw new Error('Use a valid Kingdom HTTP(S) address without embedded credentials.');
  }
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    throw new Error('Remote Kingdom connections require HTTPS. HTTP is allowed only for localhost or a loopback IP.');
  }
  return url.toString().replace(/\/$/, '');
}

/** A phone connects to a separate HTTPS Kingdom host; it has no localhost backend. */
export function validateMobileEndpoint(raw: string): string {
  const normalized = validateKingdomEndpoint(raw);
  if (!normalized) return '';
  if (new URL(normalized).protocol !== 'https:') {
    throw new Error('Use your Kingdom HTTPS address without passwords, query parameters or fragments.');
  }
  return normalized;
}
