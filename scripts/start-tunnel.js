import { createApp } from '../server.js';
import { publicOrigin } from '../server/network.js';
const origin = publicOrigin(process.env.PUBLIC_ORIGIN);
if (!origin.startsWith('https://')) throw new Error('Set PUBLIC_ORIGIN to the exact HTTPS URL printed by your tunnel, then retry. See LAN-SETUP.md.');
// TLS is terminated by the tunnel. The unencrypted hop stays on loopback,
// and only the configured public origin is permitted to initiate signaling.
const env = { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '3001', PUBLIC_ORIGIN: origin, TLS_KEY_FILE: '', TLS_CERT_FILE: '', TRUST_PROXY: '1' };
const { http } = createApp(env);
http.on('error', error => { console.error(error.message); process.exitCode = 1; });
http.listen(3001, '127.0.0.1', () => console.log(`Tunnel backend: http://127.0.0.1:3001\nOpen on both devices: ${origin}\nKeep the tunnel running and preserve the public Host header. This command does not create a tunnel.`));
