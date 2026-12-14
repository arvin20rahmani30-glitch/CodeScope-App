/**
 * Vue / Svelte single-file components: keep only the <script> blocks, replacing everything else
 * with blanks (newlines preserved) so that offsets and LINE NUMBERS stay identical to the real file.
 * Template usage (`<Comp/>`, `@click="..."`) is NOT analysed.
 */
export function maskSfc(text: string): string {
  const out = text.replace(/[^\n\r]/g, ' ').split('');
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const start = m.index + m[0].indexOf('>') + 1;
    for (let i = 0; i < m[1].length; i++) out[start + i] = text[start + i];
  }
  return out.join('');
}
export const isSfc = (file: string) => /\.(vue|svelte)$/i.test(file);
