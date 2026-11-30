import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { Server } from 'socket.io';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { attachSignaling } from './server/signaling.js';
import { networkConfig, publicOrigin } from './server/network.js';
import { deploymentEnvironment, listenPort, clientAddress } from './server/deployment.js';
import { createIceProvider } from './server/ice.js';
const root = dirname(fileURLToPath(import.meta.url));
export function createApp(env = process.env) {
  env = deploymentEnvironment(env);
  const getIceServers = createIceProvider(env);
  const app = express(), origin = publicOrigin(env.PUBLIC_ORIGIN);
  if (!!env.TLS_KEY_FILE !== !!env.TLS_CERT_FILE) throw new Error('Set both TLS_KEY_FILE and TLS_CERT_FILE to enable HTTPS.');
  const secure = !!env.TLS_KEY_FILE;
  const http = secure ? createHttpsServer({ key: readFileSync(resolve(root, env.TLS_KEY_FILE)), cert: readFileSync(resolve(root, env.TLS_CERT_FILE)), minVersion: 'TLSv1.2' }, app) : createServer(app);
  const config = () => networkConfig(env, http.address()?.port || Number(env.PORT) || 3000, secure);
  if (env.NODE_ENV === 'production' && !origin.startsWith('https://')) throw new Error('Production requires an HTTPS PUBLIC_ORIGIN.');
  app.set('trust proxy', env.TRUST_PROXY === '1' ? 1 : false);
  app.use(helmet({ contentSecurityPolicy: { directives: { 'script-src': ["'self'", "'wasm-unsafe-eval'"], 'connect-src': ["'self'", 'ws:', 'wss:'], 'img-src': ["'self'", 'data:', 'blob:'], 'upgrade-insecure-requests': env.NODE_ENV === 'production' ? [] : null } } }));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use(rateLimit({ windowMs: 60000, limit: 200 }));
  app.get('/api/network', (req, res) => {
    const settings = config();
    const requested = `${secure ? 'https' : 'http'}://${req.headers.host}`;
    const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes((req.headers.host || '').replace(/:\d+$/, ''));
    const shareOrigin = !origin && !isLoopback && settings.allowedOrigins.has(requested) ? requested : settings.shareOrigin;
    res.set('Cache-Control', 'no-store').json({ shareOrigin, networkUrls: env.NODE_ENV === 'production' ? [] : settings.urls.map(a => a.url), secure: shareOrigin.startsWith('https://') });
  });
  app.use('/vendor/lucide', express.static(resolve(root, 'node_modules/lucide/dist/umd')));
  app.use('/vendor/hash', express.static(resolve(root, 'node_modules/hash-wasm/dist')));
  app.use(express.static(resolve(root, 'public')));
  const io = new Server(http, { maxHttpBufferSize: 65536, allowRequest: (req, cb) => {
    const allowed = config().allowedOrigins;
    const validHost = [...allowed].some(url => new URL(url).host === req.headers.host);
    cb(null, validHost && (!req.headers.origin || allowed.has(req.headers.origin)));
  } });
  io.engine.use((req, _res, next) => { req.peerIp = clientAddress(req, env.TRUST_PROXY === '1'); next(); });
  const sessionSeconds = Number(env.SESSION_TTL_SECONDS || 3600);
  if (!Number.isInteger(sessionSeconds) || sessionSeconds < 60 || sessionSeconds > 86400) throw new Error('SESSION_TTL_SECONDS must be 60–86400.');
  const signaling = attachSignaling(io, { ttl: Math.max(30, Number(env.ROOM_TTL_SECONDS) || 300) * 1000, sessionTtl: sessionSeconds * 1000, getIceServers });
  http.on('close', signaling.dispose); return { app, http, io };
}
export function startServer(input = process.env) {
  const env = deploymentEnvironment(input);
  const { http, io } = createApp(env);
  http.on('error', error => { console.error(`PeerDrop could not start: ${error.message}`); process.exitCode = 1; });
  http.listen(listenPort(env), env.HOST || '0.0.0.0', () => {
    const config = networkConfig(env, http.address().port, !!env.TLS_KEY_FILE);
    if (env.NODE_ENV === 'production') {
      console.log(`PeerDrop listening on ${http.address().address}:${http.address().port}\nPublic: ${config.shareOrigin}\nHealth: /health`);
      if (!env.TURN_URLS) console.warn('TURN is not configured. Some cross-network connections will fail.');
      return;
    }
    console.log(`PeerDrop listening on ${http.address().address}:${http.address().port}\nLocal:   ${config.localhost}`);
    for (const item of config.urls) console.log(`Network: ${item.url} (${item.name})`);
    console.log(`Share:   ${config.shareOrigin}`);
    if (!config.urls.length) console.log('No reachable LAN IPv4 detected. Connect Wi-Fi and use HOST=0.0.0.0.');
    if (!config.shareOrigin.startsWith('https://')) console.log('Mobile: HTTP can display the page, but transfers require trusted HTTPS. Run npm run setup:lan and follow README.md.');
    else console.log('Mobile: open the Share URL on the same Wi-Fi. The TLS certificate must be trusted on both devices.');
    if (env.PUBLIC_ORIGIN && /localhost|127\.0\.0\.1/.test(env.PUBLIC_ORIGIN)) console.warn('PUBLIC_ORIGIN points to loopback: clear it for automatic LAN links, or set your trusted HTTPS network origin.');
  });
  const shutdown = () => {
    console.log('PeerDrop shutting down; active rooms will be closed.');
    io.close(); http.closeIdleConnections();
    const deadline = setTimeout(() => process.exit(0), 10000); deadline.unref();
  };
  process.once('SIGTERM', shutdown); process.once('SIGINT', shutdown);
  http.once('close', () => { process.removeListener('SIGTERM', shutdown); process.removeListener('SIGINT', shutdown); });
  return { http, io };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) startServer();
