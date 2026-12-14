/** Electron main process. NOT executed or tested in the authoring sandbox (Electron could not be installed there). */
import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHANNELS } from '../shared/api.ts';
import { createHandlers } from './ipc.ts';
import { analyzeInWorker } from './runAnalysis.ts';

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
let win: BrowserWindow | null = null;

// Give Windows a stable application identity so taskbar grouping and app identity use CodeScope.
app.setAppUserModelId('dev.codescope.app');
app.setName('CodeScope');

// Must run before the app is ready: every renderer process gets the Chromium sandbox.
app.enableSandbox();

const rendererDir = path.join(__dirname, '..', 'renderer');
const indexUrl = pathToFileURL(path.join(rendererDir, 'index.html')).toString();

function samplePath(): string {
  const base = app.isPackaged ? (process as NodeJS.Process & { resourcesPath: string }).resourcesPath : app.getAppPath();
  return path.join(base, 'samples', 'esm-app');
}

const handlers = createHandlers({
  pickFolder: async () => {
    const opts = { title: 'Select a project folder', properties: ['openDirectory' as const] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0];
  },
  samplePath,
  analyze: (root, onProgress) => analyzeInWorker(path.join(__dirname, 'analysisWorker.cjs'), root, onProgress),
  emitProgress: (p) => { win?.webContents.send(CHANNELS.progress, p); },
});

/** Only accept IPC from our own window loading our own index.html. */
function sameUrl(a: string | undefined, b: string): boolean {
  try { return !!a && new URL(a).href === new URL(b).href; } catch { return false; }
}
function trusted(e: IpcMainInvokeEvent): boolean {
  return !!win && e.sender === win.webContents && sameUrl(e.senderFrame?.url, indexUrl);
}
function register<A extends unknown[], R>(channel: string, fn: (...a: A) => Promise<R>) {
  ipcMain.handle(channel, (e, ...args) => {
    if (!trusted(e)) return { ok: false, error: 'Untrusted sender.' };
    return fn(...(args as A));
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1000, minHeight: 640,
    backgroundColor: '#050a18', title: 'CodeScope', icon: path.join(__dirname, '..', 'assets', 'codescope.ico'), autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false, devTools: !app.isPackaged,
      webviewTag: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false, navigateOnDragDrop: false, spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!sameUrl(url, indexUrl)) e.preventDefault(); });
  win.on('closed', () => { win = null; });
  void win.loadURL(indexUrl);
}

// Applies to every web contents ever created (DevTools excluded by Electron itself).
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e: { preventDefault(): void }) => e.preventDefault());
  contents.on('will-navigate', (e: { preventDefault(): void }, url: string) => { if (!sameUrl(url, indexUrl)) e.preventDefault(); });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.whenReady().then(() => {
  // CodeScope never talks to the network: refuse any request on a network scheme, whatever the renderer tries.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'ftp://*/*'] }, (_d, cb) => cb({ cancel: true }));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  register(CHANNELS.openFolder, () => handlers.openFolder());
  register(CHANNELS.openSample, () => handlers.openSample());
  register(CHANNELS.scan, () => handlers.scan());
  register(CHANNELS.readSource, (file: unknown, line: unknown) => handlers.readSource(file, line));
  register(CHANNELS.openExternal, async (value: unknown) => {
    if (typeof value !== 'string' || value.length > 2048) return { ok: false, error: 'Invalid external link.' };
    let url: URL;
    try { url = new URL(value); } catch { return { ok: false, error: 'Invalid external link.' }; }
    const githubPath = url.protocol === 'https:' && url.hostname === 'github.com' && !url.username && !url.password;
    const mailto = url.protocol === 'mailto:' && /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(decodeURIComponent(url.pathname));
    if (!githubPath && !mailto) return { ok: false, error: 'Only approved GitHub and contact links can be opened.' };
    await shell.openExternal(url.toString());
    return { ok: true, value: undefined };
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
