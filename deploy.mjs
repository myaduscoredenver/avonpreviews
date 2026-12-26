// Securely promote the encrypted Cloudflare Builds variable into a runtime Worker secret.
// No access code is committed, logged, or passed in command-line arguments.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const code = process.env.TOUR_CODE;
const env = { ...process.env };
delete env.TOUR_CODE;
let directory;
let exitCode = 1;
try {
  const args = ['--yes', 'wrangler@4.177.0', 'deploy'];
  if (code !== undefined) {
    if (code.length < 24 || code.length > 512) {
      console.error('TOUR_CODE must be a private access code between 24 and 512 characters.');
      process.exitCode = 1;
      throw new Error('Invalid access code length.');
    }
    directory = mkdtempSync(join(tmpdir(), 'avon-worker-secret-'));
    const file = join(directory, 'secrets.json');
    writeFileSync(file, JSON.stringify({ TOUR_CODE: code }), { mode: 0o600, flag: 'wx' });
    args.push('--secrets-file', file);
    console.log('Deploying with the encrypted TOUR_CODE runtime binding.');
  } else {
    console.log('No build secret present; Wrangler will require the existing runtime TOUR_CODE binding.');
  }
  const run = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, { stdio: 'inherit', env });
  if (run.error) console.error('Could not start Wrangler:', run.error.code || 'unknown error');
  exitCode = run.status ?? 1;
} catch (error) {
  console.error('Deployment setup failed:', error.message);
} finally {
  if (directory) rmSync(directory, { recursive: true, force: true });
}
process.exitCode = exitCode;
