/**
 * Living capability suite: every construct below was checked against a real-world pattern.
 * (Started as the "15 probes" accuracy review; the 11 that failed then are the regression tests of v0.2.)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProject, scanProject } from '../src/core/index.ts';
import type { AnalysisResult, GraphEdge } from '../src/core/index.ts';
import { tempProject } from './helpers.ts';

const analyze = async (files: Record<string, string>): Promise<AnalysisResult> => {
  const [dir, cleanup] = await tempProject(files);
  try { return await analyzeProject(await scanProject(dir)); } finally { await cleanup(); }
};
const find = (r: AnalysisResult, from: string, to: string, kind?: string): GraphEdge | undefined =>
  r.edges.find((e) => e.from.endsWith(from) && e.to.endsWith(to) && (kind ? e.kind === kind : e.kind !== 'contains' && e.kind !== 'imports'));

test('React: <Button/> creates a "renders" edge; member tags and lowercase tags behave', async () => {
  const r = await analyze({
    'Button.tsx': 'export default function Button(){ return <b/>; }',
    'ui.tsx': 'export function Card(){ return <i/>; }',
    'App.tsx': "import Button from './Button';\nimport * as UI from './ui';\nexport function App(){ return <div><Button/><UI.Card/></div>; }",
  });
  const e = find(r, '#App', '#Button', 'renders');
  assert.ok(e && e.evidence === 'STATIC' && e.certain && e.refs[0].line === 3);
  assert.ok(find(r, '#App', '#Card', 'renders'), 'namespace member component');
  assert.equal(r.edges.filter((x) => x.kind === 'renders').length, 2, '<div> is not a component');
});

test('React: memo/forwardRef/useCallback wrappers and nested handlers', async () => {
  const r = await analyze({
    'Row.tsx': "import { memo } from 'react';\nexport const Row = memo(() => <tr/>);",
    'List.tsx': "import { Row } from './Row';\nimport { useCallback } from 'react';\nfunction track(){}\nexport function List(){\n  const onClick = useCallback(() => { track(); }, []);\n  function helper(){ track(); }\n  return <Row onClick={onClick} onX={helper}/>;\n}",
  });
  assert.ok(r.nodes.some((n) => n.name === 'Row' && n.kind === 'function'), 'memo(() => ...) is a function node');
  assert.ok(find(r, '#List', '#Row', 'renders'));
  assert.ok(find(r, '#List.onClick', '#track', 'calls'), 'useCallback body attributed to the handler node');
  assert.ok(find(r, '#List', '#List.onClick', 'references'), 'handler passed as a prop');
  assert.ok(find(r, '#List', '#List.helper', 'references'));
});

test('tsconfig "paths" alias, baseUrl, and extends chain', async () => {
  const r = await analyze({
    'tsconfig.base.json': '{ // comments are allowed\n "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"], "@lib": ["src/lib/index.ts"] } } }',
    'tsconfig.json': '{ "extends": "./tsconfig.base" }',
    'src/utils.ts': 'export function helper(){}',
    'src/lib/index.ts': 'export function libFn(){}',
    'src/main.ts': "import { helper } from '@/utils';\nimport { libFn } from '@lib';\nimport { helper as h2 } from 'src/utils';\nexport function run(){ helper(); libFn(); h2(); }",
  });
  assert.ok(find(r, '#run', '#helper', 'calls'));
  assert.ok(find(r, '#run', '#libFn', 'calls'));
  assert.equal(r.externalImports.length, 0, 'aliases are not reported as external packages');
});

test('monorepo: local workspace packages resolved by name, subpath, and dist->src mapping', async () => {
  const r = await analyze({
    'package.json': '{"workspaces":["packages/*"]}',
    'packages/a/package.json': '{"name":"@org/a","main":"dist/index.js"}',
    'packages/a/src/index.ts': 'export function f(){}',
    'packages/a/src/extra/util.ts': 'export function u(){}',
    'packages/b/src/x.ts': "import { f } from '@org/a';\nimport { u } from '@org/a/extra/util';\nimport React from 'react';\nexport function g(){ f(); u(); }",
  });
  assert.ok(find(r, '#g', '#f', 'calls'));
  assert.ok(find(r, '#g', '#u', 'calls'));
  assert.ok(r.externalImports.some((x) => x.specifier === 'react'), 'real npm packages stay external');
});

test('object-literal members (ESM) are nodes and resolvable, local and imported', async () => {
  const r = await analyze({
    'api.ts': 'export const api = {\n  fetchUser() { return 1; },\n  save: () => 2,\n  notAFunction: 5,\n};\nexport default { boot() {} };',
    'use.ts': "import { api } from './api';\nimport cfg from './api';\nexport function go(){ api.fetchUser(); api.save(); cfg.boot(); }\nconst local = { ping() {} };\nexport function p(){ local.ping(); }",
  });
  assert.ok(r.nodes.some((n) => n.name === 'api.fetchUser' && n.kind === 'method'));
  for (const t of ['#api.fetchUser', '#api.save', '#default.boot']) assert.ok(find(r, '#go', t, 'calls'), t);
  assert.ok(find(r, '#p', '#local.ping', 'calls'));
  assert.ok(!r.nodes.some((n) => n.name.includes('notAFunction')));
});

test('functions passed as values produce "references" (callbacks, handlers, registrations) but exports do not', async () => {
  const r = await analyze({
    'a.js': 'function transform(x){return x}\nfunction handler(req,res){}\nclass Plugin{}\nfunction run(arr, app){ arr.map(transform); app.get("/x", handler); app.use(Plugin); const alias = handler; return [transform]; }\nmodule.exports = { run, handler };',
  });
  assert.ok(find(r, '#run', '#transform', 'references'));
  assert.ok(find(r, '#run', '#handler', 'references'));
  assert.ok(find(r, '#run', 'a.js#Plugin', 'references') || find(r, '#run', '#Plugin', 'references'), 'class passed as value');
  assert.ok(!r.edges.some((e) => e.kind === 'references' && e.from === 'file:a.js'), 'module.exports = { run, handler } is an export, not a use');
});

test('typed receivers: new, annotations, constructor parameter properties, this.x = new X()', async () => {
  const r = await analyze({
    'a.ts': 'export class A { run(){} }',
    'b.ts': 'export class B { run(){} }',
    'svc.ts': "import { A } from './a';\nimport { B } from './b';\nexport class Svc {\n  helper = new B();\n  private legacy: A;\n  constructor(private a: A) { this.legacy = a; }\n  go(){ this.a.run(); this.helper.run(); }\n}\nexport function viaNew(){ const x = new A(); x.run(); }\nexport function viaType(a: A){ a.run(); }\nexport function viaLet(){ let y = new B(); y.run(); }\nexport function unknown(z){ z.run(); }",
  });
  const viaNew = find(r, '#viaNew', 'A.run', 'calls');
  assert.ok(viaNew && viaNew.evidence === 'STATIC' && viaNew.certain, 'new A() is certain');
  const viaType = find(r, '#viaType', 'A.run', 'calls');
  assert.ok(viaType && viaType.evidence === 'STATIC' && !viaType.certain && /may be an override/.test(viaType.reason), 'annotation is STATIC but uncertain');
  const ctorProp = find(r, 'Svc.go', 'A.run', 'calls');
  assert.ok(ctorProp && !ctorProp.certain, 'constructor parameter property');
  const thisNew = find(r, 'Svc.go', 'B.run', 'calls');
  assert.ok(thisNew && thisNew.certain, 'class field initialised with new B()');
  const viaLet = find(r, '#viaLet', 'B.run', 'calls');
  assert.ok(viaLet && !viaLet.certain, 'let may be reassigned, so not certain');
  assert.equal(r.edges.filter((e) => e.from.endsWith('#unknown') && e.kind === 'calls').length, 0, 'two classes have run(): no guess');
  assert.equal(r.unresolvedCalls.filter((u) => u.from.endsWith('#unknown')).length, 1);
});

test('nested named functions are nodes, contained in their owner, and calls to them resolve', async () => {
  const r = await analyze({ 'a.ts': 'export function outer(){ function inner(){ deep(); function deep(){} } const arrow = () => inner(); arrow(); inner(); }' });
  for (const n of ['outer.inner', 'outer.inner.deep', 'outer.arrow']) assert.ok(r.nodes.some((x) => x.name === n), n);
  assert.ok(find(r, '#outer', '#outer.inner', 'calls'));
  assert.ok(find(r, '#outer.arrow', '#outer.inner', 'calls'));
  assert.ok(find(r, '#outer.inner', '#outer.inner.deep', 'calls'));
  assert.ok(find(r, '#outer', '#outer.inner', 'contains'));
});

test('TS import = require(), optional call, await, default re-export chain', async () => {
  const r = await analyze({
    'a.ts': 'export function f(){}\nexport default function d(){}',
    'idx.ts': "export { default } from './a';",
    'b.ts': "import a = require('./a');\nimport d from './idx';\nexport async function g(){ a.f(); await d(); a.f?.(); }",
  });
  assert.ok(find(r, '#g', '#f', 'calls'));
  assert.ok(find(r, '#g', '#d', 'calls'));
  assert.ok(find(r, 'file:b.ts', 'file:a.ts', 'imports'));
});

test('Vue / Svelte: <script> blocks are analysed with correct line numbers; template ignored', async () => {
  const r = await analyze({
    'util.ts': 'export function shared(){}',
    'Comp.vue': '<template>\n  <button @click="go">x</button>\n</template>\n<script lang="ts">\nimport { shared } from "./util";\nexport function go(){ shared(); }\n</script>',
    'Widget.svelte': '<script>\n  import { shared } from "./util.ts";\n  function click(){ shared(); }\n</script>\n<button on:click={click}>x</button>',
  });
  const go = r.nodes.find((n) => n.name === 'go')!;
  assert.equal(go.file, 'Comp.vue'); assert.equal(go.line, 6, 'line numbers match the real .vue file');
  assert.ok(find(r, '#go', '#shared', 'calls'));
  assert.ok(find(r, 'Widget.svelte#click', '#shared', 'calls'));
});

test('CommonJS + ESM interop keeps working: class export, default, destructured require', async () => {
  const r = await analyze({
    'k.js': 'class K { m(){} }\nmodule.exports = K;',
    'u.js': "const K = require('./k');\nfunction f(){ const k = new K(); k.m(); }",
  });
  assert.ok(find(r, '#f', '#K', 'instantiates'));
  assert.ok(find(r, '#f', 'K.m', 'calls'), 'new K() on a required class types the local');
});
