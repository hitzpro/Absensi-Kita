#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function log(msg) {
  console.log(`[Open Attendance Setup] ${msg}`);
}

const majorNode = Number(process.versions.node.split('.')[0]);
if (!Number.isFinite(majorNode) || majorNode < 20) {
  console.error(
    `[Open Attendance Setup] Node.js v20+ diperlukan (saat ini: v${process.versions.node}).`
  );
  process.exit(1);
}

// 1. Ensure .env exists with zero-config SQLite + local cryptographic secrets
const envPath = path.join(rootDir, '.env');
const envExamplePath = path.join(rootDir, '.env.example');
if (!fs.existsSync(envPath)) {
  const baseEnv = fs.existsSync(envExamplePath)
    ? fs.readFileSync(envExamplePath, 'utf8')
    : 'API_PORT=3000\nTZ=Asia/Jakarta\nDB_CLIENT=sqlite\nPIN_PEPPER=\n';

  const pinPepper = crypto.randomBytes(32).toString('hex');
  const jwtSecret = crypto.randomBytes(32).toString('hex');

  let nextEnv = baseEnv
    .replace(/^DB_CLIENT=.*$/m, 'DB_CLIENT=sqlite')
    .replace(/^PIN_PEPPER=.*$/m, `PIN_PEPPER=${pinPepper}`);

  if (!/^JWT_SECRET=/m.test(nextEnv)) {
    nextEnv += `\nJWT_SECRET=${jwtSecret}\n`;
  }
  fs.writeFileSync(envPath, nextEnv, 'utf8');
  log('File .env dibuat otomatis (mode SQLite siap pakai).');
} else {
  log('File .env ditemukan, menggunakan konfigurasi yang ada.');
}

// 2. Install npm dependencies if node_modules or vite is missing
const nodeModulesVite = path.join(rootDir, 'node_modules', 'vite');
if (!fs.existsSync(nodeModulesVite)) {
  log('Menginstal dependensi npm (npm install)...');
  const install = spawnSync(npmCmd, ['install'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWin,
  });
  if (install.status !== 0) {
    console.error('[Open Attendance Setup] npm install gagal.');
    process.exit(install.status ?? 1);
  }
} else {
  log('Dependensi node_modules sudah terpasang.');
}

// 3. Start full-stack server (Express API + Vite SPA + auto DB migrations)
const portMatch = fs.readFileSync(envPath, 'utf8').match(/^API_PORT=(\d+)/m);
const port = portMatch?.[1] || '3000';

log(`Menjalankan server pada http://localhost:${port}`);
log(`  -> Panel Admin & Login : http://localhost:${port}/`);
log(`  -> Portal User & PWA   : http://localhost:${port}/portal`);

const child = spawn(npmCmd, ['run', 'dev'], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: isWin,
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
