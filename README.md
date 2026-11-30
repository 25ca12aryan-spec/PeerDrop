# PeerDrop

For public HTTPS hosting, use [RENDER-DEPLOY.md](RENDER-DEPLOY.md) and `render.yaml`. The production command is `npm run start:production`; it uses Render's managed HTTPS and never loads local certificate files. Deployment has not been performed.

A browser-based, consent-first file transfer app built with vanilla HTML/CSS/JavaScript, Node.js, Express, Socket.IO and WebRTC. Pair two browsers using a six-digit code, QR code or private link. File contents travel over an encrypted WebRTC DataChannel; the signaling server does not receive or store them. No database or account is required.

## Run locally

Requires Node.js 22+ and npm. From this project folder:

```powershell
npm ci
Copy-Item .env.example .env
npm start
```

Open the **Local** URL printed at startup in two browser windows. `npm start` now automatically loads `.env.lan` when present, so this configured workspace uses **https://localhost:3000**. A fresh checkout without TLS uses http://localhost:3000. Follow [LAN-SETUP.md](LAN-SETUP.md) to trust the development CA on Windows and Android before using HTTPS. Enter the first window's code in the second, choose files, click **Send files**, and explicitly accept on the receiver. Use the **Download** links in Recent transfers after verification. Both sides can send, one batch at a time. `npm run dev` enables Node's development restart watcher.

The QR browser bundle is committed under `public/assets/qrcode.js`. To regenerate it after updating qrcode, run `npm run build:assets` (requires dev dependencies). Icons and SHA-256 are served from locally installed packages; no third-party script CDN is used.

## Features

- Expiring, random six-digit codes; high-entropy link tokens and QR pairing.
- Two participants per room, room cleanup, request and signaling limits.
- Multi-file selection, drag-and-drop, all file types, incoming metadata and explicit consent.
- Ordered 16 KiB chunks, DataChannel backpressure and receiver acknowledgments every 1 MiB to bound pending disk writes.
- Incremental SHA-256 on both peers, checked before file completion acknowledgment.
- Actual bytes sent/received, average speed, estimated remaining time, cancel and disconnect handling.
- Direct versus TURN-relayed connection status based on selected ICE candidate statistics.
- Optional streaming to disk using Chromium's directory picker; bounded memory downloads elsewhere.
- Session-only history, safe text rendering, downloadable files, light/dark theme, keyboard support and responsive layouts.

## Architecture

`server.js` serves static assets and applies Helmet, CSP, HTTP rate limits and same-origin signaling checks. `server/rooms.js` owns in-memory expiring rooms. `server/signaling.js` validates and forwards SDP and ICE messages only between paired sockets; it never accepts a file upload.

`public/js/signaling.js` wraps Socket.IO acknowledgments. `webrtc.js` negotiates a reliable ordered DataChannel, queues early ICE candidates and reports connection route. `file-transfer.js` implements the protocol independently of the UI. `app.js` connects UI actions to these modules; `ui.js` renders filenames with textContent and manages download URLs.

Protocol: `offer → accept/reject → start → binary chunks → checkpoint/ack → end(SHA-256) → file ack → next file → done`. Either peer can cancel. Only one batch may run per connection; simultaneous sends are declined and can be retried. Failed or interrupted transfers do not resume.

## Configuration

Copy `.env.example` to `.env` and keep it out of version control.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP listen port |
| `HOST` | `0.0.0.0` | Listen interface; use `127.0.0.1` to restrict local access |
| `NODE_ENV` | development | Set `production` behind HTTPS |
| `PUBLIC_ORIGIN` | auto-detected LAN origin | Canonical share origin; required in production; leave blank for local Wi-Fi |
| `TLS_KEY_FILE` | empty | Native HTTPS private-key PEM path relative to project root |
| `TLS_CERT_FILE` | empty | Native HTTPS server-certificate PEM path; required together with key |
| `ROOM_TTL_SECONDS` | `300` | Unused room lifetime, minimum 30 seconds |
| `ICE_SERVERS` | Google public STUN | JSON RTCIceServer array |
| `TRUST_PROXY` | `0` | Set `1` only behind exactly one trusted proxy |

Unused rooms are removed on a 10-second sweep; joins reject expired codes immediately. Paired rooms live until disconnect or the absolute `SESSION_TTL_SECONDS` limit (default one hour). Expiry interrupts active transfers and requires re-pairing. Disconnecting either participant invalidates the room. Restarting the server discards all rooms.

## Two devices on the same Wi-Fi

Follow [LAN-SETUP.md](LAN-SETUP.md) for local HTTPS, mobile certificate trust and Windows Firewall instructions. The server prints localhost and detected Wi-Fi URLs. QR codes and share links opened from localhost now use the LAN address. Native HTTPS is available through `npm run setup:lan` followed by `npm run start:lan`; setup was already run in this workspace. Trust the generated public CA on each device before opening the HTTPS URL. Plain HTTP LAN access displays an explanation but deliberately disables pairing; browser security is not bypassed. A trusted HTTPS reverse proxy is also supported.

## Across different networks: STUN and TURN

Host the signaling service at a shared HTTPS address reachable by both devices. STUN can discover usable public candidates but cannot guarantee connectivity through restrictive NATs/firewalls. Configure a TURN service for relay fallback:

```dotenv
ICE_SERVERS=[{"urls":"stun:stun.example.com:3478"}]
TURN_URLS=["turn:turn.example.com:3478?transport=udp","turns:turn.example.com:5349?transport=tcp"]
TURN_CREDENTIAL_TTL_SECONDS=3600
```

These example domains are not a bundled TURN service. Set `TURN_SHARED_SECRET` privately in the hosting environment and configure the same secret on a coturn-compatible relay. The backend mints temporary REST credentials after successful pairing; the shared secret is never sent to browsers. Production rejects static TURN entries in `ICE_SERVERS`. See [RENDER-DEPLOY.md](RENDER-DEPLOY.md) for provider compatibility, lifetime limits, quotas and secret rotation. Public STUN/TURN operators can see connection metadata. The UI labels relay routes; WebRTC DTLS still encrypts file contents. See the [WebRTC TURN guide](https://webrtc.org/getting-started/turn-server).

## Production deployment

Deployment was not performed. Use one persistent Node process behind a TLS reverse proxy; static-only hosting cannot run this app. Install with `npm ci --omit=dev` and run `npm run start:production`, with environment variables supplied by the hosting platform. Preserve the original Host header and proxy both HTTP and WebSocket upgrades. Render uses its assigned `PORT` and `RENDER_EXTERNAL_URL`; a custom domain uses `PUBLIC_ORIGIN`. See [RENDER-DEPLOY.md](RENDER-DEPLOY.md) for the exact Blueprint, proxy assumptions, GitHub upload review and deployment steps. Do not include local environment files or development certificates in a production checkout.

Use a single instance: rooms and rate limits are process-local. Scaling requires a shared room registry, shared abuse limits, Socket.IO adapter and session routing. This build has no clustered deployment support. Monitor health at `/health`, avoid logging pairing secrets/SDP, maintain dependencies, and configure TURN quotas. No deployment or paid service is needed for localhost tests.

## Security model

WebRTC uses DTLS encryption, but this is not anonymous or untraceable sharing. The signaling server sees peer IPs and connection metadata, and must be trusted to serve the client code and signaling faithfully. There is no out-of-band identity verification or short authentication string. “Paired browser” is deliberately not a verified device identity.

Six-digit codes are short bearer secrets with limited entropy. Per-IP pairing limits (10 attempts/minute), expiring rooms and single guest occupancy reduce guessing but do not eliminate distributed guessing or denial of service. Links use a 256-bit token in the fragment; it is sent to signaling only during pairing, then cleared from the address bar after a successful join. Share codes/links privately. The first successful join locks the room. Always confirm who you are sharing with before sending or accepting. Files require separate recipient consent.

There is no file storage path on the server. Receiver filenames are displayed as literal text, sanitized for downloads, and streamed files go into a new random folder with index-prefixed names. No existing files are overwritten. CSP, Helmet, bounded control messages and validation provide additional defenses. Downloaded files are not scanned for malware; only accept trusted files. A malicious peer can still waste network/browser resources: this is not a security-audited hostile multi-tenant service.

## Browser and memory limitations

- HTTPS or localhost and WebRTC are required. Test target browsers before relying on them.
- Chrome/Edge with File System Access can use **Save to folder**. It streams to a newly created batch folder with bounded chunks and incremental hashing. A rejected/cancelled write is aborted, but empty files/folders may remain. Files completed before a later batch failure remain saved.
- Other browsers use memory-backed Blob downloads, capped at 256 MiB per batch. This is an application ceiling, not a guarantee that every phone has enough memory. Send smaller batches on constrained devices. History retains at most 50 entries and 256 MiB of downloadable blobs; oldest entries are automatically removed when necessary. Clear history after downloading to free memory.
- Keep both tabs foregrounded and devices awake. Mobile background suspension, sleep, network switching and server restarts can interrupt transfers. There is no retry/resume or service worker.
- Progress measures application bytes queued/received; sender completion waits for the receiver's integrity acknowledgment. Speed is a running average; ETA is approximate.
- Hashing detects accidental corruption, not a malicious sender that deliberately supplies matching content and hash.
- No automatic LAN discovery, Bluetooth, persistent history or identity accounts. QR scanning uses the other device's system camera, not an in-app scanner.

## Tests

```powershell
npm test
npm run test:e2e
npm audit --omit=dev
```

Browser tests use installed Microsoft Edge (`channel: 'msedge'`) and start/stop a separate local server on port 3100 (override with `TEST_PORT`). Your existing server on port 3000 can remain running during tests. For other environments, adjust `playwright.config.js` to an installed browser or install Playwright Chromium and remove `channel`. Automated tests use real Socket.IO sockets and real browser WebRTC, not mock transfer progress. The small protocol tests additionally inject malformed content and a fake disk writer to exercise error handling. The default-startup and LAN HTTPS tests require the generated local certificate files; they skip on fresh checkouts without LAN setup.

Verified locally: room token/capacity/expiry validation, signaling authorization/cleanup/rate limiting, HTTP security headers, receiver consent, exact binary download equality, empty/multiple files, rejection, cancellation, disconnect handling, literal hostile filenames, mobile viewport layout and theme switching. Real device Wi-Fi/mobile, cross-network TURN, QR camera scanning, OS folder-picker writes, multi-gigabyte files and Safari/Firefox/iOS behavior require manual verification. These are not claimed as tested.
