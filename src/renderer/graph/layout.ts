/** Lightweight 3D force-directed layout (spring edges + grid-accelerated repulsion). Pure & deterministic. */
import type { EdgeKind, GraphEdge, GraphNode } from '../../core/types.ts';

export interface LayoutEdge { a: number; b: number; len: number; k: number }

const EDGE_SPRING: Record<EdgeKind, { len: number; k: number }> = {
  contains: { len: 1.8, k: 0.5 },
  imports: { len: 9, k: 0.05 },
  reexports: { len: 8, k: 0.06 },
  calls: { len: 5, k: 0.04 },
  instantiates: { len: 5, k: 0.05 },
  extends: { len: 3.5, k: 0.15 },
  renders: { len: 4.5, k: 0.05 },
  references: { len: 5, k: 0.03 },
};

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class ForceLayout3D {
  readonly positions: Float32Array;
  private vel: Float32Array;
  private edges: LayoutEdge[];
  private n: number;
  iterations = 0;
  readonly maxIterations: number;
  private cell = 7;

  constructor(nodes: GraphNode[], edges: GraphEdge[], seed = 1, maxIterations = 320) {
    this.n = nodes.length;
    this.maxIterations = maxIterations;
    const index = new Map(nodes.map((nd, i) => [nd.id, i] as const));
    this.edges = [];
    for (const e of edges) {
      const a = index.get(e.from), b = index.get(e.to);
      if (a === undefined || b === undefined || a === b) continue;
      const s = EDGE_SPRING[e.kind];
      this.edges.push({ a, b, len: s.len, k: s.k });
    }
    const rnd = mulberry32(seed);
    const spread = Math.cbrt(this.n) * 5 + 4;
    this.positions = new Float32Array(this.n * 3);
    this.vel = new Float32Array(this.n * 3);
    // Files start spread out; symbols start next to their parent file/class.
    const placed = new Uint8Array(this.n);
    const place = (i: number, cx: number, cy: number, cz: number, r: number) => {
      this.positions[i * 3] = cx + (rnd() - 0.5) * r; this.positions[i * 3 + 1] = cy + (rnd() - 0.5) * r; this.positions[i * 3 + 2] = cz + (rnd() - 0.5) * r; placed[i] = 1;
    };
    nodes.forEach((nd, i) => { if (nd.kind === 'file') place(i, 0, 0, 0, spread * 2); });
    for (let pass = 0; pass < 2; pass++) nodes.forEach((nd, i) => {
      if (placed[i]) return;
      const p = nd.parent !== undefined ? index.get(nd.parent) : undefined;
      if (p !== undefined && placed[p]) place(i, this.positions[p * 3], this.positions[p * 3 + 1], this.positions[p * 3 + 2], 3);
    });
    nodes.forEach((_, i) => { if (!placed[i]) place(i, 0, 0, 0, spread * 2); });
  }

  get done() { return this.iterations >= this.maxIterations; }

  /** Radius of a bounding sphere around the centroid (for camera fitting). */
  bounds(): { center: [number, number, number]; radius: number } {
    if (this.n === 0) return { center: [0, 0, 0], radius: 10 };
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < this.n; i++) { cx += this.positions[i * 3]; cy += this.positions[i * 3 + 1]; cz += this.positions[i * 3 + 2]; }
    cx /= this.n; cy /= this.n; cz /= this.n;
    const d: number[] = [];
    for (let i = 0; i < this.n; i++) d.push(Math.hypot(this.positions[i * 3] - cx, this.positions[i * 3 + 1] - cy, this.positions[i * 3 + 2] - cz));
    d.sort((a, b) => a - b);
    return { center: [cx, cy, cz], radius: Math.max(6, d[Math.floor(d.length * 0.97)] ?? 6) };
  }

  step(count = 1): void {
    for (let it = 0; it < count && !this.done; it++) { this.tick(); this.iterations++; }
  }

  private tick() {
    const { positions: P, vel: V, n } = this;
    const alpha = Math.max(0.02, 1 - this.iterations / this.maxIterations);
    const F = new Float32Array(n * 3);
    // Repulsion via spatial hash (only neighbouring cells interact).
    const cell = this.cell, grid = new Map<number, number[]>();
    const key = (cx: number, cy: number, cz: number) => ((cx + 512) * 1024 + (cy + 512)) * 1024 + (cz + 512);
    const cl = (v: number) => Math.max(-500, Math.min(500, Math.floor(v / cell)));
    for (let i = 0; i < n; i++) {
      const k = key(cl(P[i * 3]), cl(P[i * 3 + 1]), cl(P[i * 3 + 2]));
      const arr = grid.get(k); if (arr) arr.push(i); else grid.set(k, [i]);
    }
    for (let i = 0; i < n; i++) {
      const cx = cl(P[i * 3]), cy = cl(P[i * 3 + 1]), cz = cl(P[i * 3 + 2]);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const arr = grid.get(key(cx + dx, cy + dy, cz + dz)); if (!arr) continue;
        for (const j of arr) {
          if (j <= i) continue;
          let vx = P[i * 3] - P[j * 3], vy = P[i * 3 + 1] - P[j * 3 + 1], vz = P[i * 3 + 2] - P[j * 3 + 2];
          let d2 = vx * vx + vy * vy + vz * vz;
          if (d2 < 1e-4) { vx = (i % 7) * 0.01 + 0.01; vy = (j % 5) * 0.01 + 0.01; vz = 0.01; d2 = vx * vx + vy * vy + vz * vz; }
          if (d2 > cell * cell * 4) continue;
          const f = Math.min(6, 14 / d2);
          const d = Math.sqrt(d2);
          const fx = (vx / d) * f, fy = (vy / d) * f, fz = (vz / d) * f;
          F[i * 3] += fx; F[i * 3 + 1] += fy; F[i * 3 + 2] += fz; F[j * 3] -= fx; F[j * 3 + 1] -= fy; F[j * 3 + 2] -= fz;
        }
      }
    }
    for (const e of this.edges) {
      const ax = e.a * 3, bx = e.b * 3;
      const vx = P[bx] - P[ax], vy = P[bx + 1] - P[ax + 1], vz = P[bx + 2] - P[ax + 2];
      const d = Math.hypot(vx, vy, vz) || 0.01;
      const f = e.k * (d - e.len) / d;
      F[ax] += vx * f; F[ax + 1] += vy * f; F[ax + 2] += vz * f; F[bx] -= vx * f; F[bx + 1] -= vy * f; F[bx + 2] -= vz * f;
    }
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) {
        const idx = i * 3 + c;
        F[idx] += -P[idx] * 0.004; // gentle gravity keeps disconnected components together
        V[idx] = (V[idx] + F[idx] * alpha) * 0.82;
        const cap = 2.5; if (V[idx] > cap) V[idx] = cap; else if (V[idx] < -cap) V[idx] = -cap;
        P[idx] += V[idx];
      }
    }
  }
}
