/** Edge cases found by the pre-release audit. Every case must finish without throwing and report problems as diagnostics. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { symlink } from 'node:fs/promises';
import path from 'node:path';
import { analyzeProject, scanProject } from '../src/core/index.ts';
import type { AnalysisResult } from '../src/core/index.ts';
import { tempProject } from './helpers.ts';

type Files = Record<string, string | Buffer>;
async function run(files: Files, extra?: (dir: string) => Promise<void>, opts?: Parameters<typeof scanProject>[1]): Promise<AnalysisResult> {
  const [dir, cleanup] = await tempProject(files as Record<string, string>);
  try { if (extra) await extra(dir); return await analyzeProject(await scanProject(dir, opts)); } finally { await cleanup(); }
}
const names = (r: AnalysisResult) => r.nodes.map((n) => n.name);

test('REGRESSION: a pathological file (30 000-term expression) no longer aborts the whole analysis', async () => {
  const r = await run({
    'generated.ts': 'export const x = ' + Array(30000).fill('1').join('+') + ';',
    'good.ts': 'export function ok(){}\nexport function caller(){ ok(); }',
  });
  assert.ok(names(r).includes('caller'), 'healthy files are still analysed');
  assert.ok(r.edges.some((e) => e.from.endsWith('#caller') && e.to.endsWith('#ok') && e.kind === 'calls'));
});

test('extreme nesting is reported, not fatal', async () => {
  const r = await run({ 'a.ts': 'export const x = ' + '['.repeat(4000) + ']'.repeat(4000) + ';', 'b.ts': 'export function f(){}' });
  assert.ok(names(r).includes('f'));
});

test('empty folder / only non-code files / zero-byte files', async () => {
  const empty = await run({});
  assert.equal(empty.nodes.length, 0); assert.equal(empty.edges.length, 0);
  const none = await run({ 'a.py': 'print(1)', 'README.md': '# x', 'data.json': '{}' });
  assert.equal(none.nodes.length, 0);
  const zero = await run({ 'a.ts': '', 'b.js': '' });
  assert.equal(zero.nodes.length, 2, 'two empty files, no symbols');
});

test('binary garbage, invalid UTF-8, BOM and CRLF are tolerated; line numbers stay right', async () => {
  const bin = await run({ 'a.js': Buffer.from([0, 1, 2, 255, 254, 0, 0, 7]) });
  assert.ok(bin.diagnostics.some((d) => d.file === 'a.js' && /Syntax error/.test(d.message)));
  const utf = await run({ 'a.ts': Buffer.concat([Buffer.from('export function f(){ return "'), Buffer.from([0xff, 0xfe]), Buffer.from('"; }')]) });
  assert.ok(names(utf).includes('f'));
  const crlf = await run({ 'a.ts': '\uFEFFexport function a(){}\r\n\r\nexport function b(){ a(); }\r\n' });
  assert.equal(crlf.nodes.find((n) => n.name === 'b')!.line, 3);
});

test('special characters in names (spaces, unicode, #, @, %) keep working', async () => {
  const r = await run({ 'my dir/ünï cödé #1.ts': 'export function f(){}', 'x@y/a%b.ts': "import { f } from '../my dir/ünï cödé #1';\nexport function g(){ f(); }" });
  assert.ok(r.edges.some((e) => e.kind === 'calls' && e.from.endsWith('#g') && e.to.endsWith('#f')));
});

test('circular imports, self import, overloads, duplicate names, anonymous default class', async () => {
  const r = await run({
    'a.ts': "import './b'; import './a'; export function a(){}",
    'b.ts': "import './a'; export function b(){}",
    'c.ts': 'export function f(a:string):void;\nexport function f(a:number):void;\nexport function f(a:any){}\nclass C { get x(){return 1} set x(v){} }\nexport default class {}',
  });
  assert.equal(new Set(r.nodes.map((n) => n.id)).size, r.nodes.length, 'node ids are unique');
  assert.ok(r.edges.some((e) => e.from === 'file:a.ts' && e.to === 'file:b.ts'));
});

test('a.ts next to a/index.ts: the file wins, as in Node/TypeScript resolution', async () => {
  const r = await run({ 'a.ts': 'export function one(){}', 'a/index.ts': 'export function two(){}', 'u.ts': "import { one } from './a';\nexport function g(){ one(); }" });
  assert.ok(r.edges.some((e) => e.kind === 'calls' && e.to.endsWith('a.ts#one')));
});

test('files over the size limit are reported to the user, not silently dropped', async () => {
  const r = await run({ 'big.js': 'var x=1;'.repeat(200000), 'ok.js': 'function f(){}' }, undefined, { maxFileSize: 1000 });
  assert.ok(r.diagnostics.some((d) => d.severity === 'warning' && /NOT analysed/.test(d.message) && /big\.js/.test(d.message)));
  assert.ok(names(r).includes('f'));
});

test('symlinks (including a loop back to the parent) are not followed and are reported', async () => {
  const r = await run({ 'a.ts': 'export function f(){}' }, async (d) => { await symlink(d, path.join(d, 'loop'), 'dir'); });
  assert.deepEqual(r.nodes.filter((n) => n.kind === 'file').map((n) => n.file), ['a.ts']);
  assert.ok(r.diagnostics.some((d) => /symbolic link/.test(d.message)));
});

test('very deep folder nesting is bounded and reported', async () => {
  const r = await run({ [Array(12).fill('d').join('/') + '/a.ts']: 'export function f(){}' }, undefined, { maxDepth: 5 });
  assert.equal(r.nodes.length, 0);
  assert.ok(r.diagnostics.some((d) => /nesting exceeds 5 levels/.test(d.message)));
});

test('built-in method names are never guessed from the name alone (precision)', async () => {
  const r = await run({
    'a.ts': 'export class Registry { has(k){} add(k){} toString(){ return ""; } lookup(k){} }',
    'b.ts': 'export function f(x){ x.has(1); x.add(2); x.toString(); x.lookup(3); }',
  });
  const guessed = r.edges.filter((e) => e.evidence === 'INFERRED').map((e) => e.to.split('#').pop());
  assert.deepEqual(guessed, ['Registry.lookup'], 'only the non-built-in name is guessed');
  // ...but they still resolve when the receiver class is known:
  const typed = await run({ 'a.ts': 'export class Registry { has(k){} }', 'b.ts': "import { Registry } from './a';\nexport function g(){ const r = new Registry(); r.has(1); }" });
  assert.ok(typed.edges.some((e) => e.kind === 'calls' && e.to.endsWith('Registry.has') && e.evidence === 'STATIC' && e.certain));
});

test('graph consistency: every edge endpoint exists, ids are unique, line numbers are positive', async () => {
  const r = await run({
    'a.tsx': "import { b } from './b';\nexport function A(){ b(); return <B/>; }\nfunction B(){ return <i/>; }",
    'b.ts': 'export function b(){}\nexport class K { m(){ this.n(); } n(){} }',
  });
  const ids = new Set(r.nodes.map((n) => n.id));
  assert.equal(ids.size, r.nodes.length);
  for (const e of r.edges) {
    assert.ok(ids.has(e.from) && ids.has(e.to), `dangling edge ${e.from} -> ${e.to}`);
    assert.ok(e.refs.length >= 1 && e.refs.every((x) => x.line >= 1 && x.column >= 1));
    assert.ok(['STATIC', 'INFERRED'].includes(e.evidence), 'no RUNTIME evidence is ever produced');
    if (e.evidence === 'INFERRED') assert.equal(e.certain, false);
  }
  for (const n of r.nodes) if (n.kind !== 'file') assert.ok((n.line ?? 0) >= 1 && (n.endLine ?? 0) >= (n.line ?? 0));
});
