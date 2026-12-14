/** Shared data model for CodeScope. UI-independent: any analysis engine can produce these shapes. */

/** STATIC = found in source; RUNTIME = observed while running (not produced in V1); INFERRED = estimated. */
export type Evidence = 'STATIC' | 'RUNTIME' | 'INFERRED';
export type NodeKind = 'file' | 'function' | 'class' | 'method';
export type EdgeKind = 'imports' | 'reexports' | 'contains' | 'calls' | 'instantiates' | 'extends' | 'renders' | 'references';

export interface SourceRef { file: string; line: number; column: number }

export interface GraphNode {
  id: string;
  kind: NodeKind;
  name: string;
  /** Project-relative POSIX path. */
  file: string;
  line?: number;
  endLine?: number;
  exported: boolean;
  parent?: string;
  /** Taken verbatim from a leading source comment; never generated. */
  description?: string;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  evidence: Evidence;
  /** false => the relationship is uncertain and must be shown as such. */
  certain: boolean;
  reason: string;
  /** Source locations backing this relationship (capped). */
  refs: SourceRef[];
}

export interface Diagnostic {
  severity: 'error' | 'warning' | 'info';
  file?: string;
  line?: number;
  message: string;
}

export interface FileInfo { path: string; size: number; ext: string; analyzable: boolean }

export interface TreeNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  analyzable?: boolean;
  children?: TreeNode[];
}

export interface ScanResult {
  root: string;
  files: FileInfo[];
  tree: TreeNode;
  /** Ignored directory path -> reason. */
  ignoredDirs: string[];
  skipped: { path: string; reason: string }[];
  diagnostics: Diagnostic[];
  truncated: boolean;
}

export interface ExternalImport { file: string; specifier: string; line: number }

export interface UnresolvedCall {
  file: string;
  line: number;
  from: string;
  expression: string;
  reason: string;
  candidates?: string[];
}

export interface AnalysisStats {
  files: number;
  nodesByKind: Record<string, number>;
  edgesByKind: Record<string, number>;
  edgesByEvidence: Record<string, number>;
  uncertainEdges: number;
  calls: { resolved: number; inferred: number; ambiguous: number; external: number; local: number; dynamic: number };
}

export interface AnalysisResult {
  root: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  externalImports: ExternalImport[];
  unresolvedCalls: UnresolvedCall[];
  diagnostics: Diagnostic[];
  stats: AnalysisStats;
}
