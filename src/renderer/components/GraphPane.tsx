import { useEffect, useMemo, useRef, useState } from 'react';
import type { GraphEdge, GraphNode } from '../../core/types.ts';
import { createGraphView } from '../graph/createGraphView.ts';
import { ForceLayout3D } from '../graph/layout.ts';
import type { DrawEdge, DrawNode, GraphView, RenderMode } from '../graph/types.ts';

interface Props {
  nodes: GraphNode[];                    // ALL nodes of the analysed project (layout is computed on the full graph)
  edges: GraphEdge[];
  visibleNodes: GraphNode[];             // after filters
  visibleEdges: GraphEdge[];
  selectedId: string | null;
  matchIds: Set<string> | null;
  focusReq: { id: string; n: number } | null;
  renderPref: 'auto' | '2d';
  busyText: string | null;
  /** Set after a scan finished; lets us tell "nothing opened yet" from "opened, but nothing to show". */
  scanned: { files: number; ignoredDirs: number; truncated: boolean } | null;
  onSelect: (id: string | null) => void;
}

export function GraphPane(p: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<GraphView | null>(null);
  const layoutRef = useRef<ForceLayout3D | null>(null);
  const fitPending = useRef(true);
  const propsRef = useRef(p);
  propsRef.current = p;
  const [info, setInfo] = useState<{ mode: RenderMode; reason?: string } | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [layoutVersion, setLayoutVersion] = useState(0);

  // (Re)create the view whenever the preferred renderer changes or the current one fails.
  useEffect(() => {
    let cancelled = false;
    let created: GraphView | null = null;
    createGraphView(hostRef.current as HTMLElement, fatal ? '2d' : p.renderPref).then(({ view, reason }) => {
      if (cancelled) { view.dispose(); return; }
      created = view; viewRef.current = view;
      view.onSelect = (id) => propsRef.current.onSelect(id);
      view.onFatal = (r) => setFatal(r);
      (window as unknown as { __codescopeView?: GraphView }).__codescopeView = view; // test hook
      setInfo({ mode: view.mode, reason: reason ?? (fatal ? `${fatal} Using the 2D fallback.` : undefined) });
      setEpoch((e) => e + 1);
    });
    return () => { cancelled = true; created?.dispose(); viewRef.current = null; };
  }, [p.renderPref, fatal]);

  // Layout over the FULL graph (stable positions while filtering).
  useEffect(() => {
    layoutRef.current = null;
    if (p.nodes.length === 0) { setLayoutVersion((v) => v + 1); return; }
    const layout = new ForceLayout3D(p.nodes, p.edges, 1);
    layout.step(40);
    layoutRef.current = layout;
    fitPending.current = true;
    setLayoutVersion((v) => v + 1);
    let raf = 0;
    const loop = () => {
      const t0 = performance.now();
      while (!layout.done && performance.now() - t0 < 8) layout.step(1);
      viewRef.current?.invalidate();
      if (!layout.done) raf = requestAnimationFrame(loop); else viewRef.current?.fitAll(true);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [p.nodes, p.edges]);

  const giMap = useMemo(() => new Map(p.nodes.map((n, i) => [n.id, i] as const)), [p.nodes]);

  // Push the filtered scene.
  useEffect(() => {
    const view = viewRef.current, layout = layoutRef.current;
    if (!view) return;
    if (!layout) { view.setScene({ nodes: [], edges: [], positions: new Float32Array(0) }); return; }
    const local = new Map<string, number>();
    const nodes: DrawNode[] = [];
    for (const n of p.visibleNodes) { const gi = giMap.get(n.id); if (gi === undefined) continue; local.set(n.id, nodes.length); nodes.push({ id: n.id, kind: n.kind, name: n.name, gi, exported: n.exported }); }
    const edges: DrawEdge[] = [];
    for (const e of p.visibleEdges) { const a = local.get(e.from), b = local.get(e.to); if (a !== undefined && b !== undefined) edges.push({ id: e.id, a, b, kind: e.kind, evidence: e.evidence, certain: e.certain }); }
    view.setScene({ nodes, edges, positions: layout.positions });
    if (fitPending.current && nodes.length > 0) { fitPending.current = false; view.fitAll(false); }
  }, [p.visibleNodes, p.visibleEdges, giMap, epoch, layoutVersion]);

  useEffect(() => { viewRef.current?.setHighlight({ selectedId: p.selectedId, matchIds: p.matchIds }); }, [p.selectedId, p.matchIds, p.visibleNodes, epoch, layoutVersion]);
  useEffect(() => { if (p.focusReq) viewRef.current?.focusNode(p.focusReq.id); }, [p.focusReq, epoch]);

  return (
    <div className="graph-pane">
      <div ref={hostRef} className="graph-host" data-testid="graph-host" data-render-mode={info?.mode ?? 'starting'} role="img"
        aria-label={`Interactive graph with ${p.visibleNodes.length} nodes and ${p.visibleEdges.length} relationships. The file tree and search offer a keyboard-accessible way to select nodes.`} />
      {info && (
        <div className={`mode-badge ${info.mode}`} data-testid="render-mode" title={info.reason ?? ''}>
          {info.mode === 'webgl' ? 'WebGL · 3D' : '2D fallback'}{info.reason ? ` — ${info.reason}` : ''}
        </div>
      )}
      {p.busyText && <div className="busy" data-testid="busy"><div className="spinner" />{p.busyText}</div>}
      {p.nodes.length === 0 && !p.busyText && !p.scanned && (
        <div className="empty" data-testid="empty-state">
          <div className="empty-card">
            <h2>Understand a codebase at a glance</h2>
            <p>Open a local JavaScript or TypeScript project. CodeScope scans it read-only and builds a map of files, functions, classes and how they connect — from static analysis of the source. Nothing is executed or uploaded.</p>
          </div>
        </div>
      )}
      {p.nodes.length === 0 && !p.busyText && p.scanned && (
        <div className="empty" data-testid="no-code-state">
          <div className="empty-card">
            <h2>No analysable code found</h2>
            <p>The scan found {p.scanned.files} file(s) but none that CodeScope can analyse. Supported: .js .jsx .mjs .cjs .ts .tsx .mts .cts, and the &lt;script&gt; of .vue / .svelte.</p>
            <p className="muted small">{p.scanned.ignoredDirs} generated or dependency folder(s) (node_modules, dist, …) and anything matched by .gitignore are skipped. Check the diagnostics list on the left for details.</p>
          </div>
        </div>
      )}
    </div>
  );
}
