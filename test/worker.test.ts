import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { analyzeInProcess, analyzeInWorker } from '../src/main/runAnalysis.ts';
import type { Progress } from '../src/shared/api.ts';
import { samples } from './helpers.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const esm = path.join(samples, 'esm-app');

test('bundled analysis worker produces the same result as in-process analysis, with progress', async () => {
  const out = await mkdtemp(path.join(here, '.tmp-worker-'));
  try {
    const file = path.join(out, 'analysisWorker.cjs');
    await build({ entryPoints: [path.join(here, '..', 'src/main/analysisWorker.ts')], outfile: file, bundle: true, platform: 'node', format: 'cjs', external: ['typescript'], logLevel: 'silent' });
    const progress: Progress[] = [];
    const viaWorker = await analyzeInWorker(file, esm, (p) => progress.push(p));
    const direct = await analyzeInProcess(esm);
    assert.equal(viaWorker.analysis.nodes.length, direct.analysis.nodes.length);
    assert.equal(viaWorker.analysis.edges.length, direct.analysis.edges.length);
    assert.deepEqual(viaWorker.analysis.stats, direct.analysis.stats);
    assert.ok(progress.length >= 1, 'progress messages arrive from the worker');
  } finally { await rm(out, { recursive: true, force: true }); }
});

test('falls back to in-process analysis when the worker file cannot be loaded', async () => {
  const r = await analyzeInWorker(path.join(here, 'no-such-worker.cjs'), esm);
  assert.ok(r.analysis.nodes.length > 0);
});

test('worker reports errors for an invalid project folder', async () => {
  const out = await mkdtemp(path.join(here, '.tmp-worker-'));
  try {
    const file = path.join(out, 'analysisWorker.cjs');
    await build({ entryPoints: [path.join(here, '..', 'src/main/analysisWorker.ts')], outfile: file, bundle: true, platform: 'node', format: 'cjs', external: ['typescript'], logLevel: 'silent' });
    await assert.rejects(analyzeInWorker(file, '/no/such/folder'), /Cannot open project folder/);
  } finally { await rm(out, { recursive: true, force: true }); }
});
