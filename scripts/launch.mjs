// Launches Electron. With --dev it also starts the Vite dev server and points Electron at it.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dev = process.argv.includes('--dev');
const isWindows = process.platform === 'win32';
const PORT = 5173;
const URL = `http://localhost:${PORT}`;

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
if (dev) env.VITE_DEV_SERVER_URL = URL;

let vite = null;
if (dev) {
  // On Windows npx is npx.cmd, which Node refuses to spawn without a shell.
  vite = spawn(isWindows ? 'npx.cmd' : 'npx', ['vite', '--port', String(PORT), '--strictPort'], {
    stdio: 'inherit',
    env,
    shell: isWindows,
  });
  vite.on('error', (err) => {
    console.error('Could not start the Vite dev server:', err.message);
    process.exit(1);
  });
  for (let i = 0; ; i++) {
    try {
      await fetch(URL);
      break;
    } catch {
      if (i > 100) throw new Error('Vite dev server did not start');
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

const electron = spawn(require('electron'), ['.'], { stdio: 'inherit', env });

// `vite.kill()` only reaches the cmd.exe wrapper on Windows; taskkill /T takes the tree with it.
function killVite() {
  if (!vite || vite.killed) return;
  if (isWindows && vite.pid) spawn('taskkill', ['/pid', String(vite.pid), '/f', '/t'], { stdio: 'ignore' });
  else vite.kill();
}

const stop = () => {
  killVite();
  electron.kill();
};
electron.on('exit', (code) => {
  killVite();
  process.exit(code ?? 0);
});
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
