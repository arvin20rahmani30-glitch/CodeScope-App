import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { analyzeProject, CodeGraph, scanProject } from '../src/core/index.ts';
import { samples } from './helpers.ts';

const load = async () => {
  const r = await analyzeProject(await scanProject(path.join(samples, 'esm-app')));
  return { r, g: new CodeGraph(r.nodes, r.edges) };
};

test('search ranks exact > prefix > substring and can filter by kind', async () => {
  const { g } = await load();
  assert.equal(g.search('createUser')[0].name, 'createUser');
  assert.equal(g.search('logger')[0].kind === 'file' || g.search('logger')[0].name.toLowerCase().startsWith('logger'), true);
  assert.ok(g.search('userservice').some((n) => n.kind === 'file'));
  assert.ok(g.search('add', new Set(['method'] as const)).every((n) => n.kind === 'method'));
  assert.deepEqual(g.search('   '), []);
});

test('incoming/outgoing lookups agree with the edge list', async () => {
  const { r, g } = await load();
  for (const e of r.edges.slice(0, 40)) {
    assert.ok(g.outgoing(e.from).includes(e));
    assert.ok(g.incoming(e.to).includes(e));
  }
});

test('filter by relationship type, evidence, certainty, file prefix', async () => {
  const { g } = await load();
  const calls = g.filter({ edgeKinds: new Set(['calls'] as const) });
  assert.ok(calls.edges.length > 0 && calls.edges.every((e) => e.kind === 'calls'));
  const inferred = g.filter({ evidence: new Set(['INFERRED'] as const) });
  assert.ok(inferred.edges.length > 0 && inferred.edges.every((e) => !e.certain));
  assert.ok(g.filter({ certainOnly: true }).edges.every((e) => e.certain));
  const sub = g.filter({ filePrefixes: ['src/math/'] });
  assert.ok(sub.nodes.every((n) => n.file.startsWith('src/math/')) && sub.edges.every((e) => sub.nodes.some((n) => n.id === e.from)));
  const fnOnly = g.filter({ nodeKinds: new Set(['function'] as const) });
  assert.ok(fnOnly.nodes.every((n) => n.kind === 'function'));
});

test('focus returns only the neighbourhood within N hops', async () => {
  const { g } = await load();
  const id = g.search('factorial')[0].id;
  const one = g.filter({ focus: { nodeId: id, depth: 1 }, edgeKinds: new Set(['calls'] as const) });
  const names = one.nodes.map((n) => n.name).sort();
  assert.deepEqual(names, ['factorial', 'multiply']);
});
