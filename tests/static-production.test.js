import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createApp } from '../server.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const assets = [
  'public/index.html', 'public/css/style.css', 'public/css/tokens.css',
  'public/js/app.js', 'public/js/signaling.js', 'public/js/webrtc.js',
  'public/js/file-transfer.js', 'public/js/ui.js',
  'public/assets/logo.svg', 'public/assets/qrcode.js'
];

test('public entrypoint and assets use exact Linux-compatible path casing', () => {
  for (const asset of assets) {
    let current = root;
    for (const segment of asset.split('/')) {
      assert.ok(readdirSync(current).includes(segment), `Case-sensitive path mismatch: ${asset}`);
      current = join(current, segment);
    }
  }
});

test('unchanged production static middleware serves homepage, health and every asset outside the repo cwd', async () => {
  const previous = process.cwd();
  const origin = 'https://peerdrop-test.onrender.com';
  const { http, io } = createApp({ RENDER: 'true', RENDER_EXTERNAL_URL: origin, ICE_SERVERS: '[]' });
  try {
    process.chdir(tmpdir());
    http.listen(0, '127.0.0.1'); await once(http, 'listening');
    const base = `http://127.0.0.1:${http.address().port}`;
    const expected = readFileSync(join(root, 'public/index.html'), 'utf8');
    for (const route of ['/', '/index.html']) {
      const res = await fetch(base + route);
      assert.equal(res.status, 200, route);
      assert.match(res.headers.get('content-type'), /text\/html/);
      assert.equal(await res.text(), expected);
      assert.ok(res.headers.get('content-security-policy'));
    }
    const health = await fetch(base + '/health');
    assert.equal(health.status, 200); assert.deepEqual(await health.json(), { status: 'ok' });
    for (const path of assets.slice(1).map(p => '/' + p.slice('public/'.length)).concat([
      '/vendor/lucide/lucide.js', '/vendor/hash/sha256.umd.min.js', '/socket.io/socket.io.js'
    ])) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.ok((await res.text()).length > 0, path);
    }
    const network = await (await fetch(base + '/api/network')).json();
    assert.equal(network.shareOrigin, origin);
    assert.equal((await fetch(base + '/missing-file.js')).status, 404);
    assert.equal((await fetch(base + '/.env')).status, 404);
  } finally {
    process.chdir(previous);
    await new Promise(resolve => io.close(resolve));
  }
});
