/**
 * WebGL view (Three.js). Instanced meshes for nodes, two LineSegments for edges
 * (solid = certain, dashed amber = uncertain). Renders on demand, no shaders/particles/post-processing.
 *
 * NOTE: this file could NOT be executed in the authoring sandbox (the `three` package was not installable
 * there). It is written against the stable three.js API and must be verified after `npm install`.
 */
import * as THREE from 'three';
import { BaseGraphView, ST_DIM, ST_ON, ST_SEL, worldRadius } from './BaseGraphView.ts';
import { cameraPosition } from './camera.ts';
import { BG_HEX, EDGE_STYLE, NODE_STYLE, UNCERTAIN } from './visuals.ts';
import type { NodeKind } from '../../core/types.ts';

/** One instanced mesh per node kind, each with its own silhouette: file = octahedron, class = box, function = sphere, method = faceted icosahedron. */
type Group = NodeKind;
const groupOf = (k: NodeKind): Group => k;

export class ThreeGraphView extends BaseGraphView {
  readonly mode = 'webgl' as const;
  private renderer!: THREE.WebGLRenderer;
  private three = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 0.1, 8000);
  private material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private geometries: Record<Group, THREE.BufferGeometry> = {
    file: new THREE.OctahedronGeometry(1), class: new THREE.BoxGeometry(1.5, 1.5, 1.5), function: new THREE.SphereGeometry(1, 12, 9), method: new THREE.IcosahedronGeometry(1, 0),
  };
  private meshes: Partial<Record<Group, THREE.InstancedMesh>> = {};
  private slot: { group: Group; idx: number }[] = [];
  private lines: { solid?: THREE.LineSegments; dashed?: THREE.LineSegments } = {};
  private edgeSlot: { dashed: boolean; idx: number }[] = [];
  private bg = new THREE.Color(BG_HEX);
  private white = new THREE.Color(0xffffff);
  private tmp = new THREE.Color();
  private dummy = new THREE.Object3D();
  private canvas: HTMLCanvasElement;

  constructor(container: HTMLElement) {
    super(container);
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    this.canvas.setAttribute('data-layer', 'scene-webgl');
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
      this.renderer.setClearColor(0x000000, 0);
      this.mountMain(this.canvas);
      this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onFatal('The WebGL context was lost.'); });
      container.style.cursor = 'grab';
      this.markReady();
    } catch (e) { this.dispose(); throw e; }
  }

  protected onResize(w: number, h: number, dpr: number) {
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  protected override onSceneSet() {
    for (const m of Object.values(this.meshes)) { this.three.remove(m); m.dispose(); }
    this.meshes = {};
    for (const l of Object.values(this.lines)) { this.three.remove(l); l.geometry.dispose(); (l.material as THREE.Material).dispose(); }
    this.lines = {};
    const { nodes, edges } = this.scene;
    const counts: Record<Group, number> = { file: 0, class: 0, function: 0, method: 0 };
    this.slot = nodes.map((n) => { const group = groupOf(n.kind); return { group, idx: counts[group]++ }; });
    for (const g of Object.keys(counts) as Group[]) {
      if (counts[g] === 0) continue;
      const mesh = new THREE.InstancedMesh(this.geometries[g], this.material, counts[g]);
      mesh.frustumCulled = false;
      this.meshes[g] = mesh; this.three.add(mesh);
    }
    let solid = 0, dashed = 0;
    this.edgeSlot = edges.map((e) => (e.certain ? { dashed: false, idx: solid++ } : { dashed: true, idx: dashed++ }));
    const mk = (count: number, isDashed: boolean) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 6), 3).setUsage(THREE.DynamicDrawUsage));
      const mat = isDashed
        ? new THREE.LineDashedMaterial({ vertexColors: true, dashSize: 0.9, gapSize: 0.6, transparent: true, opacity: 0.95 })
        : new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 });
      const line = new THREE.LineSegments(geo, mat);
      line.frustumCulled = false;
      this.three.add(line);
      return line;
    };
    if (solid) this.lines.solid = mk(solid, false);
    if (dashed) this.lines.dashed = mk(dashed, true);
  }

  private shade(base: number, state: number, out: THREE.Color): THREE.Color {
    out.setHex(base);
    if (state === ST_DIM) out.lerp(this.bg, 0.82);
    else if (state === ST_ON) out.lerp(this.white, 0.22);
    else if (state === ST_SEL) out.lerp(this.white, 0.65);
    return out;
  }

  protected paint() {
    const { nodes, edges, positions } = this.scene;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], s = this.slot[i], mesh = this.meshes[s.group];
      if (!mesh) continue;
      const g = n.gi * 3, st = this.nodeState[i];
      this.dummy.position.set(positions[g], positions[g + 1], positions[g + 2]);
      this.dummy.scale.setScalar(worldRadius(n.kind) * (st === ST_SEL ? 1.8 : i === this.hoverIndex ? 1.3 : 1));
      this.dummy.updateMatrix();
      mesh.setMatrixAt(s.idx, this.dummy.matrix);
      mesh.setColorAt(s.idx, this.shade(NODE_STYLE[n.kind].hex, st, this.tmp));
    }
    for (const m of Object.values(this.meshes)) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    for (let j = 0; j < edges.length; j++) {
      const e = edges[j], s = this.edgeSlot[j], line = s.dashed ? this.lines.dashed : this.lines.solid;
      if (!line) continue;
      const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute, col = line.geometry.getAttribute('color') as THREE.BufferAttribute;
      const a = nodes[e.a].gi * 3, b = nodes[e.b].gi * 3, o = s.idx * 6;
      pos.array[o] = positions[a]; pos.array[o + 1] = positions[a + 1]; pos.array[o + 2] = positions[a + 2];
      pos.array[o + 3] = positions[b]; pos.array[o + 4] = positions[b + 1]; pos.array[o + 5] = positions[b + 2];
      const state = this.edgeState[j];
      const base = e.certain ? EDGE_STYLE[e.kind].hex : UNCERTAIN.hex;
      this.shade(base, state, this.tmp);
      if (e.certain && e.kind === 'contains' && state !== ST_ON) this.tmp.lerp(this.bg, 0.45);
      else if (state === 1) this.tmp.lerp(this.bg, 0.3);
      for (let k = 0; k < 2; k++) { col.array[o + k * 3] = this.tmp.r; col.array[o + k * 3 + 1] = this.tmp.g; col.array[o + k * 3 + 2] = this.tmp.b; }
    }
    for (const line of Object.values(this.lines)) {
      (line.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (line.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }
    if (this.lines.dashed) this.lines.dashed.computeLineDistances();
    const cp = cameraPosition(this.cam);
    this.camera.fov = this.cam.fov;
    this.camera.position.set(cp[0], cp[1], cp[2]);
    this.camera.lookAt(this.cam.target[0], this.cam.target[1], this.cam.target[2]);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.three, this.camera);
  }

  protected override disposeMain() {
    for (const m of Object.values(this.meshes)) m.dispose();
    for (const l of Object.values(this.lines)) { l.geometry.dispose(); (l.material as THREE.Material).dispose(); }
    for (const g of Object.values(this.geometries)) g.dispose();
    this.material.dispose();
    this.renderer?.dispose();
    this.canvas.remove();
  }
}
