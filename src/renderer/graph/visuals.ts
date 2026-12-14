import type { EdgeKind, NodeKind } from '../../core/types.ts';

export const BG_HEX = 0x060914;
export const NODE_STYLE: Record<NodeKind, { css: string; hex: number; size: number; label: string }> = {
  file: { css: '#22d3ee', hex: 0x22d3ee, size: 1.5, label: 'File' },
  class: { css: '#8b5cf6', hex: 0x8b5cf6, size: 1.15, label: 'Class' },
  function: { css: '#3b82f6', hex: 0x3b82f6, size: 0.85, label: 'Function' },
  method: { css: '#a5b4fc', hex: 0xa5b4fc, size: 0.7, label: 'Method' },
};
export const EDGE_STYLE: Record<EdgeKind, { css: string; hex: number; label: string }> = {
  imports: { css: '#22d3ee', hex: 0x22d3ee, label: 'imports' },
  reexports: { css: '#06b6d4', hex: 0x06b6d4, label: 're-exports' },
  calls: { css: '#3b82f6', hex: 0x3b82f6, label: 'calls' },
  instantiates: { css: '#8b5cf6', hex: 0x8b5cf6, label: 'instantiates' },
  extends: { css: '#c084fc', hex: 0xc084fc, label: 'extends' },
  renders: { css: '#f472b6', hex: 0xf472b6, label: 'renders' },
  references: { css: '#2dd4bf', hex: 0x2dd4bf, label: 'references' },
  contains: { css: '#334155', hex: 0x334155, label: 'contains' },
};
/** Uncertain relationships (certain=false) are drawn dashed and amber, regardless of kind. */
export const UNCERTAIN = { css: '#f59e0b', hex: 0xf59e0b };
export const NODE_KINDS = Object.keys(NODE_STYLE) as NodeKind[];
export const EDGE_KINDS = Object.keys(EDGE_STYLE) as EdgeKind[];

export const NODE_MEANING: Record<NodeKind, string> = {
  file: 'Source file',
  class: 'Class declaration',
  function: 'Function (also arrow and nested functions)',
  method: 'Class method or object-literal member',
};
export const EDGE_MEANING: Record<EdgeKind, string> = {
  imports: 'A file imports another file',
  reexports: 'A file re-exports another (export … from)',
  calls: 'Code calls a function or method',
  instantiates: 'Code creates an instance with new',
  extends: 'A class extends another class',
  renders: 'A JSX component is used by other code',
  references: 'Function or class passed or stored as a value (callback, handler, prop)',
  contains: 'Declared inside (faint hierarchy line)',
};
