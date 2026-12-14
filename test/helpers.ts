import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const samples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'samples');

/** Create a temp project from a { "rel/path": "content" } map. Returns [dir, cleanup]. */
export async function tempProject(files: Record<string, string>): Promise<[string, () => Promise<void>]> {
  const dir = await mkdtemp(path.join(tmpdir(), 'codescope-'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content);
  }
  return [dir, () => rm(dir, { recursive: true, force: true })];
}
