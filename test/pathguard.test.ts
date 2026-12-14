import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSourceSnippet, resolveInsideRoot } from '../src/core/index.ts';
import { tempProject } from './helpers.ts';

test('regression: a legitimate file whose name starts with ".." is NOT treated as outside the project', async () => {
  const [dir, cleanup] = await tempProject({ '..hidden.js': 'x = 1;', 'sub/..also.js': 'y = 2;' });
  try {
    assert.ok((await resolveInsideRoot(dir, '..hidden.js')).endsWith('..hidden.js'));
    assert.equal((await readSourceSnippet(dir, 'sub/..also.js', 1)).lines[0].text, 'y = 2;');
    await assert.rejects(resolveInsideRoot(dir, '..'), /outside/);
    await assert.rejects(resolveInsideRoot(dir, '../x'), /outside/);
    await assert.rejects(resolveInsideRoot(dir, 'sub/../../x'), /outside/);
  } finally { await cleanup(); }
});
