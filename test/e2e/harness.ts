/**
 * E2E harness. Serves the REAL built renderer and exposes the REAL handlers (real scanner + analyzer + source reader)
 * over HTTP. The only simulated piece is the native "Open folder" dialog (the test chooses the folder).
 * The Electron window/preload/IPC themselves are NOT exercised here.
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandlers } from '../../src/main/ipc.ts';
import { analyzeInProcess } from '../../src/main/runAnalysis.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const dist = path.join(here, '..', '..', 'dist', 'renderer');
export const samples = path.join(here, '..', '..', 'samples');
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };

export const SHIM = `(() => {
  const call = async (m, args = []) => { const r = await (await fetch('/api/' + m, { method: 'POST', body: JSON.stringify(args) })).json(); if (!r.ok) throw new Error(r.error); return r.value; };
  window.codescope = { openFolder: () => call('openFolder'), openSample: () => call('openSample'), scan: () => call('scan'), readSource: (f, l) => call('readSource', [f, l]), onProgress: () => () => {} };
})();`;

export async function startHarness(initialFolder: string) {
  let nextFolder: string | null = initialFolder;
  const handlers = createHandlers({
    pickFolder: async () => nextFolder, samplePath: () => path.join(samples, 'esm-app'), analyze: analyzeInProcess, emitProgress: () => {},
  });
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
        let body = ''; for await (const c of req) body += c;
        const args = body ? JSON.parse(body) : [];
        const name = url.pathname.slice(5);
        let result: unknown;
        if (name === '__setFolder') { nextFolder = args[0]; result = { ok: true, value: null }; }
        else if (name === 'openFolder') result = await handlers.openFolder();
        else if (name === 'openSample') result = await handlers.openSample();
        else if (name === 'scan') result = await handlers.scan();
        else if (name === 'readSource') result = await handlers.readSource(args[0], args[1]);
        else { res.writeHead(404).end(); return; }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
        return;
      }
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.join(dist, rel);
      if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
      const data = await readFile(file);
      // TEST ONLY: the real app forbids all connections (connect-src 'none'); the browser harness needs fetch() to its own fake bridge.
      const body = file.endsWith('index.html') ? data.toString().replace("connect-src 'none'", "connect-src 'self'") : data;
      res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}
