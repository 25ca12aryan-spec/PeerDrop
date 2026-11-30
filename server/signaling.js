import { Rooms } from './rooms.js';
import { ipKeyGenerator } from 'express-rate-limit';
export function attachSignaling(io, { ttl = 300000, sessionTtl = 3600000, getIceServers = () => [] } = {}) {
  const rooms = new Rooms(ttl, sessionTtl), limits = new Map();
  function permit(key, max) {
    const now = Date.now(); let item = limits.get(key);
    if (!item || item.until < now) { item = { count: 0, until: now + 60000 }; limits.set(key, item); }
    return ++item.count <= max;
  }
  function close(socket) {
    const r = socket.data.room; if (!r) return;
    for (const id of [r.owner, r.guest]) {
      const peer = io.sockets.sockets.get(id);
      if (peer && peer.data.room === r) { peer.data.room = null; peer.emit('peer-left', { sessionId: r.id }); }
    }
    rooms.remove(r.code);
  }
  io.on('connection', socket => {
    const ip = ipKeyGenerator(socket.request.peerIp || socket.handshake.address);
    if (!permit(`connect:${ip}`, 40)) return socket.disconnect(true);
    const wrap = (event, handler) => socket.on(event, (data, ack) => {
      if (typeof ack !== 'function') return;
      try {
        if (!permit(`events:${socket.id}`, 180)) throw new Error('Too many requests. Wait a minute.');
        ack({ ok: true, ...handler(data) });
      } catch (e) { ack({ ok: false, error: e.message }); }
    });
    wrap('create-room', () => {
      if (!permit(`create:${ip}`, 12)) throw new Error('Too many codes. Wait a minute.');
      close(socket); const r = rooms.create(socket.id); socket.data.room = r;
      return { code: r.code, token: r.token, expires: r.expires };
    });
    wrap('join-room', data => {
      if (!permit(`join:${ip}`, 10)) throw new Error('Too many pairing attempts. Wait a minute.');
      if (!data || !/^\d{6}$/.test(data.code) || (data.token !== undefined && !/^[a-f0-9]{64}$/.test(data.token))) throw new Error('Invalid connection code.');
      const previous = socket.data.room;
      if (previous?.guest && (previous.sessionExpires <= Date.now() || (previous.connectExpires && previous.connectExpires <= Date.now()))) close(socket);
      if (socket.data.room?.guest) {
        if (socket.data.room.code === data.code) return { alreadyPaired: true, sessionId: socket.data.room.id };
        throw new Error('A pairing is already in progress or connected. Cancel it with Disconnect before switching devices.');
      }
      const r = rooms.join(data.code, data.token, socket.id);
      close(socket); socket.data.room = r;
      r.connectExpires = Date.now() + 45000; r.ready = new Set();
      io.to(r.owner).emit('paired', { initiator: true, sessionId: r.id, iceServers: getIceServers() });
      socket.emit('paired', { initiator: false, sessionId: r.id, iceServers: getIceServers() }); return { sessionId: r.id };
    });
    wrap('connection-ready', data => {
      const r = socket.data.room;
      if (!r?.guest || data?.sessionId !== r.id) throw new Error('Pairing session is no longer active.');
      if (r.sessionExpires <= Date.now() || (r.connectExpires && r.connectExpires <= Date.now())) { close(socket); throw new Error('Pairing timed out. Generate a new code.'); }
      r.ready.add(socket.id); if (r.ready.size === 2) r.connectExpires = null;
      return {};
    });
    wrap('signal', data => {
      const r = socket.data.room;
      if (!r?.guest || r.sessionExpires <= Date.now()) throw new Error('No active paired device.');
      if (data?.sessionId !== r.id) throw new Error('Signal belongs to an expired pairing session.');
      if (r.connectExpires && r.connectExpires <= Date.now()) { close(socket); throw new Error('Pairing timed out. Generate a new code.'); }
      if (!data || !['offer', 'answer', 'candidate'].includes(data.type)) throw new Error('Invalid signal.');
      let signal;
      if (data.type === 'candidate') {
        const c = data.candidate;
        if (!c || typeof c.candidate !== 'string' || c.candidate.length > 4096 || (c.sdpMid != null && (typeof c.sdpMid !== 'string' || c.sdpMid.length > 64)) || (c.sdpMLineIndex != null && (!Number.isInteger(c.sdpMLineIndex) || c.sdpMLineIndex < 0 || c.sdpMLineIndex > 100))) throw new Error('Invalid ICE candidate.');
        signal = { type: 'candidate', candidate: { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex } };
      } else {
        if (typeof data.sdp !== 'string' || data.sdp.length > 60000) throw new Error('Invalid session description.');
        signal = { type: data.type, sdp: data.sdp };
      }
      io.to(socket.id === r.owner ? r.guest : r.owner).emit('signal', { ...signal, sessionId: r.id }); return {};
    });
    wrap('leave-room', data => { if (data?.sessionId && data.sessionId !== socket.data.room?.id) return {}; close(socket); return {}; });
    socket.on('disconnect', () => close(socket));
  });
  const timer = setInterval(() => {
    for (const r of rooms.rooms.values()) if (r.connectExpires && r.connectExpires <= Date.now()) {
      const owner = io.sockets.sockets.get(r.owner);
      if (owner) close(owner); else rooms.remove(r.code);
    }
    for (const r of rooms.expired()) {
      for (const id of [r.owner, r.guest]) {
        const socket = io.sockets.sockets.get(id);
        if (socket) { socket.data.room = null; socket.emit(r.guest ? 'session-expired' : 'room-expired'); }
      }
      rooms.remove(r.code);
    }
    for (const [key, value] of limits) if (value.until < Date.now()) limits.delete(key);
  }, 10000);
  timer.unref(); return { rooms, dispose: () => clearInterval(timer) };
}
