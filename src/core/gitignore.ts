/** Minimal, dependency-free .gitignore matcher (patterns, negation, `**`, dir-only, anchoring). */
export interface Rule { regex: RegExp; negated: boolean; dirOnly: boolean }

function globToRegex(glob: string, anchored: boolean): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const prevSlash = i === 0 || glob[i - 1] === '/';
        const nextSlash = glob[i + 2] === '/';
        if (prevSlash && nextSlash) { re += '(?:.*/)?'; i += 2; }
        else if (prevSlash && i + 2 >= glob.length) { re += '.*'; i += 1; }
        else { re += '[^/]*'; i += 1; }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '[') {
      const end = glob.indexOf(']', i + 2);
      if (end > 0) { re += '[' + glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']'; i = end; } else re += '\\[';
    } else if (c === '\\' && i + 1 < glob.length) { re += glob[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i++; }
    else re += c.replace(/[.*+?^${}()|[\]\\/]/g, (m) => (m === '/' ? '/' : '\\' + m));
  }
  return new RegExp(`^${anchored ? '' : '(?:.*/)?'}${re}$`);
}

export function parseGitignore(text: string): Rule[] {
  const rules: Rule[] = [];
  for (let raw of text.split(/\r?\n/)) {
    raw = raw.replace(/(?<!\\)\s+$/, '');
    if (!raw || raw.startsWith('#')) continue;
    let negated = false;
    if (raw.startsWith('!')) { negated = true; raw = raw.slice(1); }
    if (raw.startsWith('\\#') || raw.startsWith('\\!')) raw = raw.slice(1);
    let dirOnly = false;
    if (raw.endsWith('/')) { dirOnly = true; raw = raw.slice(0, -1); }
    if (!raw) continue;
    const anchored = raw.includes('/');
    if (raw.startsWith('/')) raw = raw.slice(1);
    try { rules.push({ regex: globToRegex(raw, anchored), negated, dirOnly }); } catch { /* skip invalid pattern */ }
  }
  return rules;
}

/** Last matching rule wins. `true` = ignored, `false` = re-included, `undefined` = no rule matched. */
export function matchRules(rules: Rule[], relPath: string, isDir: boolean): boolean | undefined {
  let result: boolean | undefined;
  for (const r of rules) {
    if (r.dirOnly && !isDir) continue;
    if (r.regex.test(relPath)) result = !r.negated;
  }
  return result;
}
