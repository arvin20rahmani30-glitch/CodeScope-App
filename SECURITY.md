# Security

CodeScope scans local project folders read-only. Scanned source is never executed or uploaded, and the app collects no telemetry. Renderer network requests are blocked. The only optional external actions are user-clicked GitHub pages and a configured `mailto:` contact link; the main process validates their scheme and destination before opening the operating-system browser or mail app. There is no background updater.

## Reporting a vulnerability
Please use GitHub's **private vulnerability reporting** (Security tab → Report a vulnerability) once the official repository is published. Do not open a public issue for security problems.

## Design
- Electron: `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP, navigation and new windows denied, permissions denied.
- The renderer cannot choose which folder is scanned (native dialog or bundled sample only) and can only read project-relative source previews (path traversal, absolute paths and symlink escapes are rejected; unit-tested).
- The renderer receives six narrow typed functions. The external-link function accepts only HTTPS GitHub URLs or syntactically valid `mailto:` links; arbitrary hosts and protocols are rejected in the main process.
- Analysis runs in a worker thread and only parses source text.

## Threat model (what CodeScope protects, and what it does not)
- **Untrusted input:** the project folder you open may contain hostile files. CodeScope only *parses* them; it never executes, imports or `require`s them. Deeply nested or malformed files are bounded and reported (`test/robustness.test.ts`).
- **Untrusted renderer:** the UI process is sandboxed. It cannot choose the scanned folder, cannot read files the scan did not find as source, and cannot make arbitrary network connections (CSP `connect-src 'none'` plus a main-process request filter). A deliberate click on a configured GitHub or contact button is the only external navigation path.
- **Verification:** the Windows Electron smoke test and browser UI tests have been run locally. Three unit tests that create symlinks still require Windows symlink privileges. The installer is unsigned, so SmartScreen may warn.
- Planned hardening: Electron fuses, code signing, a committed lockfile with `npm audit` in CI.

