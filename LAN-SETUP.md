# Use PeerDrop from your phone

At inspection time, the laptop's Wi-Fi IPv4 was **192.168.1.45**. Wi-Fi was categorized **Public** and Windows Firewall was enabled. Individual port-rule inspection returned **Access denied**, so port 3000's inbound permission is unknown. No firewall or certificate-trust setting was changed.

`localhost` on a phone means the phone itself. PeerDrop now defaults to `0.0.0.0`, detects external IPv4 interfaces with Wi-Fi first, and prints Local, Network and Share URLs. QR codes/copied links created at localhost use the network address. When opened at a recognized LAN address, links retain that address. `PUBLIC_ORIGIN`, if set, takes precedence.

## HTTPS setup

The original failure was a startup mismatch: `npm start` loaded only `.env` and served HTTP, while certificates were configured in `.env.lan`. The HTTP frontend correctly returned before `signaling.connect()`, so no room or QR code was created. The transfer protocol uses `crypto.randomUUID()`, which needs a secure context. **`npm start` and `npm run dev` now load `.env.lan` automatically when present.** Keep the secure-context check enabled.

Run these commands in PowerShell (stop any old server with Ctrl+C first):

```powershell
cd 'C:\Users\Arnav Gaonkar\PeerDrop'
npm run setup:lan
npm run check:trust
npm run trust:windows
npm start
```

`setup:lan` now validates and reuses an existing valid certificate without replacing keys. `check:trust` only reads the Windows current-user root store. `trust:windows` explicitly installs this project's CA for your Windows user, without requiring the PowerShell Certificate provider. Restart the browser afterward. Inspection found this CA absent from the current-user store; it has **not** been installed automatically.

Plain HTTP on a LAN address can display PeerDrop but cannot provide the secure browser context required by the app. Localhost is a special browser exception that does not apply to a phone visiting a laptop. See [MDN secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts).

**The certificate generation step has already been completed in this workspace.** On a fresh checkout, run `npm run setup:lan`. It requires OpenSSL on PATH (available here at `C:\msys64\ucrt64\bin\openssl.exe`). It creates `.env.lan` and `.certs/lan/`, both ignored by Git. It does not install trust, change the firewall, publish anything or overwrite existing setup files.

1. Install/trust **only the public certificate** `.certs/lan/root-ca.crt` on the laptop and phone. Transfer it over USB or another trusted channel. Never copy `root-key.pem` or `server-key.pem` to the phone or share those private keys.
2. On Windows, import it for the current user into **Trusted Root Certification Authorities** using the certificate import wizard. Alternatively, run the provided helper:

   ```powershell
   npm run trust:windows
   ```

3. On Android, install it as a **CA certificate**, usually under Settings → Security & privacy → More security settings → Encryption & credentials. Names vary by vendor. See [Google's instructions](https://support.google.com/pixelphone/answer/2844832?hl=en-gb).
4. On iPhone/iPad, install the certificate profile, then enable SSL trust in Settings → General → About → Certificate Trust Settings. See [Apple's instructions](https://support.apple.com/en-us/102390). Managed devices may prohibit CA installation; use an administrator-approved HTTPS hostname/certificate instead.
5. Stop any previous PeerDrop server, then run:

   ```powershell
   npm start
   ```

6. Open **https://192.168.1.45:3000** on both devices, or use the current HTTPS Wi-Fi URL printed in the terminal if the IP changed. Do not bypass certificate warnings: confirm trust, the IP address and device clocks. Pair by code/QR/link, send a small file, explicitly accept and download it on the phone.

Installing this project-specific CA changes device trust; the setup script deliberately leaves that action to you. Keep its private key private and remove the CA from devices when no longer needed. The server certificate lasts 90 days; the development CA lasts one year. Certificates contain localhost and the detected IP addresses. If the Wi-Fi IP changes or certificates expire, stop the server, move `.env.lan` and `.certs/lan` to private backup locations, rerun setup, and install the new public CA on each device. No files are automatically deleted or overwritten.

An existing trusted HTTPS reverse proxy works too: leave `TLS_KEY_FILE`/`TLS_CERT_FILE` empty and set `PUBLIC_ORIGIN` to its HTTPS origin. Native HTTPS accepts custom PEM paths in those two variables. Do not use development CA certificates for public deployment.

## Configuration and origin checks

`npm start`, `npm run dev` and `start:lan` load `.env` then `.env.lan` (the explicit `start:lan` command requires the LAN file). Existing shell environment variables take precedence in Node: clear stale shell overrides for `HOST`, `PORT`, `PUBLIC_ORIGIN` or TLS paths. The generated LAN config selects `HOST=0.0.0.0`, port 3000, native TLS and a blank `PUBLIC_ORIGIN` for automatic Wi-Fi links. Without a LAN configuration or other TLS configuration, `npm start` still supports HTTP localhost development.

Development allows exact loopback and discovered interface origins, plus a configured canonical origin. Production allows only `PUBLIC_ORIGIN` and requires HTTPS. Invalid origins and spoofed Host headers are rejected. No wildcard CORS or browser security bypass was added. Socket.IO continues to use the page's origin automatically. Virtual/VPN interfaces may appear in startup output; choose Wi-Fi.

## Firewall and Wi-Fi checks

Both devices must be on the same reachable LAN. Check guest-network/client/AP isolation and VPN LAN restrictions if the phone cannot reach the page. The laptop's observed Public network profile is relevant: only mark it **Private** if this is your trusted home network, via Windows Wi-Fi properties.

An administrator can inspect the listener and rules with PowerShell:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen
Get-NetConnectionProfile
Get-NetFirewallPortFilter | Where-Object LocalPort -eq 3000 | Get-NetFirewallRule
```

For a trusted network categorized Private, this administrator command permits only Node's TCP port 3000 from the local subnet on Private networks:

```powershell
New-NetFirewallRule -DisplayName 'PeerDrop LAN TCP 3000' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 -Program (Get-Command node.exe).Source -Profile Private -RemoteAddress LocalSubnet
```

Undo that specific rule with `Remove-NetFirewallRule -DisplayName 'PeerDrop LAN TCP 3000'`. Do not disable the firewall. Enterprise or third-party security software may override local rules. See [Microsoft's firewall documentation](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule).

TCP 3000 carries the website and signaling. WebRTC uses separately negotiated ICE paths, so successful page access does not prove a peer connection will succeed. STUN settings remain configurable and are now validated at startup. Local candidates can work on the same LAN without STUN; restrictive networks may require TURN. No blanket UDP firewall rule has been added.

## Verification and limits

The startup regression test now executes the Node command declared by `npm start` and checks its HTTPS listener using the generated CA with normal TLS verification. The LAN browser test explicitly checks six-digit code generation, enabled pairing controls, and that the rendered QR canvas matches the accessible HTTPS link.

`npm test` exercises interface selection, canonical origins, STUN/TURN configuration, hostile Origin/Host rejection and the existing transfer/security protocol tests. `npm run test:e2e` runs existing browser regression tests plus an HTTPS transfer using the actual LAN IP and a mobile-sized/touch browser context. The LAN HTTPS test runs after local certificates have been generated; otherwise it is skipped.

The HTTPS test verifies the certificate chain and IP SAN with the generated CA and normal Node TLS checks. Its isolated browser contexts allow that uninstalled development certificate solely for automation; OS trust stores are not modified. This does not prove a physical phone trusts the certificate or can pass the inbound firewall. Physical Android/iPhone access, their certificate installation, router isolation and firewall permissions require the manual device check above. No physical mobile transfer is claimed as verified.

## Alternative: trusted HTTPS development tunnel

If you cannot install a CA on Android, use a temporary HTTPS tunnel. This exposes the app through a public URL and puts the tunnel provider in the trusted signaling path. It does not upload file contents to the signaling server; WebRTC still handles encrypted transfers. The tunnel has **not** been started automatically.

Install `cloudflared` following [Cloudflare's downloads instructions](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/). In terminal 1, run:

```powershell
cloudflared tunnel --url http://127.0.0.1:3001
```

Copy the generated HTTPS `trycloudflare.com` URL. It can initially report a backend error until terminal 2 is started. In terminal 2:

```powershell
cd 'C:\Users\Arnav Gaonkar\PeerDrop'
$env:PUBLIC_ORIGIN = Read-Host 'Paste the exact HTTPS tunnel URL'
npm run start:tunnel
```

Open that HTTPS URL on both devices. No custom certificate installation is needed. Keep both terminals running; stop both with Ctrl+C afterward. In terminal 2, remove the temporary override before returning to LAN mode:

```powershell
Remove-Item Env:PUBLIC_ORIGIN
```

The helper binds HTTP only to `127.0.0.1:3001`, ignores LAN TLS paths, and accepts signaling only for the configured public origin. Do not set a tunnel Host-header override; it must preserve the public hostname. TLS terminates at the provider, with the unencrypted final hop limited to the laptop's loopback interface. A changed tunnel hostname requires updating `PUBLIC_ORIGIN` and restarting the backend. TURN may still be necessary for restrictive peer networks.

Quick Tunnels are temporary development URLs, have no uptime guarantee, and expose the app to anyone with the URL. See [Cloudflare's Quick Tunnel documentation](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/). The local tunnel configuration/origin behavior is tested; no public tunnel or physical-phone transfer was verified.
