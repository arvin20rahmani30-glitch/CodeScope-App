// Build script (esbuild). Usage: node scripts/build.mjs [--allow-missing-three]
// --allow-missing-three: only for environments where `three` cannot be installed; the 3D view then
// fails to load at runtime and the 2D fallback is used. Never use it for a release build.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';

const allowMissingThree = process.argv.includes('--allow-missing-three');
const require = createRequire(import.meta.url);
let threeInstalled = true;
try { require.resolve('three'); } catch { threeInstalled = false; }
if (!threeInstalled && !allowMissingThree) {
  console.error('Error: the "three" package is not installed. Run `npm install` first.');
  process.exit(1);
}

await rm('dist', { recursive: true, force: true });
await mkdir('dist/renderer', { recursive: true });
await mkdir('dist/assets', { recursive: true });

const common = { bundle: true, sourcemap: true, logLevel: 'info', loader: { '.ts': 'ts' } };

await build({
  ...common, entryPoints: { main: 'src/main/main.ts', preload: 'src/main/preload.ts', analysisWorker: 'src/main/analysisWorker.ts' },
  outdir: 'dist/main', platform: 'node', format: 'cjs', target: 'node20', outExtension: { '.js': '.cjs' },
  external: ['electron', 'typescript'],
});

await build({
  ...common, entryPoints: ['src/renderer/main.tsx'], outdir: 'dist/renderer', platform: 'browser', format: 'esm',
  splitting: true, target: 'chrome120', jsx: 'automatic', minify: true, legalComments: 'linked',
  define: { 'process.env.NODE_ENV': '"production"' },
  external: threeInstalled ? [] : ['three'],
});

await cp('src/renderer/index.html', 'dist/renderer/index.html');
await cp('src/renderer/styles.css', 'dist/renderer/styles.css');
await cp('assets/codescope-mark.svg', 'dist/renderer/codescope-mark.svg');
await cp('assets/codescope.ico', 'dist/assets/codescope.ico');
console.log(`Build complete. three bundled: ${threeInstalled}`);
