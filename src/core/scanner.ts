import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Diagnostic, FileInfo, ScanResult, TreeNode } from './types.ts';
import { matchRules, parseGitignore } from './gitignore.ts';
import type { Rule } from './gitignore.ts';

export const DEFAULT_IGNORED_DIRS: ReadonlySet<string> = new Set([
  'node_modules', '.git', 'dist', 'build', '.venv', 'venv', '__pycache__', 'pycache', '.next', 'coverage',
]);
export const ANALYZABLE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.vue', '.svelte',
]);

export interface ScanOptions {
  ignoredDirs?: ReadonlySet<string>;
  /** Files larger than this are listed but not analyzed. */
  maxFileSize?: number;
  maxFiles?: number;
  /** Honour .gitignore files found in the project (default true). */
  useGitignore?: boolean;
  /** Directories nested deeper than this are not entered (default 256). */
  maxDepth?: number;
  onProgress?: (filesSeen: number) => void;
}

const yieldToEventLoop = () => new Promise<void>((r) => setImmediate(r));

/**
 * Read-only walk of `rootDir`. Never reads file contents, never follows symlinks,
 * never leaves the root, yields to the event loop regularly.
 */
export async function scanProject(rootDir: string, options: ScanOptions = {}): Promise<ScanResult> {
  const ignored = options.ignoredDirs ?? DEFAULT_IGNORED_DIRS;
  const maxFileSize = options.maxFileSize ?? 1_000_000;
  const maxFiles = options.maxFiles ?? 20_000;
  const useGitignore = options.useGitignore ?? true;
  const maxDepth = options.maxDepth ?? 256;
  const matchers: { base: string; rules: Rule[] }[] = [];
  let gitignoredFiles = 0;
  const isIgnored = (rel: string, isDir: boolean): boolean => {
    let ignored = false;
    for (const m of matchers) {
      const sub = m.base ? (rel.startsWith(m.base + '/') ? rel.slice(m.base.length + 1) : null) : rel;
      if (sub === null) continue;
      const r = matchRules(m.rules, sub, isDir);
      if (r !== undefined) ignored = r;
    }
    return ignored;
  };

  let root: string;
  try {
    root = await fs.realpath(rootDir);
    if (!(await fs.stat(root)).isDirectory()) throw new Error('not a directory');
  } catch (e) {
    throw new Error(`Cannot open project folder "${rootDir}": ${(e as Error).message}`);
  }

  const files: FileInfo[] = [];
  const ignoredDirs: string[] = [];
  const skipped: { path: string; reason: string }[] = [];
  const diagnostics: Diagnostic[] = [];
  let truncated = false;
  let ticks = 0;

  const rootNode: TreeNode = { name: path.basename(root), path: '', type: 'dir', children: [] };

  const walk = async (dirAbs: string, rel: string, node: TreeNode, depth: number): Promise<void> => {
    if (depth > maxDepth) { diagnostics.push({ severity: 'warning', file: rel, message: `Folder nesting exceeds ${maxDepth} levels; deeper folders were not scanned.` }); return; }
    let entries;
    try {
      entries = await fs.readdir(dirAbs, { withFileTypes: true });
    } catch (e) {
      diagnostics.push({ severity: 'error', file: rel || '.', message: `Cannot read directory: ${(e as Error).message}` });
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    let pushedMatcher = false;
    if (useGitignore && entries.some((e) => e.isFile() && e.name === '.gitignore')) {
      try {
        const gi = path.join(dirAbs, '.gitignore');
        if ((await fs.stat(gi)).size <= 256_000) { matchers.push({ base: rel, rules: parseGitignore(await fs.readFile(gi, 'utf8')) }); pushedMatcher = true; }
      } catch { /* unreadable .gitignore: ignore it */ }
    }
    try {
    for (const entry of entries) {
      if (truncated) return;
      if (++ticks % 200 === 0) { options.onProgress?.(files.length); await yieldToEventLoop(); }
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) { skipped.push({ path: childRel, reason: 'symlink (not followed)' }); continue; }
      if (matchers.length && entry.name !== '.gitignore' && isIgnored(childRel, entry.isDirectory())) {
        if (entry.isDirectory()) ignoredDirs.push(childRel); else gitignoredFiles++;
        continue;
      }
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) { ignoredDirs.push(childRel); continue; }
        const child: TreeNode = { name: entry.name, path: childRel, type: 'dir', children: [] };
        node.children!.push(child);
        await walk(path.join(dirAbs, entry.name), childRel, child, depth + 1);
      } else if (entry.isFile()) {
        if (files.length >= maxFiles) { truncated = true; diagnostics.push({ severity: 'warning', message: `Stopped after ${maxFiles} files; the project is larger than the scan limit.` }); return; }
        let size = 0;
        try { size = (await fs.stat(path.join(dirAbs, entry.name))).size; } catch { /* unreadable: list with size 0 */ }
        const ext = path.extname(entry.name).toLowerCase();
        let analyzable = ANALYZABLE_EXTENSIONS.has(ext);
        if (analyzable && size > maxFileSize) { analyzable = false; skipped.push({ path: childRel, reason: `larger than ${maxFileSize} bytes` }); }
        files.push({ path: childRel, size, ext, analyzable });
        node.children!.push({ name: entry.name, path: childRel, type: 'file', analyzable });
      }
    }
    } finally { if (pushedMatcher) matchers.pop(); }
  };

  await walk(root, '', rootNode, 0);
  const tooLarge = skipped.filter((x) => x.reason.startsWith('larger'));
  if (tooLarge.length) diagnostics.push({ severity: 'warning', message: `${tooLarge.length} file(s) exceed the ${maxFileSize}-byte analysis limit and were listed but NOT analysed: ${tooLarge.slice(0, 3).map((x) => x.path).join(', ')}${tooLarge.length > 3 ? ', …' : ''}` });
  const links = skipped.filter((x) => x.reason.startsWith('symlink'));
  if (links.length) diagnostics.push({ severity: 'info', message: `${links.length} symbolic link(s) were not followed (scanning never leaves the selected folder).` });
  if (gitignoredFiles > 0) diagnostics.push({ severity: 'info', message: `${gitignoredFiles} file(s) skipped because of .gitignore rules.` });
  options.onProgress?.(files.length);
  return { root, files, tree: rootNode, ignoredDirs, skipped, diagnostics, truncated };
}
