import type { EdgeKind, Evidence, NodeKind } from '../../core/types.ts';

export interface DrawNode { id: string; kind: NodeKind; name: string; gi: number; exported: boolean }
export interface DrawEdge { id: string; a: number; b: number; kind: EdgeKind; evidence: Evidence; certain: boolean }
/** a/b are indexes into `nodes`. `positions` is indexed by DrawNode.gi (x,y,z triples) and may be mutated in place by the layout. */
export interface SceneData { nodes: DrawNode[]; edges: DrawEdge[]; positions: Float32Array }
export interface Highlight { selectedId: string | null; matchIds: Set<string> | null }

export type RenderMode = 'webgl' | 'canvas2d';

export interface GraphView {
  readonly mode: RenderMode;
  onSelect: (id: string | null) => void;
  onFatal: (reason: string) => void;
  setScene(scene: SceneData): void;
  setHighlight(h: Highlight): void;
  /** Call after positions were mutated. */
  invalidate(): void;
  focusNode(id: string): void;
  fitAll(animate?: boolean): void;
  dispose(): void;
}
