import { spawn } from 'node:child_process';

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const services = [
  { name: 'backend', color: '\x1b[36m', args: ['run', 'dev', '--workspace=backend'] },
  { name: 'frontend', color: '\x1b[35m', args: ['run', 'dev', '--workspace=frontend'] },
];

const resetColor = '\x1b[0m';
const children = [];
let shuttingDown = false;

function prefixLines(stream, label, color, output) {
  let remainder = '';
  stream.on('data', (chunk) => {
    const text = remainder + chunk.toString('utf8');
    const lines = text.split(/\r?\n/);
    remainder = lines.pop() ?? '';
    for (const line of lines) {
      output.write(`${color}[${label}]${resetColor} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (remainder.length > 0) {
      output.write(`${color}[${label}]${resetColor} ${remainder}\n`);
    }
  });
}

function stopAll(signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed && child.exitCode === null) {
      child.kill(signal);
    }
  }
}

for (const svc of services) {
  const child = spawn(npmCmd, svc.args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });

  children.push(child);
  prefixLines(child.stdout, svc.name, svc.color, process.stdout);
  prefixLines(child.stderr, svc.name, svc.color, process.stderr);

  child.on('exit', (code, signal) => {
    const reason = signal ? `signal ${signal}` : `code ${code}`;
    process.stdout.write(`${svc.color}[${svc.name}]${resetColor} exited (${reason})\n`);
    if (!shuttingDown) {
      stopAll('SIGTERM');
      process.exitCode = code ?? 0;
    }
  });
}

process.on('SIGINT', () => {
  process.stdout.write('\nStopping backend and frontend...\n');
  stopAll('SIGINT');
});

process.on('SIGTERM', () => {
  stopAll('SIGTERM');
});
