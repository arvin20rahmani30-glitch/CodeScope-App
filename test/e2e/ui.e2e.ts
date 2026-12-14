import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { analyzeProject, scanProject } from '../../src/core/index.ts';
import { SHIM, samples, startHarness } from './harness.ts';

let browser: Browser, srv: Awaited<ReturnType<typeof startHarness>>;
const errors: string[] = [];

before(async () => {
  browser = await chromium.launch({ args: ['--no-sandbox'] });
  srv = await startHarness(path.join(samples, 'cjs-app'));
});
after(async () => { await browser?.close(); await srv?.close(); });

async function openApp(query = '?renderer=2d'): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1480, height: 900 } });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.addInitScript(SHIM);
  await page.goto(srv.url + '/' + query);
  await page.waitForSelector('[data-testid="graph-host"][data-render-mode]:not([data-render-mode="starting"])');
  return page;
}
const status = (p: Page) => p.locator('[data-testid="status"]').innerText();
const shown = async (p: Page) => {
  const m = /(\d+)\/(\d+) nodes · (\d+)\/(\d+) edges/.exec(await p.locator('[data-testid="shown-count"]').innerText())!;
  return { nodes: +m[1], totalNodes: +m[2], edges: +m[3], totalEdges: +m[4] };
};
async function openSample(p: Page) {
  await p.click('[data-testid="btn-open-sample"]');
  await p.waitForFunction(() => /^Done/.test(document.querySelector('[data-testid="status"]')?.textContent ?? ''), null, { timeout: 20000 });
}
const clickNode = async (p: Page, id: string) => {
  const pos = await p.evaluate((nid) => (window as unknown as { __codescopeView: { screenPositionOf(i: string): { x: number; y: number } | null } }).__codescopeView.screenPositionOf(nid), id);
  assert.ok(pos, `node ${id} is on screen`);
  const box = (await p.locator('[data-testid="graph-host"]').boundingBox())!;
  const covered = await p.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return !el || !el.closest('[data-testid="graph-host"]'); }, [box.x + pos.x, box.y + pos.y]);
  assert.equal(covered, false, `node ${id} must not be hidden behind a floating panel`);
  await p.mouse.click(box.x + pos.x, box.y + pos.y);
};
const tab = async (p: Page, name: 'files' | 'filters' | 'legend') => { await p.click(`[data-testid="tab-${name}"]`); await p.waitForSelector(`#tabpanel-${name}`); };
const nodeId = (file: string, name: string) => `sym:${file}#${name}`;

test('boots into an empty state with Scan disabled and no errors', async () => {
  const p = await openApp();
  assert.ok(await p.locator('[data-testid="empty-state"]').isVisible());
  assert.ok(await p.locator('[data-testid="btn-scan"]').isDisabled());
  assert.match(await status(p), /Idle/);
  assert.equal(await p.locator('[data-testid="graph-host"]').getAttribute('data-render-mode'), 'canvas2d');
  await p.close();
});

test('Open sample → REAL analysis numbers appear in status, summary and graph, and the canvas is drawn', async () => {
  const expected = await analyzeProject(await scanProject(path.join(samples, 'esm-app')));
  const p = await openApp();
  await openSample(p);
  const st = await status(p);
  assert.match(st, new RegExp(`${expected.nodes.length} nodes · ${expected.edges.length} edges \\(${expected.stats.uncertainEdges} uncertain\\)`));
  const s = await shown(p);
  assert.deepEqual([s.totalNodes, s.totalEdges], [expected.nodes.length, expected.edges.length]);
  assert.match(await p.locator('[data-testid="project-name"]').innerText(), /esm-app\s*sample project/);
  assert.ok(await p.locator('[data-testid="tree-file"]').count() >= 7);
  await p.waitForTimeout(600);
  const painted = await p.evaluate(() => {
    const c = document.querySelector('canvas[data-layer="scene-2d"]') as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });
  assert.ok(painted > 500, `graph pixels painted: ${painted}`);
  await p.screenshot({ path: path.join(samples, '..', 'test', 'e2e', 'screenshot-overview.png') });
  await p.close();
});

test('selecting a node by clicking the graph shows details: location, description, evidence, relationships', async () => {
  const p = await openApp();
  await openSample(p);
  await p.waitForTimeout(500);
  await clickNode(p, nodeId('src/users/userService.ts', 'createUser'));
  await p.waitForSelector('[data-testid="detail-name"]');
  assert.equal(await p.locator('[data-testid="detail-name"]').innerText(), 'createUser');
  assert.match(await p.locator('[data-testid="detail-loc"]').innerText(), /^src\/users\/userService\.ts:8/);
  assert.equal(await p.locator('[data-testid="detail-desc"]').innerText(), 'Creates a user after validating the email address.');
  const details = await p.locator('[data-testid="details"]').innerText();
  assert.match(details, /validateEmail/); assert.match(details, /formatName/); assert.match(details, /incoming/i); assert.match(details, /\bmain\b/);
  assert.ok(await p.locator('[data-testid="details"] .badge.static').count() >= 3, 'STATIC evidence badges');
  await p.close();
});

test('uncertain (INFERRED) relationships are clearly labelled in the details panel', async () => {
  const p = await openApp();
  await openSample(p);
  await p.fill('[data-testid="search"]', 'notify'); await p.keyboard.press('Enter');
  await p.waitForSelector('[data-testid="detail-name"]');
  const unc = p.locator('[data-testid="details"] .badge.inferred.uncertain');
  assert.ok(await unc.count() >= 1, 'uncertain INFERRED relationship is labelled');
  assert.match(await unc.first().innerText(), /INFERRED · uncertain/);
  assert.match(await p.locator('[data-testid="details"]').innerText(), /receiver type is unknown/);
  await p.close();
});

test('clicking a reference opens the real source lines with the right line highlighted', async () => {
  const p = await openApp();
  await openSample(p);
  await p.click('[data-testid="search"]'); await p.fill('[data-testid="search"]', 'createUser'); await p.keyboard.press('Enter');
  await p.waitForSelector('[data-testid="detail-name"]');
  await p.click('[data-testid="detail-loc"]');
  await p.waitForSelector('[data-testid="snippet"] .hl');
  assert.match(await p.locator('[data-testid="snippet"] .hl').innerText(), /export function createUser/);
  await p.locator('[data-testid="ref"]').first().click();
  await p.waitForFunction(() => /\.ts:\d+/.test(document.querySelector('.snippet-head')?.textContent ?? ''));
  await p.close();
});

test('search finds files, functions, classes; Enter selects; clearing restores the tree', async () => {
  const p = await openApp();
  await openSample(p);
  await p.fill('[data-testid="search"]', 'logger');
  const results = await p.locator('[data-testid="search-result"]').allInnerTexts();
  assert.ok(results.some((r) => /logger\.ts/.test(r)) && results.some((r) => /Logger\.info/.test(r)) && results.some((r) => /LoudLogger/.test(r)), results.join('|'));
  await p.fill('[data-testid="search"]', 'factorial'); await p.keyboard.press('Enter');
  await p.waitForSelector('[data-testid="detail-name"]');
  assert.equal(await p.locator('[data-testid="detail-name"]').innerText(), 'factorial');
  await p.fill('[data-testid="search"]', '');
  assert.ok(await p.locator('[data-testid="tree"]').isVisible());
  await p.close();
});

test('filters: node kinds, relationship kinds, certain-only, folder, focus all change the visible graph', async () => {
  const p = await openApp();
  await openSample(p);
  const all = await shown(p);
  assert.equal(all.nodes, all.totalNodes);
  await tab(p, 'filters');
  await p.uncheck('[data-testid="ek-calls"]');
  const noCalls = await shown(p); assert.ok(noCalls.edges < all.edges && noCalls.nodes === all.nodes);
  await p.check('[data-testid="ek-calls"]');
  await p.check('[data-testid="certain-only"]');
  const certain = await shown(p); assert.ok(certain.edges < all.edges);
  await p.uncheck('[data-testid="certain-only"]');
  await p.uncheck('[data-testid="ev-INFERRED"]');
  assert.equal((await shown(p)).edges, certain.edges, 'evidence filter == certain-only here');
  await p.check('[data-testid="ev-INFERRED"]');
  await p.uncheck('[data-testid="nk-function"]'); await p.uncheck('[data-testid="nk-method"]');
  const noFn = await shown(p); assert.ok(noFn.nodes < all.nodes);
  await p.check('[data-testid="nk-function"]'); await p.check('[data-testid="nk-method"]');
  // folder filter from the tree
  await tab(p, 'files');
  await p.locator('[data-testid="tree-dir"]', { hasText: 'math' }).hover();
  await p.locator('[data-testid="tree-dir"]', { hasText: 'math' }).locator('button.mini').click();
  const folder = await shown(p); assert.ok(folder.nodes > 0 && folder.nodes < all.nodes, `folder nodes ${folder.nodes}`);
  await p.click('.tree .chip');
  assert.equal((await shown(p)).nodes, all.nodes);
  // focus on a selection
  await p.click('[data-testid="search"]'); await p.fill('[data-testid="search"]', 'factorial'); await p.keyboard.press('Enter');
  await p.fill('[data-testid="search"]', '');
  await tab(p, 'filters');
  await p.click('[data-testid="focus-1"]');
  const f1 = await shown(p); assert.ok(f1.nodes > 1 && f1.nodes < all.nodes, `focus nodes ${f1.nodes}`);
  await p.click('[data-testid="focus-0"]');
  assert.equal((await shown(p)).nodes, all.nodes);
  await p.close();
});

test('Open project (simulated native dialog) analyses a different real folder (CommonJS)', async () => {
  const p = await openApp();
  await p.click('[data-testid="btn-open"]');
  await p.waitForFunction(() => /^Done/.test(document.querySelector('[data-testid="status"]')?.textContent ?? ''), null, { timeout: 20000 });
  assert.match(await p.locator('[data-testid="project-name"]').innerText(), /cjs-app/);
  assert.doesNotMatch(await p.locator('[data-testid="project-name"]').innerText(), /sample/);
  await p.fill('[data-testid="search"]', 'slugify');
  assert.ok((await p.locator('[data-testid="search-result"]').count()) >= 1);
  await p.close();
});

test('a failing scan shows a useful error and the app stays usable', async () => {
  const p = await openApp();
  await p.request.post(srv.url + '/api/__setFolder', { data: JSON.stringify(['/definitely/not/a/folder']) });
  await p.click('[data-testid="btn-open"]');
  await p.waitForFunction(() => /failed|Cannot/i.test(document.querySelector('[data-testid="status"]')?.textContent ?? ''));
  assert.match(await status(p), /Cannot open project folder/);
  await p.request.post(srv.url + '/api/__setFolder', { data: JSON.stringify([path.join(samples, 'malformed')]) });
  await p.click('[data-testid="btn-open"]');
  await p.waitForFunction(() => /^Done/.test(document.querySelector('[data-testid="status"]')?.textContent ?? ''));
  assert.match(await status(p), /warnings/);
  await p.click('.summary .linklike');
  assert.match(await p.locator('[data-testid="diagnostics"]').innerText(), /Syntax error/);
  await p.request.post(srv.url + '/api/__setFolder', { data: JSON.stringify([path.join(samples, 'cjs-app')]) });
  await p.close();
});

test('Auto renderer: starts WebGL if possible, otherwise degrades to the 2D fallback WITHOUT crashing', async () => {
  const before = errors.length;
  const p = await openApp('');
  const mode = await p.locator('[data-testid="graph-host"]').getAttribute('data-render-mode');
  assert.ok(mode === 'webgl' || mode === 'canvas2d', `mode ${mode}`);
  await openSample(p);
  await p.waitForTimeout(500);
  assert.ok(await p.locator('[data-testid="render-mode"]').isVisible());
  if (mode === 'canvas2d') assert.match(await p.locator('[data-testid="render-mode"]').innerText(), /2D fallback — .+/, 'reason is shown to the user');
  assert.ok((await shown(p)).nodes > 0, 'graph still works');
  // switching renderer back and forth keeps the scene
  await tab(p, 'filters');
  await p.click('[data-testid="render-2d"]');
  await p.waitForFunction(() => document.querySelector('[data-testid="graph-host"]')?.getAttribute('data-render-mode') === 'canvas2d');
  assert.ok((await shown(p)).nodes > 0);
  await p.close();
  console.log(`      (auto mode resolved to: ${mode}; new console/page errors: ${errors.slice(before).length})`);
});

test('legend (own tab, available before opening anything) explains every node kind, relationship kind, certainty style and evidence type — and that RUNTIME is not available', async () => {
  const p = await openApp();
  await tab(p, 'legend');
  const legend = p.locator('[data-testid="legend"]');
  const text = await legend.innerText();
  for (const w of ['File', 'Class', 'Function', 'Method', 'imports', 're-exports', 'calls', 'instantiates', 'extends', 'renders', 'references', 'contains', 'Solid', 'Dashed amber', 'STATIC', 'INFERRED', 'RUNTIME']) assert.match(text, new RegExp(w), `legend mentions ${w}`);
  assert.match(text, /RUNTIME[\s\S]*Not available/, 'RUNTIME is explicitly marked as not available');
  assert.match(text, /does not run your code/);
  assert.ok(await legend.locator('svg').count() >= 4 + 8 + 2, 'every entry has a shape / line sample');
  // the stats pill under the graph links to it
  await openSample(p);
  await tab(p, 'files');
  await p.click('[data-testid="open-legend"]');
  assert.ok(await p.locator('[data-testid="legend"]').isVisible());
  assert.equal(await p.locator('[data-testid="tab-legend"]').getAttribute('aria-selected'), 'true');
  await p.close();
});

test('an opened folder without analysable code gets an honest message, not the welcome card', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cs-nocode-'));
  await writeFile(path.join(dir, 'README.md'), '# nothing to see'); await writeFile(path.join(dir, 'data.py'), 'print(1)');
  try {
    const p = await openApp();
    await p.request.post(srv.url + '/api/__setFolder', { data: JSON.stringify([dir]) });
    await p.click('[data-testid="btn-open"]');
    await p.waitForFunction(() => /^Done/.test(document.querySelector('[data-testid="status"]')?.textContent ?? ''));
    assert.ok(await p.locator('[data-testid="no-code-state"]').isVisible());
    assert.match(await p.locator('[data-testid="no-code-state"]').innerText(), /No analysable code found[\s\S]*2 file\(s\)/);
    assert.equal(await p.locator('[data-testid="empty-state"]').count(), 0);
    assert.ok(await p.locator('[data-testid="graph-stats"]').isVisible());
    await p.request.post(srv.url + '/api/__setFolder', { data: JSON.stringify([path.join(samples, 'cjs-app')]) });
    await p.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('keyboard access: tree items are focusable and Enter selects; controls have accessible names', async () => {
  const p = await openApp();
  await openSample(p);
  const file = p.locator('[data-testid="tree-file"]', { hasText: 'logger.ts' });
  await file.focus();
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-testid="detail-name"]');
  assert.equal(await p.locator('[data-testid="detail-name"]').innerText(), 'logger.ts');
  assert.equal(await p.locator('[role="tree"]').getAttribute('aria-label'), 'Project files');
  assert.equal(await p.locator('[data-testid="search"]').getAttribute('aria-label'), 'Search files, functions and classes');
  assert.match(await p.locator('[data-testid="graph-host"]').getAttribute('aria-label') ?? '', /Interactive graph with \d+ nodes/);
  const unnamed = await p.evaluate(() => [...document.querySelectorAll('button')].filter((b) => !(b.textContent ?? '').trim() && !b.getAttribute('aria-label')).length);
  assert.equal(unnamed, 0, 'no icon-only button without an accessible name');
  const outline = await p.evaluate(() => { const el = document.querySelector('[data-testid="btn-scan"]') as HTMLElement; el.focus(); return getComputedStyle(el).outlineStyle; });
  assert.notEqual(outline, 'none', 'focus ring is visible');
  await p.close();
});

test('direction cue: selecting a node draws arrowheads on the label overlay', async () => {
  const p = await openApp();
  await openSample(p);
  await p.waitForTimeout(500);
  const overlayPixels = () => p.evaluate(() => { const c = document.querySelector('canvas[data-layer="labels"]') as HTMLCanvasElement; const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });
  const before = await overlayPixels();
  await clickNode(p, nodeId('src/math/ops.ts', 'factorial'));
  await p.waitForTimeout(300);
  const after = await overlayPixels();
  assert.ok(after > before, `overlay painted more after selection (${before} -> ${after})`);
  await p.close();
});

test('no uncaught page errors during the whole run', () => {
  const unexpected = errors.filter((e) => !/Failed to resolve module specifier "three"|Failed to load resource/.test(e));
  assert.deepEqual(unexpected, []);
});
