/** Shared behaviour of the 3D (WebGL) and 2D (canvas) views: input handling, camera, picking, highlight states, labels. */
import { CameraAnimator, cameraPosition, createCamera, fitDistance, pan, project, rotate, zoom } from './camera.ts';
import type { GraphView, Highlight, RenderMode, SceneData } from './types.ts';
import { arrowHead } from './arrows.ts';
import { EDGE_STYLE, NODE_STYLE, UNCERTAIN } from './visuals.ts';

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const ST_DIM = 0, ST_NORMAL = 1, ST_ON = 2, ST_SEL = 3;
export const worldRadius = (kind: keyof typeof NODE_STYLE) => NODE_STYLE[kind].size * 0.55;
export const pxRadius = (kind: keyof typeof NODE_STYLE, scale: number) => Math.max(2.5, Math.min(22, worldRadius(kind) * scale));

export abstract class BaseGraphView implements GraphView {
  abstract readonly mode: RenderMode;
  onSelect: (id: string | null) => void = () => {};
  onFatal: (reason: string) => void = () => {};

  protected container: HTMLElement;
  protected cam = createCamera();
  protected anim = new CameraAnimator(this.cam);
  protected scene: SceneData = { nodes: [], edges: [], positions: new Float32Array(0) };
  protected hl: Highlight = { selectedId: null, matchIds: null };
  protected nodeState = new Uint8Array(0);
  protected edgeState = new Uint8Array(0);
  protected hoverIndex = -1;
  protected width = 1;
  protected height = 1;
  protected dpr = 1;
  protected overlay: HTMLCanvasElement;
  private octx: CanvasRenderingContext2D;
  private raf = 0;
  private dirty = true;
  private statesDirty = true;
  private disposed = false;
  private ready = false;
  private fatal = false;
  private ro: ResizeObserver;
  private idIndex = new Map<string, number>();
  private cleanups: (() => void)[] = [];

  protected abstract paint(): void;
  protected abstract onResize(w: number, h: number, dpr: number): void;
  protected onSceneSet(): void {}
  protected disposeMain(): void {}

  constructor(container: HTMLElement) {
    this.container = container;
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    this.overlay = document.createElement('canvas');
    this.overlay.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block';
    this.overlay.setAttribute('data-layer', 'labels');
    container.appendChild(this.overlay);
    const ctx = this.overlay.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    this.octx = ctx;
    this.ro = new ResizeObserver(() => this.measure());
    this.ro.observe(container);
    this.bindInput(container);
  }

  /** Subclasses call this once their own canvas is mounted. */
  protected mountMain(canvas: HTMLCanvasElement) { this.container.insertBefore(canvas, this.overlay); }
  protected markReady() { this.ready = true; this.measure(); this.invalidate(); }

  // ---------- GraphView ----------
  setScene(scene: SceneData) {
    this.scene = scene;
    this.idIndex = new Map(scene.nodes.map((n, i) => [n.id, i] as const));
    this.hoverIndex = -1;
    this.statesDirty = true;
    this.onSceneSet();
    this.invalidate();
  }
  setHighlight(h: Highlight) { this.hl = h; this.statesDirty = true; this.invalidate(); }
  invalidate() {
    this.dirty = true;
    if (!this.raf && !this.disposed && this.ready) this.raf = requestAnimationFrame(this.frame);
  }
  focusNode(id: string) {
    const i = this.idIndex.get(id);
    if (i === undefined) return;
    const p = this.scene.positions, g = this.scene.nodes[i].gi * 3;
    const distance = Math.min(this.cam.distance, 32);
    this.anim.animateTo({ target: [p[g], p[g + 1], p[g + 2]], distance }, reducedMotion() ? 1 : 450);
    this.invalidate();
  }
  fitAll(animate = true) {
    const { nodes, positions } = this.scene;
    if (nodes.length === 0) return;
    let cx = 0, cy = 0, cz = 0;
    for (const n of nodes) { cx += positions[n.gi * 3]; cy += positions[n.gi * 3 + 1]; cz += positions[n.gi * 3 + 2]; }
    cx /= nodes.length; cy /= nodes.length; cz /= nodes.length;
    const d = nodes.map((n) => Math.hypot(positions[n.gi * 3] - cx, positions[n.gi * 3 + 1] - cy, positions[n.gi * 3 + 2] - cz)).sort((a, b) => a - b);
    const radius = Math.max(6, d[Math.floor(d.length * 0.97)] ?? 6);
    const distance = fitDistance(radius, this.cam.fov);
    const goal = { target: [cx, cy, cz] as [number, number, number], distance };
    if (animate) this.anim.animateTo(goal, reducedMotion() ? 1 : 450); else { this.anim.cancel(); this.cam.target = goal.target; this.cam.distance = goal.distance; }
    this.invalidate();
  }
  dispose() {
    this.disposed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    for (const c of this.cleanups) c();
    this.cleanups = [];
    try { this.disposeMain(); } catch { /* best effort */ }
    this.overlay.remove();
  }

  // ---------- internals ----------
  private measure() {
    if (!this.ready || this.disposed) return;
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.width = w; this.height = h; this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.overlay.width = Math.round(w * this.dpr); this.overlay.height = Math.round(h * this.dpr);
    this.onResize(w, h, this.dpr);
    this.invalidate();
  }

  private frame = () => {
    this.raf = 0;
    if (this.disposed) return;
    const animating = this.anim.tick();
    if (this.dirty || animating) {
      this.dirty = false;
      try {
        if (this.statesDirty) this.computeStates();
        this.paint();
        this.paintLabels();
      } catch (e) {
        if (!this.fatal) { this.fatal = true; this.onFatal(`Rendering failed: ${(e as Error).message}`); }
        return;
      }
    }
    if (animating || this.dirty) this.raf = requestAnimationFrame(this.frame);
  };

  protected computeStates() {
    this.statesDirty = false;
    const { nodes, edges } = this.scene;
    const sel = this.hl.selectedId ? this.idIndex.get(this.hl.selectedId) : undefined;
    const match = this.hl.matchIds;
    const neighbours = new Set<number>();
    if (sel !== undefined) for (const e of edges) { if (e.a === sel) neighbours.add(e.b); else if (e.b === sel) neighbours.add(e.a); }
    this.nodeState = new Uint8Array(nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      this.nodeState[i] = i === sel ? ST_SEL
        : neighbours.has(i) ? ST_ON
        : match ? (match.has(nodes[i].id) ? ST_ON : ST_DIM)
        : sel !== undefined ? ST_DIM : ST_NORMAL;
    }
    this.edgeState = new Uint8Array(edges.length);
    for (let j = 0; j < edges.length; j++) {
      const e = edges[j];
      this.edgeState[j] = sel !== undefined ? (e.a === sel || e.b === sel ? ST_ON : ST_DIM)
        : match ? (match.has(nodes[e.a].id) && match.has(nodes[e.b].id) ? ST_ON : ST_DIM) : ST_NORMAL;
    }
  }

  /** Index into scene.nodes of the node under (x,y) in CSS pixels, or -1. */
  protected pickIndex(x: number, y: number): number {
    const { nodes, positions } = this.scene;
    let best = -1, bestScore = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const g = nodes[i].gi * 3;
      const p = project(this.cam, this.width, this.height, positions[g], positions[g + 1], positions[g + 2]);
      if (!p) continue;
      const r = pxRadius(nodes[i].kind, p.scale) + 5;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d > r) continue;
      const score = d + p.depth * 0.001;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }
  /** Test hook: screen position of a node id (CSS px relative to the container) or null. */
  screenPositionOf(id: string): { x: number; y: number } | null {
    const i = this.idIndex.get(id);
    if (i === undefined) return null;
    const g = this.scene.nodes[i].gi * 3, P = this.scene.positions;
    const p = project(this.cam, this.width, this.height, P[g], P[g + 1], P[g + 2]);
    return p ? { x: p.x, y: p.y } : null;
  }

  private bindInput(el: HTMLElement) {
    let dragging = false, moved = 0, lx = 0, ly = 0, button = 0, lastHover = 0;
    const local = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const on = <K extends keyof HTMLElementEventMap>(t: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(t, fn as EventListener, opts); this.cleanups.push(() => el.removeEventListener(t, fn as EventListener));
    };
    on('pointerdown', (e) => { dragging = true; moved = 0; lx = e.clientX; ly = e.clientY; button = e.button; this.anim.cancel(); try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ } });
    on('pointermove', (e) => {
      if (dragging) {
        const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
        if (button === 2 || button === 1 || e.shiftKey) pan(this.cam, dx, dy, this.height); else rotate(this.cam, dx, dy);
        this.invalidate();
      } else if (performance.now() - lastHover > 30) {
        lastHover = performance.now();
        const p = local(e), h = this.pickIndex(p.x, p.y);
        if (h !== this.hoverIndex) { this.hoverIndex = h; el.style.cursor = h >= 0 ? 'pointer' : 'grab'; this.invalidate(); }
      }
    });
    on('pointerup', (e) => {
      if (!dragging) return; dragging = false;
      try { el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (moved < 5 && button === 0) { const p = local(e), i = this.pickIndex(p.x, p.y); this.onSelect(i >= 0 ? this.scene.nodes[i].id : null); }
    });
    on('wheel', (e) => { e.preventDefault(); this.anim.cancel(); zoom(this.cam, e.deltaY * (e.deltaMode === 1 ? 16 : 1)); this.invalidate(); }, { passive: false });
    on('dblclick', (e) => { const p = local(e), i = this.pickIndex(p.x, p.y); if (i >= 0) this.focusNode(this.scene.nodes[i].id); });
    on('contextmenu', (e) => e.preventDefault());
  }

  private paintLabels() {
    const ctx = this.octx, { nodes, positions } = this.scene;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (nodes.length === 0) return;
    this.paintArrows(ctx);
    const chosen: number[] = [];
    const seen = new Set<number>();
    const add = (i: number) => { if (i >= 0 && !seen.has(i)) { seen.add(i); chosen.push(i); } };
    const sel = this.hl.selectedId ? this.idIndex.get(this.hl.selectedId) ?? -1 : -1;
    add(sel); add(this.hoverIndex);
    if (this.hl.matchIds) { let c = 0; for (let i = 0; i < nodes.length && c < 25; i++) if (this.hl.matchIds.has(nodes[i].id)) { add(i); c++; } }
    if (sel >= 0) { let c = 0; for (let i = 0; i < nodes.length && c < 14; i++) if (this.nodeState[i] === ST_ON) { add(i); c++; } }
    if (nodes.length <= 40) for (let i = 0; i < nodes.length; i++) if (nodes[i].kind === 'file') add(i);
    ctx.font = '12px Inter, "Segoe UI", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const i of chosen) {
      const g = nodes[i].gi * 3;
      const p = project(this.cam, this.width, this.height, positions[g], positions[g + 1], positions[g + 2]);
      if (!p || p.x < -50 || p.y < -20 || p.x > this.width + 50 || p.y > this.height + 20) continue;
      const text = nodes[i].name, tw = ctx.measureText(text).width;
      const x = p.x + pxRadius(nodes[i].kind, p.scale) + 6, y = p.y;
      ctx.fillStyle = 'rgba(6,9,20,0.82)';
      ctx.beginPath(); ctx.roundRect(x - 5, y - 10, tw + 10, 20, 6); ctx.fill();
      ctx.strokeStyle = i === sel ? NODE_STYLE[nodes[i].kind].css : 'rgba(148,163,184,0.25)';
      ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = i === sel ? '#ffffff' : '#cbd5e1';
      ctx.fillText(text, x, y + 0.5);
    }
  }

  /** Direction cue: arrowheads on every relationship of small graphs, otherwise only on the selected node's relationships. */
  private paintArrows(ctx: CanvasRenderingContext2D) {
    const { nodes, edges, positions } = this.scene;
    const all = edges.length <= 250;
    for (let j = 0; j < edges.length; j++) {
      const e = edges[j];
      const st = this.edgeState[j];
      if (e.kind === 'contains' || st === ST_DIM || (!all && st !== ST_ON)) continue;
      const ga = nodes[e.a].gi * 3, gb = nodes[e.b].gi * 3;
      const pa = project(this.cam, this.width, this.height, positions[ga], positions[ga + 1], positions[ga + 2]);
      const pb = project(this.cam, this.width, this.height, positions[gb], positions[gb + 1], positions[gb + 2]);
      if (!pa || !pb) continue;
      const a = arrowHead(pa.x, pa.y, pb.x, pb.y, pxRadius(nodes[e.b].kind, pb.scale));
      if (!a) continue;
      ctx.globalAlpha = st === ST_ON ? 0.95 : 0.6;
      ctx.fillStyle = e.certain ? EDGE_STYLE[e.kind].css : UNCERTAIN.css;
      ctx.beginPath(); ctx.moveTo(a.tipX, a.tipY); ctx.lineTo(a.leftX, a.leftY); ctx.lineTo(a.rightX, a.rightY); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  protected cameraPos() { return cameraPosition(this.cam); }
}
