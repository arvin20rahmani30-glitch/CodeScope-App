import { spawnSync } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const root = process.cwd();
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const builderCli = path.join(root, 'node_modules', 'electron-builder', 'cli.js');
const release = path.join(root, 'release');
const unpacked = path.join(release, 'win-unpacked');
const icon = path.join(root, 'assets', 'codescope.ico');

function runNode(args) {
  const result = spawnSync(process.execPath, [builderCli, ...args], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function findRcedit() {
  const cache = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'electron-builder', 'Cache', 'winCodeSign');
  const dirs = await readdir(cache, { withFileTypes: true }).catch(() => []);
  for (const dir of dirs.filter((entry) => entry.isDirectory())) {
    const candidate = path.join(cache, dir.name, 'rcedit-x64.exe');
    if (await stat(candidate).then(() => true).catch(() => false)) return candidate;
  }
  throw new Error('rcedit-x64.exe is missing from electron-builder winCodeSign cache. Build stopped to avoid producing an EXE with the generic Electron icon.');
}

console.log('[1/3] Building the unpacked Windows application...');
runNode(['--win', 'dir', '--publish', 'never']);

console.log('[2/3] Embedding the official CodeScope icon and Windows metadata...');
const rcedit = await findRcedit();
const executable = path.join(unpacked, 'CodeScope.exe');
const edit = spawnSync(rcedit, [
  executable,
  '--set-icon', icon,
  '--set-file-version', pkg.version,
  '--set-product-version', pkg.version,
  '--set-version-string', 'FileDescription', 'CodeScope',
  '--set-version-string', 'ProductName', 'CodeScope',
  '--set-version-string', 'CompanyName', 'CodeScope',
  '--set-version-string', 'InternalName', 'CodeScope.exe',
  '--set-version-string', 'OriginalFilename', 'CodeScope.exe',
], { cwd: root, stdio: 'inherit' });
if (edit.error) throw edit.error;
if (edit.status !== 0) process.exit(edit.status ?? 1);

console.log('[3/3] Packaging the icon-corrected application as installer and portable EXE...');
runNode(['--win', 'nsis', 'portable', '--prepackaged', unpacked, '--publish', 'never']);
console.log('Windows installer and portable EXE are ready in release/.');
