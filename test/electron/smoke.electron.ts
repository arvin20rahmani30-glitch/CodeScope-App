/**
 * Real Electron smoke test (Playwright _electron). Verifies what the browser tests cannot:
 * the actual main process, preload bridge, sandbox/isolation settings and the native-IPC scan.
 * NOT yet run by its author (no Electron in the authoring sandbox): first proven by CI. See ci.yml.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('Electron app boots, is isolated, and analyses the bundled sample through real IPC', async () => {
  const args = ['.'];
  if (process.platform === 'linux') args.push('--no-sandbox'); // CI containers lack the setuid sandbox helper
  const app = await electron.launch({ args, cwd: root });
  try {
    const win = await app.firstWindow();
    await win.waitForSelector('[data-testid="btn-open-sample"]', { timeout: 30000 });

    const iso = await win.evaluate(() => ({
      bridge: Object.keys((window as unknown as { codescope: object }).codescope).sort(),
      hasRequire: typeof (window as unknown as { require?: unknown }).require,
      hasProcess: typeof (window as unknown as { process?: unknown }).process,
    }));
    assert.deepEqual(iso.bridge, ['onProgress', 'openExternal', 'openFolder', 'openSample', 'readSource', 'scan']);
    assert.equal(iso.hasRequire, 'undefined'); assert.equal(iso.hasProcess, 'undefined');

    await win.click('[data-testid="btn-open-sample"]');
    await win.waitForFunction(() => /^Done/.test(document.querySelector('[data-testid="status"]')?.textContent ?? ''), null, { timeout: 60000 });
    assert.match(await win.locator('[data-testid="status"]').innerText(), /Done · 7 files · \d+ nodes · \d+ edges/);

    const mode = await win.locator('[data-testid="graph-host"]').getAttribute('data-render-mode');
    assert.ok(mode === 'webgl' || mode === 'canvas2d', `render mode: ${mode}`);

    // The renderer must not be able to read outside the project through the bridge.
    const escaped = await win.evaluate(async () => {
      try { await (window as unknown as { codescope: { readSource(f: string, l: number): Promise<unknown> } }).codescope.readSource('../../package.json', 1); return 'LEAK'; }
      catch (e) { return (e as Error).message; }
    });
    assert.match(escaped, /Only source files found by the scan can be previewed/);

    await win.waitForTimeout(800);
    await win.screenshot({ path: path.join(root, 'test', 'electron', `smoke-${mode}.png`) });
  } finally { await app.close(); }
});
