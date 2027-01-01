import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, relative, isAbsolute, sep } from 'node:path';

interface Peer { requestIP(request: Request): { address: string } | null }
export interface ServerOptions {
  port: number;
  maxRequestBodySize: number;
  /** Optional lower per-path limit; never exceeds the global server ceiling. */
  maxRequestBodySizeForPath?: (pathname: string) => number;
  fetch(request: Request, server: Peer): Promise<Response>;
}

/** Transport adapter only: the production router remains the single authority boundary. */
export function requestBodyLimitForPath(options: ServerOptions, pathname: string): number {
  const pathLimit = options.maxRequestBodySizeForPath?.(pathname);
  return Number.isSafeInteger(pathLimit) && pathLimit! > 0
    ? Math.min(pathLimit!, options.maxRequestBodySize) : options.maxRequestBodySize;
}

export function serve(options: ServerOptions, hostname: string) {
  if (typeof Bun !== 'undefined') {
    const { maxRequestBodySizeForPath: _pathLimits, ...bunOptions } = options;
    return Bun.serve({ ...bunOptions, hostname });
  }
  const server = createServer(async (incoming, outgoing) => {
    try {
      const chunks: Buffer[] = [];
      let bytes = 0;
      const pathname = incoming.url?.startsWith('/')
        ? new URL(incoming.url, 'http://localhost').pathname : '/';
      const bodyLimit = requestBodyLimitForPath(options, pathname);
      if (Number(incoming.headers['content-length']) > bodyLimit) {
        outgoing.writeHead(413).end(); incoming.resume(); return;
      }
      for await (const chunk of incoming) {
        bytes += chunk.length;
        if (bytes > bodyLimit) {
          outgoing.writeHead(413).end(); incoming.resume(); return;
        }
        chunks.push(chunk);
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      if (!incoming.url?.startsWith('/')) { outgoing.writeHead(400).end(); return; }
      const method = incoming.method || 'GET';
      const request = new Request(`http://${incoming.headers.host || 'localhost'}${incoming.url}`, {
        method, headers, ...(bytes ? { body: Buffer.concat(chunks) } : {}),
      });
      const response = await options.fetch(request, {
        requestIP: () => incoming.socket.remoteAddress ? { address: incoming.socket.remoteAddress } : null,
      });
      outgoing.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      outgoing.end(method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch {
      if (!outgoing.headersSent) outgoing.writeHead(400);
      outgoing.end();
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.listen(options.port, hostname);
  return { stop(force: boolean) { if (force) server.closeAllConnections(); server.close(); } };
}

const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

export async function staticFile(path: string, head: boolean, webRoot?: string): Promise<Response | null> {
  try {
    if (webRoot) {
      // Lexical normalization is insufficient: a symlink under the compiled
      // web bundle could otherwise expose files outside the intended root.
      // In the live image the web bundle is root-owned and immutable to the
      // unprivileged service, preventing local swaps between this check/read.
      const [canonicalRoot, canonicalPath] = await Promise.all([realpath(webRoot), realpath(path)]);
      const inside = relative(canonicalRoot, canonicalPath);
      if (inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside)) return null;
    }
    if (!(await stat(path)).isFile()) return null;
    const content = head ? null : typeof Bun !== 'undefined' ? Bun.file(path) : await readFile(path);
    return new Response(content, {
      headers: { 'Content-Type': mime[extname(path)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code || '')) return null;
    throw error;
  }
}
