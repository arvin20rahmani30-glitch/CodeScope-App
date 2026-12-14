import { test } from 'node:test';
import assert from 'node:assert/strict';
import { symlink } from 'node:fs/promises';
import path from 'node:path';
import { readSourceSnippet, resolveInsideRoot } from '../src/core/index.ts';
import { samples, tempProject } from './helpers.ts';

const root = path.join(samples, 'esm-app');

test('reads a snippet around a line with the highlight line present', async () => {
  const s = await readSourceSnippet(root, 'src/math/ops.ts', 3, 1);
  assert.equal(s.highlightLine, 3);
  assert.deepEqual(s.lines.map((l) => l.line), [2, 3, 4]);
  assert.match(s.lines[1].text, /factorial/);
});

test('rejects traversal, absolute paths and symlink escapes', async () => {
  await assert.rejects(resolveInsideRoot(root, '../cjs-app/index.js'), /outside/);
  await assert.rejects(resolveInsideRoot(root, path.join(samples, 'cjs-app', 'index.js')), /Absolute/);
  const [outside, c1] = await tempProject({ 'secret.txt': 'top secret' });
  const [dir, c2] = await tempProject({ 'a.js': '' });
  try {
    await symlink(path.join(outside, 'secret.txt'), path.join(dir, 'leak.txt'));
    await assert.rejects(readSourceSnippet(dir, 'leak.txt', 1), /outside/);
  } finally { await c1(); await c2(); }
});
