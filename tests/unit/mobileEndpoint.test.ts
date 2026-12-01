import { describe, expect, test } from 'vitest';
import { validateKingdomEndpoint, validateMobileEndpoint } from '../../src/platform/mobileEndpoint';
describe('native Kingdom endpoint',()=>{
 test('requires explicit configuration and preserves a supplied HTTPS origin',()=>{expect(validateMobileEndpoint('')).toBe('');expect(validateMobileEndpoint('https://host.tailnet.ts.net/')).toBe('https://host.tailnet.ts.net');});
 test('supports a deliberate read proxy path',()=>{expect(validateMobileEndpoint('https://example.org/api/v1/kingdom')).toBe('https://example.org/api/v1/kingdom');});
 test('rejects cleartext and credential or query injection',()=>{for(const value of ['http://localhost:8000','https://user:password@example.org','https://example.org/?token=secret','https://example.org/#token','https://example.org\\\\@evil.example',' https://example.org','https://example.org ','file:///etc/passwd'])expect(()=>validateMobileEndpoint(value)).toThrow();});
});


describe('web and desktop Kingdom endpoint policy', () => {
  test('allows HTTPS remote hosts and explicit loopback HTTP only', () => {
    expect(validateKingdomEndpoint('https://kingdom.example:8443/api')).toBe('https://kingdom.example:8443/api');
    expect(validateKingdomEndpoint('http://localhost:8000')).toBe('http://localhost:8000');
    expect(validateKingdomEndpoint('http://127.0.0.2:8000')).toBe('http://127.0.0.2:8000');
    expect(validateKingdomEndpoint('http://[::1]:8000')).toBe('http://[::1]:8000');
    expect(validateKingdomEndpoint('')).toBe('');
  });
  test('rejects remote cleartext, ambiguous local names, credentials and URL injection', () => {
    for (const value of [
      'http://10.0.0.2:8000', 'http://localhost.evil:8000', 'http://localhost.:8000',
      'http://0.0.0.0:8000', 'http://127.0.0.1:0', 'http://[::]:8000',
      'https://user:password@kingdom.example', 'https://kingdom.example/?',
      'https://kingdom.example/#', 'https://kingdom.example\\\\@evil.example',
      'file:///etc/passwd', 'javascript:alert(1)',
    ]) expect(() => validateKingdomEndpoint(value)).toThrow();
  });
});
