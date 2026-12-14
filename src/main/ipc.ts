/**
 * Request handlers behind the preload bridge. Deliberately free of any `electron` import so the
 * security-relevant logic (what the renderer may ask for) is unit-testable.
 *
 * Rules enforced here:
 *  - the project root can only be set via a native folder dialog (`pickFolder`) or the bundled sample;
 *  - scan() always uses that root, never a renderer-supplied path;
 *  - readSource() only accepts a project-relative path, is confined to the root, and ONLY serves source files that the
 *    last scan discovered (so `.env`, keys or any other file in the folder can never be read through the bridge).
 */
import path from 'node:path';
import { readSourceSnippet } from '../core/sourceNav.ts';
import type { Snippet } from '../core/sourceNav.ts';
import type { AnalysisOutput, ProgressFn } from './runAnalysis.ts';
import type { ProjectInfo, Progress, Result, ScanPayload } from '../shared/api.ts';

export interface HandlerDeps {
  pickFolder(): Promise<string | null>;
  samplePath(): string;
  analyze(root: string, onProgress: ProgressFn): Promise<AnalysisOutput>;
  emitProgress(p: Progress): void;
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (e: unknown): Result<never> => ({ ok: false, error: e instanceof Error ? e.message : String(e) });

export function createHandlers(deps: HandlerDeps) {
  let current: ProjectInfo | null = null;
  let busy = false;
  let allowed: ReadonlySet<string> | null = null;

  const select = (root: string, isSample: boolean): ProjectInfo => {
    current = { name: path.basename(root) || root, rootPath: root, isSample };
    allowed = null; // a new project invalidates everything the previous scan allowed
    return current;
  };

  return {
    async openFolder(): Promise<Result<ProjectInfo | null>> {
      try {
        const picked = await deps.pickFolder();
        return ok(picked ? select(picked, false) : null);
      } catch (e) { return fail(e); }
    },
    async openSample(): Promise<Result<ProjectInfo>> {
      try { return ok(select(deps.samplePath(), true)); } catch (e) { return fail(e); }
    },
    async scan(): Promise<Result<ScanPayload>> {
      if (!current) return fail('No project folder selected. Use "Open project" first.');
      if (busy) return fail('A scan is already running.');
      busy = true;
      const started = Date.now();
      let lastEmit = 0;
      try {
        const { scan, analysis } = await deps.analyze(current.rootPath, (p) => {
          const now = Date.now();
          if (now - lastEmit >= 80) { lastEmit = now; deps.emitProgress(p); }
        });
        const { files } = scan;
        allowed = new Set(files.filter((f) => f.analyzable).map((f) => f.path));
        return ok({
          project: current,
          scan: {
            fileCount: files.length, analyzableCount: files.filter((f) => f.analyzable).length,
            ignoredDirs: scan.ignoredDirs, skipped: scan.skipped, truncated: scan.truncated, tree: scan.tree,
          },
          analysis,
          durationMs: Date.now() - started,
        });
      } catch (e) { return fail(e); } finally { busy = false; }
    },
    async readSource(file: unknown, line: unknown): Promise<Result<Snippet>> {
      try {
        if (!current) throw new Error('No project folder selected.');
        if (typeof file !== 'string' || file.length === 0 || file.length > 1000 || file.includes('\0')) throw new Error('Invalid file path.');
        if (!allowed) throw new Error('Scan the project first.');
        if (!allowed.has(file.replace(/\\/g, '/'))) throw new Error('Only source files found by the scan can be previewed.');
        if (typeof line !== 'number' || !Number.isInteger(line) || line < 1 || line > 10_000_000) throw new Error('Invalid line number.');
        return ok(await readSourceSnippet(current.rootPath, file, line, 6));
      } catch (e) { return fail(e); }
    },
  };
}
