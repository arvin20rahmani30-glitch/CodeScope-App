import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { analyzeProject, scanProject } from '../src/core/index.ts';
import { samples } from './helpers.ts';

test('react-app sample: alias imports, JSX renders, handler references, nested handlers, hooks', async () => {
  const r = await analyzeProject(await scanProject(path.join(samples, 'react-app')));
  const has = (from: string, to: string, kind: string) => r.edges.some((e) => e.from.endsWith(from) && e.to.endsWith(to) && e.kind === kind && e.evidence === 'STATIC' && e.certain);
  // "@/..." aliases resolve through tsconfig paths, so nothing from the app is reported as an external package
  assert.deepEqual([...new Set(r.externalImports.map((i) => i.specifier))].sort(), ['react', 'react-dom/client']);
  assert.ok(r.edges.some((e) => e.kind === 'imports' && e.from === 'file:src/main.tsx' && e.to === 'file:src/App.tsx'));
  assert.ok(has('#App', '#Header', 'renders') && has('#App', '#TodoList', 'renders') && has('#TodoList', '#TodoItem', 'renders'));
  assert.ok(has('#App', '#useTodos', 'calls'));
  assert.ok(has('#useTodos', '#loadTodos', 'calls') && has('#useTodos.add', '#saveTodos', 'calls'));
  assert.ok(has('#TodoItem', '#formatTitle', 'calls'));
  assert.ok(has('#TodoList', '#TodoList.handleToggle', 'calls'), 'nested function declaration');
  assert.ok(has('#TodoList', '#TodoList.handleAdd', 'references'), 'useCallback handler stored in a variable then passed as onClick');
  assert.ok(has('#TodoList.handleAdd', '#formatTitle', 'calls'), 'calls inside the useCallback body belong to the handler');
  assert.ok(has('#App', '#useTodos.add', 'references') === false, 'destructured hook results are not guessed');
  assert.equal(r.diagnostics.filter((d) => d.severity !== 'info').length, 0);
});
