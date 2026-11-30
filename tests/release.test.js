import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

test('real Git ignore rules exclude local secrets and candidate source passes indexed release check', () => {
  // Use a disposable Git index, never initialize or alter the user's repository.
  const temp = mkdtempSync(join(tmpdir(), 'peerdrop-release-'));
  const gitDir = join(temp, 'repository.git'), root = process.cwd();
  try {
    execFileSync('git', ['init', '--bare', gitDir], { stdio: 'pipe' });
    const env = { ...process.env, GIT_DIR: gitDir, GIT_WORK_TREE: root };
    execFileSync('git', ['add', '--all'], { env, stdio: 'pipe' });
    const files = execFileSync('git', ['ls-files'], { env, encoding: 'utf8' });
    assert.ok(files.includes('.env.example')); assert.ok(files.includes('render.yaml'));
    assert.ok(!files.split('\n').some(file => file.startsWith('.certs/') || file === '.env.lan' || file.startsWith('node_modules/')));
    const result = execFileSync(process.execPath, ['scripts/check-release.js'], { env, encoding: 'utf8' });
    assert.match(result, /Release check passed/);
  } finally {
    assert.ok(resolve(temp).startsWith(resolve(tmpdir()) + '\\') || resolve(temp).startsWith(resolve(tmpdir()) + '/'));
    rmSync(temp, { recursive: true, force: true });
  }
});
