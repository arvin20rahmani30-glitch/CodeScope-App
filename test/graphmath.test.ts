import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CameraAnimator, createCamera, fitDistance, pan, project, rotate, zoom } from '../src/renderer/graph/camera.ts';
import { ForceLayout3D } from '../src/renderer/graph/layout.ts';
import type { GraphEdge, GraphNode } from '../src/core/types.ts';

test('camera: target projects to screen centre; points move in expected screen directions', () => {
  const c = createCamera();
  const p = project(c, 800, 600, 0, 0, 0)!;
  assert.ok(Math.abs(p.x - 400) < 1e-6 && Math.abs(p.y - 300) < 1e-6);
  assert.ok(Math.abs(p.depth - c.distance) < 1e-6);
  const up = project(c, 800, 600, 0, 5, 0)!;
  assert.ok(up.y < 300, 'positive world Y is up on screen');
  const front = project({ ...c, yaw: 0, pitch: 0 }, 800, 600, 5, 0, 0)!;
  assert.ok(front.x > 400, 'with yaw 0, +X is to the right');
});

test('camera: points behind the camera are not projected; nearer points look bigger', () => {
  const c = { ...createCamera(), yaw: 0, pitch: 0, distance: 50 };
  assert.equal(project(c, 800, 600, 0, 0, 80), null);
  assert.ok(project(c, 800, 600, 0, 0, 20)!.scale > project(c, 800, 600, 0, 0, -20)!.scale);
});

test('camera: rotate clamps pitch, zoom clamps distance, pan moves the target', () => {
  const c = createCamera();
  rotate(c, 0, 100000); assert.ok(c.pitch <= 1.5);
  rotate(c, 0, -1e6); assert.ok(c.pitch >= -1.5);
  zoom(c, 1e9); assert.equal(c.distance, 4000);
  zoom(c, -1e9); assert.equal(c.distance, 2);
  const c2 = createCamera(); pan(c2, 50, 0, 600);
  assert.ok(Math.hypot(...c2.target) > 0);
  assert.ok(fitDistance(20, 50) > 20);
});

test('camera animator reaches its goal and then stops', () => {
  const c = createCamera();
  const a = new CameraAnimator(c);
  a.animateTo({ distance: 10, target: [1, 2, 3] }, 100, 0);
  assert.equal(a.tick(50), true);
  assert.equal(a.tick(120), false);
  assert.equal(c.distance, 10); assert.deepEqual(c.target, [1, 2, 3]);
});

const mkGraph = (files: number, symbolsPerFile: number) => {
  const nodes: GraphNode[] = []; const edges: GraphEdge[] = [];
  for (let f = 0; f < files; f++) {
    nodes.push({ id: `f${f}`, kind: 'file', name: `f${f}`, file: `f${f}.ts`, exported: false });
    for (let s = 0; s < symbolsPerFile; s++) {
      nodes.push({ id: `f${f}s${s}`, kind: 'function', name: `s${s}`, file: `f${f}.ts`, exported: true, parent: `f${f}` });
      edges.push({ id: `c${f}-${s}`, from: `f${f}`, to: `f${f}s${s}`, kind: 'contains', evidence: 'STATIC', certain: true, reason: '', refs: [] });
    }
    if (f > 0) edges.push({ id: `i${f}`, from: `f${f}`, to: `f${f - 1}`, kind: 'imports', evidence: 'STATIC', certain: true, reason: '', refs: [] });
  }
  return { nodes, edges };
};

test('layout: deterministic, finite, and keeps contained symbols near their file', () => {
  const { nodes, edges } = mkGraph(30, 5);
  const a = new ForceLayout3D(nodes, edges, 7), b = new ForceLayout3D(nodes, edges, 7);
  a.step(a.maxIterations); b.step(b.maxIterations);
  assert.ok(a.done);
  assert.deepEqual(Array.from(a.positions), Array.from(b.positions));
  assert.ok(Array.from(a.positions).every(Number.isFinite));
  const d = (i: number, j: number) => Math.hypot(a.positions[i * 3] - a.positions[j * 3], a.positions[i * 3 + 1] - a.positions[j * 3 + 1], a.positions[i * 3 + 2] - a.positions[j * 3 + 2]);
  const idx = new Map(nodes.map((n, i) => [n.id, i]));
  let contained = 0, cn = 0, other = 0, on = 0;
  for (const e of edges) if (e.kind === 'contains') { contained += d(idx.get(e.from)!, idx.get(e.to)!); cn++; }
  for (let i = 0; i < 200; i++) { other += d((i * 7) % nodes.length, (i * 13 + 5) % nodes.length); on++; }
  assert.ok(contained / cn < other / on / 2, `contained ${contained / cn} vs random ${other / on}`);
});

test('layout: handles empty and tiny graphs, ignores dangling edges', () => {
  const e = new ForceLayout3D([], [], 1); e.step(5); assert.equal(e.bounds().radius, 10);
  const one = new ForceLayout3D([{ id: 'a', kind: 'file', name: 'a', file: 'a', exported: false }], [{ id: 'x', from: 'a', to: 'missing', kind: 'imports', evidence: 'STATIC', certain: true, reason: '', refs: [] }], 1);
  one.step(10); assert.ok(Array.from(one.positions).every(Number.isFinite));
});

test('layout: 3000 nodes complete within a reasonable time', () => {
  const { nodes, edges } = mkGraph(300, 9);
  const l = new ForceLayout3D(nodes, edges, 3, 60);
  const t = performance.now(); l.step(60);
  assert.ok(performance.now() - t < 20000, `took ${performance.now() - t}ms`);
  assert.ok(Array.from(l.positions).every(Number.isFinite));
});
