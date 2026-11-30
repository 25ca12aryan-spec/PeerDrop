import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkAddresses } from '../server/network.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const addresses = networkAddresses();
if (!addresses.length) throw new Error('Connect to Wi-Fi before generating LAN certificates.');
if (existsSync('.env.lan') || existsSync('.certs/lan')) {
  const required = ['.env.lan', '.certs/lan/root-ca.crt', '.certs/lan/server-cert.pem', '.certs/lan/server-key.pem'];
  if (!required.every(existsSync)) throw new Error('LAN setup is incomplete. See LAN-SETUP.md; existing files were not overwritten.');
  const ca = new X509Certificate(readFileSync(required[1])), cert = new X509Certificate(readFileSync(required[2]));
  const now = Date.now();
  if (![ca, cert].every(c => Date.parse(c.validFrom) <= now && Date.parse(c.validTo) > now) || !cert.checkIP(addresses[0].address) || !cert.checkHost('localhost') || !cert.verify(ca.publicKey) || !cert.checkPrivateKey(createPrivateKey(readFileSync(required[3])))) {
    throw new Error('Existing certificate is expired, invalid or does not cover the current Wi-Fi IP. Follow renewal instructions in LAN-SETUP.md; existing files were not overwritten.');
  }
  console.log(`Existing HTTPS setup is valid for ${addresses[0].address}; certificates unchanged.\nRun npm run check:trust, then npm run trust:windows if needed. Install root-ca.crt on Android, then npm start.\nSee LAN-SETUP.md for exact steps.`);
  process.exit(0);
}
execFileSync('openssl', ['version'], { stdio: 'pipe' });
mkdirSync('.certs/lan', { recursive: true, mode: 0o700 });
const run = args => execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
// This creates a project-specific CA but does NOT install trust or edit firewall settings.
run(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '365', '-subj', '/CN=PeerDrop Local Development CA', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-keyout', '.certs/lan/root-key.pem', '-out', '.certs/lan/root-ca.crt']);
run(['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=PeerDrop LAN', '-keyout', '.certs/lan/server-key.pem', '-out', '.certs/lan/server.csr']);
writeFileSync('.certs/lan/server.ext', `basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1,${addresses.map(a => `IP:${a.address}`).join(',')}\n`);
run(['x509', '-req', '-in', '.certs/lan/server.csr', '-CA', '.certs/lan/root-ca.crt', '-CAkey', '.certs/lan/root-key.pem', '-CAcreateserial', '-out', '.certs/lan/server-cert.pem', '-days', '90', '-sha256', '-extfile', '.certs/lan/server.ext']);
writeFileSync('.env.lan', 'HOST=0.0.0.0\nPORT=3000\nNODE_ENV=development\nPUBLIC_ORIGIN=\nTLS_KEY_FILE=.certs/lan/server-key.pem\nTLS_CERT_FILE=.certs/lan/server-cert.pem\n', { mode: 0o600, flag: 'wx' });
console.log(`Created local HTTPS configuration for ${addresses[0].address}.\nNext: npm run trust:windows; install ONLY .certs/lan/root-ca.crt on your phone (LAN-SETUP.md); then npm start.\nNever copy root-key.pem or server-key.pem to another device. No certificate trust or firewall settings were changed.`);
