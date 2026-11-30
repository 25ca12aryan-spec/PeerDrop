import { createHmac, randomBytes } from 'node:crypto';
import { validIceServers } from './network.js';

export function createIceProvider(env) {
  const base = JSON.parse(env.ICE_SERVERS || '[{"urls":"stun:stun.l.google.com:19302"}]');
  if (!validIceServers(base)) throw new Error('ICE_SERVERS must contain valid STUN/TURN URLs and string credentials.');
  if (env.NODE_ENV === 'production' && base.some(s => [s.urls].flat().some(u => /^turns?:/.test(u)))) {
    throw new Error('Production TURN uses TURN_URLS and TURN_SHARED_SECRET, not static ICE_SERVERS credentials.');
  }
  const urls = env.TURN_URLS ? JSON.parse(env.TURN_URLS) : [];
  if (!Array.isArray(urls) || urls.length > 8 || !urls.every(u => typeof u === 'string' && /^turns?:[^\s]+$/.test(u))) throw new Error('TURN_URLS must be a JSON array of TURN URLs.');
  if (!!urls.length !== !!env.TURN_SHARED_SECRET) throw new Error('Configure TURN_URLS and TURN_SHARED_SECRET together.');
  if (env.TURN_SHARED_SECRET && env.TURN_SHARED_SECRET.length < 32) throw new Error('TURN_SHARED_SECRET must contain at least 32 characters.');
  const ttl = Number(env.TURN_CREDENTIAL_TTL_SECONDS || 3600);
  if (!Number.isInteger(ttl) || ttl < 300 || ttl > 86400) throw new Error('TURN_CREDENTIAL_TTL_SECONDS must be 300–86400.');
  return (now = Date.now()) => {
    if (!urls.length) return structuredClone(base);
    // Coturn REST auth: expiry:user + base64(HMAC-SHA1(shared-secret, username)).
    const username = `${Math.floor(now / 1000) + ttl}:${randomBytes(12).toString('hex')}`;
    const credential = createHmac('sha1', env.TURN_SHARED_SECRET).update(username).digest('base64');
    return [...structuredClone(base), { urls: [...urls], username, credential }];
  };
}
