/** 2D projection fallback (no WebGL needed). Same camera, interaction, picking and highlighting as the 3D view. */
import { project } from './camera.ts';
import { BaseGraphView, pxRadius, ST_DIM, ST_NORMAL, ST_ON, ST_SEL } from './BaseGraphView.ts';
import { EDGE_STYLE, NODE_STYLE, UNCERTAIN } from './visuals.ts';

export class CanvasGraphView extends BaseGraphView {
  readonly mode = 'canvas2d' as const;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sx = new Float32Array(0);
  private sy = new Float32Array(0);
  private ss = new Float32Array(0);
  private sd = new Float32Array(0);
  private vis = new Uint8Array(0);

  constructor(container: HTMLElement) {
    super(container);
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    this.canvas.setAttribute('data-layer', 'scene-2d');
    this.mountMain(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    this.ctx = ctx;
    container.style.cursor = 'grab';
    this.markReady();
  }

  protected onResize(w: number, h: number, dpr: number) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
  protected override onSceneSet() {
    const n = this.scene.nodes.length;
    this.sx = new Float32Array(n); this.sy = new Float32Array(n); this.ss = new Float32Array(n); this.sd = new Float32Array(n); this.vis = new Uint8Array(n);
  }

  protected paint() {
    const { ctx, width: w, height: h, dpr } = this;
    const { nodes, edges, positions } = this.scene;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < nodes.length; i++) {
      const g = nodes[i].gi * 3;
      const p = project(this.cam, w, h, positions[g], positions[g + 1], positions[g + 2]);
      if (p) { this.sx[i] = p.x; this.sy[i] = p.y; this.ss[i] = p.scale; this.sd[i] = p.depth; this.vis[i] = 1; } else this.vis[i] = 0;
    }
    // Edges, batched by style.
    const buckets = new Map<string, number[]>();
    for (let j = 0; j < edges.length; j++) {
      const e = edges[j];
      if (!this.vis[e.a] || !this.vis[e.b]) continue;
      const key = `${e.certain ? 1 : 0}|${e.kind}|${this.edgeState[j]}`;
      const arr = buckets.get(key); if (arr) arr.push(j); else buckets.set(key, [j]);
    }
    for (const [key, list] of buckets) {
      const [cert, kind, st] = key.split('|'); const state = Number(st);
      ctx.beginPath();
      for (const j of list) { const e = edges[j]; ctx.moveTo(this.sx[e.a], this.sy[e.a]); ctx.lineTo(this.sx[e.b], this.sy[e.b]); }
      ctx.strokeStyle = cert === '1' ? EDGE_STYLE[kind as keyof typeof EDGE_STYLE].css : UNCERTAIN.css;
      ctx.globalAlpha = state === ST_DIM ? 0.06 : state === ST_ON ? 0.95 : kind === 'contains' ? 0.28 : cert === '1' ? 0.42 : 0.7;
      ctx.lineWidth = state === ST_ON ? 1.8 : 1;
      ctx.setLineDash(cert === '1' ? [] : [5, 4]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Nodes, far to near.
    const order: number[] = [];
    for (let i = 0; i < nodes.length; i++) if (this.vis[i]) order.push(i);
    order.sort((a, b) => this.sd[b] - this.sd[a]);
    for (const i of order) {
      const n = nodes[i], st = this.nodeState[i], r = pxRadius(n.kind, this.ss[i]) * (st === ST_SEL ? 1.5 : 1), x = this.sx[i], y = this.sy[i];
      const color = NODE_STYLE[n.kind].css;
      ctx.globalAlpha = st === ST_DIM ? 0.18 : 1;
      ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (n.kind === 'file') { ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r * 1.2, y); ctx.lineTo(x, y + r * 1.2); ctx.lineTo(x - r * 1.2, y); ctx.closePath(); ctx.fill(); }
      else if (n.kind === 'class') { ctx.roundRect(x - r, y - r, r * 2, r * 2, r * 0.3); ctx.fill(); }
      else if (n.kind === 'method') { ctx.arc(x, y, r, 0, Math.PI * 2); ctx.globalAlpha *= 0.35; ctx.fill(); ctx.globalAlpha = st === ST_DIM ? 0.18 : 1; ctx.stroke(); }
      else { ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
      if (st === ST_SEL || st === ST_ON || i === this.hoverIndex) {
        ctx.strokeStyle = st === ST_SEL ? '#ffffff' : 'rgba(255,255,255,0.7)'; ctx.lineWidth = st === ST_SEL ? 2 : 1;
        ctx.beginPath(); ctx.arc(x, y, r + 3.5, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    void ST_NORMAL;
  }
}
