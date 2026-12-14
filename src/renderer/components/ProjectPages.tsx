import { PROJECT_LINKS } from '../projectLinks.ts';

interface Props { onExternal: (url: string) => void }

export function ProjectAbout({ onExternal }: Props) {
  return (
    <section className="project-page">
      <div className="page-hero">
        <span className="page-kicker">ABOUT THE PROJECT</span>
        <div className="page-mark">&lt;/&gt;</div>
        <h2>Understand your codebase.</h2>
        <p>CodeScope turns JavaScript and TypeScript projects into an interactive map, helping developers explore files, symbols and the relationships between them.</p>
        <span className="page-version">CODESCOPE · VERSION 0.5.2 · PREVIEW</span>
      </div>
      <div className="page-section">
        <h3>What you can do</h3>
        <div className="feature-grid">
          <article><b>Explore structure</b><p>Browse project files, functions, classes and other code symbols.</p></article>
          <article><b>See connections</b><p>Navigate the relationships discovered by static analysis.</p></article>
          <article><b>Investigate details</b><p>Search the codebase, filter the graph and inspect source references.</p></article>
          <article><b>Work locally</b><p>Project analysis runs on your computer; source files are not uploaded by CodeScope.</p></article>
        </div>
      </div>
      <div className="page-section page-actions">
        <div><h3>Project home</h3><p>Visit the public GitHub repository for source code, releases, issues and project updates.</p></div>
        <button disabled={!PROJECT_LINKS.repository} onClick={() => onExternal(PROJECT_LINKS.repository)}>Open GitHub repository ↗</button>
      </div>
    </section>
  );
}

export function ProjectFeedback({ onExternal }: Props) {
  return (
    <section className="project-page">
      <div className="page-hero feedback-hero">
        <span className="page-kicker">USER FEEDBACK</span>
        <div className="page-mark">✦</div>
        <h2>Help shape CodeScope.</h2>
        <p>Found a problem, have an idea, or want to suggest an improvement? User feedback helps guide future versions.</p>
      </div>
      <div className="page-section">
        <h3>What would you like to share?</h3>
        <div className="feedback-grid">
          <article><b>Bug report</b><p>Describe something that did not work as expected.</p></article>
          <article><b>Feature idea</b><p>Suggest a capability that would make CodeScope more useful.</p></article>
          <article><b>General feedback</b><p>Share your experience and ideas for improvement.</p></article>
        </div>
      </div>
      <div className="page-section page-actions">
        <div><h3>Send feedback</h3><p>Open the public GitHub Issues page to report a bug or suggest an improvement.</p></div>
        <button disabled={!PROJECT_LINKS.issues} onClick={() => onExternal(PROJECT_LINKS.issues)}>Open feedback on GitHub ↗</button>
      </div>
      <p className="page-privacy">Do not include passwords, access tokens, private keys or personal information in bug reports.</p>
    </section>
  );
}
