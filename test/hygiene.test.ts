/**
 * Release-hygiene guard. Runs in CI on every change so that private data, secrets, network code or an insecure
 * Electron setting cannot slip into a public release unnoticed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'release', '.git', '.tmp']);
const BINARY = /\.(png|ico|zip|tgz|gz|woff2?)$/i;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith('.tmp-')) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out); else out.push(full);
  }
  return out;
}
const files = walk(root);
const rel = (f: string) => path.relative(root, f).split(path.sep).join('/');
const textFiles = files.filter((f) => !BINARY.test(f) && rel(f) !== 'test/hygiene.test.ts');
const read = (f: string) => readFileSync(f, 'utf8');
const offenders = (re: RegExp, only: (f: string) => boolean = () => true) =>
  textFiles.filter(only).flatMap((f) => (read(f).split(/\r?\n/).map((line, i) => (re.test(line) ? `${rel(f)}:${i + 1}: ${line.trim().slice(0, 100)}` : '')).filter(Boolean)));

test('no personal absolute paths, usernames or machine-specific locations', () => {
  assert.deepEqual(offenders(/(\/home\/[a-z0-9_.-]+\/|\/Users\/[A-Za-z0-9_.-]+\/|[A-Za-z]:\\Users\\|\/root\/|\/mnt\/user-data)/), []);
});

test('no personal e-mail addresses are embedded in the public source', () => {
  const mails = textFiles.filter((f) => rel(f) !== 'package-lock.json').flatMap((f) => [...read(f).matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)].map((m) => `${rel(f)}: ${m[0]}`));

  assert.deepEqual(mails.filter((m) => !/@example\.(com|org|net)$/.test(m)), [], 'use a dedicated project contact address only after explicit approval');
});

test('no secrets, tokens or private keys', () => {
  const re = /(AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|\bsk-[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY|npm_[A-Za-z0-9]{30,})/;
  assert.deepEqual(offenders(re), []);
  assert.deepEqual(files.map(rel).filter((f) => /(^|\/)(\.env(\..*)?|id_rsa|.*\.(pem|key|p12|pfx))$/.test(f)), [], 'no credential-like files');
});

test('source code contains no network-capable calls (CodeScope is offline by design)', () => {
  const re = /(\bfetch\s*\(|XMLHttpRequest|new WebSocket|\bsendBeacon\b|from ['"](node:)?(http|https|http2|net|tls|dgram|dns)['"]|require\(['"](node:)?(http|https|http2|net|tls|dgram|dns)['"]\)|\bnet\.request\b|\bautoUpdater\b)/;
  assert.deepEqual(offenders(re, (f) => rel(f).startsWith('src/')), []);
});

test('CSP forbids all connections and eval; scripts only from the app itself', () => {
  const html = read(path.join(root, 'src/renderer/index.html'));
  const csp = /Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? '';
  assert.match(csp, /default-src 'self'/); assert.match(csp, /connect-src 'none'/); assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /object-src 'none'/); assert.match(csp, /frame-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval/); assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
  assert.doesNotMatch(html, /https?:\/\//, 'the page loads nothing from the internet');
  const main = read(path.join(root, 'src/main/main.ts'));
  assert.match(main, /connect-src 'none'/, 'Electron response-header CSP also forbids all connections');
  assert.match(main, /frame-src 'none'/, 'Electron response-header CSP also forbids frames');
});

test('Electron security settings are present and not weakened', () => {
  const main = read(path.join(root, 'src/main/main.ts'));
  for (const must of ['contextIsolation: true', 'nodeIntegration: false', 'sandbox: true', 'webSecurity: true', 'webviewTag: false', 'nodeIntegrationInWorker: false', 'allowRunningInsecureContent: false', 'app.enableSandbox()', "action: 'deny'", 'will-attach-webview'])
    assert.ok(main.includes(must), `main.ts must contain: ${must}`);
  for (const mustNot of ['contextIsolation: false', 'nodeIntegration: true', 'sandbox: false', 'webSecurity: false', 'allowRunningInsecureContent: true', 'enableRemoteModule'])
    assert.ok(!main.includes(mustNot), `main.ts must not contain: ${mustNot}`);
  assert.match(main, /url\.hostname === 'github\.com'/, 'external web links are restricted to GitHub');
  assert.match(main, /url\.protocol === 'mailto:'/ , 'email links require an explicit mailto scheme');
  assert.match(main, /onBeforeRequest\(\{ urls: \[[^\]]*http:\/\/\*\/\*[^\]]*\]/, 'network schemes are blocked');
  assert.match(main, /setPermissionRequestHandler\(\(_wc, _perm, cb\) => cb\(false\)\)/);
});

test('preload exposes exactly one object and never ipcRenderer, fs or process', () => {
  const pre = read(path.join(root, 'src/main/preload.ts'));
  assert.equal((pre.match(/exposeInMainWorld\(/g) ?? []).length, 1);
  assert.match(pre, /exposeInMainWorld\('codescope', api\)/);
  assert.doesNotMatch(pre, /exposeInMainWorld\([^)]*ipcRenderer/);
  assert.doesNotMatch(pre, /from 'node:(fs|child_process|path|os)'|require\(['"](fs|child_process)['"]\)/);
  const api = read(path.join(root, 'src/shared/api.ts'));
  const members = [...(/export interface CodeScopeApi \{([\s\S]*?)\n\}/.exec(api)?.[1] ?? '').matchAll(/^\s{2}(\w+)\(/gm)].map((m) => m[1]).sort();
  assert.deepEqual(members, ['onProgress', 'openExternal', 'openFolder', 'openSample', 'readSource', 'scan']);
});

test('package.json has no install-time scripts and no unexpected runtime dependencies', () => {
  const pkg = JSON.parse(read(path.join(root, 'package.json'))) as { scripts: Record<string, string>; dependencies: Record<string, string>; license?: string };
  for (const hook of ['preinstall', 'install', 'postinstall', 'prepublish', 'prepare']) assert.equal(pkg.scripts[hook], undefined, `no ${hook} script`);
  assert.deepEqual(Object.keys(pkg.dependencies), ['typescript'], 'only the parser ships as a runtime dependency');
  assert.ok(pkg.license, 'package.json declares a license');
});

test('required public-repository files exist', () => {
  for (const f of ['README.md', 'LICENSE', 'SECURITY.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'CODE_OF_CONDUCT.md', '.gitignore', 'THIRD_PARTY_NOTICES.md', 'docs/LICENSE-RECOMMENDATION.md', 'docs/RELEASE-CHECKLIST.md'])
    assert.ok(existsSync(path.join(root, f)), `${f} is missing`);
});

test('.gitignore keeps build output, dependencies, logs and secrets out of the repository', () => {
  const gi = read(path.join(root, '.gitignore'));
  for (const p of ['node_modules/', 'dist/', 'release/', '.env']) assert.ok(gi.includes(p), `.gitignore should list ${p}`);
});

test('documentation does not claim runtime tracing exists', () => {
  const readme = read(path.join(root, 'README.md'));
  assert.doesNotMatch(readme, /runtime tracing is (available|supported|implemented)/i);
  assert.match(readme, /RUNTIME[^\n]*(not implemented|never|not available)/i, 'README states that RUNTIME is not produced');
});
