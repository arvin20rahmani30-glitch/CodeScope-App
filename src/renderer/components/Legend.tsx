import type { NodeKind } from '../../core/types.ts';
import { EDGE_KINDS, EDGE_MEANING, EDGE_STYLE, NODE_KINDS, NODE_MEANING, NODE_STYLE, UNCERTAIN } from '../graph/visuals.ts';

/** Shape + colour per node kind. Shapes carry the meaning too, so nothing depends on colour alone. */
function NodeIcon({ kind }: { kind: NodeKind }) {
  const c = NODE_STYLE[kind].css;
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      {kind === 'file' && <polygon points="9,1.5 16.5,9 9,16.5 1.5,9" fill={c} />}
      {kind === 'class' && <rect x="3" y="3" width="12" height="12" rx="2.5" fill={c} />}
      {kind === 'function' && <circle cx="9" cy="9" r="6.5" fill={c} />}
      {kind === 'method' && <circle cx="9" cy="9" r="6" fill={c} fillOpacity="0.35" stroke={c} strokeWidth="1.8" />}
    </svg>
  );
}

function LineSample({ color, dashed }: { color: string; dashed?: boolean }) {
  return (
    <svg width="34" height="10" viewBox="0 0 34 10" aria-hidden="true">
      <line x1="1" y1="5" x2="26" y2="5" stroke={color} strokeWidth="2" strokeDasharray={dashed ? '5 4' : undefined} />
      <polygon points="33,5 26,1.8 26,8.2" fill={color} />
    </svg>
  );
}

export function Legend() {
  return (
    <div className="legend-docked" data-testid="legend">
      <div className="legend-body">
          <h4>Nodes <span className="muted">(shape + colour)</span></h4>
          {NODE_KINDS.map((k) => (
            <div className="lg-row" key={k}><NodeIcon kind={k} /><span><b>{NODE_STYLE[k].label}</b> — {NODE_MEANING[k]}</span></div>
          ))}
          <p className="lg-note">In 3D the shapes are octahedron / box / sphere / faceted solid.</p>

          <h4>Relationships <span className="muted">(arrow points to the target)</span></h4>
          {EDGE_KINDS.map((k) => (
            <div className="lg-row" key={k}><LineSample color={EDGE_STYLE[k].css} /><span><b>{EDGE_STYLE[k].label}</b> — {EDGE_MEANING[k]}</span></div>
          ))}

          <h4>Certainty <span className="muted">(line style)</span></h4>
          <div className="lg-row"><LineSample color="#e2e8f0" /><span><b>Solid</b> — certain</span></div>
          <div className="lg-row"><LineSample color={UNCERTAIN.css} dashed /><span><b>Dashed amber</b> — uncertain (any relationship type)</span></div>

          <h4>Evidence <span className="muted">(label in the details panel)</span></h4>
          <div className="lg-ev"><span className="badge static">STATIC</span><span>Proven by source-code analysis.</span></div>
          <div className="lg-ev"><span className="badge static uncertain">STATIC · uncertain</span><span>Derived from the source, but the real target may differ (e.g. an overriding method). Drawn dashed.</span></div>
          <div className="lg-ev"><span className="badge inferred uncertain">INFERRED · uncertain</span><span>Estimated, not verified: only one method has this name and the receiver type is unknown. Drawn dashed.</span></div>
          <div className="lg-ev disabled"><span className="badge runtime">RUNTIME</span><span><b>Not available.</b> Would mean “observed while running”. CodeScope does not run your code, so it never shows this.</span></div>
      </div>
    </div>
  );
}
