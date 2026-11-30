import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { networkAddresses, networkConfig, publicOrigin, validIceServers } from '../server/network.js';
import { createApp } from '../server.js';
import { get } from 'node:http';
const httpStatus = (url, headers) => new Promise((resolve, reject) => get(url, { headers }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject));
const interfaces = { 'Ethernet 2': [{ family: 'IPv4', address: '192.168.56.1', internal: false }], 'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.45', internal: false }], Loopback: [{ family: 'IPv4', address: '127.0.0.1', internal: true }], VPN: [{ family: 'IPv4', address: '169.254.1.1', internal: false }] };
test('LAN discovery prefers Wi-Fi and excludes loopback/link-local', () => {
  const addresses = networkAddresses(interfaces);
  assert.equal(addresses.length, 2); assert.equal(addresses[0].address, '192.168.1.45');
  const config = networkConfig({}, 3000, true, addresses);
  assert.equal(config.shareOrigin, 'https://192.168.1.45:3000');
  assert.ok(config.allowedOrigins.has('https://localhost:3000')); assert.ok(!config.allowedOrigins.has('https://evil.example'));
  assert.equal(networkConfig({ HOST: '127.0.0.1' }, 3000, false, addresses).urls.length, 0);
});
test('canonical origins and STUN/TURN configuration are validated', () => {
  assert.equal(publicOrigin('https://drop.example/'), 'https://drop.example');
  for (const value of ['https://drop.example/path', 'https://user:pass@drop.example', 'file:///tmp', 'https://drop.example/#x']) assert.throws(() => publicOrigin(value));
  const config = networkConfig({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://drop.example' }, 3000, false, networkAddresses(interfaces));
  assert.deepEqual([...config.allowedOrigins], ['https://drop.example']);
  assert.ok(validIceServers([{ urls: ['stun:stun.example:3478', 'turns:relay.example:5349'], username: 'u', credential: 'p' }]));
  assert.ok(!validIceServers([{ urls: 'https://evil.example' }]));
  assert.throws(() => createApp({ TLS_CERT_FILE: 'only-cert' }), /both/);
});
test('Socket.IO accepts exact local origins and rejects foreign origins and spoofed hosts', async () => {
  const { http, io } = createApp({ ICE_SERVERS: '[]' }); http.listen(0, '0.0.0.0'); await once(http, 'listening');
  const origin = `http://127.0.0.1:${http.address().port}`, endpoint = `${origin}/socket.io/?EIO=4&transport=polling`;
  try {
    assert.equal((await fetch(endpoint, { headers: { Origin: origin } })).status, 200);
    assert.equal((await fetch(endpoint, { headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal(await httpStatus(endpoint, { Host: 'evil.example', Origin: origin }), 403);
    const config = await (await fetch(`${origin}/api/network`)).json();
    assert.ok(!config.shareOrigin.includes('evil.example'));
  } finally { await new Promise(resolve => io.close(resolve)); }
});
test('HTTPS tunnel origin is preserved for links and signaling without wildcard access', async () => {
  const origin = 'https://peerdrop-test.trycloudflare.com';
  const { http, io } = createApp({ NODE_ENV: 'production', HOST: '127.0.0.1', PUBLIC_ORIGIN: origin, TRUST_PROXY: '1', ICE_SERVERS: '[]' });
  http.listen(0, '127.0.0.1'); await once(http, 'listening');
  const local = `http://127.0.0.1:${http.address().port}`;
  try {
    const config = await (await fetch(`${local}/api/network`)).json();
    assert.equal(config.shareOrigin, origin); assert.equal(config.secure, true);
    const endpoint = `${local}/socket.io/?EIO=4&transport=polling`, Host = new URL(origin).host;
    assert.equal(await httpStatus(endpoint, { Host, Origin: origin }), 200);
    assert.equal(await httpStatus(endpoint, { Host, Origin: 'https://other.trycloudflare.com' }), 403);
  } finally { await new Promise(resolve => io.close(resolve)); }
});
