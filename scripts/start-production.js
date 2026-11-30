import { startServer } from '../server.js';
// No dotenv files are loaded: Render provides runtime secrets and terminates TLS.
startServer({ ...process.env, NODE_ENV: 'production', HOST: '0.0.0.0', TLS_KEY_FILE: '', TLS_CERT_FILE: '' });
