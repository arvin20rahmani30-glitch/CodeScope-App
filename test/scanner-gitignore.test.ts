import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanProject } from '../src/core/index.ts';
import { tempProject } from './helpers.ts';
import { matchRules as m2, parseGitignore as p2 } from '../src/core/gitignore.ts';

const ign = (patterns: string, p: string, dir = false) => m2(p2(patterns), p, dir);

test('gitignore matcher: wildcards, anchoring, dir-only, negation, **', () => {
  assert.equal(ign('*.log', 'a/b/c.log'), true);
  assert.equal(ign('/build', 'build', true), true);
  assert.equal(ign('/build', 'src/build', true), undefined, 'leading slash anchors to the base');
  assert.equal(ign('out/', 'out', true), true);
  assert.equal(ign('out/', 'out', false), undefined, 'trailing slash = directories only');
  assert.equal(ign('*.js\n!keep.js', 'keep.js'), false, 'negation re-includes');
  assert.equal(ign('docs/**/*.tmp', 'docs/a/b/x.tmp'), true);
  assert.equal(ign('docs/**/*.tmp', 'other/x.tmp'), undefined);
  assert.equal(ign('src/gen', 'src/gen', true), true);
  assert.equal(ign('# comment\n\n', 'a'), undefined);
  assert.equal(ign('file?.txt', 'file1.txt'), true);
  assert.equal(ign('[ab].js', 'a.js'), true);
});

test('scanner honours root and nested .gitignore files, and can be told not to', async () => {
  const [dir, cleanup] = await tempProject({
    '.gitignore': 'out/\n*.gen.js\n!important.gen.js\n',
    'out/a.js': '', 'src/a.js': '', 'src/b.gen.js': '', 'src/important.gen.js': '',
    'pkg/.gitignore': 'private/\n',
    'pkg/private/x.js': '', 'pkg/public/y.js': '', 'other/private/z.js': '',
  });
  try {
    const r = await scanProject(dir);
    assert.deepEqual(r.files.map((f) => f.path).sort(), ['.gitignore', 'other/private/z.js', 'pkg/.gitignore', 'pkg/public/y.js', 'src/a.js', 'src/important.gen.js']);
    assert.ok(r.ignoredDirs.includes('out') && r.ignoredDirs.includes('pkg/private'));
    assert.ok(r.diagnostics.some((d) => /skipped because of \.gitignore/.test(d.message)));
    const all = await scanProject(dir, { useGitignore: false });
    assert.ok(all.files.some((f) => f.path === 'out/a.js') && all.files.some((f) => f.path === 'src/b.gen.js'));
  } finally { await cleanup(); }
});
