export const MEMORY_LIMIT = 256 * 1024 * 1024;
const CHUNK = 16384;
export function validOffer(m) {
  return m && typeof m.id === 'string' && /^[a-f0-9-]{36}$/.test(m.id) && Array.isArray(m.files) && m.files.length > 0 && m.files.length <= 100 && m.files.every(f => f && typeof f.name === 'string' && f.name.length > 0 && f.name.length <= 255 && typeof f.type === 'string' && f.type.length <= 200 && Number.isSafeInteger(f.size) && f.size >= 0) && Number.isSafeInteger(m.files.reduce((n, f) => n + f.size, 0));
}
export function safeName(name) { return name.replace(/[\\/\x00-\x1f\x7f]/g, '_').replace(/^\.+/, '_').slice(0, 255) || 'download'; }

// One ordered channel, one batch at a time. Every file is acknowledged after hashing.
export class FileTransfer {
  constructor(channel, hooks) {
    this.channel = channel; this.hooks = hooks; this.state = null; this.waiters = new Map();
    channel.binaryType = 'arraybuffer'; channel.bufferedAmountLowThreshold = 262144;
    this.chain = Promise.resolve();
    channel.onmessage = e => { this.chain = this.chain.then(() => this.message(e.data)).catch(e => this.fail(e.message)); };
    channel.onclose = () => this.fail('Device disconnected.', false);
  }
  control(data) { if (this.channel.readyState !== 'open') throw new Error('Device is not connected.'); this.channel.send(JSON.stringify(data)); }
  wait(key, timeout = 120000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiters.delete(key); reject(new Error('The other device did not respond in time.')); }, timeout);
      this.waiters.set(key, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: e => { clearTimeout(timer); reject(e); } });
    });
  }
  async send(files) {
    if (this.state) throw new Error('Finish the current transfer first.');
    const offer = { type: 'offer', id: crypto.randomUUID(), files: files.map(f => ({ name: f.name, size: f.size, type: f.type })) };
    if (!validOffer(offer)) throw new Error('Choose 1–100 files with valid names and sizes.');
    const s = this.state = { ...offer, direction: 'send', done: 0, total: files.reduce((n, f) => n + f.size, 0), start: performance.now() };
    try {
      const consent = this.wait('accept'); this.control(offer); this.hooks.status('Waiting for receiver approval…'); await consent;
      s.start = performance.now();
      for (let i = 0; i < files.length; i++) {
        if (this.state !== s) throw new Error('Transfer cancelled.');
        const hash = await hashwasm.createSHA256(); hash.init();
        this.control({ type: 'start', id: s.id, index: i });
        for (let offset = 0; offset < files[i].size; offset += CHUNK) {
          await this.drain(s);
          const data = await files[i].slice(offset, offset + CHUNK).arrayBuffer();
          if (this.state !== s) throw new Error('Transfer cancelled.');
          hash.update(new Uint8Array(data)); this.channel.send(data); s.done += data.byteLength; this.progress(s, files[i].name);
          // Bound receiver-side async disk writes as well as the SCTP send buffer.
          if ((offset / CHUNK + 1) % 64 === 0) {
            const persisted = this.wait('checkpoint'); this.control({ type: 'checkpoint', id: s.id }); await persisted;
          }
        }
        const acknowledged = this.wait(`ack:${i}`); this.control({ type: 'end', id: s.id, index: i, hash: hash.digest('hex') }); await acknowledged;
        this.hooks.complete({ name: files[i].name, size: files[i].size, direction: 'Sent' });
      }
      this.control({ type: 'done', id: s.id }); this.state = null; this.hooks.status('Transfer complete. Integrity verified.'); this.hooks.idle();
    } catch (e) { if (this.state === s) this.fail(e.message); }
  }
  async drain(s) {
    while (this.channel.bufferedAmount > 1048576) {
      if (this.state !== s || this.channel.readyState !== 'open') throw new Error('Transfer interrupted.');
      await new Promise(resolve => {
        const finish = () => { clearTimeout(timer); this.channel.removeEventListener('bufferedamountlow', finish); resolve(); };
        const timer = setTimeout(finish, 200); this.channel.addEventListener('bufferedamountlow', finish, { once: true });
      });
    }
  }
  async accept(directory = null) {
    const s = this.state; if (!s || s.direction !== 'receive' || s.accepted) return;
    const total = s.files.reduce((n, f) => n + f.size, 0);
    if (!directory && total > MEMORY_LIMIT) throw new Error('This batch exceeds the 256 MiB browser-memory limit. Save to a folder or send a smaller batch.');
    s.directory = directory; s.accepted = true; s.start = performance.now(); this.control({ type: 'accept', id: s.id }); this.hooks.status('Receiving files…');
  }
  cancel(reason = 'Transfer cancelled.') { this.fail(reason); }
  async message(raw) {
    let s = this.state;
    if (typeof raw !== 'string') {
      if (!s?.accepted || !s.current || raw.byteLength > CHUNK || s.current.bytes + raw.byteLength > s.current.meta.size) throw new Error('Unexpected file data.');
      const c = s.current; c.hash.update(new Uint8Array(raw));
      if (c.writer) await c.writer.write(raw); else c.chunks.push(raw);
      c.bytes += raw.byteLength; s.done += raw.byteLength; this.progress(s, c.meta.name); return;
    }
    if (raw.length > 65536) throw new Error('Oversized protocol message.');
    const m = JSON.parse(raw);
    if (m.type === 'offer') {
      if (!validOffer(m)) throw new Error('Invalid file metadata.');
      if (s) { this.control({ type: 'reject', id: m.id }); return; }
      s = this.state = { ...m, direction: 'receive', accepted: false, next: 0, done: 0, total: m.files.reduce((n, f) => n + f.size, 0) };
      this.hooks.offer(m); return;
    }
    if (!s || m.id !== s.id) return;
    if (m.type === 'reject' || m.type === 'cancel') { this.fail(m.type === 'reject' ? 'Receiver declined the transfer.' : 'Other device cancelled the transfer.', false); return; }
    if (s.direction === 'send') {
      const key = m.type === 'accept' ? 'accept' : m.type === 'checkpoint-ack' ? 'checkpoint' : m.type === 'ack' ? `ack:${m.index}` : null;
      if (key && this.waiters.has(key)) { this.waiters.get(key).resolve(); this.waiters.delete(key); } return;
    }
    if (!s.accepted) throw new Error('Transfer requires approval.');
    if (m.type === 'checkpoint') {
      this.control({ type: 'checkpoint-ack', id: s.id });
    } else if (m.type === 'start') {
      if (s.current || m.index !== s.next || !s.files[m.index]) throw new Error('Invalid file sequence.');
      const meta = s.files[m.index], hash = await hashwasm.createSHA256(); hash.init();
      let writer = null;
      if (s.directory) {
        // A batch-specific folder prevents overwriting existing user files.
        const handle = await s.directory.getFileHandle(`${m.index + 1}-${safeName(meta.name)}`, { create: true });
        writer = await handle.createWritable();
      }
      s.current = { meta, hash, writer, bytes: 0, chunks: [] };
    } else if (m.type === 'end') {
      const c = s.current;
      if (!c || m.index !== s.next || c.bytes !== c.meta.size || c.hash.digest('hex') !== m.hash) throw new Error('Integrity check failed. File discarded.');
      if (c.writer) await c.writer.close();
      const blob = c.writer ? null : new Blob(c.chunks, { type: 'application/octet-stream' });
      this.hooks.complete({ name: safeName(c.meta.name), size: c.meta.size, direction: 'Received', blob, saved: !!c.writer });
      s.current = null; s.next++; this.control({ type: 'ack', id: s.id, index: m.index });
    } else if (m.type === 'done') {
      if (s.current || s.next !== s.files.length) throw new Error('Incomplete transfer.');
      this.state = null; this.hooks.status('Transfer complete. Integrity verified.'); this.hooks.idle();
    } else throw new Error('Unknown protocol message.');
  }
  progress(s, name) { this.hooks.progress({ name, done: s.done, total: s.total, speed: s.done / Math.max(0.1, (performance.now() - s.start) / 1000) }); }
  fail(reason, notify = true) {
    const s = this.state; this.state = null;
    if (notify && s && this.channel.readyState === 'open') this.control({ type: s.direction === 'receive' && !s.accepted ? 'reject' : 'cancel', id: s.id });
    s?.current?.writer?.abort().catch(() => {});
    for (const w of this.waiters.values()) w.reject(new Error(reason)); this.waiters.clear();
    if (s) { this.hooks.status(reason); this.hooks.idle(); }
  }
}
