import type { AnalysisResult, EdgeKind, GraphEdge, GraphNode, SourceRef } from '../../core/types.ts';
import type { CodeGraph } from '../../core/graph.ts';
import type { Snippet } from '../../core/sourceNav.ts';
import { EDGE_STYLE, NODE_STYLE } from '../graph/visuals.ts';

export interface SnippetState { ref: SourceRef; snippet?: Snippet; error?: string }

interface Props {
  graph: CodeGraph | null;
  analysis: AnalysisResult | null;
  selectedId: string | null;
  onSelect: (id: string, focus: boolean) => void;
  onOpenRef: (ref: SourceRef) => void;
  snippet: SnippetState | null;
  onCloseSnippet: () => void;
}

const Badge = ({ e }: { e: GraphEdge }) => (
  <span className={`badge ${e.evidence.toLowerCase()} ${e.certain ? '' : 'uncertain'}`} title={e.evidence === 'STATIC' ? 'Found in source code analysis (not a runtime trace)' : e.evidence === 'INFERRED' ? 'Estimated; not confirmed by source or execution' : 'Observed at runtime'}>
    {e.evidence}{e.certain ? '' : ' · uncertain'}
  </span>
);

function Rel({ e, other, p }: { e: GraphEdge; other: GraphNode | undefined; p: Props }) {
  return (
    <div className="rel" data-testid="rel">
      <div className="rel-main">
        <span className="ldot" style={{ background: EDGE_STYLE[e.kind].css }} />
        <button className="linklike name" onClick={() => other && p.onSelect(other.id, true)}>{other ? other.name : '(unknown)'}</button>
        <span className="muted small">{other?.kind}</span>
        <Badge e={e} />
      </div>
      <div className="muted small reason">{e.reason}</div>
      <div className="refs">
        {e.refs.slice(0, 4).map((r) => <button key={`${r.line}:${r.column}`} className="ref" onClick={() => p.onOpenRef(r)} data-testid="ref">{r.file}:{r.line}</button>)}
        {e.refs.length > 4 && <span className="muted small">+{e.refs.length - 4} more</span>}
      </div>
    </div>
  );
}

function Group({ title, edges, side, p }: { title: string; edges: GraphEdge[]; side: 'out' | 'in'; p: Props }) {
  if (edges.length === 0) return null;
  const byKind = new Map<EdgeKind, GraphEdge[]>();
  for (const e of edges) byKind.set(e.kind, [...(byKind.get(e.kind) ?? []), e]);
  return (
    <section>
      <h4>{title} <span className="count">{edges.length}</span></h4>
      {[...byKind].map(([kind, list]) => (
        <div key={kind}>
          <div className="kind-label">{EDGE_STYLE[kind].label}</div>
          {list.map((e) => <Rel key={e.id} e={e} other={p.graph?.getNode(side === 'out' ? e.to : e.from)} p={p} />)}
        </div>
      ))}
    </section>
  );
}

export function Details(p: Props) {
  const node = p.selectedId && p.graph ? p.graph.getNode(p.selectedId) : undefined;
  return (
    <div className="details" data-testid="details">
      <div className="panel-title">Details</div>
      {!node || !p.graph || !p.analysis ? (
        <div className="muted pad" data-testid="details-empty">Select a node in the graph or the file tree to see what it is, where it lives, and how it connects.<div className="note">Relationships come from static analysis of the source. They are not runtime traces.</div></div>
      ) : (() => {
        const g = p.graph, a = p.analysis;
        const out = g.outgoing(node.id), inc = g.incoming(node.id);
        const outRel = out.filter((e) => e.kind !== 'contains'), incRel = inc.filter((e) => e.kind !== 'contains');
        const children = out.filter((e) => e.kind === 'contains');
        const parent = inc.find((e) => e.kind === 'contains');
        const parentNode = parent && g.getNode(parent.from);
        const external = node.kind === 'file' ? a.externalImports.filter((x) => x.file === node.file) : [];
        const unresolved = a.unresolvedCalls.filter((u) => u.from === node.id);
        const diags = node.kind === 'file' ? a.diagnostics.filter((d) => d.file === node.file) : [];
        const loc: SourceRef = { file: node.file, line: node.line ?? 1, column: 1 };
        return (
          <div className="detail-body">
            <div className="d-head">
              <span className="kbadge" style={{ borderColor: NODE_STYLE[node.kind].css, color: NODE_STYLE[node.kind].css }}>{NODE_STYLE[node.kind].label}</span>
              <h3 data-testid="detail-name">{node.name}</h3>
            </div>
            <button className="ref big" onClick={() => p.onOpenRef(loc)} data-testid="detail-loc">{node.file}{node.line ? `:${node.line}${node.endLine && node.endLine !== node.line ? `–${node.endLine}` : ''}` : ''}</button>
            <div className="kv"><span>Evidence</span><span className="badge static">STATIC</span><span className="muted small">declared in source code</span></div>
            {node.kind !== 'file' && <div className="kv"><span>Exported</span><span>{node.exported ? 'yes' : 'no'}</span></div>}
            {parentNode && <div className="kv"><span>Defined in</span><button className="linklike" onClick={() => p.onSelect(parentNode.id, true)}>{parentNode.name}</button></div>}
            <section>
              <h4>Description</h4>
              {node.description ? <p className="desc" data-testid="detail-desc">{node.description}</p> : <p className="muted small">No descriptive comment found in the source. CodeScope only shows descriptions written in the code.</p>}
            </section>
            <Group title="Outgoing" edges={outRel} side="out" p={p} />
            <Group title="Incoming" edges={incRel} side="in" p={p} />
            {outRel.length === 0 && incRel.length === 0 && <p className="muted small">No statically detected relationships.</p>}
            {children.length > 0 && (
              <section>
                <h4>Contains <span className="count">{children.length}</span></h4>
                {children.map((e) => { const c = g.getNode(e.to); return c && <div key={e.id} className="mini-row"><span className="kdot" style={{ background: NODE_STYLE[c.kind].css }} /><button className="linklike" onClick={() => p.onSelect(c.id, true)}>{c.name}</button><span className="muted small">:{c.line}</span></div>; })}
              </section>
            )}
            {external.length > 0 && (
              <section><h4>External packages <span className="count">{external.length}</span></h4>
                {external.map((x, i) => <div key={i} className="mini-row"><code>{x.specifier}</code><span className="muted small">:{x.line}</span></div>)}</section>
            )}
            {unresolved.length > 0 && (
              <section><h4>Unresolved calls <span className="count">{unresolved.length}</span></h4>
                <p className="muted small">Not drawn as relationships because they cannot be established reliably.</p>
                {unresolved.map((u, i) => <div key={i} className="rel"><code>{u.expression}</code><div className="muted small reason">{u.reason}</div><button className="ref" onClick={() => p.onOpenRef({ file: u.file, line: u.line, column: 1 })}>{u.file}:{u.line}</button></div>)}</section>
            )}
            {diags.length > 0 && (
              <section><h4>Diagnostics <span className="count">{diags.length}</span></h4>
                {diags.map((d, i) => <div key={i} className={`diag ${d.severity}`}>{d.line ? `line ${d.line}: ` : ''}{d.message}</div>)}</section>
            )}
          </div>
        );
      })()}
      {p.snippet && (
        <div className="snippet" data-testid="snippet">
          <div className="snippet-head"><span>{p.snippet.ref.file}:{p.snippet.ref.line}</span><button className="mini" onClick={p.onCloseSnippet}>✕</button></div>
          {p.snippet.error ? <div className="diag error">{p.snippet.error}</div> : (
            <pre>{p.snippet.snippet?.lines.map((l) => (
              <div key={l.line} className={l.line === p.snippet?.snippet?.highlightLine ? 'hl' : ''}><span className="ln">{l.line}</span>{l.text || ' '}</div>
            ))}</pre>
          )}
        </div>
      )}
    </div>
  );
}
