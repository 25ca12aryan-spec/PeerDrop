import test from 'node:test';
import assert from 'node:assert/strict';
import { io as client } from 'socket.io-client';
import { once } from 'node:events';
import { createApp } from '../server.js';
test('real sockets enforce room isolation, validation, capacity and cleanup', async () => {
  const { http, io } = createApp({ ICE_SERVERS: '[]' }); http.listen(0); await once(http, 'listening');
  const url = `http://localhost:${http.address().port}`, sockets = [];
  const connect = async () => { const s = client(url, { transports: ['websocket'] }); sockets.push(s); await once(s, 'connect'); return s; };
  const request = (s, name, data = {}) => new Promise(resolve => s.emit(name, data, resolve));
  try {
    const a = await connect(), b = await connect(), c = await connect();
    const room = await request(a, 'create-room'); assert.ok(room.ok);
    assert.equal((await request(c, 'signal', { type: 'offer', sdp: 'x' })).ok, false);
    assert.equal((await request(b, 'join-room', { code: room.code, token: '0'.repeat(64) })).ok, false);
    const joined = await request(b, 'join-room', { code: room.code, token: room.token }); assert.ok(joined.ok);
    assert.equal((await request(c, 'join-room', { code: room.code })).ok, false);
    assert.equal((await request(a, 'signal', { type: 'unexpected' })).ok, false);
    const received = once(b, 'signal'); await request(a, 'signal', { type: 'offer', sdp: 'test-sdp', sessionId: joined.sessionId }); assert.equal((await received)[0].sdp, 'test-sdp');
    const left = once(b, 'peer-left'); a.disconnect(); await left;
    assert.equal((await request(c, 'join-room', { code: room.code })).ok, false);
    for (let i = 0; i < 10; i++) await request(c, 'join-room', { code: '000000' });
    assert.match((await request(c, 'join-room', { code: '000000' })).error, /Too many/);
    const res = await fetch(url); assert.equal(res.status, 200); assert.ok(res.headers.get('content-security-policy'));
  } finally { for (const s of sockets) s.disconnect(); await new Promise(resolve => io.close(resolve)); }
});
