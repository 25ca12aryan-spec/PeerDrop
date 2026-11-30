import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { get } from 'node:https';
import { once } from 'node:events';

test('default npm start command loads LAN HTTPS config', { skip: !existsSync('.env.lan'), timeout: 15000 }, async () => {
  const probe = createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const command = JSON.parse(readFileSync('package.json', 'utf8')).scripts.start.split(' ');
  assert.equal(command.shift(), 'node');
  const env = { ...process.env, PORT: String(port) };
  for (const key of ['HOST', 'NODE_ENV', 'PUBLIC_ORIGIN', 'TLS_KEY_FILE', 'TLS_CERT_FILE']) delete env[key];
  const child = spawn(process.execPath, command, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  try {
    await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('exit', code => reject(new Error(`Server exited before startup (${code}): ${output}`)));
      child.stderr.on('data', data => { output += data; });
      child.stdout.on('data', data => { output += data; if (output.includes('Share:')) resolve(); });
    });
    assert.match(output, /PeerDrop listening on 0\.0\.0\.0:/);
    assert.match(output, /Local:   https:\/\/localhost:/);
    assert.match(output, /Network: https:\/\//);
    const status = await new Promise((resolve, reject) => get(`https://localhost:${port}/health`, { ca: readFileSync('.certs/lan/root-ca.crt') }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject));
    assert.equal(status, 200);
  } finally { const exited = once(child, 'exit'); child.kill(); await exited; }
});
