# Contributing to CodeScope

Thanks for helping! The most valuable contributions are **small reproductions of wrong or missing relationships**.

## Setup
Node.js 22.18+ and npm.
```
npm install
npm run typecheck && npm test      # fast unit tests
npm run test:e2e                   # headless-browser UI tests (needs: npx playwright-core install chromium)
npm start                          # build + launch the desktop app
```

## Before you send a pull request
```
npm run typecheck && npm test      # must pass (includes the privacy / security hygiene guard)
npm run test:e2e                   # if you touched the UI
```

## Ground rules
1. **Honesty over coverage.** An edge is `STATIC` only if the source code proves it. Anything estimated is `INFERRED` and `certain: false`. If you cannot decide, do not draw an edge: list it in `unresolvedCalls`.
2. **Never execute scanned code.** The analyzer only parses. Scanning is read-only and stays inside the selected folder.
3. **The renderer is untrusted.** Do not add IPC that accepts paths, shell commands or URLs from it. Extend `src/main/ipc.ts` (Electron-free, unit-tested) and keep the preload surface tiny.
4. **No network, no telemetry, no secrets.** `test/hygiene.test.ts` fails if network-capable code, personal paths, e-mails or credentials are added.
5. **Colors must carry meaning.** Anything new in the graph needs a legend entry (`src/renderer/graph/visuals.ts`) and must not rely on color alone.
6. **Every analysis change needs a test** in `test/capabilities.test.ts` that fails without the change.

## Layout
`src/core` analyzer (UI-independent) · `src/main` Electron + worker · `src/renderer` React UI · `src/renderer/graph` camera, layout, WebGL and 2D views.

## Adding support for a language
Implement the same `AnalysisResult` shape (`src/core/types.ts`). The UI only consumes that shape.
