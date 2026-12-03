import { spawn } from 'node:child_process';
import { mkdtemp, cp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import net from 'node:net';

const root = await mkdtemp(join(tmpdir(), 'taxguard-production-smoke-'));
let child;
try {
  for (const name of ['package.json', 'package-lock.json', 'build', 'dist']) {
    await cp(name, join(root, name), { recursive: true });
  }
  const env = { PATH: process.env.PATH, HOME: root, NODE_ENV: 'production', CI: 'true' };
  const npmArgs = ['ci', '--omit=dev', '--include=optional', '--ignore-scripts'];
  const windows = process.platform === 'win32';
  if (windows && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  const install = windows
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm.cmd', ...npmArgs], { cwd: root, env, stdio: 'inherit' })
    : spawn('npm', npmArgs, { cwd: root, env, stdio: 'inherit' });
  const [code] = await once(install, 'exit');
  if (code !== 0) throw new Error('Production dependency installation failed');
  for (const name of ['vite', '@electric-sql/pglite']) {
    const exists = await access(join(root, 'node_modules', name)).then(() => true, () => false);
    if (exists) throw new Error('Development dependency unexpectedly present: ' + name);
  }
  const socket = net.createServer();
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve); });
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  child = spawn(process.execPath, ['build/server.cjs'], { cwd: root, env: { ...env, PORT: String(port) }, stdio: 'inherit' });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error('Production server exited before health check');
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(1000) });
      if (response.ok && (response.headers.get('content-type') || '').includes('json')) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error('Production process health check failed');
  console.log('Production-only startup passed; hosted database readiness is not asserted.');
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
  }
  await rm(root, { recursive: true, force: true });
}
