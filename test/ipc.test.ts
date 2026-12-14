import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHandlers } from '../src/main/ipc.ts';
import { analyzeInProcess } from '../src/main/runAnalysis.ts';
import type { Progress } from '../src/shared/api.ts';
import { samples, tempProject } from './helpers.ts';

const esm = path.join(samples, 'esm-app');
const make = (over: Partial<Parameters<typeof createHandlers>[0]> = {}) => {
  const progress: Progress[] = [];
  const h = createHandlers({
    pickFolder: async () => esm, samplePath: () => esm, analyze: analyzeInProcess,
    emitProgress: (p) => progress.push(p), ...over,
  });
  return { h, progress };
};

test('scan before any project is selected returns a clear error', async () => {
  const r = await make().h.scan();
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /No project folder selected/);
});

test('openFolder: cancel returns null; pick sets the project; dialog failure is reported', async () => {
  assert.deepEqual(await make({ pickFolder: async () => null }).h.openFolder(), { ok: true, value: null });
  const r = await make().h.openFolder();
  assert.ok(r.ok && r.value && r.value.name === 'esm-app' && r.value.isSample === false);
  const bad = await make({ pickFolder: async () => { throw new Error('dialog exploded'); } }).h.openFolder();
  assert.deepEqual(bad, { ok: false, error: 'dialog exploded' });
});

test('scan returns REAL analysis of the selected folder and ignores any renderer-supplied arguments', async () => {
  const { h } = make();
  await h.openFolder();
  // @ts-expect-error: the API takes no arguments; a hostile renderer passing a path must have no effect
  const r = await h.scan('/etc');
  assert.ok(r.ok);
  const { value } = r;
  assert.equal(value.project.rootPath, esm);
  assert.equal(value.scan.fileCount, 7);
  assert.equal('files' in value.scan, false, 'raw file list is not shipped to the renderer');
  assert.ok(value.analysis.nodes.some((n) => n.name === 'createUser'));
  assert.ok(value.analysis.edges.some((e) => e.kind === 'calls' && e.evidence === 'STATIC'));
  assert.ok(value.analysis.nodes.every((n) => !path.isAbsolute(n.file)), 'node paths are project-relative');
});

test('openSample selects the bundled sample and flags it as a sample', async () => {
  const { h } = make();
  const r = await h.openSample();
  assert.ok(r.ok && r.value.isSample === true);
});

test('concurrent scans are rejected; progress events are throttled', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const { h, progress } = make({
    analyze: async (root, onProgress) => {
      for (let i = 0; i < 500; i++) onProgress({ phase: 'scanning', done: i });
      await gate;
      return analyzeInProcess(root, () => {});
    },
  });
  await h.openSample();
  const first = h.scan();
  const second = await h.scan();
  assert.equal(second.ok, false);
  assert.match((second as { error: string }).error, /already running/);
  release();
  assert.ok((await first).ok);
  assert.ok(progress.length >= 1 && progress.length < 5, `emitted ${progress.length}`);
  assert.ok((await h.scan()).ok, 'busy flag is cleared afterwards');
});

test('analysis failure is surfaced and does not leave the handler stuck', async () => {
  let fail = true;
  const { h } = make({ analyze: async (r, p) => { if (fail) throw new Error('boom'); return analyzeInProcess(r, p); } });
  await h.openSample();
  assert.deepEqual(await h.scan(), { ok: false, error: 'boom' });
  fail = false;
  assert.ok((await h.scan()).ok);
});

test('readSource: confined to the project and validates its arguments', async () => {
  const { h } = make();
  assert.equal((await h.readSource('src/index.ts', 1)).ok, false, 'no project yet');
  await h.openSample();
  assert.equal((await h.readSource('src/index.ts', 1)).ok, false, 'not scanned yet');
  assert.ok((await h.scan()).ok);
  const good = await h.readSource('src/math/ops.ts', 3);
  assert.ok(good.ok && good.value.lines.some((l) => /factorial/.test(l.text)));
  for (const bad of [['../cjs-app/index.js', 1], [path.join(samples, 'cjs-app', 'index.js'), 1], ['', 1], ['a\0b', 1], ['src/index.ts', 0], ['src/index.ts', 1.5], ['src/index.ts', '3'], [42, 1], [{}, 1]] as [unknown, unknown][]) {
    const r = await h.readSource(bad[0], bad[1]);
    assert.equal(r.ok, false, `should reject ${JSON.stringify(bad)}`);
  }
});

test('SECURITY: previews are limited to files the scan found (no .env, no unscanned or non-source files, no stale allowlist)', async () => {
  const [dir, cleanup] = await tempProject({ 'src/a.ts': 'export const a = 1;', '.env': 'API_KEY=hunter2', 'notes.txt': 'private', 'config/secret.pem': 'KEY' });
  try {
    const { h } = make({ pickFolder: async () => dir });
    await h.openFolder();
    assert.ok((await h.scan()).ok);
    assert.ok((await h.readSource('src/a.ts', 1)).ok, 'scanned source is readable');
    for (const f of ['.env', 'notes.txt', 'config/secret.pem', 'src/../.env']) {
      const r = await h.readSource(f, 1);
      assert.equal(r.ok, false, `${f} must be refused`);
      assert.doesNotMatch(JSON.stringify(r), /hunter2|private|KEY/, 'content never leaks through errors');
    }
    await writeFile(path.join(dir, 'src/late.ts'), 'export const late = 1;');
    assert.equal((await h.readSource('src/late.ts', 1)).ok, false, 'files created after the scan are not served');
    await h.openFolder(); // re-selecting a project drops the old allowlist until it is scanned again
    assert.equal((await h.readSource('src/a.ts', 1)).ok, false);
  } finally { await cleanup(); }
});
