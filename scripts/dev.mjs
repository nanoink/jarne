import { spawn } from 'node:child_process';
const api = spawn(process.execPath, ['--watch', 'scripts/dev-api.mjs'], { stdio: 'inherit' });
const vite = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', ...process.argv.slice(2)],
  { stdio: 'inherit' },
);
const stop = () => {
  api.kill();
  vite.kill();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of [api, vite])
  child.on('exit', (code) => {
    stop();
    process.exit(code || 0);
  });
