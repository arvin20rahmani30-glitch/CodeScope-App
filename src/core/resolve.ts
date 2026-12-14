/** Import specifier resolution: relative paths, tsconfig/jsconfig `paths` + `baseUrl`, and local (workspace) packages. */
import ts from 'typescript';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { ScanResult } from './types.ts';

const EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte'];
const posix = path.posix;
const j = (...parts: string[]) => { const r = posix.normalize(posix.join(...parts)); return r === '.' ? '' : r; };
const dirOf = (p: string) => { const d = posix.dirname(p); return d === '.' ? '' : d; };

/** Try `base` as a file, with extension guessing, `.js`→`.ts` mapping and directory index files. */
export function tryFile(base: string, fileSet: ReadonlySet<string>): string | undefined {
  if (base.startsWith('..')) return undefined;
  const cands = [base];
  const m = /\.(m|c)?jsx?$/.exec(base);
  if (m) {
    const stem = base.slice(0, -m[0].length);
    const map: Record<string, string[]> = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
    for (const e of map[m[0]] ?? []) cands.push(stem + e);
  }
  for (const e of EXTS) cands.push(base + e);
  for (const e of EXTS) cands.push(`${base}/index${e}`);
  return cands.map((c) => posix.normalize(c)).find((c) => fileSet.has(c));
}

export function resolveSpecifier(from: string, spec: string, fileSet: ReadonlySet<string>): string | undefined {
  if (!spec.startsWith('.')) return undefined;
  return tryFile(posix.normalize(posix.join(posix.dirname(from), spec)), fileSet);
}

interface TsConfig { baseUrlDir?: string; paths?: Record<string, string[]>; pathsBase?: string }
interface PackageInfo { name: string; dir: string; entries: string[] }

export interface Resolver {
  resolve(from: string, spec: string): string | undefined;
  stats: { tsconfigs: number; packages: number };
}

const srcMapped = (p: string) => p.replace(/^(\.\/)?(dist|lib|build|out)\//, 'src/');
const leaves = (v: unknown, out: string[] = [], depth = 0): string[] => {
  if (typeof v === 'string') out.push(v);
  else if (v && typeof v === 'object' && depth < 4) for (const x of Object.values(v)) leaves(x, out, depth + 1);
  return out;
};

export async function buildResolver(scan: ScanResult, fileSet: ReadonlySet<string>): Promise<Resolver> {
  const all = new Set(scan.files.map((f) => f.path));
  const read = async (rel: string): Promise<string | undefined> => {
    try { return await fs.readFile(path.join(scan.root, rel), 'utf8'); } catch { return undefined; }
  };

  const loadConfig = async (rel: string, depth: number, seen: Set<string>): Promise<TsConfig> => {
    if (depth > 5 || seen.has(rel)) return {};
    seen.add(rel);
    const text = await read(rel);
    if (text === undefined) return {};
    const cfg = (ts.parseConfigFileTextToJson(rel, text).config ?? {}) as { extends?: unknown; compilerOptions?: { baseUrl?: unknown; paths?: unknown } };
    const dir = dirOf(rel);
    let parent: TsConfig = {};
    const exts = Array.isArray(cfg.extends) ? cfg.extends : cfg.extends ? [cfg.extends] : [];
    for (const e of exts) {
      if (typeof e !== 'string' || !e.startsWith('.')) continue;
      let target = j(dir, e); if (!target.endsWith('.json')) target += '.json';
      if (all.has(target)) parent = { ...parent, ...(await loadConfig(target, depth + 1, seen)) };
    }
    const own = cfg.compilerOptions ?? {};
    const baseUrlDir = typeof own.baseUrl === 'string' ? j(dir, own.baseUrl) : parent.baseUrlDir;
    if (own.paths && typeof own.paths === 'object') return { baseUrlDir, paths: own.paths as Record<string, string[]>, pathsBase: baseUrlDir ?? dir };
    return { baseUrlDir, paths: parent.paths, pathsBase: parent.pathsBase };
  };

  const configs = new Map<string, TsConfig>();
  for (const f of scan.files) {
    const base = posix.basename(f.path);
    if (base !== 'tsconfig.json' && base !== 'jsconfig.json') continue;
    const d = dirOf(f.path);
    if (base === 'jsconfig.json' && configs.has(d)) continue;
    const c = await loadConfig(f.path, 0, new Set());
    if (c.paths || c.baseUrlDir !== undefined) configs.set(d, c);
  }

  const packages: PackageInfo[] = [];
  for (const f of scan.files) {
    if (posix.basename(f.path) !== 'package.json') continue;
    const text = await read(f.path);
    if (!text) continue;
    try {
      const pkg = JSON.parse(text) as Record<string, unknown>;
      if (typeof pkg.name !== 'string') continue;
      const ex = pkg.exports as Record<string, unknown> | string | undefined;
      const exportsDot = ex && typeof ex === 'object' && '.' in ex ? ex['.'] : ex;
      packages.push({ name: pkg.name, dir: dirOf(f.path), entries: [pkg.source, pkg.module, pkg.main, ...leaves(exportsDot)].filter((x): x is string => typeof x === 'string') });
    } catch { /* invalid package.json: ignore */ }
  }
  packages.sort((a, b) => b.name.length - a.name.length);

  const nearestConfig = (from: string): TsConfig | undefined => {
    let d = dirOf(from);
    for (;;) { const c = configs.get(d); if (c) return c; if (d === '') return undefined; d = dirOf(d); }
  };
  const viaAlias = (cfg: TsConfig, spec: string): string | undefined => {
    if (cfg.paths) {
      const patterns = Object.keys(cfg.paths).sort((a, b) => b.indexOf('*') - a.indexOf('*') || b.length - a.length);
      for (const pat of patterns) {
        const star = pat.indexOf('*');
        let cap: string | undefined;
        if (star < 0) { if (spec === pat) cap = ''; }
        else {
          const pre = pat.slice(0, star), suf = pat.slice(star + 1);
          if (spec.length >= pre.length + suf.length && spec.startsWith(pre) && spec.endsWith(suf)) cap = spec.slice(pre.length, spec.length - suf.length);
        }
        if (cap === undefined) continue;
        for (const t of cfg.paths[pat]) { const r = tryFile(j(cfg.pathsBase ?? '', t.replace('*', cap)), fileSet); if (r) return r; }
      }
    }
    return cfg.baseUrlDir !== undefined ? tryFile(j(cfg.baseUrlDir, spec), fileSet) : undefined;
  };
  const viaPackage = (spec: string): string | undefined => {
    const pkg = packages.find((p) => spec === p.name || spec.startsWith(p.name + '/'));
    if (!pkg) return undefined;
    if (spec === pkg.name) {
      for (const e of pkg.entries) { const r = tryFile(j(pkg.dir, e), fileSet) ?? tryFile(j(pkg.dir, srcMapped(e)), fileSet); if (r) return r; }
      return tryFile(j(pkg.dir, 'src/index'), fileSet) ?? tryFile(j(pkg.dir, 'index'), fileSet);
    }
    const sub = spec.slice(pkg.name.length + 1);
    return tryFile(j(pkg.dir, sub), fileSet) ?? tryFile(j(pkg.dir, 'src', sub), fileSet) ?? tryFile(j(pkg.dir, srcMapped(sub)), fileSet);
  };

  return {
    resolve(from, spec) {
      if (spec.startsWith('.')) return resolveSpecifier(from, spec, fileSet);
      if (spec.startsWith('node:') || spec.startsWith('/') || spec.startsWith('data:') || /^[a-z]+:/i.test(spec)) return undefined;
      const cfg = nearestConfig(from);
      return (cfg && viaAlias(cfg, spec)) ?? viaPackage(spec);
    },
    stats: { tsconfigs: configs.size, packages: packages.length },
  };
}
