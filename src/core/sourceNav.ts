import { promises as fs } from 'node:fs';
import path from 'node:path';

/** Resolve a project-relative path, refusing anything that escapes `root` (including via symlinks). */
/** True if a path.relative() result points outside its base. A name like `..foo` is NOT outside. */
const isOutside = (rel: string) => rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel);

export async function resolveInsideRoot(root: string, relPath: string): Promise<string> {
  if (path.isAbsolute(relPath)) throw new Error('Absolute paths are not allowed.');
  const realRoot = await fs.realpath(root);
  const abs = path.resolve(realRoot, relPath);
  const lexical = path.relative(realRoot, abs);
  if (isOutside(lexical)) throw new Error('Path is outside the project folder.');
  const real = await fs.realpath(abs);
  const rel = path.relative(realRoot, real);
  if (isOutside(rel)) throw new Error('Path resolves outside the project folder.');
  return real;
}

export interface Snippet { file: string; startLine: number; highlightLine: number; lines: { line: number; text: string }[] }

/** Read a few lines around `line` (1-based) from a file inside the project. */
export async function readSourceSnippet(root: string, relPath: string, line: number, context = 3): Promise<Snippet> {
  const abs = await resolveInsideRoot(root, relPath);
  const stat = await fs.stat(abs);
  if (stat.size > 2_000_000) throw new Error('File too large to preview.');
  const all = (await fs.readFile(abs, 'utf8')).split(/\r?\n/);
  const start = Math.max(1, line - context);
  const end = Math.min(all.length, line + context);
  const lines = [];
  for (let n = start; n <= end; n++) lines.push({ line: n, text: all[n - 1] });
  return { file: relPath, startLine: start, highlightLine: line, lines };
}
