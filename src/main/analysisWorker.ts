import { parentPort, workerData } from 'node:worker_threads';
import { analyzeInProcess } from './runAnalysis.ts';

// No top-level await: this file is bundled as CommonJS.
async function main(): Promise<void> {
  let last = 0;
  try {
    const output = await analyzeInProcess((workerData as { root: string }).root, (progress) => {
      const now = Date.now();
      if (now - last > 80) { last = now; parentPort?.postMessage({ type: 'progress', progress }); }
    });
    parentPort?.postMessage({ type: 'result', output });
  } catch (e) {
    parentPort?.postMessage({ type: 'error', message: (e as Error).message });
  }
}
void main();
