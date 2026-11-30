import { isIP } from 'node:net';

export function deploymentEnvironment(input) {
  const env = { ...input };
  if (env.RENDER === 'true') {
    env.NODE_ENV = 'production';
    env.HOST = '0.0.0.0';
    env.PUBLIC_ORIGIN ||= env.RENDER_EXTERNAL_URL;
    env.TLS_KEY_FILE = ''; env.TLS_CERT_FILE = '';
    env.TRUST_PROXY ??= '1';
  }
  if (env.TRUST_PROXY && !['0', '1'].includes(env.TRUST_PROXY)) throw new Error('TRUST_PROXY must be 0 or 1. Never trust arbitrary forwarded chains.');
  return env;
}
export function listenPort(env) {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  return port;
}
// Trust only the immediately preceding proxy hop, matching Express trust proxy=1.
// Never use the user-controlled leftmost forwarded address.
export function clientAddress(req, trustProxy) {
  const forwarded = req.headers['x-forwarded-for'];
  const candidate = trustProxy && typeof forwarded === 'string' ? forwarded.split(',').at(-1).trim() : '';
  return isIP(candidate) ? candidate : req.socket.remoteAddress;
}
