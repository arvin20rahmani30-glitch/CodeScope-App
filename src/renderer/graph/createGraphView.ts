import { CanvasGraphView } from './CanvasGraphView.ts';
import type { GraphView } from './types.ts';

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch { return false; }
}

export interface CreatedView { view: GraphView; reason?: string }

/** Prefer WebGL; on ANY failure (no WebGL, three failed to load, constructor error) return the 2D fallback with a reason. */
export async function createGraphView(container: HTMLElement, preferred: 'auto' | '2d'): Promise<CreatedView> {
  let reason: string | undefined;
  if (preferred === '2d') reason = 'Switched to 2D mode by the user.';
  else if (!webglAvailable()) reason = 'WebGL is not available on this system.';
  else {
    try {
      const mod = await import('./ThreeGraphView.ts');
      return { view: new mod.ThreeGraphView(container) };
    } catch (e) { reason = `3D renderer could not start: ${(e as Error).message}`; }
  }
  return { view: new CanvasGraphView(container), reason };
}
