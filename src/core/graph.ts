import type { Evidence, EdgeKind, GraphEdge, GraphNode, NodeKind } from './types.ts';

export interface FilterOptions {
  nodeKinds?: ReadonlySet<NodeKind>;
  edgeKinds?: ReadonlySet<EdgeKind>;
  evidence?: ReadonlySet<Evidence>;
  certainOnly?: boolean;
  /** Keep only nodes whose file path starts with one of these prefixes. */
  filePrefixes?: readonly string[];
  /** Keep only the neighbourhood of a node (undirected, `depth` hops, over edges passing the filters). */
  focus?: { nodeId: string; depth: number };
}

/** In-memory graph with lookup, search and filtering. No UI dependencies. */
export class CodeGraph {
  readonly nodes: GraphNode[];
  readonly edges: GraphEdge[];
  private byId = new Map<string, GraphNode>();
  private out = new Map<string, GraphEdge[]>();
  private inc = new Map<string, GraphEdge[]>();

  constructor(nodes: GraphNode[], edges: GraphEdge[]) {
    this.nodes = nodes; this.edges = edges;
    for (const n of nodes) this.byId.set(n.id, n);
    for (const e of edges) {
      (this.out.get(e.from) ?? this.out.set(e.from, []).get(e.from)!).push(e);
      (this.inc.get(e.to) ?? this.inc.set(e.to, []).get(e.to)!).push(e);
    }
  }
  getNode(id: string) { return this.byId.get(id); }
  outgoing(id: string) { return this.out.get(id) ?? []; }
  incoming(id: string) { return this.inc.get(id) ?? []; }

  /** Ranked case-insensitive search over names and paths. */
  search(query: string, kinds?: ReadonlySet<NodeKind>, limit = 50): GraphNode[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const scored: { n: GraphNode; s: number }[] = [];
    for (const n of this.nodes) {
      if (kinds && !kinds.has(n.kind)) continue;
      const name = n.name.toLowerCase();
      const short = name.split('.').pop()!;
      let s = 0;
      if (name === q || short === q) s = 100;
      else if (name.startsWith(q) || short.startsWith(q)) s = 80;
      else if (name.includes(q)) s = 60;
      else if (n.file.toLowerCase().includes(q)) s = 30;
      if (s) scored.push({ n, s });
    }
    return scored.sort((a, b) => b.s - a.s || a.n.name.localeCompare(b.n.name)).slice(0, limit).map((x) => x.n);
  }

  filter(o: FilterOptions = {}): { nodes: GraphNode[]; edges: GraphEdge[] } {
    const edgeOk = (e: GraphEdge) =>
      (!o.edgeKinds || o.edgeKinds.has(e.kind)) && (!o.evidence || o.evidence.has(e.evidence)) && (!o.certainOnly || e.certain);
    let keep = new Set(this.nodes.filter((n) =>
      (!o.nodeKinds || o.nodeKinds.has(n.kind)) && (!o.filePrefixes || o.filePrefixes.some((p) => n.file.startsWith(p)))).map((n) => n.id));
    let edges = this.edges.filter((e) => edgeOk(e) && keep.has(e.from) && keep.has(e.to));
    if (o.focus && keep.has(o.focus.nodeId)) {
      const seen = new Set([o.focus.nodeId]);
      let frontier = [o.focus.nodeId];
      for (let d = 0; d < o.focus.depth; d++) {
        const next: string[] = [];
        for (const id of frontier) for (const e of [...this.outgoing(id), ...this.incoming(id)]) {
          if (!edgeOk(e) || !keep.has(e.from) || !keep.has(e.to)) continue;
          for (const other of [e.from, e.to]) if (!seen.has(other)) { seen.add(other); next.push(other); }
        }
        frontier = next;
      }
      keep = seen;
      edges = edges.filter((e) => keep.has(e.from) && keep.has(e.to));
    }
    return { nodes: this.nodes.filter((n) => keep.has(n.id)), edges };
  }
}
