import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CodeGraph } from '../core/graph.ts';
import type { SourceRef } from '../core/types.ts';
import type { ProjectInfo, ScanPayload } from '../shared/api.ts';
import { Details } from './components/Details.tsx';
import { Community } from './components/Community.tsx';
import { ProjectAbout, ProjectFeedback } from './components/ProjectPages.tsx';
import type { SnippetState } from './components/Details.tsx';
import { Explorer } from './components/Explorer.tsx';
import { FilterPanel } from './components/FilterPanel.tsx';
import { GraphPane } from './components/GraphPane.tsx';
import { Legend } from './components/Legend.tsx';
import { TopBar } from './components/TopBar.tsx';
import type { Status } from './components/TopBar.tsx';
import { defaultFilters } from './filters.ts';
import type { Filters } from './filters.ts';

interface Loaded { payload: ScanPayload; graph: CodeGraph }
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function App() {
  const api = window.codescope;
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle', text: 'Idle — open a project' });
  const [working, setWorking] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>(defaultFilters());
  const [snippet, setSnippet] = useState<SnippetState | null>(null);
  const [showDiag, setShowDiag] = useState(false);
  const [tab, setTab] = useState<'files' | 'filters' | 'legend' | 'community' | 'about' | 'feedback'>('files');
  const [renderPref, setRenderPref] = useState<'auto' | '2d'>(new URLSearchParams(location.search).get('renderer') === '2d' ? '2d' : 'auto');
  const [focusReq, setFocusReq] = useState<{ id: string; n: number } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => api.onProgress((p) => {
    setStatus({ kind: 'working', text: p.phase === 'scanning' ? `Scanning… ${p.done} files found` : `Analyzing… ${p.done}${p.total ? `/${p.total}` : ''} files` });
  }), [api]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
      else if (e.key === 'Escape' && document.activeElement !== searchRef.current) setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const runScan = useCallback(async () => {
    setWorking(true); setStatus({ kind: 'working', text: 'Scanning project…' });
    setSnippet(null); setSelectedId(null); setQuery('');
    try {
      const payload = await api.scan();
      const graph = new CodeGraph(payload.analysis.nodes, payload.analysis.edges);
      setLoaded({ payload, graph });
      setFilters(defaultFilters(payload.analysis.nodes.length));
      const s = payload.analysis.stats;
      const warn = payload.analysis.diagnostics.filter((d) => d.severity !== 'info').length;
      setStatus({ kind: 'done', text: `Done · ${payload.scan.analyzableCount} files · ${payload.analysis.nodes.length} nodes · ${payload.analysis.edges.length} edges (${s.uncertainEdges} uncertain)${warn ? ` · ${warn} warnings` : ''} · ${payload.durationMs} ms` });
    } catch (e) {
      setStatus({ kind: 'error', text: `Scan failed: ${msg(e)}` });
    } finally { setWorking(false); }
  }, [api]);

  const open = useCallback(async (fn: () => Promise<ProjectInfo | null>) => {
    try {
      const p = await fn();
      if (!p) return;
      setProject(p);
      await runScan();
    } catch (e) { setStatus({ kind: 'error', text: `Cannot open project: ${msg(e)}` }); }
  }, [runScan]);

  const graph = loaded?.graph ?? null;
  const analysis = loaded?.payload.analysis ?? null;

  const filtered = useMemo(() => {
    if (!graph) return { nodes: [], edges: [] };
    return graph.filter({
      nodeKinds: filters.nodeKinds, edgeKinds: filters.edgeKinds, evidence: filters.evidence, certainOnly: filters.certainOnly,
      filePrefixes: filters.folder ? [`${filters.folder}/`] : undefined,
      focus: selectedId && filters.focusDepth > 0 ? { nodeId: selectedId, depth: filters.focusDepth } : undefined,
    });
  }, [graph, filters, selectedId]);

  const matches = useMemo(() => (graph && query.trim() ? graph.search(query, undefined, 200) : []), [graph, query]);
  const matchIds = useMemo(() => (matches.length || query.trim() ? new Set(matches.map((m) => m.id)) : null), [matches, query]);

  const select = useCallback((id: string | null, focus = false) => {
    setSelectedId(id);
    if (id && focus) setFocusReq((r) => ({ id, n: (r?.n ?? 0) + 1 }));
  }, []);

  const openRef = useCallback(async (ref: SourceRef) => {
    try { setSnippet({ ref, snippet: await api.readSource(ref.file, ref.line) }); }
    catch (e) { setSnippet({ ref, error: msg(e) }); }
  }, [api]);

  const selectedNode = selectedId && graph ? graph.getNode(selectedId) : undefined;
  const warnings = analysis ? analysis.diagnostics.filter((d) => d.severity !== 'info') : [];
  const notes = analysis ? analysis.diagnostics.filter((d) => d.severity === 'info') : [];

  return (
    <div className="app">
      <TopBar
        project={project} status={status} query={query} searchRef={searchRef} busy={working}
        onQuery={setQuery} onSubmitSearch={() => { if (matches[0]) select(matches[0].id, true); }}
        onOpen={() => void open(() => api.openFolder())} onOpenSample={() => void open(() => api.openSample())} onScan={() => void runScan()}
        onExternal={(url) => { if (url) void api.openExternal(url).catch((e) => setStatus({ kind: 'error', text: `Could not open link: ${msg(e)}` })); }}
      />
      <div className="body">
        <aside className="panel left">
          <div className="tabs" role="tablist" aria-label="Side panel">
            {([['files', 'Files'], ['filters', 'Filters'], ['legend', 'Legend'], ['community', 'Connect'], ['about', 'About'], ['feedback', 'Feedback']] as const).map(([id, label]) => (
              <button key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`tabpanel-${id}`} data-testid={`tab-${id}`} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>
          <div role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`} className="tabpanel">
            {tab === 'files' && (
              <>
                <Explorer
                  tree={loaded?.payload.scan.tree ?? null}
                  hasFile={(path) => !!graph?.getNode(`file:${path}`)}
                  selectedFile={selectedNode?.kind === 'file' ? selectedNode.file : null}
                  folderFilter={filters.folder} onFolderFilter={(folder) => setFilters((f) => ({ ...f, folder }))}
                  onSelectFile={(path) => select(`file:${path}`, true)}
                  query={query} matches={matches} onPickMatch={(id) => select(id, true)}
                  summary={analysis && loaded ? { files: loaded.payload.scan.analyzableCount, nodes: analysis.nodes.length, edges: analysis.edges.length, ignored: loaded.payload.scan.ignoredDirs.length, warnings: warnings.length, notes: notes.length } : null}
                  onShowDiagnostics={() => setShowDiag((s) => !s)}
                />
                {showDiag && (
                  <div className="diag-list" data-testid="diagnostics">
                    <div className="panel-sub">Diagnostics</div>
                    {warnings.length + notes.length === 0 && <div className="muted small pad">None.</div>}
                    {[...warnings, ...notes].map((d, i) => <div key={i} className={`diag ${d.severity}`}>{d.file ? `${d.file}${d.line ? `:${d.line}` : ''} — ` : ''}{d.message}</div>)}
                  </div>
                )}
              </>
            )}
            {tab === 'filters' && (graph ? (
              <FilterPanel filters={filters} onChange={setFilters} renderPref={renderPref} onRenderPref={setRenderPref} canFocus={!!selectedId} />
            ) : <div className="muted pad">Open a project to filter its graph.</div>)}
            {tab === 'legend' && <Legend />}
            {tab === 'community' && <Community onExternal={(url) => { if (url) void api.openExternal(url).catch((e) => setStatus({ kind: 'error', text: `Could not open link: ${msg(e)}` })); }} />}
            {tab === 'about' && <ProjectAbout onExternal={(url) => { if (url) void api.openExternal(url).catch((e) => setStatus({ kind: 'error', text: `Could not open link: ${msg(e)}` })); }} />}
            {tab === 'feedback' && <ProjectFeedback onExternal={(url) => { if (url) void api.openExternal(url).catch((e) => setStatus({ kind: 'error', text: `Could not open link: ${msg(e)}` })); }} />}
          </div>
        </aside>
        <main className="center">
          <section className="workspace-hero">
            <div className="hero-copy">
              <div className="eyebrow">EXPLORE · UNDERSTAND · BUILD</div>
              <h1>{project ? project.name : 'Your code. In a new perspective.'}</h1>
              <p>{project ? 'Explore the structure and relationships detected in this project.' : 'Open a JavaScript or TypeScript project to create an interactive map of its code.'}</p>
            </div>
            <div className="hero-orbit" aria-hidden="true"><span className="orbit-ring ring-a" /><span className="orbit-ring ring-b" /><span className="orbit-core">&lt;/&gt;</span></div>
            <div className="hero-actions">
              <span className={working ? 'live-indicator busy-live' : 'live-indicator'}><i />{working ? 'ANALYZING' : graph ? 'PROJECT MAP' : 'READY'}</span>
              <span className="hero-version">CODESCOPE · 0.5.2</span>
            </div>
          </section>
          <section className="graph-section">
            <div className="graph-heading">
              <div><span className="section-glyph">⌘</span><div><b>Project Structure &amp; Connections</b><small>{project ? project.name : 'Waiting for a project'}</small></div></div>
              <div className="graph-heading-meta"><span>{filtered.nodes.length} nodes</span><span>{filtered.edges.length} connections</span></div>
            </div>
            <div className="graph-stage">
              <GraphPane
                nodes={graph?.nodes ?? []} edges={graph?.edges ?? []} visibleNodes={filtered.nodes} visibleEdges={filtered.edges}
                selectedId={selectedId} matchIds={matchIds} focusReq={focusReq} renderPref={renderPref}
                busyText={working ? status.text : null}
                scanned={loaded ? { files: loaded.payload.scan.fileCount, ignoredDirs: loaded.payload.scan.ignoredDirs.length, truncated: loaded.payload.scan.truncated } : null} onSelect={(id) => select(id)}
              />
            </div>
            <div className="graph-footer">
              {graph ? <span data-testid="graph-stats"><span data-testid="shown-count">{filtered.nodes.length}/{graph.nodes.length} nodes · {filtered.edges.length}/{graph.edges.length} edges</span></span> : <span>Interactive code map · WebGL 3D with 2D fallback</span>}
              <button className="linklike" onClick={() => setTab('legend')} data-testid="open-legend">Open graph legend ↗</button>
            </div>
          </section>
        </main>
        <aside className="panel right">
          <Details graph={graph} analysis={analysis} selectedId={selectedId} onSelect={(id, f) => select(id, f)} onOpenRef={(r) => void openRef(r)} snippet={snippet} onCloseSnippet={() => setSnippet(null)} />
        </aside>
      </div>
      <footer className="app-footer">
        <span><i className={status.kind === 'error' ? 'footer-dot error' : 'footer-dot'} />{status.text}</span>
        <span>LOCAL ANALYSIS · NO UPLOADS</span>
        <span>CodeScope <b>0.5.2</b></span>
      </footer>
    </div>
  );
}
