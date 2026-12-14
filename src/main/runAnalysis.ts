import { Worker } from 'node:worker_threads';
import { analyzeProject } from '../core/analyzer.ts';
import { scanProject } from '../core/scanner.ts';
import type { AnalysisResult, ScanResult } from '../core/types.ts';
import type { Progress } from '../shared/api.ts';

export interface AnalysisOutput { scan: ScanResult; analysis: AnalysisResult }
export type ProgressFn = (p: Progress) => void;

/** Real scan + real analysis, in the calling thread. */
export async function analyzeInProcess(root: string, onProgress: ProgressFn = () => {}): Promise<AnalysisOutput> {
  const scan = await scanProject(root, { onProgress: (n) => onProgress({ phase: 'scanning', done: n }) });
  const analysis = await analyzeProject(scan, (done, total) => onProgress({ phase: 'analyzing', done, total }));
  return { scan, analysis };
}

/**
 * Same work in a worker thread so the Electron main process stays responsive.
 * If the worker cannot start at all, falls back to in-process analysis.
 */
export function analyzeInWorker(workerFile: string, root: string, onProgress: ProgressFn = () => {}): Promise<AnalysisOutput> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let gotMessage = false;
    let worker: Worker;
    try { worker = new Worker(workerFile, { workerData: { root } }); }
    catch { analyzeInProcess(root, onProgress).then(resolve, reject); return; }
    const finish = (fn: () => void) => { if (!settled) { settled = true; fn(); } };
    worker.on('message', (m: { type: string } & Record<string, unknown>) => {
      gotMessage = true;
      if (m.type === 'progress') onProgress(m.progress as Progress);
      else if (m.type === 'result') finish(() => resolve(m.output as AnalysisOutput));
      else if (m.type === 'error') finish(() => reject(new Error(String(m.message))));
    });
    worker.on('error', (e) => {
      if (!gotMessage) finish(() => { analyzeInProcess(root, onProgress).then(resolve, reject); });
      else finish(() => reject(e));
    });
    worker.on('exit', (code) => finish(() => reject(new Error(`Analysis worker exited unexpectedly (code ${code}).`))));
  });
}
