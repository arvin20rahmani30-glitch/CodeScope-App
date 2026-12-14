# Third-party notices

CodeScope includes or bundles third-party software. The notices below are based on the package manifest, generated bundle notice, and files produced by the Windows packager.

## Components

| Component | How it is used | License / notice |
|---|---|---|
| TypeScript 5.9.3 | Shipped dependency used by the static analyzer parser | Apache-2.0; see the TypeScript package license and upstream notices. |
| React, React DOM, Scheduler | Bundled into the renderer | MIT; copyright Meta Platforms, Inc. and affiliates. The generated bundle notice is included in the application build output. |
| Electron | Desktop runtime | MIT; the Windows package includes `LICENSE.electron.txt`. |
| Chromium and bundled Electron components | Included by Electron | See `LICENSES.chromium.html` in the packaged Windows application. |
| Three.js | Bundled graph renderer | MIT; retain the upstream license notice when redistributing the bundled application. |
| esbuild | Build tooling; not shipped as a separate runtime dependency | MIT. |
| electron-builder | Packaging tooling; not shipped as a separate runtime dependency | MIT. |
| Playwright Core | Test tooling; not shipped as a separate runtime dependency | Apache-2.0. |

## Where to find bundled notices

- Renderer bundle notices are emitted in the build output as `dist/renderer/*.LEGAL.txt`.
- The Windows unpacked application contains `LICENSE.electron.txt` and `LICENSES.chromium.html` alongside the application executable.
- The TypeScript license is available in `node_modules/typescript/LICENSE.txt` in a development checkout and is covered by the Apache-2.0 license.

The dependency inventory generated during this release check is intentionally not included: it contained machine-specific absolute paths. Review the upstream license files and packaged notices when redistributing or modifying bundled dependencies.

This file is an inventory aid, not legal advice. Preserve all upstream copyright and license notices when redistributing third-party components.
