import { afterEach, describe, expect, it } from 'vitest';
import { apiRouter } from '../../src/server/routes';

const originalApiUrl = process.env.KINGDOM_API_URL;
const originalApiToken = process.env.KINGDOM_API_TOKEN;
const originalFetch = globalThis.fetch;

describe('Centipede read-only Kingdom proxy', () => {
  afterEach(() => {
    if (originalApiUrl === undefined) delete process.env.KINGDOM_API_URL;
    else process.env.KINGDOM_API_URL = originalApiUrl;
    if (originalApiToken === undefined) delete process.env.KINGDOM_API_TOKEN;
    else process.env.KINGDOM_API_TOKEN = originalApiToken;
    globalThis.fetch = originalFetch;
  });

  it('keeps upstream credentials server-side and proxies only an allowlisted local read', async () => {
    process.env.KINGDOM_API_URL = 'https://kingdom.internal:8000';
    process.env.KINGDOM_API_TOKEN = 'test-owner-token';
    const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
    globalThis.fetch = (async (input, init) => {
      calls.push([input, init]);
      return new Response(JSON.stringify({ version: 'v1TAS', running: false }), { status: 200 });
    }) as typeof fetch;

    const response = await apiRouter.handleRequest({
      path: '/api/v1/kingdom/status', method: 'GET', query: '?details=1', isLocalAdmin: true,
    });

    expect(response).toEqual({ status: 200, data: { version: 'v1TAS', running: false } });
    expect(calls.length).toBe(1);
    const [url, options] = calls[0];
    expect(String(url)).toBe('https://kingdom.internal:8000/status?details=1');
    expect((options?.headers as Record<string, string>).Authorization).toBe('Bearer test-owner-token');
    expect(options?.redirect).toBe('error');
  });

  it('never sends the read bearer over remote plaintext, even on Docker or private LAN', async () => {
    process.env.KINGDOM_API_TOKEN = 'test-owner-token';
    let calls = 0;
    globalThis.fetch = (async () => { calls++; return Response.json({running:false}); }) as typeof fetch;
    for (const url of ['http://kingdom.internal:8000', 'http://192.168.1.5:8000', 'http://host.docker.internal:8000', 'https://user:password@kingdom.internal:8000']) {
      process.env.KINGDOM_API_URL = url;
      expect((await apiRouter.handleRequest({path:'/api/v1/kingdom/status',method:'GET',isLocalAdmin:true})).status).toBe(503);
    }
    expect(calls).toBe(0);
    process.env.KINGDOM_API_URL = 'http://127.0.0.1:8000';
    expect((await apiRouter.handleRequest({path:'/api/v1/kingdom/status',method:'GET',isLocalAdmin:true})).status).toBe(200);
    expect(calls).toBe(1);
  });
  it('exposes only authorized local reads of real Kingdom skills', async () => {
    process.env.KINGDOM_API_URL = 'https://kingdom.internal:8000';
    process.env.KINGDOM_API_TOKEN = 'test-owner-token';
    const calls: string[] = [];
    globalThis.fetch = (async input => {
      calls.push(String(input));
      return new Response(JSON.stringify([{id: 's1', name: 'Example', version: '1.0.0', state: 'INSTALLED', trust_level: 'VERIFIED'}]));
    }) as typeof fetch;
    const result = await apiRouter.handleRequest({path: '/api/v1/kingdom/skills', method: 'GET', isLocalAdmin: true});
    expect(result.status).toBe(200);
    expect(result.data?.[0].state).toBe('INSTALLED');
    expect(calls).toEqual(['https://kingdom.internal:8000/skills']);
    expect((await apiRouter.handleRequest({path: '/api/v1/kingdom/skills', method: 'POST', isLocalAdmin: true})).status).toBe(405);
    expect((await apiRouter.handleRequest({path: '/api/v1/kingdom/skills', method: 'GET', isLocalAdmin: false})).status).toBe(403);
    expect(calls).toHaveLength(1);
  });

  it('denies remote requests, write methods, and paths outside the read-only contract', async () => {
    process.env.KINGDOM_API_URL = 'https://kingdom.internal:8000';
    process.env.KINGDOM_API_TOKEN = 'test-owner-token';
    let called = false;
    globalThis.fetch = (async () => { called = true; throw new Error('must not be called'); }) as typeof fetch;

    const remote = await apiRouter.handleRequest({ path: '/api/v1/kingdom/status', method: 'GET', isLocalAdmin: false });
    const write = await apiRouter.handleRequest({ path: '/api/v1/kingdom/start', method: 'POST', isLocalAdmin: true });
    const unknown = await apiRouter.handleRequest({ path: '/api/v1/kingdom/admin/secrets', method: 'GET', isLocalAdmin: true });

    expect(remote.status).toBe(403);
    expect(write.status).toBe(405);
    expect(unknown.status).toBe(404);
    expect(called).toBe(false);
  });

  it('fails truthfully when credentials are absent and sanitizes upstream authentication errors', async () => {
    process.env.KINGDOM_API_URL = 'https://kingdom.internal:8000';
    process.env.KINGDOM_API_TOKEN = '';
    const unconfigured = await apiRouter.handleRequest({ path: '/api/v1/kingdom/status', method: 'GET', isLocalAdmin: true });
    expect(unconfigured.status).toBe(503);

    process.env.KINGDOM_API_TOKEN = 'test-owner-token';
    globalThis.fetch = (async () => new Response('secret=must-not-leak', { status: 401 })) as typeof fetch;
    const rejected = await apiRouter.handleRequest({ path: '/api/v1/kingdom/status', method: 'GET', isLocalAdmin: true });
    expect(rejected).toEqual({ status: 502, error: 'Kingdom authentication failed. Check server-side credentials.' });
  });

  it('rejects oversized streamed responses without buffering them whole', async () => {
    process.env.KINGDOM_API_URL = 'https://kingdom.internal:8000';
    process.env.KINGDOM_API_TOKEN = 'test-owner-token';
    globalThis.fetch = (async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(5 * 1024 * 1024 + 1));
      },
    }), { status: 200 })) as typeof fetch;

    const response = await apiRouter.handleRequest({
      path: '/api/v1/kingdom/status', method: 'GET', isLocalAdmin: true,
    });

    expect(response).toEqual({ status: 502, error: 'Kingdom response exceeded the allowed size.' });
  });

  it('projects optional observations without forwarding prompts, names or node configuration', async () => {
    process.env.KINGDOM_API_URL = 'https://kingdom.internal:8000';
    process.env.KINGDOM_API_TOKEN = 'test-owner-token';
    const now = Date.now() / 1000;
    globalThis.fetch = (async () => new Response(JSON.stringify({ state: 'observed', observed_at: now,
      jobs: [{ id: 'job', prompt: 'private prompt', secret: 'private key' }], configuration: 'private config', truncated: false,
    }), { headers: { Date: new Date(now * 1000).toUTCString() } })) as typeof fetch;
    const response = await apiRouter.handleRequest({ path: '/api/v1/kingdom/orchestration/activity', method: 'GET', isLocalAdmin: true });
    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({ state: 'observed', count: 1, observedAt: now, scope: 'local_recent_job_records', truncated: false });
    expect(response.data.receivedAt).toEqual(expect.any(Number));
    expect(JSON.stringify(response)).not.toContain('private');
  });

  it('denies every new observation to remote clients and denies write/action/programme routes', async () => {
    let calls = 0;
    globalThis.fetch = (async () => { calls++; throw new Error('must not fetch'); }) as typeof fetch;
    for (const path of ['/hierarchy', '/orchestration/activity', '/service-nodes/discovery']) {
      expect((await apiRouter.handleRequest({ path: '/api/v1/kingdom' + path, method: 'GET', isLocalAdmin: false })).status).toBe(403);
      for (const method of ['POST', 'PUT', 'DELETE'] as const) {
        expect((await apiRouter.handleRequest({ path: '/api/v1/kingdom' + path, method, isLocalAdmin: true })).status).toBe(405);
      }
    }
    for (const path of ['/orchestration', '/work-programmes', '/service-nodes/node/actions']) {
      expect((await apiRouter.handleRequest({ path: '/api/v1/kingdom' + path, method: 'GET', isLocalAdmin: true })).status).toBe(404);
    }
    expect(calls).toBe(0);
  });

  it('allows only projected fleet/service reads and preserves old-backend 404', async () => {
    process.env.KINGDOM_API_URL = 'https://kingdom.internal:8000';
    process.env.KINGDOM_API_TOKEN = 'test-owner-token';
    const now = Date.now() / 1000;
    const fixtures = [
      ['/hierarchy', { inventory: { reports: [] }, knights: [{ configuration: 'private' }] }],
      ['/service-nodes/discovery', { state: 'observed', observed_at: now, scope: 'user_services', services: [{ name: 'private' }] }],
    ] as const;
    for (const [path, fixture] of fixtures) {
      globalThis.fetch = (async (input, init) => {
        expect(String(input)).toBe('https://kingdom.internal:8000' + path);
        expect(init?.method).toBe('GET');
        return new Response(JSON.stringify(fixture), { headers: { Date: new Date(now * 1000).toUTCString() } });
      }) as typeof fetch;
      const response = await apiRouter.handleRequest({ path: '/api/v1/kingdom' + path, method: 'GET', isLocalAdmin: true });
      expect(response.status).toBe(200);
      expect(response.data.state).toBe('observed');
      expect(JSON.stringify(response)).not.toContain('private');
      globalThis.fetch = (async () => new Response('private upstream error', { status: 404 })) as typeof fetch;
      expect(await apiRouter.handleRequest({ path: '/api/v1/kingdom' + path, method: 'GET', isLocalAdmin: true }))
        .toEqual({ status: 404, error: 'Kingdom does not provide this endpoint.' });
    }
  });

  it('uses the upstream HTTP clock for local reads and reports missing clock evidence as unavailable', async () => {
    process.env.KINGDOM_API_URL = 'https://kingdom.internal:8000';
    process.env.KINGDOM_API_TOKEN = 'test-owner-token';
    const upstreamNow = Date.now() / 1000 + 128;
    const body = JSON.stringify({ state: 'observed', observed_at: upstreamNow, jobs: [] });
    globalThis.fetch = (async () => new Response(body,
      { headers: { Date: new Date(upstreamNow * 1000).toUTCString() } })) as typeof fetch;
    const req = { path: '/api/v1/kingdom/orchestration/activity', method: 'GET' as const, isLocalAdmin: true };
    expect((await apiRouter.handleRequest(req)).data).toMatchObject({ state: 'observed', count: 0 });
    globalThis.fetch = (async () => new Response(body)) as typeof fetch;
    expect((await apiRouter.handleRequest(req)).data).toMatchObject({ state: 'unavailable', count: null });
  });
});


describe('Kingdom runtime identity projection', () => {
  afterEach(() => {
    if (originalApiUrl === undefined) delete process.env.KINGDOM_API_URL;
    else process.env.KINGDOM_API_URL = originalApiUrl;
    if (originalApiToken === undefined) delete process.env.KINGDOM_API_TOKEN;
    else process.env.KINGDOM_API_TOKEN = originalApiToken;
    globalThis.fetch = originalFetch;
  });
  it('projects exact fixed metadata endpoints without exposing secrets or inventing a build', async () => {
    process.env.KINGDOM_API_URL='http://127.0.0.1:8000';
    process.env.KINGDOM_API_TOKEN='fixture-only';
    let calls=0;
    globalThis.fetch=(async (url,options)=>{
      calls++;
      expect(String(url)).toBe('http://127.0.0.1:8000/api/system/compatibility');
      expect(options?.method).toBe('GET');
      return Response.json({kingdom_version:'v1TAS',version:'1.2.7',contract_version:'1.4.0',token:'private',build_revision:'99233cf'});
    }) as typeof fetch;
    const req={path:'/api/v1/kingdom/api/system/compatibility',method:'GET' as const,isLocalAdmin:true,query:'?secret=discard'};
    const response=await apiRouter.handleRequest(req);
    expect(response.data).toMatchObject({source:'/api/system/compatibility',targetOrigin:'http://127.0.0.1:8000',runtimeVersion:'v1TAS',productVersion:'1.2.7',contractVersion:'1.4.0',reportedRevision:null});
    expect(JSON.stringify(response)).not.toContain('private');
    expect((await apiRouter.handleRequest({...req,isLocalAdmin:false})).status).toBe(403);
    expect((await apiRouter.handleRequest({...req,method:'POST'})).status).toBe(405);
    expect(calls).toBe(1);
  });
});


describe('Kingdom upstream loopback normalization', () => {
  it('pins plaintext localhost to numeric loopback and preserves HTTPS hostname identity', async () => {
    process.env.KINGDOM_API_URL = 'http://localhost:8000';
    process.env.KINGDOM_API_TOKEN = 'fixture-only';
    const calls: string[] = [];
    globalThis.fetch = (async input => {
      calls.push(String(input));
      return Response.json({running: false});
    }) as typeof fetch;
    const result = await apiRouter.handleRequest({
      path: '/api/v1/kingdom/status', method: 'GET', isLocalAdmin: true,
    });
    expect(result.status).toBe(200);
    expect(calls).toEqual(['http://127.0.0.1:8000/status']);
    process.env.KINGDOM_API_URL = 'https://localhost:8000';
    const tlsCalls: string[] = [];
    globalThis.fetch = (async input => {
      tlsCalls.push(String(input));
      return Response.json({running: false});
    }) as typeof fetch;
    expect((await apiRouter.handleRequest({
      path: '/api/v1/kingdom/status', method: 'GET', isLocalAdmin: true,
    })).status).toBe(200);
    expect(tlsCalls).toEqual(['https://localhost:8000/status']);
    process.env.KINGDOM_API_URL = 'http://localhost.evil:8000';
    expect((await apiRouter.handleRequest({
      path: '/api/v1/kingdom/status', method: 'GET', isLocalAdmin: true,
    })).status).toBe(503);
  });
});

describe('MCP connector contract proxy',()=>{
  afterEach(()=>{
    if(originalApiUrl===undefined)delete process.env.KINGDOM_API_URL;else process.env.KINGDOM_API_URL=originalApiUrl;
    if(originalApiToken===undefined)delete process.env.KINGDOM_API_TOKEN;else process.env.KINGDOM_API_TOKEN=originalApiToken;
    globalThis.fetch=originalFetch;
  });
  it('projects only fixed capabilities and refuses remote requests and unsupported writes',async()=>{
    process.env.KINGDOM_API_URL='http://127.0.0.1:8000';process.env.KINGDOM_API_TOKEN='fixture-only';
    const req={path:'/api/v1/kingdom/integrations/mcp/contract',method:'GET' as const,isLocalAdmin:true,query:'?token=discard'};
    let calls=0;
    const fixture={contract:'kingdom-mcp-local-v1',transport:'stdio',protocol:'2025-11-25',read_tools:['kingdom_status','kingdom_task_status','unknown'],optional_task_tools:[],client_connection:'unknown',remote_http:false,browser_control:false,desktop_control:false,secret:'private'};
    globalThis.fetch=(async input=>{calls++;expect(String(input)).toBe('http://127.0.0.1:8000/integrations/mcp/contract');return Response.json(fixture);}) as typeof fetch;
    const response=await apiRouter.handleRequest(req);
    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({readTools:['kingdom_status','kingdom_task_status'],clientConnection:'unknown',browserControl:false});
    expect(JSON.stringify(response)).not.toContain('private');
    expect((await apiRouter.handleRequest({...req,isLocalAdmin:false})).status).toBe(403);
    expect((await apiRouter.handleRequest({...req,method:'POST'})).status).toBe(405);
    expect(calls).toBe(1);
    globalThis.fetch=(async()=>Response.json({...fixture,optional_task_tools:['kingdom_request_workspace_list']})) as typeof fetch;
    expect((await apiRouter.handleRequest(req)).status).toBe(502);
    globalThis.fetch=(async()=>Response.json({...fixture,browser_control:true})) as typeof fetch;
    expect((await apiRouter.handleRequest(req)).status).toBe(502);
    globalThis.fetch=(async()=>new Response('',{status:404})) as typeof fetch;
    expect((await apiRouter.handleRequest(req)).status).toBe(404);
  });
});
