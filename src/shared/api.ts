/** Contract between the Electron main process and the renderer (exposed through the preload bridge). */
import type { AnalysisResult, TreeNode } from '../core/types.ts';
import type { Snippet } from '../core/sourceNav.ts';

export interface ProjectInfo { name: string; rootPath: string; isSample: boolean }

export interface ScanSummary {
  fileCount: number;
  analyzableCount: number;
  ignoredDirs: string[];
  skipped: { path: string; reason: string }[];
  truncated: boolean;
  tree: TreeNode;
}

export interface ScanPayload { project: ProjectInfo; scan: ScanSummary; analysis: AnalysisResult; durationMs: number }
export interface Progress { phase: 'scanning' | 'analyzing'; done: number; total?: number }
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** The ONLY surface the renderer gets. No paths are accepted from the renderer except for source preview. */
export interface CodeScopeApi {
  openFolder(): Promise<ProjectInfo | null>;
  openSample(): Promise<ProjectInfo>;
  scan(): Promise<ScanPayload>;
  readSource(file: string, line: number): Promise<Snippet>;
  openExternal(url: string): Promise<void>;
  onProgress(cb: (p: Progress) => void): () => void;
}

export const CHANNELS = {
  openFolder: 'project:openFolder',
  openSample: 'project:openSample',
  scan: 'project:scan',
  readSource: 'project:readSource',
  openExternal: 'app:openExternal',
  progress: 'project:progress',
} as const;
