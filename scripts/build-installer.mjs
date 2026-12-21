// Builds the Windows installer from dist/win-unpacked using NSIS directly.
// Works on Windows and Linux (electron-builder's bundled makensis), no Wine needed.
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const src = path.join(root, 'dist', 'win-unpacked');
const out = path.join(root, 'dist', `PandaDesktopPet-Setup-${pkg.version}.exe`);
if (!fs.existsSync(path.join(src, 'PandaDesktopPet.exe'))) {
  console.error('dist/win-unpacked is missing — run "npm run dist:dir" first.');
  process.exit(1);
}

function findMakensis() {
  if (process.env.MAKENSIS) return process.env.MAKENSIS;
  const cache = process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache', 'nsis')
    : path.join(os.homedir(), '.cache', 'electron-builder', 'nsis');
  if (fs.existsSync(cache)) {
    for (const d of fs.readdirSync(cache).filter((x) => x.startsWith('nsis-3')).sort().reverse()) {
      const exe = process.platform === 'win32' ? path.join(cache, d, 'makensis.exe')
        : path.join(cache, d, process.platform === 'darwin' ? 'mac' : 'linux', 'makensis');
      if (fs.existsSync(exe)) return { exe, dir: path.join(cache, d) };
    }
  }
  return { exe: 'makensis', dir: null };
}

const { exe, dir } = typeof findMakensis() === 'string' ? { exe: findMakensis(), dir: null } : findMakensis();
const env = { ...process.env };
if (dir && process.platform !== 'win32') env.NSISDIR = dir;
const flag = process.platform === 'win32' ? '/' : '-';
execFileSync(exe, [`${flag}V2`, `${flag}DVERSION=${pkg.version}`, `${flag}DSRC=${src}`, `${flag}DOUT=${out}`, 'installer.nsi'],
  { cwd: path.join(root, 'installer'), stdio: 'inherit', env });
console.log(`Installer: ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
