import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { analyzeProject, scanProject, type AnalysisResult, type GraphEdge } from '../src/core/index.ts';
import { samples, tempProject } from './helpers.ts';

const run = async (dir: string) => analyzeProject(await scanProject(dir));
const sym = (r: AnalysisResult, file: string, name: string) => {
  const n = r.nodes.find((x) => x.file === file && x.name === name);
  assert.ok(n, `node ${file}#${name} not found`);
  return n.id;
};
const edge = (r: AnalysisResult, from: string, to: string, kind: string): GraphEdge | undefined =>
  r.edges.find((e) => e.from === from && e.to === to && e.kind === kind);

test('ESM: file imports, extension mapping, index files, re-exports', async () => {
  const r = await run(path.join(samples, 'esm-app'));
  const f = (p: string) => `file:${p}`;
  assert.ok(edge(r, f('src/index.ts'), f('src/users/userService.ts'), 'imports'), '.js -> .ts mapping');
  assert.ok(edge(r, f('src/index.ts'), f('src/utils/index.ts'), 'imports'), 'directory index');
  assert.ok(edge(r, f('src/utils/index.ts'), f('src/utils/format.ts'), 'reexports'));
  assert.ok(edge(r, f('src/index.ts'), f('src/math/ops.ts'), 'imports'), 'dynamic import() with literal');
  assert.ok(r.edges.filter((e) => e.kind === 'imports' || e.kind === 'reexports').every((e) => e.evidence === 'STATIC' && e.certain));
});

test('ESM: declarations with line numbers, JSDoc descriptions, exported flag', async () => {
  const r = await run(path.join(samples, 'esm-app'));
  const cu = r.nodes.find((n) => n.id === sym(r, 'src/users/userService.ts', 'createUser'))!;
  assert.equal(cu.kind, 'function');
  assert.equal(cu.line, 8);
  assert.equal(cu.exported, true);
  assert.equal(cu.description, 'Creates a user after validating the email address.');
  assert.equal(r.nodes.find((n) => n.name === 'validateEmail')!.exported, false);
  assert.equal(r.nodes.find((n) => n.name === 'UserRepository')!.kind, 'class');
  assert.equal(r.nodes.find((n) => n.name === 'UserRepository.add')!.kind, 'method');
  assert.equal(r.nodes.find((n) => n.id === 'file:src/index.ts')!.description, 'Entry point of the demo app: wires the services together.');
});

test('ESM: certain STATIC call edges (local, imported, re-exported, namespace, recursion, this, super)', async () => {
  const r = await run(path.join(samples, 'esm-app'));
  const us = 'src/users/userService.ts';
  const check = (from: string, to: string, kind = 'calls') => {
    const e = edge(r, from, to, kind);
    assert.ok(e, `${from} -${kind}-> ${to}`);
    assert.equal(e.evidence, 'STATIC'); assert.equal(e.certain, true); assert.ok(e.refs.length >= 1 && e.refs[0].line > 0);
    return e;
  };
  check(sym(r, us, 'createUser'), sym(r, us, 'validateEmail'));
  check(sym(r, us, 'createUser'), sym(r, 'src/utils/format.ts', 'formatName')); // through re-export chain
  check(sym(r, us, 'validateEmail'), sym(r, 'src/utils/index.ts', 'isEmail'));
  check(sym(r, 'src/utils/format.ts', 'formatName'), sym(r, 'src/utils/format.ts', 'capitalize'));
  check(sym(r, 'src/index.ts', 'main'), sym(r, us, 'createUser'));
  check(sym(r, 'src/index.ts', 'main'), sym(r, 'src/math/ops.ts', 'add')); // namespace member
  check(sym(r, 'src/index.ts', 'main'), sym(r, 'src/logger.ts', 'Logger'), 'instantiates'); // default import
  check(sym(r, 'src/math/ops.ts', 'factorial'), sym(r, 'src/math/ops.ts', 'factorial')); // recursion
  check(sym(r, 'src/math/ops.ts', 'factorial'), sym(r, 'src/math/ops.ts', 'multiply'));
  check(sym(r, us, 'UserRepository.add'), sym(r, us, 'UserRepository.audit')); // this.method
  check(sym(r, 'src/logger.ts', 'Logger.info'), sym(r, 'src/logger.ts', 'Logger.write'));
  check(sym(r, 'src/logger.ts', 'LoudLogger.shout'), sym(r, 'src/logger.ts', 'Logger.info')); // this.x via parent + super.x
  check(sym(r, 'src/logger.ts', 'LoudLogger'), sym(r, 'src/logger.ts', 'Logger'), 'extends');
});

// UPDATED in v0.2: `logger` is declared as `const logger = new Logger(...)`, so logger.info() is now resolved
// STATICALLY. The original intent (a guess must be INFERRED + uncertain, never STATIC) is kept with `notify(target)`,
// whose receiver type really is unknown.
test('ESM: unknown-receiver calls are INFERRED + uncertain, never STATIC', async () => {
  const r = await run(path.join(samples, 'esm-app'));
  const e = edge(r, sym(r, 'src/users/userService.ts', 'notify'), sym(r, 'src/users/userService.ts', 'UserRepository.audit'), 'calls');
  assert.ok(e, 'target.audit() guess exists');
  assert.equal(e.evidence, 'INFERRED');
  assert.equal(e.certain, false);
  assert.match(e.reason, /receiver type is unknown/);
  assert.ok(r.stats.uncertainEdges >= 1);
  assert.ok(r.edges.filter((x) => x.evidence === 'RUNTIME').length === 0, 'V1 never emits RUNTIME');
  const typed = edge(r, sym(r, 'src/users/userService.ts', 'createUser'), sym(r, 'src/logger.ts', 'Logger.info'), 'calls');
  assert.ok(typed && typed.evidence === 'STATIC' && typed.certain, 'const logger = new Logger() is resolved statically');
  assert.match(typed.reason, /created with new Logger\(\)/);
});

test('CommonJS: require bindings, exports.x and module.exports = {…}', async () => {
  const r = await run(path.join(samples, 'cjs-app'));
  assert.ok(edge(r, 'file:index.js', 'file:lib/store.js', 'imports'));
  assert.ok(edge(r, 'file:index.js', 'file:lib/helpers.js', 'imports'));
  assert.ok(r.externalImports.some((i) => i.specifier === 'node:path'));
  const run_ = sym(r, 'index.js', 'run');
  assert.ok(edge(r, run_, sym(r, 'lib/store.js', 'createStore'), 'calls'), 'destructured require');
  assert.ok(edge(r, run_, sym(r, 'lib/helpers.js', 'slugify'), 'calls'), 'namespace require + exports.slugify');
  assert.ok(edge(r, sym(r, 'lib/helpers.js', 'slugify'), sym(r, 'lib/helpers.js', 'normalize'), 'calls'));
});

test('malformed and unresolved input is reported, not fatal', async () => {
  const r = await run(path.join(samples, 'malformed'));
  assert.ok(r.diagnostics.some((d) => d.file === 'broken.ts' && /Syntax error/.test(d.message)), 'syntax diagnostic');
  assert.ok(r.diagnostics.some((d) => d.file === 'missing.js' && /Cannot resolve relative import/.test(d.message)), 'unresolved import');
  assert.ok(r.nodes.some((n) => n.name === 'good'), 'valid parts of a broken file still analyzed');
  assert.ok(edge(r, 'file:broken.ts', 'file:ok.js', 'imports'));
});

test('ambiguous method names produce no edge and are listed as unresolved', async () => {
  const [dir, cleanup] = await tempProject({
    'a.js': 'class A { go() {} }\nmodule.exports = A;',
    'b.js': 'class B { go() {} }\nmodule.exports = B;',
    'main.js': 'function f(x) { x.go(); }',
  });
  try {
    const r = await run(dir);
    assert.equal(r.edges.filter((e) => e.kind === 'calls').length, 0);
    const u = r.unresolvedCalls.find((c) => c.file === 'main.js');
    assert.ok(u && u.candidates?.length === 2 && /2 methods named "go"/.test(u.reason));
    assert.equal(r.stats.calls.ambiguous, 1);
  } finally { await cleanup(); }
});

test('local variables/parameters shadowing a top-level function suppress edges', async () => {
  const [dir, cleanup] = await tempProject({
    's.js': 'function helper() {}\nfunction a(helper) { helper(); }\nfunction b() { const helper = () => 1; helper(); }\nfunction c() { helper(); }',
  });
  try {
    const r = await run(dir);
    const h = 'sym:s.js#helper';
    assert.ok(!edge(r, 'sym:s.js#a', h, 'calls'));
    assert.ok(!edge(r, 'sym:s.js#b', h, 'calls'));
    assert.ok(edge(r, 'sym:s.js#c', h, 'calls'));
    // UPDATED in v0.2: b()'s local `helper` is now a nested function node, so the call is resolved to it (not to the
    // top-level helper). Shadowing still prevents any edge to the top-level function.
    assert.ok(edge(r, 'sym:s.js#b', 'sym:s.js#b.helper', 'calls'), 'call resolved to the nested function');
    assert.equal(r.stats.calls.local, 1);
  } finally { await cleanup(); }
});

test('module-level calls are attributed to the file node; analysis never executes code', async () => {
  const [dir, cleanup] = await tempProject({
    'boot.js': 'function start() {}\nstart();\nrequire("fs").writeFileSync("SHOULD_NOT_EXIST", "x");',
  });
  try {
    const r = await run(dir);
    assert.ok(edge(r, 'file:boot.js', 'sym:boot.js#start', 'calls'));
    const { existsSync } = await import('node:fs');
    assert.equal(existsSync(path.join(dir, 'SHOULD_NOT_EXIST')), false);
    assert.equal(existsSync(path.join(process.cwd(), 'SHOULD_NOT_EXIST')), false);
  } finally { await cleanup(); }
});

test('a local variable named like an import never resolves to that import', async () => {
  const [dir, cleanup] = await tempProject({
    'lib.js': 'exports.go = function go() {};',
    'm.js': "const lib = require('./lib');\nfunction a(lib) { lib.go(); }\nfunction b() { lib.go(); }",
  });
  try {
    const r = await run(dir);
    const go = 'sym:lib.js#go';
    assert.ok(!r.edges.some((e) => e.from === 'sym:m.js#a' && e.to === go && e.evidence === 'STATIC'), 'shadowed receiver is not STATIC');
    // `go` is a plain function (name-based guesses only cover class methods), so no edge at all from a().
    assert.ok(!r.edges.some((e) => e.from === 'sym:m.js#a' && e.to === go), 'no edge invented for shadowed receiver');
    assert.equal(edge(r, 'sym:m.js#b', go, 'calls')!.evidence, 'STATIC');
  } finally { await cleanup(); }
});
