/** Orbit camera math shared by the WebGL and 2D views (pure, unit-tested). Same conventions as a
 *  three.js PerspectiveCamera with up=(0,1,0) looking at `target`, vertical fov in degrees. */
export type Vec3 = [number, number, number];
export interface OrbitState { yaw: number; pitch: number; distance: number; target: Vec3; fov: number }

export const createCamera = (): OrbitState => ({ yaw: 0.6, pitch: 0.35, distance: 60, target: [0, 0, 0], fov: 50 });
const MAX_PITCH = 1.5;

export function cameraPosition(s: OrbitState): Vec3 {
  const cp = Math.cos(s.pitch);
  return [s.target[0] + s.distance * cp * Math.sin(s.yaw), s.target[1] + s.distance * Math.sin(s.pitch), s.target[2] + s.distance * cp * Math.cos(s.yaw)];
}

function basis(s: OrbitState) {
  const c = cameraPosition(s);
  const f: Vec3 = [s.target[0] - c[0], s.target[1] - c[1], s.target[2] - c[2]];
  const fl = Math.hypot(...f) || 1;
  f[0] /= fl; f[1] /= fl; f[2] /= fl;
  // right = normalize(cross(f, up)), up = (0,1,0)
  let r: Vec3 = [-f[2], 0, f[0]];
  const rl = Math.hypot(...r) || 1;
  r = [r[0] / rl, 0, r[2] / rl];
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { c, f, r, u };
}

/** Project a world point to screen pixels. Returns null if behind the camera. `depth` is distance along the view axis. */
export function project(s: OrbitState, w: number, h: number, x: number, y: number, z: number): { x: number; y: number; depth: number; scale: number } | null {
  const { c, f, r, u } = basis(s);
  const vx = x - c[0], vy = y - c[1], vz = z - c[2];
  const zc = vx * f[0] + vy * f[1] + vz * f[2];
  if (zc <= 0.01) return null;
  const k = (h / 2) / Math.tan((s.fov * Math.PI) / 360);
  const xc = vx * r[0] + vy * r[1] + vz * r[2];
  const yc = vx * u[0] + vy * u[1] + vz * u[2];
  return { x: w / 2 + (xc / zc) * k, y: h / 2 - (yc / zc) * k, depth: zc, scale: k / zc };
}

export function rotate(s: OrbitState, dx: number, dy: number): void {
  s.yaw -= dx * 0.006;
  s.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, s.pitch + dy * 0.006));
}
export function pan(s: OrbitState, dx: number, dy: number, viewportH: number): void {
  const { r, u } = basis(s);
  const k = (2 * s.distance * Math.tan((s.fov * Math.PI) / 360)) / viewportH;
  for (let i = 0; i < 3; i++) s.target[i] += (-dx * r[i] + dy * u[i]) * k;
}
export function zoom(s: OrbitState, wheelDelta: number): void {
  s.distance = Math.max(2, Math.min(4000, s.distance * Math.exp(wheelDelta * 0.0012)));
}
export const fitDistance = (radius: number, fov: number) => Math.max(8, (radius * 1.25) / Math.sin((fov * Math.PI) / 360));

/** Smoothly interpolates the camera towards a goal. Call tick() every frame while it returns true. */
export class CameraAnimator {
  private from: OrbitState | null = null;
  private to: Partial<Pick<OrbitState, 'distance' | 'target'>> = {};
  private t0 = 0;
  private dur = 0;
  readonly state: OrbitState;
  constructor(state: OrbitState) { this.state = state; }
  animateTo(goal: Partial<Pick<OrbitState, 'distance' | 'target'>>, ms = 450, now = performance.now()) {
    this.from = { ...this.state, target: [...this.state.target] as Vec3 };
    this.to = goal; this.t0 = now; this.dur = ms;
  }
  get active() { return this.from !== null; }
  cancel() { this.from = null; }
  tick(now = performance.now()): boolean {
    if (!this.from) return false;
    const t = Math.min(1, (now - this.t0) / this.dur);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // easeInOutQuad
    if (this.to.distance !== undefined) this.state.distance = this.from.distance + (this.to.distance - this.from.distance) * e;
    if (this.to.target) for (let i = 0; i < 3; i++) this.state.target[i] = this.from.target[i] + (this.to.target[i] - this.from.target[i]) * e;
    if (t >= 1) this.from = null;
    return this.from !== null;
  }
}
