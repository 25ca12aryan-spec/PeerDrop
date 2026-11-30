# Deploy PeerDrop to Render

This project is prepared for a **single Render Node Web Service**. No GitHub upload, public deployment, paid service or TURN account has been created. Carry out the publication steps below only when you are ready to approve them.

## What changes in production

- `npm run start:production` loads no local `.env` files and does not read local certificates. It starts HTTP behind Render's managed HTTPS proxy. The same server handles Express and Socket.IO. Public browsers use HTTPS/WSS automatically.
- Render's `PORT` is respected and the listener binds to `0.0.0.0`. `/health` is an inexpensive health endpoint, exempt from application request throttling.
- On Render, `PUBLIC_ORIGIN` defaults to `RENDER_EXTERNAL_URL`. Set it explicitly only for a custom HTTPS domain. Do not use localhost, a LAN IP, or a path. QR/link generation uses this canonical origin; six-digit pairing remains unchanged.
- Only that exact origin/Host may initiate signaling. No wildcard CORS is enabled. Both devices should open the same canonical URL, including when a custom domain is configured.
- Render performs certificate issuance/renewal. Phones need no local CA installation when using the valid public HTTPS URL. Existing local HTTPS scripts still work separately.

Render documents the listener requirement and its injected URL variables in [Web Services](https://render.com/docs/web-services) and [Default Environment Variables](https://render.com/docs/environment-variables).

## 1. Review and upload source to GitHub

Create an **empty repository** in your GitHub account (private is supported by Render). Do not initialize it with another README. In PowerShell:

```powershell
cd 'C:\Users\Arnav Gaonkar\PeerDrop'
git init
git branch -M main
git add .gitignore .env.example package.json package-lock.json render.yaml server.js server public scripts tests playwright.config.js README.md LAN-SETUP.md RENDER-DEPLOY.md
npm run check:release
git status --short
git diff --cached --stat
git diff --cached
```

The checker reads **indexed contents**, detects sensitive filenames, PEM key/certificate blocks and filled-in TURN secret environment assignments. It cannot recognize every possible secret: inspect the diff too. `.gitignore` excludes all `.env*` except `.env.example`, certificate/key formats, `.certs/`, logs, dependencies and test output. Keep `.env.example` blank for secrets. Never use `git add -f` for ignored secrets, and never upload the entire project as an unchecked ZIP.

If a sensitive file was already tracked, `.gitignore` cannot erase history. Unstage/remove it from tracking, rotate exposed secrets, and remove sensitive history before publication. Never paste GitHub tokens into source or command URLs.

When the review passes, publish your approved source (replace the repository URL):

```powershell
git commit -m "Prepare PeerDrop for Render HTTPS deployment"
git remote add origin https://github.com/YOUR_ACCOUNT/YOUR_REPOSITORY.git
git push -u origin main
```

If a repository or remote already exists, inspect `git status` and `git remote -v` first and use the existing remote; do not overwrite it blindly. Authenticate with GitHub's normal credential manager/browser flow.

## 2. Deploy the Blueprint when approved

1. Sign in to Render and connect the GitHub repository.
2. Choose **New → Blueprint**, select the repository/branch and use root `render.yaml`.
3. Review the proposed **Node Web Service** named `peerdrop`. It uses `npm ci --omit=dev`, `npm run start:production`, health check `/health`, one instance and Node **22.23.5**. No build-time browser tools are needed; the QR bundle is committed and runtime assets come from production dependencies.
4. The Blueprint deliberately selects **Free** and disables automatic commit deployments (`autoDeployTrigger: "off"`). Free is for evaluation, not reliable production availability. Review any billing implications before choosing a paid instance. Initial Blueprint creation still deploys the service when you confirm it.
5. Confirm deployment only when ready to make the app public. Watch build/start logs. The server prints its public URL and listening port, never TURN secrets.
6. Open the generated HTTPS `onrender.com` URL and `/health`. For later code changes, push reviewed commits and trigger **Manual Deploy** in Render.

If using **New → Web Service** instead of Blueprint, select Node, use the same build/start commands, `/health`, one instance, and the variables below. Do not choose Static Site. See [Render's Blueprint reference](https://render.com/docs/blueprint-spec) and [health-check documentation](https://render.com/docs/health-checks).

## 3. Environment variables

| Variable | Render setting |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | Use Render's supplied value; do not hardcode 3000 |
| `PUBLIC_ORIGIN` | Leave unset for `RENDER_EXTERNAL_URL`; otherwise exact custom HTTPS origin |
| `TRUST_PROXY` | `1`, assuming the immediately preceding trusted Render proxy hop |
| `ROOM_TTL_SECONDS` | `300` for unused codes |
| `SESSION_TTL_SECONDS` | `3600`; paired sessions close after this absolute lifetime |
| `ICE_SERVERS` | Optional STUN array; defaults to Google STUN. Production rejects static TURN entries |
| `TURN_URLS` | Optional JSON array of your real coturn-compatible TURN endpoints |
| `TURN_SHARED_SECRET` | Secret shared with that TURN server; set only in Render's secret environment settings |
| `TURN_CREDENTIAL_TTL_SECONDS` | `3600`; supported range 300–86400 seconds |

Do **not** configure `TLS_KEY_FILE` or `TLS_CERT_FILE` on Render. They are ignored on Render as a defense against accidental local settings. Do not upload `.env.lan`, any `.certs` file or a private key. For a custom domain, let Render provision its HTTPS certificate first, then update `PUBLIC_ORIGIN` and use that URL on both devices.

### Proxy and rate-limiting assumptions

HTTP uses Express `trust proxy=1`. Socket.IO takes the nearest/rightmost valid `X-Forwarded-For` address, never the arbitrary leftmost address, and aggregates IPv6 addresses for abuse limits. This assumes the immediate trusted edge appends or overwrites client IP information and users cannot access the Node listener around that edge. Do not expose a second direct route or add a CDN/proxy chain without reviewing this assumption. Verify header behavior on the deployed service; if the rightmost value is another intermediary, limits may conservatively group users. Never solve that by blindly enabling `trust proxy=true` or trusting the leftmost address. See [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/).

## 4. Configure TURN for reliable cross-network sharing

HTTPS fixes browser trust; it does not guarantee that two networks permit direct WebRTC. ICE tries host/STUN candidates and uses TURN only if needed. File contents remain encrypted in transit over WebRTC; the Render signaling service never stores or proxies file payloads. The UI reports whether the selected path is direct or relayed.

Use a separate TURN provider or coturn server with **TURN REST shared-secret authentication**. Render's Node web service is not a TURN server and does not provide TURN allocations. Configure real endpoints, for example this `TURN_URLS` value:

```json
["turn:relay.example.com:3478?transport=udp","turns:relay.example.com:5349?transport=tcp"]
```

The example domain is not a working relay. Obtain endpoints from your operator. Set the same strong, random shared secret (at least 32 characters) in Render's `TURN_SHARED_SECRET` and coturn's `static-auth-secret`, with coturn `use-auth-secret` enabled. Store the operator configuration privately, not in this repository. Providers that only offer a proprietary credential API need an adapter; this implementation specifically supports coturn-compatible REST credentials.

After successful room pairing, the backend mints a separate expiry timestamp/random username and HMAC-SHA1 credential for each participant. Browsers receive only the temporary credentials, never the shared secret. This follows [coturn's documented REST authentication](https://github.com/coturn/coturn/blob/master/README.turnserver). Credentials are not exposed through `/api/network` or a public ICE credential endpoint.

Keep credential lifetime at least as long as the session limit and allow a clock-skew margin; there is no in-session credential refresh. Rotate the secret in both services together. Set allocation/user/bandwidth quotas, deny relay access to private/internal ranges, and monitor usage on the TURN service. An anonymous user can pair their own browsers to obtain temporary relay access: short expiry and app rate limits do not replace TURN quotas or authentication for high-risk deployments. Relayed traffic consumes TURN bandwidth and can incur provider costs. No service has been purchased or configured for you.

## 5. Validate the deployed service

### If the public URL shows plain "Not Found"

On December 1, 2026 (India time), requests to `https://peerdrop.onrender.com/`, `/health`, `/index.html`, `/css/style.css`, and `/js/app.js` all returned:

```text
HTTP/1.1 404 Not Found
x-render-routing: blocked-render-subdomain
Content-Type: text/plain; charset=utf-8

Not Found
```

This identifies a Render edge-routing block on that hostname, before Express receives the request. It is not evidence of a missing `GET /` handler. The GitHub repository includes lowercase `public/index.html`, `public/css`, `public/js` and assets. Local production tests prove the existing absolute static path serves the homepage, health and assets, even from a different working directory. No server route or UI rewrite was needed.

To resolve the live configuration:

1. In the Render dashboard, open **your actual service** and copy the URL shown beneath its name. Do not assume the service name `peerdrop` guarantees `peerdrop.onrender.com`; the assigned hostname may have a suffix. The app's `Public:` startup log is derived from configuration, so a manually incorrect `PUBLIC_ORIGIN` can print the wrong address.
2. Under **Settings → Custom Domains → Render Subdomain**, set the service's Render subdomain to **Enabled** if you intend to use its `onrender.com` URL. If this was deliberately disabled to use a custom domain, use that custom HTTPS URL instead and keep `PUBLIC_ORIGIN` consistent.
3. Clear a manually supplied `PUBLIC_ORIGIN` when using the default Render URL; the app will then use Render's own `RENDER_EXTERNAL_URL`. If the hostname in step 1 differs from the failing URL, retry the assigned hostname.
4. Under **Settings → Build & Deploy**, keep **Root Directory blank** for this repository: `package.json`, `server.js` and `public/` are all at the repository root. Do not set it to `public`. Use `npm ci --omit=dev` and `npm run start:production`.
5. The repository's `render.yaml` now explicitly sets `renderSubdomainPolicy: enabled`. For a Blueprint-managed service, commit/push that reviewed change and sync the Blueprint. A manually created service must be changed in its dashboard; pushing YAML alone does not apply it. A plain application redeploy also does not necessarily change a dashboard-only domain policy.
6. Retry the assigned public URL and `/health`. The latter must return `{"status":"ok"}` without the `blocked-render-subdomain` header. If your dashboard already says Enabled and the assigned URL still receives that header, contact Render support with the hostname, service ID and response headers.

Render documents disabled subdomains returning 404 and retaining existing policy when the YAML field is omitted: [Custom domains](https://render.com/docs/custom-domains#disabling-your-onrendercom-subdomain), [Blueprint reference](https://render.com/docs/blueprint-spec#rendersubdomainpolicy).

The authenticated dashboard could not be inspected from this session, so the actual assigned hostname, Root Directory and live toggle remain to be confirmed. Local changes do not by themselves unblock the live URL. Do not weaken Helmet, origin validation or file-access rules to fix an edge-routing response.

### Application checks after routing is restored

1. Check HTTPS without certificate warnings on laptop and Android. `/health` should return `{"status":"ok"}`.
2. Verify the QR/copied link starts with the public HTTPS origin, and code generation works.
3. Pair two devices, approve a small file and compare its contents after download. Try both directions, cancellation and rejection.
4. Inspect browser Network tools: Socket.IO should establish WSS through the public host, with polling fallback available. It shares the HTTP service/port; no separate public WebSocket port is required. See [Render WebSockets](https://render.com/docs/websocket).
5. Repeat with the phone on cellular and laptop on Wi-Fi. If pairing works but the peer connection fails, inspect configured TURN endpoints/credentials and network restrictions.
6. Verify a relay path on a network that requires it (or a controlled test with `iceTransportPolicy: 'relay'`), then restore normal candidate selection. Do not claim TURN coverage from a same-machine direct-transfer test.
7. Check expiration, restart/redeploy behavior and per-client rate limits before inviting more users.

## Security and availability limits

Codes are cryptographically random but only six digits; guessing is limited per IP and codes expire. Pairing links add a 256-bit token. Rooms allow two sockets, and recipients explicitly approve file metadata. The first valid join locks the room; a code is a bearer secret, not identity verification. Distributed guessing, shared-IP throttling and resource exhaustion remain concerns for an anonymous public service. There is no formal security audit, user authentication, CAPTCHA or global distributed abuse layer.

Rooms and rate counters live in one process. The Blueprint keeps one instance. Scaling requires shared state, a Socket.IO adapter and appropriate session routing. Unused rooms expire in five minutes; paired rooms expire in one hour by default, including active transfers, and the UI asks users to re-pair. Expiry cleanup runs every ten seconds. Disconnects close rooms immediately. SIGTERM closes sockets during shutdown; restarts and deployments lose rooms and interrupt transfers. No resumable transfers or persistence were added.

Render's **Free** services idle after 15 minutes without inbound HTTP/WebSocket traffic, can take about a minute to wake, and can restart unexpectedly. Free instance hours are shared across the workspace (currently 750/month); bandwidth/build usage also has limits, with possible charges or suspension depending on account settings. Filesystem contents are ephemeral. Render advises against using Free instances for production applications. The Blueprint is a no-purchase starting point; reliable availability requires an appropriately selected plan. Consult [Render's current Free limits](https://render.com/docs/free) before approving deployment or upgrades.

## Local verification

### Pairing-state recovery update

The deployed configuration at `https://peerdrop-vtci.onrender.com/api/network` was checked and returned the matching HTTPS share origin. The observed "Disconnect the current device first" error came from a server-side occupied room, not from `PUBLIC_ORIGIN`.

Previously, joining immediately set a room's guest slot while the UI displayed "No device connected" until DataChannel open. Negotiation failures could leave that slot occupied: SDP/ICE errors were only shown as toasts, and there was no deadline for a channel that never opened. Repeated Connect clicks could therefore hit the existing-room guard. Creating an unused room by itself did not block joining another room.

The fix displays negotiation state immediately, allows Disconnect during negotiation, disables duplicate pairing actions, and treats same-room duplicate joins idempotently. SDP/ICE failures and channel closures now release the server room. Session IDs scope signaling and leave requests so delayed messages cannot affect a new connection. Candidate/description processing is serialized, with early candidates buffered until remote SDP exists. Client negotiation times out at 30 seconds; server reservations expire after 45 seconds unless both file channels report readiness (cleanup sweep up to ten seconds later). Transient network disconnections get an eight-second recovery window. Socket.IO reconnection creates a fresh room; old transfers are not resumed.

To publish these reviewed changes, run the tests below, then:

```powershell
git add public/js/app.js public/js/signaling.js public/js/webrtc.js server/signaling.js tests/signaling.test.js tests/reconnection.test.js tests/browser/reconnect.spec.js RENDER-DEPLOY.md
npm run check:release
git diff --cached
git commit -m "Fix stale pairing state and WebRTC reconnect cleanup"
git push origin main
```

Then use Render's **Manual Deploy → Deploy latest commit**. Refresh **both** laptop and phone tabs after deployment: the session-scoped signaling protocol requires matching updated clients and server. Check that `/api/network` still names the exact assigned public URL. Pair again with a new code, approve a small file, download it, then repeat in the opposite direction.

Local tests inject an SDP failure, verify both clients are released, reconnect, and compare downloaded bytes in both directions between desktop and mobile-sized Chromium contexts. Socket-level tests cover unused-room replacement, repeated joins, delayed old signals/leaves and reconnection with a new socket. Unit tests cover early ICE and negotiation timeout. These are not tests on physical Android/Windows hardware. Real cellular/Wi-Fi connectivity, Android background suspension and TURN relay allocations still need device testing. The cleanup fix reports connectivity failures accurately; it cannot make a network requiring TURN work without a configured relay. No paid services or public deployment were performed for this update.

```powershell
npm ci
npm test
npm run test:e2e
npm audit --omit=dev
```

Tests cover Render configuration with absent local certificates, origin/Host rejection, forwarded-IP selection, real WebSocket pairing, temporary TURN credential signatures, room/session expiry and indexed-secret detection, plus browser transfers and QR/link behavior. Actual Render TLS/WSS, real physical mobile devices, cross-network NAT traversal and TURN relay allocations require post-deployment checks. No public deployment has been tested or performed.
