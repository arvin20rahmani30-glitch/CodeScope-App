/** Arrowhead geometry for directed edges (pure, unit-tested). Screen coordinates in CSS pixels. */
export interface Arrow { tipX: number; tipY: number; leftX: number; leftY: number; rightX: number; rightY: number }

/** Arrowhead for the segment a -> b, sitting just outside the target node's radius. Null when the segment is too short to read. */
export function arrowHead(ax: number, ay: number, bx: number, by: number, targetRadius: number, size = 7, minVisible = 14): Arrow | null {
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < targetRadius + size + minVisible) return null;
  const ux = dx / len, uy = dy / len;
  const tipX = bx - ux * (targetRadius + 1.5), tipY = by - uy * (targetRadius + 1.5);
  const baseX = tipX - ux * size, baseY = tipY - uy * size;
  const px = -uy * size * 0.5, py = ux * size * 0.5;
  return { tipX, tipY, leftX: baseX + px, leftY: baseY + py, rightX: baseX - px, rightY: baseY - py };
}
