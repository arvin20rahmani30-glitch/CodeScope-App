/** Sandboxed preload: exposes a tiny, typed API. Never exposes ipcRenderer, fs, or arbitrary channels. */
import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS } from '../shared/api.ts';
import type { CodeScopeApi, Progress, Result } from '../shared/api.ts';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const r = (await ipcRenderer.invoke(channel, ...args)) as Result<T>;
  if (!r || typeof r !== 'object' || !('ok' in r)) throw new Error('Malformed response from main process.');
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const api: CodeScopeApi = {
  openFolder: () => call(CHANNELS.openFolder),
  openSample: () => call(CHANNELS.openSample),
  scan: () => call(CHANNELS.scan),
  readSource: (file, line) => call(CHANNELS.readSource, String(file), Number(line)),
  openExternal: (url) => call(CHANNELS.openExternal, String(url)),
  onProgress(cb) {
    const listener = (_e: unknown, p: Progress) => cb(p);
    ipcRenderer.on(CHANNELS.progress, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.progress, listener); };
  },
};

contextBridge.exposeInMainWorld('codescope', api);
