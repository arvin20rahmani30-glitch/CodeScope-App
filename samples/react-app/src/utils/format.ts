export function formatTitle(text: string): string {
  return text.trim().replace(/^./, (c) => c.toUpperCase());
}
