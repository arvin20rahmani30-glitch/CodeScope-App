import { test } from 'node:test';
import assert from 'node:assert/strict';
import { symlink, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scanProject } from '../src/core/index.ts';
import { samples, tempProject } from './helpers.ts';

test('scans the ESM sample and flags analyzable files', async () => {
  const r = await scanProject(path.join(samples, 'esm-app'));
  const paths = r.files.map((f) => f.path);
  assert.ok(paths.includes('src/index.ts'));
  assert.ok(r.files.every((f) => f.analyzable));
  assert.equal(r.tree.type, 'dir');
});

test('ignores dependency/generated dirs and does not list their files', async () => {
  const [dir, cleanup] = await tempProject({
    'a.js': '', 'node_modules/x/index.js': '', '.git/config': '', 'dist/o.js': '', 'build/o.js': '', '.venv/l.py': '', '__pycache__/m.pyc': '', 'src/b.ts': '', 'README.md': '',
  });
  try {
    const r = await scanProject(dir);
    assert.deepEqual(r.files.map((f) => f.path).sort(), ['README.md', 'a.js', 'src/b.ts']);
    assert.equal(r.ignoredDirs.length, 6);
    assert.equal(r.files.find((f) => f.path === 'README.md')!.analyzable, false);
  } finally { await cleanup(); }
});

test('does not follow symlinks out of the project', async () => {
  const [outside, c1] = await tempProject({ 'secret.js': 'x' });
  const [dir, c2] = await tempProject({ 'a.js': '' });
  try {
    await symlink(outside, path.join(dir, 'link'), 'dir');
    const r = await scanProject(dir);
    assert.deepEqual(r.files.map((f) => f.path), ['a.js']);
    assert.ok(r.skipped.some((s) => s.path === 'link' && /symlink/.test(s.reason)));
  } finally { await c1(); await c2(); }
});

test('skips oversized files for analysis and respects maxFiles', async () => {
  const [dir, cleanup] = await tempProject({ 'big.js': 'x'.repeat(200), 'a.js': '', 'b.js': '', 'c.js': '' });
  try {
    const big = await scanProject(dir, { maxFileSize: 100 });
    assert.equal(big.files.find((f) => f.path === 'big.js')!.analyzable, false);
    const capped = await scanProject(dir, { maxFiles: 2 });
    assert.equal(capped.truncated, true);
    assert.equal(capped.files.length, 2);
  } finally { await cleanup(); }
});

test('gives a useful error for a missing folder or a file path', async () => {
  await assert.rejects(scanProject('/definitely/not/here'), /Cannot open project folder/);
  await assert.rejects(scanProject(path.join(samples, 'cjs-app', 'index.js')), /Cannot open project folder/);
});
