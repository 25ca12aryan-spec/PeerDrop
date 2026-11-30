import { networkInterfaces } from 'node:os';

export function networkAddresses(interfaces = networkInterfaces()) {
  return Object.entries(interfaces).flatMap(([name, entries]) => entries
    .filter(e => (e.family === 'IPv4' || e.family === 4) && !e.internal && !e.address.startsWith('169.254.'))
    .map(e => ({ name, address: e.address })))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}
function rank(name) { return /wi-?fi|wireless|wlan/i.test(name) ? 0 : /virtual|vpn|vethernet|docker|vmware|loopback/i.test(name) ? 2 : 1; }
export function publicOrigin(value = '') {
  if (!value) return '';
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('PUBLIC_ORIGIN must be an HTTP(S) origin without a path, credentials, query or fragment.');
  return url.origin;
}
export function networkConfig(env, port, secure, addresses = networkAddresses()) {
  const protocol = secure ? 'https' : 'http', host = env.HOST || '0.0.0.0';
  const origin = publicOrigin(env.PUBLIC_ORIGIN);
  if (env.NODE_ENV === 'production') return { urls: [], allowedOrigins: new Set([origin]), shareOrigin: origin };
  const exposed = ['0.0.0.0', '::'].includes(host) ? addresses : addresses.filter(a => a.address === host);
  const urls = exposed.map(a => ({ ...a, url: `${protocol}://${a.address}:${port}` }));
  const localhost = `${protocol}://localhost:${port}`;
  // Production uses only its configured canonical origin. Development permits
  // exact local interface addresses, never arbitrary reflected Host values.
  const allowedOrigins = new Set(env.NODE_ENV === 'production' ? [origin] : [
    localhost, `${protocol}://127.0.0.1:${port}`, `${protocol}://[::1]:${port}`, ...urls.map(a => a.url), ...(origin ? [origin] : [])
  ]);
  return { localhost, urls, allowedOrigins, shareOrigin: origin || urls[0]?.url || localhost };
}
export function validIceServers(value) {
  if (!Array.isArray(value) || value.length > 20) return false;
  return value.every(server => server && (typeof server.urls === 'string' || Array.isArray(server.urls)) &&
    [server.urls].flat().length > 0 && [server.urls].flat().every(url => typeof url === 'string' && /^(stun|stuns|turn|turns):[^\s]+$/.test(url)) &&
    (server.username === undefined || typeof server.username === 'string') && (server.credential === undefined || typeof server.credential === 'string'));
}
