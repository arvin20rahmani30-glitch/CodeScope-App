import { writeFile } from 'node:fs/promises';
import { analyzeProject, scanProject } from './core/index.ts';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
const jsonIdx = args.indexOf('--json');
if (!dir) { console.error('Usage: node src/cli.ts <project-folder> [--json out.json]'); process.exit(2); }
try {
  const scan = await scanProject(dir);
  const result = await analyzeProject(scan);
  console.log(`Project: ${scan.root}`);
  console.log(`Files: ${scan.files.length} (${result.stats.files} analyzed) | ignored dirs: ${scan.ignoredDirs.length}`);
  console.log('Nodes:', JSON.stringify(result.stats.nodesByKind));
  console.log('Edges by kind:', JSON.stringify(result.stats.edgesByKind));
  console.log('Edges by evidence:', JSON.stringify(result.stats.edgesByEvidence), `| uncertain: ${result.stats.uncertainEdges}`);
  console.log('Calls:', JSON.stringify(result.stats.calls));
  for (const d of result.diagnostics) console.log(`[${d.severity}] ${d.file ?? ''}${d.line ? ':' + d.line : ''} ${d.message}`);
  if (jsonIdx >= 0 && args[jsonIdx + 1]) { await writeFile(args[jsonIdx + 1], JSON.stringify(result, null, 2)); console.log(`Wrote ${args[jsonIdx + 1]}`); }
} catch (e) { console.error(`Error: ${(e as Error).message}`); process.exit(1); }
