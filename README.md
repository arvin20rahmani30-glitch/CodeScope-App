# CodeScope

**Explore a JavaScript / TypeScript codebase as an interactive map — and always know how sure each connection is.**

> **Project status: 0.5.2 — release candidate.** CodeScope is a Windows desktop application for read-only static analysis and interactive code visualization. TypeScript validation, 15 browser UI tests, the Electron smoke test, 11 hygiene tests, and the dependency audit (0 reported vulnerabilities) have passed. The latest full unit-test run passed 77/80; three symlink tests could not create links because this Windows session lacks symlink privileges. Fresh Windows installer and portable builds have been generated from this candidate. The source code is published in this public GitHub repository, and version 0.5.2 is available as a GitHub prerelease.

![CodeScope 0.5.2 — real Windows desktop application and bundled sample](docs/screenshot-overview.png)

## What it is and what problem it solves

Large codebases are hard to hold in your head: which file imports which, who calls this function, which component renders which? CodeScope scans a project folder **read-only**, parses the source (never running it), and shows files, functions, classes and their relationships as a navigable graph with a details panel, search, filters and source previews.

Most graph tools draw every line as if it were fact. CodeScope labels each relationship with **how it is known**, so you can tell what the code proves from what is only a good guess.

## Main capabilities

- Scan a local folder (JavaScript, TypeScript, JSX/TSX, and the `<script>` part of Vue/Svelte files).
- Files, functions, arrow functions, nested functions, classes, methods and object-literal members, with JSDoc descriptions and `file:line` locations.
- Relationships: `imports`, `re-exports`, `calls`, `instantiates` (`new`), `extends`, JSX `renders`, `references` (function/class passed as a value), `contains`.
- Understands CommonJS and ES modules, `tsconfig`/`jsconfig` path aliases, local workspace packages, `.gitignore`.
- Interactive 3D graph (WebGL) with an automatic 2D fallback; arrowheads show direction; selection, search (Ctrl+K), filters, N-hop focus.
- Details panel: description, location, incoming/outgoing relationships with evidence badges and reasons, unresolved calls, diagnostics, source preview.
- A built-in **Legend** tab explaining every shape, color, line style and evidence label.
- Project scanning and analysis stay local: no source code is uploaded and no telemetry is collected.
- The **Connect** tab provides GitHub-related shortcuts. GitHub sign-in and source-code upload are not implemented; analysis remains local. The app does not perform GitHub OAuth, upload source code, or run a background updater.

## STATIC, INFERRED and RUNTIME

Every relationship carries an **evidence** label and a **certain / uncertain** flag:

| Evidence | Meaning | How it is drawn |
|---|---|---|
| **STATIC** | Directly supported by source-code analysis (e.g. an import statement, a direct call to a known function, `const x = new A(); x.run()`). | Solid line when certain. |
| **STATIC · uncertain** | Derived from the source, but the real target may differ at runtime (e.g. a parameter typed `A` could receive a subclass that overrides the method). | **Dashed amber** line. |
| **INFERRED** | Estimated, **not** verified: a method name matches exactly one method in the project while the receiver's type is unknown. Built-in method names (`get`, `has`, `toString`, …) are never guessed. | **Dashed amber** line, labelled `INFERRED · uncertain`. |
| **RUNTIME** | Would mean "observed while the program ran". **Not implemented.** CodeScope never executes your code, so it never produces or shows RUNTIME data. | — |

If a relationship cannot be established reliably, it is **not drawn**; it is listed as an *unresolved call* with the reason. Static analysis cannot prove what happens at runtime: an edge shows that the code *refers to* something, not that it was executed.

## How scanning and analysis work

1. **Scan** (`src/core/scanner.ts`): walks the chosen folder read-only. It skips `node_modules`, `.git`, `dist`, `build`, `.venv`, `__pycache__` and anything matched by `.gitignore`; never follows symlinks; never leaves the folder; skips files over 1 MB (and tells you); limits file count and nesting depth.
2. **Resolve** (`src/core/resolve.ts`): maps import specifiers to scanned files — relative paths, `tsconfig` `paths`/`baseUrl`/`extends`, local `package.json` workspaces.
3. **Analyze** (`src/core/analyzer.ts`): parses every file with the TypeScript parser (parse only — no type-checking, no code execution), collects declarations, imports/exports, then resolves calls, JSX usage, references and inheritance. A broken or pathological file produces a diagnostic and never aborts the run.
4. **Visualize** (`src/renderer`): a force-directed 3D layout, rendered with Three.js (WebGL) or a 2D canvas fallback.

Analysis runs in a worker thread so the application window stays responsive.

## Install and run (development)

Requirements: **Node.js 22.18 or newer** and npm. On Windows, Windows 10/11.

```bash
npm ci
npm start
```

In the app choose **Open sample** (bundled projects) or **Open project…** to pick a folder. Try `samples/react-app` to see JSX and alias handling.

Command line (no UI): `node src/cli.ts <folder> [--json out.json]`.

## Build a Windows installer

```bash
npm run package:win
```

Produces an installer and a portable `.exe` in `release/`. The Windows executables are **unsigned**, so Windows SmartScreen may warn.

## Testing

```bash
npm run typecheck
npm test
npm run test:e2e
npm run test:electron
npm audit
```

Latest release-candidate checks on Windows:

- TypeScript validation: passed.
- Browser UI tests: **15/15 passed**.
- Hygiene tests: **11/11 passed**.
- Electron smoke test: **1/1 passed**.
- Full unit tests: **77/80 passed**; three symlink tests could not create symlinks because this Windows session returned `EPERM`. They still need a Windows environment with symlink privileges.
- Dependency audit: **0 reported vulnerabilities** across 303 dependency entries.
- Fresh Windows installer and portable EXE were generated from this candidate. The unpacked app was previously launched successfully; the refreshed portable build still needs a clean launch check.

There is no linter configured yet. The three symlink tests remain an environment-limited verification gap.

`test/hygiene.test.ts` guards the repository against personal paths, e-mails and secrets; renderer network calls; weak CSP; and unsafe Electron settings.

## Architecture

```
src/core        scanner, resolver, analyzer, graph model, safe source reader   (UI-independent, no Electron)
src/shared      the typed API between main process and UI
src/main        Electron main process, preload bridge, analysis worker, IPC handlers
src/renderer    React UI; graph/ = camera math, force layout, WebGL view, 2D view, arrowheads
samples/        small real projects used by the tests and for trying the app
test/           unit tests, browser UI tests (e2e/), Electron smoke test (electron/)
```

## Security and privacy

- Electron: `contextIsolation`, `sandbox`, no `nodeIntegration`, no `<webview>`, strict Content-Security-Policy (`connect-src 'none'`), navigation / new windows / permission prompts denied, renderer network requests blocked, IPC accepted only from the app's own window.
- The UI cannot choose which folder is scanned (native dialog or bundled sample only). Source previews are limited to files found by the scan and confined to the project folder.
- Scanned code is **never executed**. Scanning is read-only.
- Report vulnerabilities as described in [`SECURITY.md`](SECURITY.md).

## Supported languages and limitations

Supported: JavaScript, TypeScript, JSX, TSX (`.js .jsx .mjs .cjs .ts .tsx .mts .cts`), Vue/Svelte `<script>` blocks. **Not supported:** Python, Java, C#, Go, etc.; Vue/Svelte templates; CSS.

Limitations:
- No real type inference (generics, unions, return types, dynamic dispatch). Method calls on values of unknown type are `INFERRED`, ambiguous, or unresolved.
- Dependency injection containers, event emitters, `eval`, dynamic `require(variable)` and framework conventions are invisible.
- Interfaces and type aliases are not nodes.
- The whole analysis result is held in memory and sent to the UI at once; there is no cancel button and no incremental re-scan.
- Very large graphs become dense; projects above ~2 500 nodes start with files only (enable symbols in *Filters*).
- Performance figures are machine-dependent and should be treated as approximate, not a guarantee.

## Roadmap (plans, not features)

- Free parsed trees early, cache results, cancel button, incremental re-scan.
- Clustering / level-of-detail for large graphs; 2D hierarchical layout option.
- Optional "precise mode" using the TypeScript type checker to turn more `INFERRED` edges into `STATIC`.
- Impact analysis, circular-dependency and unused-export detection, path finder between two nodes.
- Export to Mermaid / SVG / JSON; "open in editor"; CLI mode for CI.
- More languages through additional analyzers.
- A separate, explicit, opt-in runtime-observation mode that would produce genuine `RUNTIME` evidence. **Not started.**

## Known issues

- Three unit tests that create symlinks could not run successfully in this Windows session because Windows returned `EPERM`.
- The Windows installer and portable executable are unsigned.
- `INFERRED` edges can be numerous in method-heavy libraries; use *Filters → Certain only*.
- No linter is configured.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Please never label a guess `STATIC`, never execute scanned code, and keep the renderer untrusted.

## License

MIT. Copyright © 2026 Arvin Rahmani. See [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for terms and third-party notices.

---

**Current release:** 0.5.2 · **Publication:** public source repository and GitHub prerelease v0.5.2 · **Repository:** https://github.com/arvin20rahmani30-glitch/CodeScope-App · **Feedback:** GitHub Issues
