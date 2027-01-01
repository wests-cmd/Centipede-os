import { describe, expect, it } from 'vitest';
import { requestBodyLimitForPath, type ServerOptions } from '../../src/server/httpRuntime';

describe('HTTP request body limits', () => {
  it('applies the bounded text-analysis allowance only to its fixed route', () => {
    const options: ServerOptions = {
      port: 0,
      maxRequestBodySize: 12_100_000,
      maxRequestBodySizeForPath: path => path === '/api/v1/kingdom/actions/text-analysis'
        ? 12_100_000 : 1024 * 1024,
      fetch: async () => new Response(null),
    };
    expect(requestBodyLimitForPath(options, '/api/v1/kingdom/actions/text-analysis'))
      .toBe(12_100_000);
    expect(requestBodyLimitForPath(options, '/api/v1/kingdom/actions/tasks'))
      .toBe(1024 * 1024);
    expect(requestBodyLimitForPath(options, '/api/v1/host-files/create'))
      .toBe(1024 * 1024);
  });

  it('never permits a route override above the global transport ceiling', () => {
    const options: ServerOptions = {
      port: 0,
      maxRequestBodySize: 1024 * 1024,
      maxRequestBodySizeForPath: () => 20 * 1024 * 1024,
      fetch: async () => new Response(null),
    };
    expect(requestBodyLimitForPath(options, '/anything')).toBe(1024 * 1024);
  });
});
