# Release checklist — CodeScope 0.5.2

This checklist records the release-candidate state verified on the owner's Windows laptop. A checked item means it was actually completed. GitHub publication has not happened.

## A. Owner decisions

- [x] MIT license selected.
- [x] Copyright-holder wording approved: `Copyright (c) 2026 Arvin Rahmani`.
- [ ] Approve the Windows application ID `dev.codescope.app`; avoid changing it after distribution.
- [ ] Confirm the public package author identity; do not expose additional personal details without approval.
- [x] Personal contact email is not configured in the app; GitHub Issues is the feedback channel.
- [x] Public GitHub repository created: https://github.com/arvin20rahmani30-glitch/CodeScope-App.
- [x] In-app Repository, Updates and Feedback destinations point to the public repository, Releases and Issues pages.

## B. Source and validation

- [x] TypeScript validation passed on this candidate.
- [x] Browser UI tests: 15/15.
- [x] Electron smoke test: 1/1.
- [x] Hygiene tests: 11/11.
- [ ] Full `npm test`: latest run 77/80. Three tests could not create symlinks because Windows returned `EPERM`; rerun on a Windows environment with symlink privileges.
- [x] `npm audit --json`: 0 reported vulnerabilities (303 dependency entries).
- [x] Windows installer and portable executable rebuilt from this candidate; packaging process exited with code 0.
- [ ] Launch-test the refreshed portable executable and installer on a clean Windows profile.
- [ ] Owner to open one of their own small projects and review the resulting analysis.
- [ ] Uninstall and verify clean removal.
- [ ] Check SmartScreen behaviour on a clean Windows profile. The installer is unsigned.
- [ ] Inspect DevTools console and CSP messages in a development build.

## C. Repository hygiene

- [x] `.gitignore` excludes `node_modules`, `dist`, `release`, logs, local environment files, keys and generated screenshots.
- [x] Screenshot referenced by README exists at `docs/screenshot-overview.png`.
- [x] Required project documents exist: LICENSE, CONTRIBUTING.md, SECURITY.md, THIRD_PARTY_NOTICES.md.
- [ ] Review staged file list before first commit; do not include `node_modules`, `dist`, `release`, secrets, logs or temporary files.
- [ ] Confirm no personal information is present in public metadata or documentation.

## D. GitHub publication

- [x] Repository exists and is public.
- [ ] Confirm repository is still empty or reconcile any owner-created files before first push.
- [ ] Review first-commit contents and commit message.
- [ ] Push source files only after the owner gives final publication approval.
- [ ] Verify GitHub Actions on the public repository.
- [ ] Enable private vulnerability reporting, Dependabot alerts and branch protection where appropriate.

## E. First Windows release

- [ ] Choose and create the release tag for version 0.5.2.
- [x] Fresh installer and portable executable generated.
- [x] SHA-256 checksums generated in `SHA256SUMS.txt`.
- [ ] Attach the installer, portable executable and checksums to the GitHub Release.
- [ ] Test downloads from the GitHub Release page.
- [ ] Clearly state that the executables are unsigned and SmartScreen may warn.

## Current release facts

- App version: **0.5.2**.
- Candidate folder: `CodeScope-Release-Candidate-0.5.2`.
- Public source ZIP: `CodeScope-0.5.2-Public-Source.zip` (refreshed separately from this candidate).
- Windows artifacts: `release/CodeScope Setup 0.5.2.exe` and `release/CodeScope 0.5.2.exe`.
- TypeScript: passed.
- Browser UI: 15/15 passed.
- Electron smoke: 1/1 passed.
- Hygiene: 11/11 passed.
- Full unit tests: 77/80; three symlink tests blocked by Windows `EPERM`.
- Dependency audit: 0 reported vulnerabilities.
- Publication: not yet committed or released on GitHub.
- Repository: https://github.com/arvin20rahmani30-glitch/CodeScope-App.
