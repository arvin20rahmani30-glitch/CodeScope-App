import type { EdgeKind, Evidence, NodeKind } from '../core/types.ts';
import { EDGE_KINDS, NODE_KINDS } from './graph/visuals.ts';

export interface Filters {
  nodeKinds: Set<NodeKind>;
  edgeKinds: Set<EdgeKind>;
  evidence: Set<Evidence>;
  certainOnly: boolean;
  folder: string | null;
  focusDepth: 0 | 1 | 2 | 3;
}
export const defaultFilters = (nodeCount = 0): Filters => ({
  // Very large projects start with files only (symbols can be enabled in the filter panel).
  nodeKinds: new Set(nodeCount > 2500 ? (['file'] as NodeKind[]) : NODE_KINDS),
  edgeKinds: new Set(EDGE_KINDS),
  evidence: new Set<Evidence>(['STATIC', 'INFERRED', 'RUNTIME']),
  certainOnly: false,
  folder: null,
  focusDepth: 0,
});
