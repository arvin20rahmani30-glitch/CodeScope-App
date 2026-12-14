import { PROJECT_LINKS } from '../projectLinks.ts';

interface Props { onExternal: (url: string) => void }

export function Community({ onExternal }: Props) {
  return (
    <section className="community-panel" aria-label="GitHub community">
      <div className="community-hero">
        <div className="community-icon">GH</div>
        <div className="community-eyebrow">PROJECT COMMUNITY</div>
        <h2>CodeScope on GitHub</h2>
        <p>The official project home for source code, release information, bug reports and feature ideas.</p>
      </div>
      <div className="community-status">
        <span className="community-status-dot" />
        <div>
          <b>Official GitHub repository</b>
          <small>Open the official CodeScope repository to browse source code, releases and community activity when it is publicly available.</small>
        </div>
      </div>
      <div className="community-actions">
        <button className="community-primary" disabled={!PROJECT_LINKS.repository} onClick={() => onExternal(PROJECT_LINKS.repository)}>Open CodeScope on GitHub ↗</button>
        <button disabled={!PROJECT_LINKS.issues} onClick={() => onExternal(PROJECT_LINKS.issues)}>Report a bug or suggest an idea ↗</button>
        <button disabled={!PROJECT_LINKS.releases} onClick={() => onExternal(PROJECT_LINKS.releases)}>View releases ↗</button>
      </div>
      <div className="community-note">
        <b>Community guidelines</b>
        <ol>
          <li>Describe the issue or idea clearly.</li>
          <li>Include steps to reproduce bugs when possible.</li>
          <li>Never post passwords, access tokens, private keys or personal information.</li>
        </ol>
      </div>
      <div className="community-privacy">Code analysis stays on this computer. CodeScope does not upload project source files.</div>
    </section>
  );
}
