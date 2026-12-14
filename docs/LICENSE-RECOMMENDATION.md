# License recommendation

> **Status: MIT chosen by the project owner (13 Dec 2026).** The copyright holder name in `LICENSE` is set to **Arvin Rahmani** as requested by the owner. Nothing here is legal advice.

## Options compared

| | **MIT** | **Apache-2.0** |
|---|---|---|
| Length / readability | ~170 words, very easy | ~4 000 words, more formal |
| Permissions | use, copy, modify, merge, publish, sell | same |
| Patent rights | Not mentioned (implicit at best) | **Explicit patent grant** from every contributor, with termination if someone sues over the code |
| Contributions | No rule; people usually assume "inbound = outbound" | **Section 5**: contributions are under the same license unless stated otherwise |
| Attribution duties | Keep the copyright + license text | Keep license, mark changed files, keep the `NOTICE` file |
| Trademark | Silent | Explicitly grants **no** trademark rights |
| Ecosystem fit | Same as React, three.js, Electron, esbuild | Same as TypeScript, Playwright |
| Compatibility | Compatible with almost everything (GPL-2.0/3.0, Apache-2.0) | Compatible with GPL-3.0, **not** with GPL-2.0-only |

## Recommendation

**MIT**, because CodeScope is a small developer tool whose adoption benefits most from the lowest possible friction, and all of its important
dependencies are MIT or Apache-2.0 (both compatible with an MIT project). Choose **Apache-2.0** instead if you expect corporate contributors or want
the explicit patent grant and trademark clause. Either is defensible; do not mix them.

## Third-party compatibility check (what could be verified)

See `THIRD_PARTY_NOTICES.md` for the table. Summary:

- **Runtime (shipped inside the app):** `typescript` (Apache-2.0 — verified from its `package.json`), React and React-DOM (MIT — verified), three.js (MIT — *not installable in the audit environment, unverified*),
  Electron itself (MIT, and it redistributes Chromium and other components under their own licenses — *unverified here*).
- **Build/test only (not shipped):** esbuild (MIT, verified), Playwright (Apache-2.0, verified), electron-builder (MIT, unverified), type packages (MIT).
- **No GPL/AGPL/LGPL dependency was found among the packages that could be inspected.** The packages that could not be inspected must be checked with
  `npx license-checker --production --summary` after `npm install` (and before the first release).

## Practical consequences of either choice

1. Keep `LICENSE` in the repository **and** in the installer (`electron-builder` is configured to copy it, plus `THIRD_PARTY_NOTICES.md`, next to the app).
2. Electron's own `LICENSE.electron.txt` and `LICENSES.chromium.html` are produced by the packager and **must not be deleted** from the installed app.
3. Bundled MIT code (React, three.js) must keep its notice: the build writes `main.js.LEGAL.txt` next to the renderer bundle for exactly this reason.
4. If Apache-2.0 is chosen, add a `NOTICE` file and keep the notices of the Apache-licensed dependencies (TypeScript) in it.

## Decisions

- [x] MIT or Apache-2.0? — **MIT** (owner decision).
- [x] Copyright holder line ? **Arvin Rahmani** (owner-confirmed).
