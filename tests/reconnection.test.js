import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io as client } from 'socket.io-client';
import { createApp } from '../server.js';
import { Peer } from '../public/js/webrtc.js';

test('waiting rooms can join, duplicate joins are idempotent, stale signals/leaves cannot destroy a new pairing', async () => {
  const { http, io } = createApp({ ICE_SERVERS: '[]' }); http.listen(0); await once(http, 'listening');
  const clients = [];
  const connect = async () => { const c = client(`http://localhost:${http.address().port}`, { transports: ['websocket'] }); clients.push(c); await once(c, 'connect'); return c; };
  const request = (c, type, data = {}) => new Promise(resolve => c.emit(type, data, resolve));
  try {
    const a = await connect(), b = await connect();
    const first = await request(a, 'create-room'); await request(b, 'create-room');
    const joined = await request(b, 'join-room', { code: first.code }); assert.ok(joined.ok);
    assert.equal((await request(b, 'join-room', { code: first.code })).alreadyPaired, true);
    await request(a, 'leave-room', { sessionId: joined.sessionId });
    const second = await request(a, 'create-room');
    const next = await request(b, 'join-room', { code: second.code }); assert.ok(next.ok);
    assert.notEqual(joined.sessionId, next.sessionId);
    await request(a, 'leave-room', { sessionId: joined.sessionId });
    assert.equal((await request(a, 'signal', { type: 'offer', sdp: 'stale', sessionId: joined.sessionId })).ok, false);
    const incoming = once(b, 'signal');
    assert.ok((await request(a, 'signal', { type: 'offer', sdp: 'current', sessionId: next.sessionId })).ok);
    assert.equal((await incoming)[0].sdp, 'current');
    assert.ok((await request(a, 'connection-ready', { sessionId: next.sessionId })).ok);
    const left = once(a, 'peer-left'); b.disconnect(); await left;
    const replacement = await request(a, 'create-room'); assert.ok(replacement.ok);
    b.connect(); await once(b, 'connect');
    await request(b, 'create-room');
    assert.ok((await request(b, 'join-room', { code: replacement.code })).ok);
  } finally { clients.forEach(c => c.disconnect()); await new Promise(resolve => io.close(resolve)); }
});

test('early ICE is queued until SDP and stale sessions are ignored', async () => {
  const original = globalThis.RTCPeerConnection, operations = [], sent = [];
  globalThis.RTCPeerConnection = class {
    async setRemoteDescription(data) { await Promise.resolve(); this.remoteDescription = data; operations.push('remote'); }
    async addIceCandidate(c) { assert.ok(this.remoteDescription); operations.push(c.candidate); }
    async createAnswer() { return { type: 'answer', sdp: 'answer' }; }
    async setLocalDescription(data) { this.localDescription = data; }
    close() {}
  };
  const peer = new Peer({ request: async (type, data) => sent.push({ type, data }) }, () => {}, state => { assert.ok(!state.startsWith('error:'), state); });
  try {
    await peer.start({ initiator: false, sessionId: 'new', iceServers: [] });
    await peer.signal({ type: 'candidate', candidate: { candidate: 'early' }, sessionId: 'new' });
    assert.deepEqual(operations, []);
    await Promise.all([
      peer.signal({ type: 'offer', sdp: 'offer', sessionId: 'new' }),
      peer.signal({ type: 'candidate', candidate: { candidate: 'later' }, sessionId: 'new' })
    ]);
    await peer.signal({ type: 'offer', sdp: 'obsolete', sessionId: 'old' });
    assert.deepEqual(operations, ['remote', 'early', 'later']);
    assert.equal(sent[0].data.sessionId, 'new'); assert.equal(sent[0].data.type, 'answer');
  } finally { peer.close(); globalThis.RTCPeerConnection = original; }
});
test('an unopened DataChannel times out and closed peers cannot emit stale timeouts', async t => {
  const original = globalThis.RTCPeerConnection, states = [];
  globalThis.RTCPeerConnection = class { close() {} };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const peer = new Peer({ request: async () => {} }, () => {}, state => states.push(state));
  try {
    await peer.start({ initiator: false, sessionId: 'timeout', iceServers: [] });
    t.mock.timers.tick(30001); assert.match(states.at(-1), /error: Connection timed out/);
    await peer.start({ initiator: false, sessionId: 'cancelled', iceServers: [] });
    peer.close(); const count = states.length;
    t.mock.timers.tick(30001); assert.equal(states.length, count);
  } finally { peer.close(); t.mock.timers.reset(); globalThis.RTCPeerConnection = original; }
});
