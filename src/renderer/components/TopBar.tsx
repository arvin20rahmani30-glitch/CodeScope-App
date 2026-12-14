import type { RefObject } from 'react';
import type { ProjectInfo } from '../../shared/api.ts';
import { PROJECT_LINKS } from '../projectLinks.ts';

export type Status = { kind: 'idle' | 'working' | 'done' | 'error'; text: string };

interface Props {
  project: ProjectInfo | null;
  status: Status;
  query: string;
  searchRef: RefObject<HTMLInputElement | null>;
  busy: boolean;
  onQuery: (q: string) => void;
  onSubmitSearch: () => void;
  onOpen: () => void;
  onOpenSample: () => void;
  onScan: () => void;
  onExternal: (url: string) => void;
}

export function TopBar(p: Props) {
  return (
    <header className="topbar">
      <div className="brand"><img className="brand-mark" src="codescope-mark.svg" alt="" /><span className="brand-name">CodeScope</span></div>
      <div className="project" data-testid="project-name" title={p.project?.rootPath ?? ''}>
        {p.project ? <>{p.project.name}{p.project.isSample && <span className="tag sample">sample project</span>}</> : <span className="muted">No project open</span>}
      </div>
      <div className="actions">
        <button data-testid="btn-open" onClick={p.onOpen} disabled={p.busy}>Open project…</button>
        <button data-testid="btn-open-sample" className="ghost" onClick={p.onOpenSample} disabled={p.busy}>Open sample</button>
        <button data-testid="btn-scan" className="primary" onClick={p.onScan} disabled={!p.project || p.busy}>Scan project</button>
      </div>
      <nav className="project-links" aria-label="Project links">
        <button className="link-button" disabled={!PROJECT_LINKS.repository} title={PROJECT_LINKS.repository ? 'Open official GitHub repository' : 'Available after the official repository is published'} onClick={() => p.onExternal(PROJECT_LINKS.repository)}>GitHub</button>
        <button className="link-button" disabled={!PROJECT_LINKS.releases} title={PROJECT_LINKS.releases ? 'View releases and updates' : 'Connected after GitHub publication'} onClick={() => p.onExternal(PROJECT_LINKS.releases)}>Updates</button>
        <button className="link-button" disabled={!PROJECT_LINKS.issues} title={PROJECT_LINKS.issues ? 'Report a bug or request a feature' : 'Connected after GitHub publication'} onClick={() => p.onExternal(PROJECT_LINKS.issues)}>Feedback</button>
        <button className="link-button" disabled={!PROJECT_LINKS.contact} title={PROJECT_LINKS.contact ? 'Contact the project owner' : 'Contact email has not been configured'} onClick={() => p.onExternal(PROJECT_LINKS.contact)}>Contact</button>
      </nav>
      <input
        ref={p.searchRef} data-testid="search" aria-label="Search files, functions and classes" className="search" placeholder="Search files, functions, classes…  (Ctrl+K)"
        value={p.query} onChange={(e) => p.onQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') p.onSubmitSearch(); if (e.key === 'Escape') p.onQuery(''); }}
      />
      <div className={`status ${p.status.kind}`} data-testid="status" role="status">
        <span className="dot" />{p.status.text}
      </div>
    </header>
  );
}
