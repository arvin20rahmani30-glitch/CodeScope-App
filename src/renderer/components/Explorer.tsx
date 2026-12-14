import { useEffect, useState } from 'react';
import type { GraphNode, TreeNode } from '../../core/types.ts';
import { NODE_STYLE } from '../graph/visuals.ts';

interface Props {
  tree: TreeNode | null;
  hasFile: (path: string) => boolean;
  selectedFile: string | null;
  folderFilter: string | null;
  onFolderFilter: (path: string | null) => void;
  onSelectFile: (path: string) => void;
  query: string;
  matches: GraphNode[];
  onPickMatch: (id: string) => void;
  summary: { files: number; nodes: number; edges: number; ignored: number; warnings: number; notes: number } | null;
  onShowDiagnostics: () => void;
}

function Row({ node, depth, p, open, toggle }: { node: TreeNode; depth: number; p: Props; open: Set<string>; toggle: (path: string) => void }) {
  const pad = { paddingLeft: 8 + depth * 14 };
  if (node.type === 'dir') {
    const isOpen = open.has(node.path);
    const filtered = p.folderFilter === node.path;
    return (
      <>
        <div className={`row dir ${filtered ? 'filtered' : ''}`} style={pad} onClick={() => toggle(node.path)} data-testid="tree-dir"
          role="treeitem" aria-expanded={isOpen} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(node.path); } }}>
          <span className="chev">{isOpen ? '▾' : '▸'}</span><span className="name">{node.name}</span>
          <button className={`mini ${filtered ? 'on' : ''}`} title={filtered ? 'Clear folder filter' : 'Show only this folder in the graph'} aria-label={filtered ? 'Clear folder filter' : `Show only ${node.name} in the graph`} aria-pressed={filtered}
            onClick={(e) => { e.stopPropagation(); p.onFolderFilter(filtered ? null : node.path); }}>⌖</button>
        </div>
        {isOpen && node.children?.map((c) => <Row key={c.path} node={c} depth={depth + 1} p={p} open={open} toggle={toggle} />)}
      </>
    );
  }
  const clickable = !!node.analyzable && p.hasFile(node.path);
  return (
    <div className={`row file ${clickable ? '' : 'disabled'} ${p.selectedFile === node.path ? 'selected' : ''}`} style={pad}
      onClick={() => clickable && p.onSelectFile(node.path)} data-testid="tree-file" title={clickable ? node.path : `${node.path} (not analysed)`}
      role="treeitem" aria-selected={p.selectedFile === node.path} aria-disabled={!clickable} tabIndex={clickable ? 0 : -1}
      onKeyDown={(e) => { if (clickable && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); p.onSelectFile(node.path); } }}>
      <span className="chev" /><span className="fdot" style={{ background: clickable ? NODE_STYLE.file.css : '#334155' }} /><span className="name">{node.name}</span>
    </div>
  );
}

export function Explorer(p: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set(['']));
  // Small projects open fully; larger ones only the first level.
  useEffect(() => {
    if (!p.tree) return;
    const dirs: { path: string; depth: number }[] = [];
    let files = 0;
    const walk = (n: TreeNode, depth: number) => { for (const c of n.children ?? []) { if (c.type === 'dir') { dirs.push({ path: c.path, depth }); walk(c, depth + 1); } else files++; } };
    walk(p.tree, 0);
    setOpen(new Set(['', ...dirs.filter((d) => files <= 60 || d.depth === 0).map((d) => d.path)]));
  }, [p.tree]);
  const toggle = (path: string) => setOpen((s) => { const n = new Set(s); if (n.has(path)) n.delete(path); else n.add(path); return n; });
  return (
    <div className="explorer">
      <div className="panel-title">Project explorer</div>
      {p.summary && (
        <div className="summary" data-testid="summary">
          <div><b>{p.summary.files}</b><span>files</span></div><div><b>{p.summary.nodes}</b><span>nodes</span></div><div><b>{p.summary.edges}</b><span>edges</span></div>
          <button className="linklike" onClick={p.onShowDiagnostics}>{p.summary.warnings} warning{p.summary.warnings === 1 ? '' : 's'} · {p.summary.notes} note{p.summary.notes === 1 ? '' : 's'}</button>
          <span className="muted small">{p.summary.ignored} generated/dependency folders ignored</span>
        </div>
      )}
      {p.query.trim() ? (
        <div className="results" data-testid="search-results">
          <div className="panel-sub">{p.matches.length} result{p.matches.length === 1 ? '' : 's'} for “{p.query}”</div>
          {p.matches.map((n) => (
            <div key={n.id} className="row result" onClick={() => p.onPickMatch(n.id)} data-testid="search-result" role="button" tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); p.onPickMatch(n.id); } }}>
              <span className="kdot" style={{ background: NODE_STYLE[n.kind].css }} />
              <span className="name">{n.name}</span><span className="muted small path">{n.file}{n.line ? `:${n.line}` : ''}</span>
            </div>
          ))}
        </div>
      ) : p.tree ? (
        <div className="tree" data-testid="tree" role="tree" aria-label="Project files">
          {p.folderFilter && <div className="chip" onClick={() => p.onFolderFilter(null)}>Folder filter: {p.folderFilter} ✕</div>}
          {p.tree.children?.map((c) => <Row key={c.path} node={c} depth={0} p={p} open={open} toggle={toggle} />)}
        </div>
      ) : <div className="muted pad">Open a project to see its files.</div>}
    </div>
  );
}
