import ts from 'typescript';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type {
  AnalysisResult, Diagnostic, EdgeKind, Evidence, ExternalImport, GraphEdge, GraphNode, ScanResult,
  SourceRef, UnresolvedCall,
} from './types.ts';
import { buildResolver } from './resolve.ts';
import { isSfc, maskSfc } from './sfc.ts';

/**
 * Static JS/TS analyzer. Parses only; never executes, type-checks or loads project code.
 *
 * Resolution levels (each edge records which one was used):
 *  - direct bindings: same-file symbols, imports/exports (ESM, CommonJS, re-exports, tsconfig aliases, workspace packages);
 *  - light type hints: `new X()` assignments, type annotations, constructor parameter properties, `this.x = new X()`;
 *  - name-only guess: a method name that exists exactly once in the project (INFERRED + uncertain).
 * Known limits: no real type inference (no generics, unions, return types), block scoping is approximated
 * (a same-named local anywhere in a function suppresses resolution: can only miss edges, never invent them).
 */

interface Sym {
  id: string; name: string; qname: string; kind: 'function' | 'class' | 'method';
  file: string; node: ts.Node; line: number; endLine: number; exported: boolean;
  parentId: string; classSym?: Sym; nestedIn?: Sym; description?: string;
}
type Slot = 'top' | 'class' | 'object' | 'nested';
interface Binding { kind: 'named' | 'default' | 'namespace'; name?: string; target?: string; specifier: string }
interface ExportEntry { local?: string; fromFile?: string; fromName?: string }
interface TypeRef { cls: Sym; how: 'new' | 'annotation' }
interface Scope { names: Set<string>; typed: Map<string, TypeRef>; fns: Map<string, Sym> }
interface FileModel {
  path: string; sf: ts.SourceFile; fileId: string; text: string;
  symbols: Sym[]; byName: Map<string, Sym>; methods: Map<string, Map<string, Sym>>;
  objects: Map<string, Map<string, Sym>>; nested: Map<string, Map<string, Sym>>;
  bindings: Map<string, Binding>; exports: Map<string, ExportEntry>; reexportAll: string[];
  heritage: { cls: Sym; expr: ts.Expression }[];
  propTypes: Map<string, Map<string, TypeRef>>; typedGlobals: Map<string, TypeRef>;
}
interface Ctx { owner: string; thisClass?: Sym; scopes: Scope[] }
type Entity = { sym?: Sym; members?: Map<string, Sym> };

const GLOBALS = new Set(['console', 'Math', 'JSON', 'Object', 'Array', 'Promise', 'String', 'Number', 'Date', 'Map', 'Set', 'process', 'window', 'document', 'Buffer', 'Reflect', 'Symbol']);
const WRAPPERS = new Set(['memo', 'forwardRef', 'useCallback', 'observer', 'withRouter', 'lazy']);
const EMPTY_FNS = new Map<string, Sym>();
/**
 * Method names that exist on built-in JS types (Object, Array, Map/Set, String, Promise, Function, RegExp, iterators, DOM events).
 * A call like `x.toString()` or `x.has(k)` on an unknown receiver is far more likely to hit a built-in than the one project method
 * with that name, so these are never guessed from the name alone (they still resolve when the receiver's class is known).
 */
const BUILTIN_METHODS = new Set([
  'toString', 'toLocaleString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toJSON',
  'push', 'pop', 'shift', 'unshift', 'splice', 'slice', 'concat', 'join', 'reverse', 'sort', 'indexOf', 'lastIndexOf', 'includes', 'find', 'findIndex',
  'findLast', 'findLastIndex', 'filter', 'map', 'flat', 'flatMap', 'reduce', 'reduceRight', 'forEach', 'some', 'every', 'fill', 'keys', 'values', 'entries', 'at',
  'get', 'set', 'has', 'add', 'delete', 'clear',
  'charAt', 'charCodeAt', 'codePointAt', 'endsWith', 'startsWith', 'match', 'matchAll', 'padEnd', 'padStart', 'repeat', 'replace', 'replaceAll', 'search',
  'split', 'substring', 'substr', 'toLowerCase', 'toUpperCase', 'trim', 'trimStart', 'trimEnd', 'normalize', 'localeCompare',
  'then', 'catch', 'finally', 'call', 'apply', 'bind', 'next', 'test', 'exec', 'toFixed', 'toISOString', 'getTime',
  'addEventListener', 'removeEventListener', 'dispatchEvent',
]);
const MAX_VISIT_DEPTH = 1200;
const yieldNow = () => new Promise<void>((r) => setImmediate(r));

export async function analyzeProject(scan: ScanResult, onProgress?: (done: number, total: number) => void): Promise<AnalysisResult> {
  const diagnostics: Diagnostic[] = [];
  const nodes: GraphNode[] = [];
  const usedIds = new Set<string>();
  const edgeMap = new Map<string, GraphEdge>();
  const externalImports: ExternalImport[] = [];
  const unresolvedCalls: UnresolvedCall[] = [];
  const models = new Map<string, FileModel>();
  const globalMethods = new Map<string, Sym[]>();
  const nodeToSym = new Map<ts.Node, Sym>();
  const calls = { resolved: 0, inferred: 0, ambiguous: 0, external: 0, local: 0, dynamic: 0 };
  const targets = scan.files.filter((f) => f.analyzable);
  const fileSet = new Set(targets.map((f) => f.path));
  const resolver = await buildResolver(scan, fileSet);

  const addEdge = (from: string, to: string, kind: EdgeKind, evidence: Evidence, certain: boolean, reason: string, ref: SourceRef) => {
    const key = `${from}|${to}|${kind}|${evidence}|${certain ? 1 : 0}`;
    const e = edgeMap.get(key);
    if (e) {
      if (e.refs.length < 50 && !e.refs.some((r) => r.line === ref.line && r.column === ref.column)) e.refs.push(ref);
    } else edgeMap.set(key, { id: `e${edgeMap.size + 1}`, from, to, kind, evidence, certain, reason, refs: [ref] });
  };
  const refOf = (fm: FileModel, n: ts.Node): SourceRef => {
    const p = fm.sf.getLineAndCharacterOfPosition(n.getStart(fm.sf));
    return { file: fm.path, line: p.line + 1, column: p.character + 1 };
  };
  const lineOf = (fm: FileModel, pos: number) => fm.sf.getLineAndCharacterOfPosition(pos).line + 1;

  // ======================= Pass 1: parse, declarations, bindings, exports =======================
  let done = 0;
  for (const f of targets) {
    if (++done % 25 === 0) { onProgress?.(done, targets.length); await yieldNow(); }
    let text: string;
    try { text = await fs.readFile(path.join(scan.root, f.path), 'utf8'); }
    catch (e) { diagnostics.push({ severity: 'error', file: f.path, message: `Cannot read file: ${(e as Error).message}` }); continue; }
    if (isSfc(f.path)) text = maskSfc(text);
    let sf: ts.SourceFile;
    try { sf = ts.createSourceFile(f.path, text, ts.ScriptTarget.Latest, true, isSfc(f.path) ? ts.ScriptKind.TS : undefined); }
    catch (e) { diagnostics.push({ severity: 'error', file: f.path, message: `Parser failed: ${(e as Error).message}` }); continue; }

    const fm: FileModel = {
      path: f.path, sf, fileId: `file:${f.path}`, text, symbols: [], byName: new Map(), methods: new Map(), objects: new Map(), nested: new Map(),
      bindings: new Map(), exports: new Map(), reexportAll: [], heritage: [], propTypes: new Map(), typedGlobals: new Map(),
    };
    models.set(f.path, fm);
    const parseDiags = ((sf as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? []).slice(0, 5);
    for (const d of parseDiags) {
      diagnostics.push({ severity: 'warning', file: f.path, line: lineOf(fm, d.start ?? 0), message: `Syntax error (results for this file may be incomplete): ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}` });
    }
    nodes.push({ id: fm.fileId, kind: 'file', name: path.posix.basename(f.path), file: f.path, exported: false, description: fileDescription(text, sf) });
    usedIds.add(fm.fileId);
    try { collectDeclarations(fm); }
    catch (e) { diagnostics.push({ severity: 'warning', file: f.path, message: `Declarations of this file could not be fully analysed (${(e as Error).name}: ${(e as Error).message}). Results for it are incomplete.` }); }
  }

  function addSym(fm: FileModel, p: { name: string; qname?: string; kind: Sym['kind']; node: ts.Node; posNode: ts.Node; exported: boolean; slot: Slot; classSym?: Sym; parent?: Sym }): Sym {
    const qname = p.qname ?? (p.classSym ? `${p.classSym.name}.${p.name}` : p.name);
    const line = lineOf(fm, p.posNode.getStart(fm.sf));
    let id = `sym:${fm.path}#${qname}`;
    if (usedIds.has(id)) id += `@${line}`;
    usedIds.add(id);
    const parentId = p.parent?.id ?? p.classSym?.id ?? fm.fileId;
    const sym: Sym = {
      id, name: p.name, qname, kind: p.kind, file: fm.path, node: p.node, line, endLine: lineOf(fm, p.node.getEnd()), exported: p.exported,
      parentId, classSym: p.classSym, nestedIn: p.slot === 'nested' ? p.parent : undefined, description: leadingJsDoc(fm.text, p.posNode.getFullStart()),
    };
    fm.symbols.push(sym);
    nodeToSym.set(p.node, sym);
    nodes.push({ id, kind: sym.kind, name: qname, file: fm.path, line, endLine: sym.endLine, exported: sym.exported, parent: parentId, description: sym.description });
    addEdge(parentId, id, 'contains', 'STATIC', true, 'declared in source', { file: fm.path, line, column: 1 });
    if (p.slot === 'top') fm.byName.set(p.name, sym);
    else if (p.slot === 'nested' && p.parent) {
      let m = fm.nested.get(p.parent.id); if (!m) fm.nested.set(p.parent.id, (m = new Map()));
      if (!m.has(p.name)) m.set(p.name, sym);
    } else if (p.slot === 'class' && p.classSym) {
      let m = fm.methods.get(p.classSym.id); if (!m) fm.methods.set(p.classSym.id, (m = new Map()));
      if (!m.has(p.name)) m.set(p.name, sym);
    }
    if ((p.slot === 'class' && p.name !== 'constructor') || p.slot === 'object') globalMethods.set(p.name, [...(globalMethods.get(p.name) ?? []), sym]);
    return sym;
  }

  function collectClass(fm: FileModel, cls: ts.ClassDeclaration | ts.ClassExpression, name: string, exported: boolean, posNode: ts.Node): Sym {
    const csym = addSym(fm, { name, kind: 'class', node: cls, posNode, exported, slot: 'top' });
    const ext = cls.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0];
    if (ext) fm.heritage.push({ cls: csym, expr: ext.expression });
    for (const mem of cls.members) {
      let mname: string | undefined;
      let node: ts.Node = mem;
      if (ts.isConstructorDeclaration(mem)) mname = 'constructor';
      else if (ts.isMethodDeclaration(mem) || ts.isGetAccessor(mem) || ts.isSetAccessor(mem)) mname = propName(mem.name);
      else if (ts.isPropertyDeclaration(mem) && mem.initializer && (ts.isArrowFunction(mem.initializer) || ts.isFunctionExpression(mem.initializer))) { mname = propName(mem.name); node = mem.initializer; }
      if (mname) addSym(fm, { name: mname, kind: 'method', node, posNode: mem, exported: false, slot: 'class', classSym: csym });
    }
    return csym;
  }

  function collectObject(fm: FileModel, varName: string, obj: ts.ObjectLiteralExpression, exported: boolean) {
    const members = new Map<string, Sym>();
    for (const p of obj.properties) {
      let key: string | undefined, node: ts.Node | undefined;
      if (ts.isMethodDeclaration(p)) { key = propName(p.name); node = p; }
      else if (ts.isPropertyAssignment(p)) { const v = unwrap(p.initializer); if (ts.isArrowFunction(v) || ts.isFunctionExpression(v)) { key = propName(p.name); node = v; } }
      if (key && node) members.set(key, addSym(fm, { name: key, qname: `${varName}.${key}`, kind: 'method', node, posNode: p, exported, slot: 'object' }));
    }
    if (members.size) fm.objects.set(varName, members);
  }

  function collectDeclarations(fm: FileModel) {
    const sf = fm.sf;
    const exportedMod = (n: ts.Node) => ts.canHaveModifiers(n) && !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const defaultMod = (n: ts.Node) => ts.canHaveModifiers(n) && !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    const exportLocal = (exportName: string, local: string) => { if (!fm.exports.has(exportName)) fm.exports.set(exportName, { local }); };

    for (const st of sf.statements) {
      if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
        const spec = st.moduleSpecifier.text;
        const target = resolver.resolve(fm.path, spec);
        const c = st.importClause;
        noteImport(fm, spec, st, c?.isTypeOnly ? 'type-only import' : 'import', 'imports');
        if (c?.name) fm.bindings.set(c.name.text, { kind: 'default', target, specifier: spec });
        const nb = c?.namedBindings;
        if (nb && ts.isNamespaceImport(nb)) fm.bindings.set(nb.name.text, { kind: 'namespace', target, specifier: spec });
        else if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) fm.bindings.set(el.name.text, { kind: 'named', name: (el.propertyName ?? el.name).text, target, specifier: spec });
      } else if (ts.isImportEqualsDeclaration(st) && ts.isExternalModuleReference(st.moduleReference) && ts.isStringLiteral(st.moduleReference.expression)) {
        const spec = st.moduleReference.expression.text;
        noteImport(fm, spec, st, 'import = require()', 'imports');
        fm.bindings.set(st.name.text, { kind: 'namespace', target: resolver.resolve(fm.path, spec), specifier: spec });
      } else if (ts.isExportDeclaration(st)) {
        if (st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
          const spec = st.moduleSpecifier.text;
          const target = resolver.resolve(fm.path, spec);
          noteImport(fm, spec, st, 're-export', 'reexports');
          if (target) {
            if (!st.exportClause) fm.reexportAll.push(target);
            else if (ts.isNamedExports(st.exportClause)) for (const el of st.exportClause.elements) fm.exports.set(el.name.text, { fromFile: target, fromName: (el.propertyName ?? el.name).text });
          }
        } else if (st.exportClause && ts.isNamedExports(st.exportClause)) {
          for (const el of st.exportClause.elements) exportLocal(el.name.text, (el.propertyName ?? el.name).text);
        }
      } else if (ts.isExportAssignment(st)) {
        const ex = unwrap(st.expression);
        const wrapped = wrapperTarget(ex);
        if (ts.isIdentifier(ex)) exportLocal('default', ex.text);
        else if (wrapped && ts.isIdentifier(wrapped)) exportLocal('default', wrapped.text);
        else if (ts.isArrowFunction(ex) || ts.isFunctionExpression(ex) || (wrapped && (ts.isArrowFunction(wrapped) || ts.isFunctionExpression(wrapped)))) {
          const fn = (wrapped && !ts.isIdentifier(wrapped) ? wrapped : ex) as ts.ArrowFunction | ts.FunctionExpression;
          addSym(fm, { name: 'default', kind: 'function', node: fn, posNode: st, exported: true, slot: 'top' }); exportLocal('default', 'default');
        } else if (ts.isObjectLiteralExpression(ex)) { collectObject(fm, 'default', ex, true); exportLocal('default', 'default'); }
      } else if (ts.isFunctionDeclaration(st)) {
        const isDef = defaultMod(st);
        const name = st.name?.text ?? (isDef ? 'default' : undefined);
        if (!name) continue;
        const exp = exportedMod(st);
        addSym(fm, { name, kind: 'function', node: st, posNode: st, exported: exp, slot: 'top' });
        if (exp) exportLocal(isDef ? 'default' : name, name);
      } else if (ts.isClassDeclaration(st)) {
        const isDef = defaultMod(st);
        const name = st.name?.text ?? (isDef ? 'default' : undefined);
        if (!name) continue;
        const exp = exportedMod(st);
        collectClass(fm, st, name, exp, st);
        if (exp) exportLocal(isDef ? 'default' : name, name);
      } else if (ts.isVariableStatement(st)) {
        const exp = exportedMod(st);
        for (const d of st.declarationList.declarations) {
          const init = d.initializer && unwrap(d.initializer);
          if (!init || !ts.isIdentifier(d.name)) {
            if (init && ts.isObjectBindingPattern(d.name)) { const spec = requireSpecifier(init); if (spec !== undefined) { const target = resolver.resolve(fm.path, spec); for (const el of d.name.elements) if (ts.isIdentifier(el.name)) fm.bindings.set(el.name.text, { kind: 'named', name: (el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName : el.name).text, target, specifier: spec }); } }
            continue;
          }
          const fn = fnOf(init);
          if (fn) { addSym(fm, { name: d.name.text, kind: 'function', node: fn, posNode: st, exported: exp, slot: 'top' }); if (exp) exportLocal(d.name.text, d.name.text); }
          else if (ts.isClassExpression(init)) { collectClass(fm, init, d.name.text, exp, st); if (exp) exportLocal(d.name.text, d.name.text); }
          else if (ts.isObjectLiteralExpression(init)) { collectObject(fm, d.name.text, init, exp); if (exp) exportLocal(d.name.text, d.name.text); }
          else {
            const spec = requireSpecifier(init);
            if (spec !== undefined) fm.bindings.set(d.name.text, { kind: 'namespace', target: resolver.resolve(fm.path, spec), specifier: spec });
          }
        }
      } else if (ts.isExpressionStatement(st) && ts.isBinaryExpression(st.expression) && st.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        collectCommonJsExport(fm, st, st.expression);
      }
    }
    for (const s of [...fm.symbols]) if (s.kind !== 'class') collectNested(fm, s, 0);
  }

  /** Named functions declared inside other functions (incl. `const handler = () => {}` and `useCallback(...)`). */
  function collectNested(fm: FileModel, owner: Sym, depth: number) {
    if (depth > 4) return;
    const n = owner.node as ts.Node & { body?: ts.Node };
    if (!n.body) return;
    const add = (name: string, node: ts.Node, posNode: ts.Node) => {
      const s = addSym(fm, { name, qname: `${owner.qname}.${name}`, kind: 'function', node, posNode, exported: false, slot: 'nested', parent: owner });
      collectNested(fm, s, depth + 1);
    };
    const walk = (x: ts.Node) => {
      if (ts.isFunctionDeclaration(x) && x.name) { add(x.name.text, x, x); return; }
      if (ts.isVariableDeclaration(x) && ts.isIdentifier(x.name) && x.initializer) {
        const fn = fnOf(unwrap(x.initializer));
        if (fn) { add(x.name.text, fn, x.parent.parent); return; }
      }
      if (isFunctionLike(x) || ts.isClassLike(x)) return;
      ts.forEachChild(x, walk);
    };
    ts.forEachChild(n.body, walk);
  }

  function collectCommonJsExport(fm: FileModel, st: ts.Statement, be: ts.BinaryExpression) {
    const left = be.left;
    const right = unwrap(be.right);
    const isModExports = (n: ts.Node) => ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'module' && n.name.text === 'exports';
    const fnLike = (n: ts.Node): n is ts.FunctionExpression | ts.ArrowFunction => ts.isFunctionExpression(n) || ts.isArrowFunction(n);
    const exportValue = (exportName: string, value: ts.Expression, posNode: ts.Node) => {
      if (ts.isIdentifier(value)) fm.exports.set(exportName, { local: value.text });
      else if (fnLike(value)) { const nm = exportName === 'default' ? (value.name?.text ?? 'default') : exportName; addSym(fm, { name: nm, kind: 'function', node: value, posNode, exported: true, slot: 'top' }); fm.exports.set(exportName, { local: nm }); }
      else if (ts.isClassExpression(value)) { const nm = value.name?.text ?? (exportName === 'default' ? 'default' : exportName); collectClass(fm, value, nm, true, posNode); fm.exports.set(exportName, { local: nm }); }
    };
    if (isModExports(left)) {
      if (ts.isObjectLiteralExpression(right)) {
        for (const p of right.properties) {
          if (ts.isShorthandPropertyAssignment(p)) fm.exports.set(p.name.text, { local: p.name.text });
          else if (ts.isPropertyAssignment(p)) { const k = propName(p.name); if (k) exportValue(k, unwrap(p.initializer), p); }
          else if (ts.isMethodDeclaration(p)) { const k = propName(p.name); if (k) { addSym(fm, { name: k, kind: 'function', node: p, posNode: p, exported: true, slot: 'top' }); fm.exports.set(k, { local: k }); } }
        }
      } else exportValue('default', right, st);
    } else if (ts.isPropertyAccessExpression(left) && (isModExports(left.expression) || (ts.isIdentifier(left.expression) && left.expression.text === 'exports'))) {
      exportValue(left.name.text, right, st);
    }
  }

  function noteImport(fm: FileModel, spec: string, node: ts.Node, via: string, kind: 'imports' | 'reexports') {
    const target = resolver.resolve(fm.path, spec);
    const ref = refOf(fm, node);
    if (target) addEdge(fm.fileId, `file:${target}`, kind, 'STATIC', true, `${via} of "${spec}"`, ref);
    else if (spec.startsWith('.')) diagnostics.push({ severity: 'warning', file: fm.path, line: ref.line, message: `Cannot resolve relative import "${spec}" to a scanned file.` });
    else externalImports.push({ file: fm.path, specifier: spec, line: ref.line });
  }

  // ======================= Export / entity resolution =======================
  function resolveEntity(file: string, name: string, seen = new Set<string>(), depth = 0): Entity {
    const key = `${file}::${name}`;
    if (seen.has(key) || depth > 20) return {};
    seen.add(key);
    const fm = models.get(file);
    if (!fm) return {};
    const ent = fm.exports.get(name);
    if (ent?.fromFile) return resolveEntity(ent.fromFile, ent.fromName ?? name, seen, depth + 1);
    if (ent?.local) {
      const s = fm.byName.get(ent.local);
      if (s) return { sym: s };
      const o = fm.objects.get(ent.local);
      if (o) return { members: o };
      const b = fm.bindings.get(ent.local);
      if (b?.target) return b.kind === 'named' ? resolveEntity(b.target, b.name!, seen, depth + 1) : b.kind === 'default' ? resolveEntity(b.target, 'default', seen, depth + 1) : {};
    }
    if (name !== 'default') for (const t of fm.reexportAll) { const r = resolveEntity(t, name, seen, depth + 1); if (r.sym || r.members) return r; }
    return {};
  }
  const resolveExport = (file: string, name: string) => resolveEntity(file, name).sym;
  function bindingEntity(b: Binding): Entity {
    if (!b.target) return {};
    return b.kind === 'named' ? resolveEntity(b.target, b.name!) : resolveEntity(b.target, 'default');
  }
  const bindingSym = (b: Binding) => bindingEntity(b).sym;

  function parentClass(cls: Sym): Sym | undefined {
    const fm = models.get(cls.file)!;
    const h = fm.heritage.find((x) => x.cls === cls);
    return h ? classOfExpr(fm, h.expr) : undefined;
  }
  function findMethod(cls: Sym, name: string, depth = 0): Sym | undefined {
    const m = models.get(cls.file)!.methods.get(cls.id)?.get(name);
    if (m) return m;
    const parent = depth < 10 ? parentClass(cls) : undefined;
    return parent && parent !== cls ? findMethod(parent, name, depth + 1) : undefined;
  }
  function propType(cls: Sym, name: string, depth = 0): TypeRef | undefined {
    const t = models.get(cls.file)!.propTypes.get(cls.id)?.get(name);
    if (t) return t;
    const parent = depth < 10 ? parentClass(cls) : undefined;
    return parent && parent !== cls ? propType(parent, name, depth + 1) : undefined;
  }
  function classOfName(fm: FileModel, name: string): Sym | undefined {
    const loc = fm.byName.get(name);
    if (loc) return loc.kind === 'class' ? loc : undefined;
    const b = fm.bindings.get(name);
    const s = b && bindingSym(b);
    return s?.kind === 'class' ? s : undefined;
  }
  function classOfExpr(fm: FileModel, expr: ts.Expression): Sym | undefined {
    if (ts.isIdentifier(expr)) return classOfName(fm, expr.text);
    if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
      const b = fm.bindings.get(expr.expression.text);
      const s = b?.kind === 'namespace' && b.target ? resolveExport(b.target, expr.name.text) : undefined;
      return s?.kind === 'class' ? s : undefined;
    }
    return undefined;
  }
  function classOfTypeNode(fm: FileModel, t: ts.TypeNode | undefined): Sym | undefined {
    if (!t) return undefined;
    if (ts.isUnionTypeNode(t)) {
      const real = t.types.filter((x) => x.kind !== ts.SyntaxKind.NullKeyword && x.kind !== ts.SyntaxKind.UndefinedKeyword && !(ts.isLiteralTypeNode(x) && x.literal.kind === ts.SyntaxKind.NullKeyword));
      return real.length === 1 ? classOfTypeNode(fm, real[0]) : undefined;
    }
    if (ts.isParenthesizedTypeNode(t)) return classOfTypeNode(fm, t.type);
    if (!ts.isTypeReferenceNode(t)) return undefined;
    if (ts.isIdentifier(t.typeName)) return classOfName(fm, t.typeName.text);
    if (ts.isQualifiedName(t.typeName) && ts.isIdentifier(t.typeName.left)) {
      const b = fm.bindings.get(t.typeName.left.text);
      const s = b?.kind === 'namespace' && b.target ? resolveExport(b.target, t.typeName.right.text) : undefined;
      return s?.kind === 'class' ? s : undefined;
    }
    return undefined;
  }
  function typeOfDeclaration(fm: FileModel, d: ts.VariableDeclaration, isConst: boolean): TypeRef | undefined {
    const ann = classOfTypeNode(fm, d.type);
    if (ann) return { cls: ann, how: 'annotation' };
    const init = d.initializer && unwrap(d.initializer);
    if (init && ts.isNewExpression(init)) { const c = classOfExpr(fm, init.expression); if (c) return { cls: c, how: isConst ? 'new' : 'annotation' }; }
    return undefined;
  }
  /** Fills class property types and module-level variable types (needs all files' exports, hence done after pass 1). */
  function prepareTypes(fm: FileModel) {
    for (const st of fm.sf.statements) {
      if (!ts.isVariableStatement(st)) continue;
      const isConst = (st.declarationList.flags & ts.NodeFlags.Const) !== 0;
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) { const t = typeOfDeclaration(fm, d, isConst); if (t) fm.typedGlobals.set(d.name.text, t); }
    }
    for (const sym of fm.symbols) {
      if (sym.kind !== 'class') continue;
      const map = new Map<string, TypeRef>();
      for (const mem of (sym.node as ts.ClassLikeDeclaration).members) {
        if (ts.isPropertyDeclaration(mem) && ts.isIdentifier(mem.name)) {
          const ann = classOfTypeNode(fm, mem.type);
          if (ann) map.set(mem.name.text, { cls: ann, how: 'annotation' });
          else if (mem.initializer && ts.isNewExpression(unwrap(mem.initializer))) { const c = classOfExpr(fm, (unwrap(mem.initializer) as ts.NewExpression).expression); if (c) map.set(mem.name.text, { cls: c, how: 'new' }); }
        } else if (ts.isConstructorDeclaration(mem)) {
          for (const p of mem.parameters) {
            if (!ts.isIdentifier(p.name) || !ts.getModifiers(p)?.length) continue;
            const c = classOfTypeNode(fm, p.type);
            if (c) map.set(p.name.text, { cls: c, how: 'annotation' });
          }
          for (const s of mem.body?.statements ?? []) {
            if (!ts.isExpressionStatement(s) || !ts.isBinaryExpression(s.expression) || s.expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) continue;
            const l = s.expression.left, r = unwrap(s.expression.right);
            if (ts.isPropertyAccessExpression(l) && l.expression.kind === ts.SyntaxKind.ThisKeyword && ts.isNewExpression(r)) { const c = classOfExpr(fm, r.expression); if (c) map.set(l.name.text, { cls: c, how: 'new' }); }
          }
        }
      }
      if (map.size) fm.propTypes.set(sym.id, map);
    }
  }

  // ======================= Pass 2: calls, instantiations, JSX, references =======================
  const unresolved = (fm: FileModel, ctx: Ctx, n: ts.Node, reason: string, candidates?: string[]) => {
    if (unresolvedCalls.length < 5000) unresolvedCalls.push({ file: fm.path, line: refOf(fm, n).line, from: ctx.owner, expression: n.getText(fm.sf).slice(0, 80), reason, candidates });
  };

  type Lookup = { kind: 'sym'; sym: Sym } | { kind: 'shadowed' } | { kind: 'binding'; b: Binding } | { kind: 'none' };
  function lookupIdent(fm: FileModel, ctx: Ctx, name: string): Lookup {
    for (let i = ctx.scopes.length - 1; i >= 0; i--) {
      const s = ctx.scopes[i];
      const f = s.fns.get(name);
      if (f) return { kind: 'sym', sym: f };
      if (s.names.has(name)) return { kind: 'shadowed' };
    }
    const loc = fm.byName.get(name);
    if (loc) return { kind: 'sym', sym: loc };
    const b = fm.bindings.get(name);
    return b ? { kind: 'binding', b } : { kind: 'none' };
  }
  function lookupTyped(fm: FileModel, ctx: Ctx, name: string): TypeRef | 'untyped' | undefined {
    for (let i = ctx.scopes.length - 1; i >= 0; i--) if (ctx.scopes[i].names.has(name)) return ctx.scopes[i].typed.get(name) ?? 'untyped';
    return fm.typedGlobals.get(name);
  }
  const isShadowed = (ctx: Ctx, name: string) => ctx.scopes.some((s) => s.names.has(name));

  function handleCallLike(fm: FileModel, ctx: Ctx, node: ts.CallExpression | ts.NewExpression) {
    const isNew = ts.isNewExpression(node);
    const callee = unwrap(node.expression);
    const ref = refOf(fm, node);
    const record = (t: Sym, evidence: Evidence, certain: boolean, reason: string) => {
      const kind: EdgeKind = isNew && t.kind === 'class' ? 'instantiates' : 'calls';
      addEdge(ctx.owner, t.id, kind, evidence, certain, reason, ref);
      if (evidence === 'STATIC') calls.resolved++; else calls.inferred++;
    };

    if (ts.isIdentifier(callee)) {
      const n = callee.text;
      const l = lookupIdent(fm, ctx, n);
      if (l.kind === 'sym') { record(l.sym, 'STATIC', true, l.sym.nestedIn ? `nested function "${n}" declared inside "${l.sym.nestedIn.name}"` : `direct reference to "${n}" in the same file`); return; }
      if (l.kind === 'shadowed') { calls.local++; return; }
      if (l.kind === 'binding') {
        const b = l.b;
        if (!b.target) { if (b.specifier.startsWith('.')) unresolved(fm, ctx, node, `import "${b.specifier}" did not resolve to a scanned file`); calls.external++; return; }
        const s = bindingSym(b);
        if (s) record(s, 'STATIC', true, `imported from "${b.specifier}"`);
        else { calls.ambiguous++; unresolved(fm, ctx, node, `"${n}" is imported from "${b.specifier}" but no matching static export was found`); }
        return;
      }
      calls.external++; return;
    }

    if (ts.isPropertyAccessExpression(callee)) {
      const m = callee.name.text;
      const recv = unwrap(callee.expression);
      if (recv.kind === ts.SyntaxKind.ThisKeyword || recv.kind === ts.SyntaxKind.SuperKeyword) {
        const isSuper = recv.kind === ts.SyntaxKind.SuperKeyword;
        if (!ctx.thisClass) { calls.dynamic++; unresolved(fm, ctx, node, '`this` is not bound to a known class here'); return; }
        let startCls: Sym | undefined = ctx.thisClass;
        if (isSuper) startCls = parentClass(startCls);
        const t = startCls && findMethod(startCls, m);
        if (t) record(t, 'STATIC', true, `${isSuper ? 'super' : 'this'}.${m}() resolved in class hierarchy`);
        else { calls.ambiguous++; unresolved(fm, ctx, node, `method "${m}" not found on class "${ctx.thisClass.name}" or its resolvable parents`); }
        return;
      }
      // this.prop.method(): property type from annotation / constructor parameter property / `this.prop = new X()`
      if (ts.isPropertyAccessExpression(recv) && recv.expression.kind === ts.SyntaxKind.ThisKeyword && ctx.thisClass) {
        const pt = propType(ctx.thisClass, recv.name.text);
        const t = pt && findMethod(pt.cls, m);
        if (pt && t) { record(t, 'STATIC', pt.how === 'new', pt.how === 'new' ? `this.${recv.name.text} is created with new ${pt.cls.name}()` : `this.${recv.name.text} is declared as ${pt.cls.name}; the runtime target may be an override`); return; }
      }
      if (ts.isIdentifier(recv)) {
        const rn = recv.text;
        const ty = lookupTyped(fm, ctx, rn);
        if (ty && ty !== 'untyped') {
          const t = findMethod(ty.cls, m);
          if (t) { record(t, 'STATIC', ty.how === 'new', ty.how === 'new' ? `"${rn}" is created with new ${ty.cls.name}()` : `"${rn}" is declared as ${ty.cls.name}; the runtime target may be an override`); return; }
        }
        if (!isShadowed(ctx, rn)) {
          const obj = fm.objects.get(rn)?.get(m);
          if (obj) { record(obj, 'STATIC', true, `member "${m}" of object "${rn}" in the same file`); return; }
          const locCls = fm.byName.get(rn);
          if (locCls?.kind === 'class') { const t = findMethod(locCls, m); if (t) { record(t, 'STATIC', true, `static member of "${rn}"`); return; } }
          const b = fm.bindings.get(rn);
          if (b) {
            if (!b.target) { calls.external++; return; }
            if (b.kind === 'namespace') {
              const t = resolveExport(b.target, m);
              if (t) record(t, 'STATIC', true, `member of namespace "${rn}" from "${b.specifier}"`);
              else { calls.ambiguous++; unresolved(fm, ctx, node, `"${m}" not found among static exports of "${b.specifier}"`); }
              return;
            }
            const ent = bindingEntity(b);
            if (ent.sym?.kind === 'class') { const t = findMethod(ent.sym, m); if (t) { record(t, 'STATIC', true, `static member of imported class "${rn}"`); return; } }
            const om = ent.members?.get(m);
            if (om) { record(om, 'STATIC', true, `member "${m}" of object "${rn}" imported from "${b.specifier}"`); return; }
            calls.external++; return;
          }
          if (GLOBALS.has(rn)) { calls.external++; return; }
        }
      }
      // Unknown receiver: only a project-wide unique method name gives a (labelled) guess.
      if (BUILTIN_METHODS.has(m)) { calls.external++; return; }
      const cands = globalMethods.get(m) ?? [];
      if (cands.length === 1) record(cands[0], 'INFERRED', false, `only method named "${m}" in the project; receiver type is unknown (no type inference)`);
      else if (cands.length > 1) { calls.ambiguous++; unresolved(fm, ctx, node, `receiver type unknown; ${cands.length} methods named "${m}"`, cands.map((c) => c.id)); }
      else calls.external++;
      return;
    }
    calls.dynamic++;
  }

  /** Identifier used as a component (JSX) or passed around as a value: only project functions/classes produce an edge. */
  function symOfIdentifier(fm: FileModel, ctx: Ctx, name: string): Sym | undefined {
    const l = lookupIdent(fm, ctx, name);
    if (l.kind === 'sym') return l.sym;
    if (l.kind === 'binding') return bindingSym(l.b);
    return undefined;
  }
  function handleJsx(fm: FileModel, ctx: Ctx, el: ts.JsxOpeningElement | ts.JsxSelfClosingElement) {
    const tag = el.tagName;
    let target: Sym | undefined, why = '';
    if (ts.isIdentifier(tag)) {
      if (!/^[A-Z]/.test(tag.text)) return;
      target = symOfIdentifier(fm, ctx, tag.text); why = `<${tag.text}> used as a component`;
    } else if (ts.isPropertyAccessExpression(tag) && ts.isIdentifier(tag.expression) && /^[A-Z]/.test(tag.expression.text)) {
      const b = fm.bindings.get(tag.expression.text);
      if (b?.kind === 'namespace' && b.target && !isShadowed(ctx, tag.expression.text)) target = resolveExport(b.target, tag.name.text);
      else if (!isShadowed(ctx, tag.expression.text)) target = fm.objects.get(tag.expression.text)?.get(tag.name.text);
      why = `<${tag.getText(fm.sf)}> used as a component`;
    }
    if (target && (target.kind === 'function' || target.kind === 'class' || target.kind === 'method')) addEdge(ctx.owner, target.id, 'renders', 'STATIC', true, why, refOf(fm, el));
  }
  function considerReference(fm: FileModel, ctx: Ctx, expr: ts.Expression | undefined) {
    if (!expr) return;
    const e = ts.isParenthesizedExpression(expr) ? unwrap(expr) : expr;
    if (!ts.isIdentifier(e)) return;
    const s = symOfIdentifier(fm, ctx, e.text);
    if (s && (s.kind === 'function' || s.kind === 'class')) addEdge(ctx.owner, s.id, 'references', 'STATIC', true, `"${e.text}" is passed or stored as a value (callback, handler, prop or registration)`, refOf(fm, e));
  }
  const isModuleExportsTarget = (n: ts.Node): boolean => (ts.isPropertyAccessExpression(n) && ((ts.isIdentifier(n.expression) && (n.expression.text === 'exports' || (n.expression.text === 'module' && n.name.text === 'exports'))) || isModuleExportsTarget(n.expression)));
  const inCjsExport = (n: ts.Node) => { const o = n.parent; const a = o?.parent; return !!o && ts.isObjectLiteralExpression(o) && !!a && ts.isBinaryExpression(a) && isModuleExportsTarget(a.left); };

  function makeScope(fm: FileModel, fn: ts.FunctionLikeDeclaration, sym: Sym | undefined): Scope {
    const typed = new Map<string, TypeRef>();
    for (const p of fn.parameters) if (ts.isIdentifier(p.name)) { const c = classOfTypeNode(fm, p.type); if (c) typed.set(p.name.text, { cls: c, how: 'annotation' }); }
    const scanBody = (n: ts.Node) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) {
        const list = n.parent;
        const t = typeOfDeclaration(fm, n, ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) !== 0);
        if (t) typed.set(n.name.text, t);
      }
      if (isFunctionLike(n) || ts.isClassLike(n)) return;
      ts.forEachChild(n, scanBody);
    };
    if (fn.body) ts.forEachChild(fn.body, scanBody);
    return { names: boundNames(fn), typed, fns: (sym && fm.nested.get(sym.id)) || EMPTY_FNS };
  }

  function visit(fm: FileModel, node: ts.Node, ctx: Ctx, depth = 0) {
    if (depth > MAX_VISIT_DEPTH) {
      if (!depthWarned.has(fm.path)) { depthWarned.add(fm.path); diagnostics.push({ severity: 'warning', file: fm.path, line: refOf(fm, node).line, message: 'Code nesting is extremely deep here; the rest of this expression was not analysed.' }); }
      return;
    }
    let c = ctx;
    const sym = nodeToSym.get(node);
    if (sym) {
      const thisClass = sym.kind === 'class' ? sym : sym.classSym ?? (sym.nestedIn && ts.isArrowFunction(node) ? ctx.thisClass : undefined);
      c = { ...c, owner: sym.id, thisClass };
    }
    if (isFunctionLike(node)) {
      c = { ...c, scopes: [...c.scopes, makeScope(fm, node, sym)] };
      if (!sym && !ts.isArrowFunction(node)) c = { ...c, thisClass: undefined };
    }
    if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression);
      const arg = node.arguments[0];
      const isReq = ts.isIdentifier(callee) && callee.text === 'require' && !c.scopes.some((s) => s.names.has('require'));
      if ((isReq || callee.kind === ts.SyntaxKind.ImportKeyword) && arg) {
        if (ts.isStringLiteralLike(arg)) noteImport(fm, arg.text, node, isReq ? 'require()' : 'dynamic import()', 'imports');
        else diagnostics.push({ severity: 'info', file: fm.path, line: refOf(fm, node).line, message: 'Dynamic import/require with a non-literal specifier cannot be resolved statically.' });
      } else handleCallLike(fm, c, node);
      for (const a of node.arguments) considerReference(fm, c, a);
    } else if (ts.isNewExpression(node)) {
      handleCallLike(fm, c, node);
      for (const a of node.arguments ?? []) considerReference(fm, c, a);
    } else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) handleJsx(fm, c, node);
    else if (ts.isJsxAttribute(node) && node.initializer && ts.isJsxExpression(node.initializer)) considerReference(fm, c, node.initializer.expression);
    else if (ts.isPropertyAssignment(node) && !inCjsExport(node)) considerReference(fm, c, node.initializer);
    else if (ts.isShorthandPropertyAssignment(node) && !inCjsExport(node)) considerReference(fm, c, node.name);
    else if (ts.isVariableDeclaration(node)) considerReference(fm, c, node.initializer);
    else if (ts.isReturnStatement(node)) considerReference(fm, c, node.expression);
    else if (ts.isArrayLiteralExpression(node)) for (const el of node.elements) considerReference(fm, c, el);
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && !isModuleExportsTarget(node.left)) considerReference(fm, c, node.right);
    ts.forEachChild(node, (ch) => visit(fm, ch, c, depth + 1));
  }
  const depthWarned = new Set<string>();
  const guarded = (fm: FileModel, what: string, fn: () => void) => {
    try { fn(); }
    catch (e) { diagnostics.push({ severity: 'warning', file: fm.path, message: `${what} of this file failed (${(e as Error).name}: ${(e as Error).message}). Results for it are incomplete.` }); }
  };

  for (const fm of models.values()) guarded(fm, 'Type preparation', () => prepareTypes(fm));
  done = 0;
  for (const fm of models.values()) {
    if (++done % 25 === 0) { onProgress?.(done, models.size); await yieldNow(); }
    guarded(fm, 'Relationship analysis', () => {
      for (const h of fm.heritage) {
        const parent = classOfExpr(fm, h.expr);
        if (parent) addEdge(h.cls.id, parent.id, 'extends', 'STATIC', true, 'declared with "extends"', refOf(fm, h.expr));
      }
      visit(fm, fm.sf, { owner: fm.fileId, scopes: [] });
    });
  }

  // ======================= Output =======================
  const edges = [...edgeMap.values()];
  const count = (items: string[]) => items.reduce<Record<string, number>>((a, k) => ((a[k] = (a[k] ?? 0) + 1), a), {});
  if (resolver.stats.tsconfigs || resolver.stats.packages) diagnostics.push({ severity: 'info', message: `Import resolution used ${resolver.stats.tsconfigs} tsconfig/jsconfig file(s) and ${resolver.stats.packages} local package(s).` });
  return {
    root: scan.root, nodes, edges, externalImports, unresolvedCalls,
    diagnostics: [...scan.diagnostics, ...diagnostics],
    stats: {
      files: models.size, nodesByKind: count(nodes.map((n) => n.kind)), edgesByKind: count(edges.map((e) => e.kind)),
      edgesByEvidence: count(edges.map((e) => e.evidence)), uncertainEdges: edges.filter((e) => !e.certain).length, calls,
    },
  };
}

// ---------- helpers ----------
function unwrap(e: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e) || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e) || ts.isAwaitExpression(e)) e = e.expression;
  return e;
}
/** `memo(fn)`, `React.forwardRef(fn)`, `useCallback(fn, deps)` ... -> the wrapped argument. */
function wrapperTarget(e: ts.Expression): ts.Expression | undefined {
  if (!ts.isCallExpression(e) || e.arguments.length === 0) return undefined;
  const c = e.expression;
  const name = ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) ? c.name.text : undefined;
  return name && WRAPPERS.has(name) ? unwrap(e.arguments[0]) : undefined;
}
/** The function node behind `() => {}`, `function(){}`, or `memo(() => {})`. */
function fnOf(e: ts.Expression): ts.ArrowFunction | ts.FunctionExpression | undefined {
  if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return e;
  const w = wrapperTarget(e);
  return w && (ts.isArrowFunction(w) || ts.isFunctionExpression(w)) ? w : undefined;
}
function requireSpecifier(e: ts.Expression): string | undefined {
  if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'require' && e.arguments[0] && ts.isStringLiteralLike(e.arguments[0])) return e.arguments[0].text;
  return undefined;
}
function propName(n: ts.PropertyName | undefined): string | undefined {
  if (!n) return undefined;
  if (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNumericLiteral(n) || ts.isPrivateIdentifier(n)) return n.text;
  return undefined;
}
function isFunctionLike(n: ts.Node): n is ts.FunctionLikeDeclaration {
  return ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isGetAccessor(n) || ts.isSetAccessor(n);
}
function boundNames(fn: ts.FunctionLikeDeclaration): Set<string> {
  const out = new Set<string>();
  const addBinding = (b: ts.BindingName) => {
    if (ts.isIdentifier(b)) out.add(b.text);
    else for (const el of b.elements) if (ts.isBindingElement(el)) addBinding(el.name);
  };
  for (const p of fn.parameters) addBinding(p.name);
  const scan = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n)) addBinding(n.name);
    else if (ts.isFunctionDeclaration(n) && n.name) { out.add(n.name.text); return; }
    else if (isFunctionLike(n) || ts.isClassLike(n)) return;
    ts.forEachChild(n, scan);
  };
  if (fn.body) ts.forEachChild(fn.body, scan);
  return out;
}
function cleanComment(raw: string): string {
  const lines = raw.replace(/^\/\*+/, '').replace(/\*+\/$/, '').split(/\r?\n/).map((l) => l.replace(/^\s*(\*|\/\/)?\s?/, '').trim());
  const out: string[] = [];
  for (const l of lines) { if (l.startsWith('@')) break; if (l) out.push(l); }
  return out.join(' ').slice(0, 300);
}
function leadingJsDoc(text: string, pos: number): string | undefined {
  const ranges = (ts.getLeadingCommentRanges(text, pos) ?? []).filter((r) => text.startsWith('/**', r.pos));
  const r = ranges[ranges.length - 1];
  const d = r && cleanComment(text.slice(r.pos, r.end));
  return d || undefined;
}
function fileDescription(text: string, sf: ts.SourceFile): string | undefined {
  const r = ts.getLeadingCommentRanges(text, 0)?.[0];
  if (!r) return undefined;
  const first = sf.statements[0];
  const gap = first ? text.slice(r.end, first.getStart(sf)) : '';
  const standalone = !first || (gap.match(/\n/g)?.length ?? 0) >= 2 || ts.isImportDeclaration(first) || ts.isExportDeclaration(first);
  if (!standalone) return undefined;
  return cleanComment(text.slice(r.pos, r.end)) || undefined;
}
