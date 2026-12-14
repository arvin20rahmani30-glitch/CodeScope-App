import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowHead } from '../src/renderer/graph/arrows.ts';
import { EDGE_KINDS, EDGE_MEANING, EDGE_STYLE, NODE_KINDS, NODE_MEANING, NODE_STYLE } from '../src/renderer/graph/visuals.ts';

test('arrowhead sits just outside the target node, on the segment, and points at it', () => {
  const a = arrowHead(0, 0, 100, 0, 6)!;
  assert.ok(a);
  assert.ok(Math.abs(a.tipX - (100 - 7.5)) < 1e-9 && Math.abs(a.tipY) < 1e-9, 'tip = target minus radius minus 1.5px');
  assert.ok(a.leftX < a.tipX && a.rightX < a.tipX, 'base is behind the tip');
  assert.ok(Math.abs(a.leftY + a.rightY) < 1e-9 && a.leftY !== a.rightY, 'wings are symmetric around the axis');
  const diag = arrowHead(10, 10, 110, 110, 5)!;
  assert.ok(Math.abs((diag.tipX - 10) - (diag.tipY - 10)) < 1e-9, 'works on diagonals');
});

test('arrowhead is skipped for segments too short to read and for invalid numbers', () => {
  assert.equal(arrowHead(0, 0, 20, 0, 6), null);
  assert.equal(arrowHead(0, 0, 0, 0, 6), null);
  assert.equal(arrowHead(0, 0, NaN, 5, 6), null);
});

test('every node kind and relationship kind has a colour, a meaning and a distinct label (legend completeness)', () => {
  for (const k of NODE_KINDS) { assert.ok(NODE_MEANING[k].length > 3 && NODE_STYLE[k].css.startsWith('#')); }
  for (const k of EDGE_KINDS) { assert.ok(EDGE_MEANING[k].length > 3 && EDGE_STYLE[k].css.startsWith('#')); }
  assert.equal(new Set(EDGE_KINDS.map((k) => EDGE_STYLE[k].label)).size, EDGE_KINDS.length, 'labels are unique');
  assert.equal(new Set(NODE_KINDS.map((k) => NODE_STYLE[k].css)).size, NODE_KINDS.length, 'node colours are unique');
  assert.equal(new Set(EDGE_KINDS.map((k) => EDGE_STYLE[k].css)).size, EDGE_KINDS.length, 'relationship colours are unique');
});
