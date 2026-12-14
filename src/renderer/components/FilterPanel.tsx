import type { EdgeKind, Evidence, NodeKind } from '../../core/types.ts';
import type { Filters } from '../filters.ts';
import { EDGE_KINDS, EDGE_STYLE, NODE_KINDS, NODE_STYLE } from '../graph/visuals.ts';

interface Props {
  filters: Filters;
  onChange: (f: Filters) => void;
  renderPref: 'auto' | '2d';
  onRenderPref: (r: 'auto' | '2d') => void;
  canFocus: boolean;
}

const PLURAL: Record<NodeKind, string> = { file: 'Files', class: 'Classes', function: 'Functions', method: 'Methods' };
const toggleIn = <T,>(s: Set<T>, v: T) => { const n = new Set(s); if (n.has(v)) n.delete(v); else n.add(v); return n; };

export function FilterPanel({ filters, onChange, renderPref, onRenderPref, canFocus }: Props) {
  return (
    <div className="filters-docked" data-testid="filters">
      <div className="filters-body">
          <div className="group-title">Show</div>
          <div className="checks">
            {NODE_KINDS.map((k: NodeKind) => (
              <label key={k}><input type="checkbox" data-testid={`nk-${k}`} checked={filters.nodeKinds.has(k)} onChange={() => onChange({ ...filters, nodeKinds: toggleIn(filters.nodeKinds, k) })} />
                <span className="kdot" style={{ background: NODE_STYLE[k].css }} />{PLURAL[k]}</label>
            ))}
          </div>
          <div className="group-title">Relationships</div>
          <div className="checks">
            {EDGE_KINDS.map((k: EdgeKind) => (
              <label key={k}><input type="checkbox" data-testid={`ek-${k}`} checked={filters.edgeKinds.has(k)} onChange={() => onChange({ ...filters, edgeKinds: toggleIn(filters.edgeKinds, k) })} />
                <span className="ldot" style={{ background: EDGE_STYLE[k].css }} />{EDGE_STYLE[k].label}</label>
            ))}
          </div>
          <div className="group-title">Evidence</div>
          <div className="checks">
            {(['STATIC', 'INFERRED'] as Evidence[]).map((ev) => (
              <label key={ev}><input type="checkbox" data-testid={`ev-${ev}`} checked={filters.evidence.has(ev)} onChange={() => onChange({ ...filters, evidence: toggleIn(filters.evidence, ev) })} />{ev}</label>
            ))}
            <label><input type="checkbox" data-testid="certain-only" checked={filters.certainOnly} onChange={() => onChange({ ...filters, certainOnly: !filters.certainOnly })} />Certain only</label>
          </div>
          <div className="group-title">Focus on selection</div>
          <div className="seg">
            {([0, 1, 2, 3] as const).map((d) => (
              <button key={d} data-testid={`focus-${d}`} className={filters.focusDepth === d ? 'on' : ''} disabled={d > 0 && !canFocus} onClick={() => onChange({ ...filters, focusDepth: d })}>{d === 0 ? 'Off' : `${d} hop${d > 1 ? 's' : ''}`}</button>
            ))}
          </div>
          {filters.folder && <div className="chip" onClick={() => onChange({ ...filters, folder: null })}>Folder: {filters.folder} ✕</div>}
          <div className="group-title">Renderer</div>
          <div className="seg">
            <button data-testid="render-auto" className={renderPref === 'auto' ? 'on' : ''} onClick={() => onRenderPref('auto')}>3D (WebGL)</button>
            <button data-testid="render-2d" className={renderPref === '2d' ? 'on' : ''} onClick={() => onRenderPref('2d')}>2D fallback</button>
          </div>

      </div>
    </div>
  );
}
