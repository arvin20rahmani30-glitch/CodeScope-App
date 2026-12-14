# CodeScope 0.5.2 — implementation and maintenance notes

## Current application identity
- Product name: CodeScope
- Current version: 0.5.2
- Application type: Windows desktop app built with Electron, React and Three.js.
- Visual identity: dark navy, cyan, blue and violet; code-network emblem.
- Brand assets: `assets/codescope-mark.svg`, `assets/codescope.ico`, `assets/installer-header.bmp`, and `assets/installer-sidebar.bmp`.
- Windows packaging embeds the CodeScope icon and product/version metadata in the executable before generating the installer and portable executable.

## Existing product capabilities
- Open a local project or bundled sample and scan it read-only.
- Search files, functions and classes.
- Files, Filters, Legend and Connect side-panel tabs.
- Interactive graph with the WebGL renderer and 2D fallback.
- Select nodes and inspect details, relationships, diagnostics and source previews.
- GitHub / Updates / Feedback shortcuts are present, but repository destinations remain unavailable until the official repository URL is configured.
- No personal contact address is embedded; use GitHub Issues after repository publication.

## Product boundaries and privacy
- Supported analysis inputs: JavaScript, TypeScript, JSX/TSX and Vue/Svelte script blocks.
- Static analysis only. CodeScope does not execute scanned code and does not implement runtime observation.
- Project scanning is read-only and local. No source upload, telemetry, background updater, or GitHub OAuth is implemented.
- Do not describe planned roadmap items as existing capabilities.
- Do not invent a GitHub repository URL. `src/renderer/projectLinks.ts` intentionally leaves it empty until the owner creates and approves the official repository.

## Repository and asset housekeeping
- `docs/screenshot-overview.png` is the current app overview image; keep it only as a real application screenshot, not a mockup.
- `test/e2e/screenshot-overview.png` and `test/electron/smoke-webgl.png` are test artifacts; do not delete them without checking test dependencies.
- Keep the MIT license, security policy, contribution guide, third-party notices and release checklist. They are required maintenance documents, not obsolete design drafts.
- Keep `CHANGELOG.md` historical entries; older version entries are history, not stale current-state claims.
- `node_modules`, `dist`, and `release` are local dependency/build outputs and are excluded from source publication by `.gitignore`.

## Verification status on Windows (0.5.2)
- TypeScript validation: passed.
- Browser UI tests: 15/15 passed.
- Hygiene tests: 11/11 passed.
- Electron smoke test: 1/1 passed.
- Latest full unit-test run: 77/80 passed; three symlink tests require Windows symlink privileges.
- Windows 0.5.2 installer and portable executable: built.
- Installed 0.5.2 app launch and CodeScope taskbar/shortcut icon: verified locally.
- Installer is unsigned and may trigger SmartScreen.

## Before GitHub publication
1. Owner must create and approve the official GitHub repository URL; do not publish or push without explicit approval.
2. Confirm the public contact email and decide whether it should remain visible in the repository.
3. Decide the final copyright-holder wording and confirm the `appId` / author metadata before the first public release.
4. Commit a reviewed lockfile; run dependency and production-license audits.
5. Run the full unit suite with Windows symlink privileges and verify browser/Electron tests again.
6. Review screenshots and all tracked files for private paths, personal data and build artifacts.
7. Initialize/review Git staging, create a private repository first, and publish publicly only after owner approval.
