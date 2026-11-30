import { randomInt, randomBytes, timingSafeEqual } from 'node:crypto';
export class Rooms {
  constructor(ttl = 300000, sessionTtl = 3600000) { this.ttl = ttl; this.sessionTtl = sessionTtl; this.rooms = new Map(); }
  create(owner) {
    if (this.rooms.size >= 10000) throw new Error('Server busy. Try later.');
    let code;
    do { code = String(randomInt(100000, 1000000)); } while (this.rooms.has(code));
    const room = { code, id: randomBytes(24).toString('hex'), token: randomBytes(32).toString('hex'), owner, guest: null, expires: Date.now() + this.ttl };
    this.rooms.set(code, room); return room;
  }
  join(code, token, guest) {
    const room = this.rooms.get(code);
    if (!room || room.expires <= Date.now() || room.guest || room.owner === guest) throw new Error('Code unavailable or expired.');
    if (token !== undefined && (typeof token !== 'string' || token.length !== room.token.length || !timingSafeEqual(Buffer.from(token), Buffer.from(room.token)))) throw new Error('Invalid pairing link.');
    room.guest = guest; room.sessionExpires = Date.now() + this.sessionTtl; return room;
  }
  remove(code) { this.rooms.delete(code); }
  expired() { return [...this.rooms.values()].filter(r => (r.guest ? r.sessionExpires : r.expires) <= Date.now()); }
}
