# Changelog

## 0.5.2 — Windows packaging and documentation alignment
**Changed**
- Embed the official CodeScope Windows icon and product/version metadata into the packaged application executable before creating the installer and portable build.
- Update the Windows packaging script so future builds repeat the icon/metadata embedding step.
- Install and launch the 0.5.2 application locally; refresh the desktop and Start Menu shortcut icon targets.
- Align project documentation and release checklist with the actual 0.5.2 state and verified test results.

**Validation**
- TypeScript validation passed.
- Browser UI tests: 15/15 passed.
- Hygiene tests: 11/11 passed.
- Electron smoke test: 1/1 passed.
- Latest full unit-test run: 77/80 passed; three symlink tests require Windows symlink privileges.
- Windows installer and portable executable produced; installed application launch verified.
- Executables remain unsigned. GitHub publication has not happened.

## 0.5.0 — visual identity and project links
**Changed**
- Replaced the previous CodeScope mark and Windows icon with the new code-network identity.
- Refreshed the installer header and sidebar artwork.
- Added GitHub, Updates, Feedback and Contact actions; official destinations remain disabled until the owner configures the repository URL and contact email.
- Added a main-process allowlist for user-initiated GitHub and mailto links; local source scanning remains offline.
- Removed outdated documentation screenshots and refreshed implementation notes.

**Validation**
- Browser UI tests 15/15, hygiene tests 11/11 and Electron smoke test 1/1 passed. Full unit tests 77/80 because three symlink tests need Windows symlink privileges.

## 0.3.0 — pre-release audit
**Fixed**
- A single pathological file (e.g. a generated 30 000-term expression) crashed the whole analysis with `RangeError`; each file is now isolated and reported as a diagnostic.
- Nodes could be hidden behind floating panels and could not be clicked; filters and legend now live in side-panel tabs.
- Opening a folder without analysable code showed the welcome card; it now explains what was found.
- Files over the size limit and unfollowed symlinks were skipped silently; they are now reported.
- Low-contrast text (snippet line numbers, disabled rows) raised to WCAG AA.
**Changed**
- Calls on built-in method names (`get`, `has`, `toString`, …) on unknown receivers are no longer guessed (removed ~24% of INFERRED edges on a large TypeScript library).
- Source previews are restricted to files discovered by the scan (no `.env`, keys or unscanned files).
**Added**
- Legend tab, direction arrowheads, distinct 3D shape for methods, keyboard access and accessible names, reduced-motion support.
- Security hardening for Electron (global sandbox, `<webview>` blocked, network schemes blocked, stricter CSP) — **not yet run in Electron**.
- `test/hygiene.test.ts`, `test/robustness.test.ts`, license recommendation, third-party notices, release checklist, dependency-audit CI job.

## 0.2.0
**Analysis accuracy** (found by a review that tried 15 common real-world constructs; only 4 worked in 0.1.0, all 15 now do)
- tsconfig/jsconfig `paths` + `baseUrl` + `extends`, and local workspace packages (`@org/pkg`, subpaths, `dist` → `src`).
- JSX components → new relationship `renders`.
- Functions/classes passed as values (callbacks, handlers, props, registrations) → new relationship `references`.
- Object-literal members (`api.fetchUser()`), nested named functions, `memo/forwardRef/useCallback` wrappers.
- Light type hints: `new X()`, type annotations, constructor parameter properties, `this.x = new X()`. Annotation-based edges are `STATIC` but uncertain (the runtime object may be an override).
- `import x = require()`, Vue/Svelte `<script>` blocks (template not analysed).
- `.gitignore` support (root and nested).
- Behaviour change: calls on a `new`-created variable are now certain `STATIC` instead of `INFERRED`.
**Fixes**: files whose name starts with `..` were wrongly rejected by the path guard.
**Project**: MIT license, CI (Windows + Linux), release workflow, contribution docs, Electron smoke test.

## 0.1.0
First version: scanner, static analyzer, graph model, Electron + React + Three.js UI with 2D fallback.
