import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { get } from 'node:http';
import { io as client } from 'socket.io-client';
import { deploymentEnvironment, clientAddress, listenPort } from '../server/deployment.js';
import { createIceProvider } from '../server/ice.js';
import { createApp } from '../server.js';
import { Rooms } from '../server/rooms.js';
import { sensitivePath, sensitiveContent } from '../scripts/check-release.js';

test('Render config uses managed HTTPS, public URL and assigned port, ignoring local certificates', () => {
  const env = deploymentEnvironment({ RENDER: 'true', RENDER_EXTERNAL_URL: 'https://peerdrop-test.onrender.com', PORT: '10000', HOST: '127.0.0.1', TLS_KEY_FILE: 'missing-secret.pem', TLS_CERT_FILE: 'missing-cert.pem' });
  assert.equal(env.PUBLIC_ORIGIN, 'https://peerdrop-test.onrender.com'); assert.equal(env.HOST, '0.0.0.0');
  assert.equal(env.TLS_KEY_FILE, ''); assert.equal(env.TRUST_PROXY, '1'); assert.equal(listenPort(env), 10000);
  assert.equal(deploymentEnvironment({ ...env, PUBLIC_ORIGIN: 'https://drop.example.com' }).PUBLIC_ORIGIN, 'https://drop.example.com');
  assert.throws(() => listenPort({ PORT: '-1' })); assert.throws(() => deploymentEnvironment({ TRUST_PROXY: 'true' }));
});
test('only the nearest validated forwarded IP is used', () => {
  const req = { headers: { 'x-forwarded-for': '192.0.2.100, 198.51.100.7' }, socket: { remoteAddress: '127.0.0.1' } };
  assert.equal(clientAddress(req, true), '198.51.100.7'); assert.equal(clientAddress(req, false), '127.0.0.1');
  req.headers['x-forwarded-for'] = 'garbage'; assert.equal(clientAddress(req, true), '127.0.0.1');
});
test('TURN credentials are unique, timestamped, HMAC signed and do not expose shared secret', () => {
  const secret = 'test-only-secret-not-for-production-123';
  const provider = createIceProvider({ NODE_ENV: 'production', ICE_SERVERS: '[]', TURN_URLS: '["turns:relay.example.com:5349"]', TURN_SHARED_SECRET: secret, TURN_CREDENTIAL_TTL_SECONDS: '600' });
  const first = provider(1000000)[0], second = provider(1000000)[0];
  assert.match(first.username, /^1600:/); assert.notEqual(first.username, second.username);
  assert.equal(first.credential, createHmac('sha1', secret).update(first.username).digest('base64'));
  assert.ok(!JSON.stringify(first).includes(secret));
  assert.throws(() => createIceProvider({ NODE_ENV: 'production', ICE_SERVERS: '[{"urls":"turn:relay.example.com","username":"static","credential":"static"}]' }), /static/);
  assert.throws(() => createIceProvider({ TURN_URLS: '["turn:relay.example.com"]' }), /together/);
});
test('paired rooms have a bounded lifetime independent of unused code TTL', () => {
  const rooms = new Rooms(300000, 1000), room = rooms.create('owner');
  rooms.join(room.code, room.token, 'guest'); room.expires = 0;
  assert.equal(rooms.expired().length, 0); room.sessionExpires = Date.now() - 1;
  assert.equal(rooms.expired().length, 1);
});
test('release guard rejects private files and inline keys', () => {
  for (const path of ['.env', '.env.lan', '.env.production', 'backup/server-key.pem', '.certs/lan/root-ca.crt', 'credentials.json']) assert.equal(sensitivePath(path), true);
  for (const path of ['.env.example', 'render.yaml', 'server/ice.js']) assert.equal(sensitivePath(path), false);
  assert.ok(sensitiveContent('-----BEGIN RSA ' + 'PRIVATE KEY-----'));
  assert.ok(sensitiveContent('TURN_SHARED_' + 'SECRET=actual-secret'));
  assert.equal(sensitiveContent('TURN_SHARED_SECRET=\n'), false);
});
test('Render-like HTTP backend handles canonical links and WebSocket pairing with fresh TURN credentials', async () => {
  const origin = 'https://peerdrop-test.onrender.com';
  const { http, io } = createApp({ RENDER: 'true', RENDER_EXTERNAL_URL: origin, TLS_KEY_FILE: 'missing.pem', TLS_CERT_FILE: 'missing.pem', ICE_SERVERS: '[]', TURN_URLS: '["turn:relay.example.com:3478"]', TURN_SHARED_SECRET: 'test-only-secret-not-for-production-123' });
  http.listen(0, '127.0.0.1'); await once(http, 'listening');
  const url = `http://127.0.0.1:${http.address().port}`, sockets = [];
  const headers = { Host: new URL(origin).host, Origin: origin, 'X-Forwarded-For': '198.51.100.10' };
  const connect = async () => { const socket = client(url, { transports: ['websocket'], extraHeaders: headers, reconnection: false }); sockets.push(socket); await once(socket, 'connect'); return socket; };
  try {
    const health = await fetch(`${url}/health`); assert.equal(health.status, 200);
    const config = await (await fetch(`${url}/api/network`)).json(); assert.equal(config.shareOrigin, origin); assert.deepEqual(config.networkUrls, []);
    const a = await connect(), b = await connect();
    const request = (socket, event, data = {}) => new Promise(resolve => socket.emit(event, data, resolve));
    const room = await request(a, 'create-room'); assert.match(room.code, /^\d{6}$/);
    const aPaired = once(a, 'paired'), bPaired = once(b, 'paired');
    assert.ok((await request(b, 'join-room', { code: room.code, token: room.token })).ok);
    const first = (await aPaired)[0], second = (await bPaired)[0];
    assert.notEqual(first.iceServers[0].username, second.iceServers[0].username);
    const status = await new Promise((resolve, reject) => get(`${url}/socket.io/?EIO=4&transport=polling`, { headers: { ...headers, Origin: 'https://evil.example' } }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject));
    assert.equal(status, 403);
  } finally { sockets.forEach(s => s.disconnect()); await new Promise(resolve => io.close(resolve)); }
});
