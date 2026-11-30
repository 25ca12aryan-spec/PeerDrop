import { Signaling } from './signaling.js';
import { Peer } from './webrtc.js';
import { FileTransfer, MEMORY_LIMIT } from './file-transfer.js';
import { $, size, toast, fileRow, record, clearHistory } from './ui.js';

const signaling = new Signaling();
let transfer, selected = [], room, link, connected = false, pairing = false, ticker, shareOrigin = location.origin;
const run = fn => async (...args) => { try { await fn(...args); } catch (e) { toast(e.message); } };
function ready() { $('send').disabled = !connected || !selected.length || !!transfer?.state; }
function status(message) { $('transfer-status').textContent = message; }
function reset() {
  transfer?.fail('Connection closed.', false); peer.close(); transfer = null; connected = false; pairing = false; room = null;
  $('device-name').textContent = 'No device connected'; $('route').textContent = 'Create or enter a code to reconnect.';
  $('disconnect').hidden = true; $('new-code').disabled = false; $('join').disabled = false;
  $('copy-code').disabled = $('copy-link').disabled = true; $('room-code').textContent = '— — — — — —';
  $('qr').getContext('2d').clearRect(0, 0, 108, 108); $('expiry').textContent = 'Create a new code to connect.'; ready();
}
const peer = new Peer(signaling, channel => {
  const sessionId = peer.sessionId;
  transfer = new FileTransfer(channel, {
    status,
    offer(m) {
      $('incoming-list').replaceChildren(...m.files.map(f => fileRow(f)));
      const total = m.files.reduce((n, f) => n + f.size, 0);
      $('incoming-total').textContent = `${m.files.length} files · ${size(total)}${total > MEMORY_LIMIT ? ' · Requires Save to folder, or a smaller batch.' : ''}`;
      $('accept').disabled = total > MEMORY_LIMIT;
      $('accept-folder').hidden = !window.showDirectoryPicker;
      $('incoming').showModal(); $('active').hidden = false; $('transfer-title').textContent = 'Incoming transfer'; status('Waiting for your approval.'); ready();
    },
    progress(p) {
      $('active').hidden = false; $('transfer-title').textContent = p.name;
      $('progress').value = p.total ? p.done / p.total * 100 : 100;
      $('bytes').textContent = `${size(p.done)} / ${size(p.total)}`; $('speed').textContent = `${size(Math.round(p.speed))}/s`;
      $('eta').textContent = `${Math.ceil((p.total - p.done) / Math.max(1, p.speed))}s remaining`;
    },
    complete: record,
    idle() { $('incoming').close(); $('cancel').hidden = true; ready(); toast($('transfer-status').textContent); }
  });
  channel.onopen = () => {
    if (peer.sessionId !== sessionId) return;
    pairing = false;
    connected = true; room = null; $('device-name').textContent = 'Paired browser'; $('route').textContent = 'Encrypted · checking connection route';
    $('connection').textContent = 'Device connected'; $('disconnect').hidden = false;
    $('new-code').disabled = true; $('join').disabled = true; $('copy-code').disabled = $('copy-link').disabled = true;
    $('room-code').textContent = 'PAIRED'; $('expiry').textContent = 'This code is now locked to your session.';
    $('qr').getContext('2d').clearRect(0, 0, 108, 108); toast('Device connected. Ready to share.'); ready(); peer.route();
  };
}, state => {
  if (state.startsWith('error:')) { const message = state.slice(7); const sessionId = peer.sessionId; reset(); $('connection').textContent = 'Connection failed'; $('route').textContent = message; toast(message); signaling.request('leave-room', { sessionId }).catch(() => signaling.socket.disconnect().connect()); }
  else if (state === 'connecting') {
    pairing = true; connected = false; room = null;
    $('device-name').textContent = 'Connecting to device…'; $('route').textContent = 'Pairing accepted. Establishing encrypted file channel…';
    $('disconnect').hidden = false; $('new-code').disabled = $('join').disabled = true;
    $('copy-code').disabled = $('copy-link').disabled = true;
    $('connection').textContent = 'Connecting devices…'; ready();
  }
  else if (state === 'reconnecting') { connected = false; $('connection').textContent = 'Reconnecting device…'; ready(); }
  else if (state === 'connected') { connected = true; $('connection').textContent = 'Device connected'; ready(); }
  else if (state.includes('·')) $('route').textContent = state;
  else $('connection').textContent = state === 'connecting' ? 'Connecting devices…' : 'Device connected';
});

async function createRoom() {
  const result = await signaling.request('create-room'); room = result;
  link = `${shareOrigin}/#code=${room.code}&token=${room.token}`;
  $('room-code').textContent = room.code; $('copy-code').disabled = $('copy-link').disabled = false;
  $('expiry').textContent = `Expires in ${Math.ceil((room.expires - Date.now()) / 1000)}s · One device only`;
  await QRCode.toCanvas($('qr'), link, { width: 108, margin: 1, color: { dark: '#141824', light: '#ffffff' } });
}
signaling.on('connect', run(async () => {
  $('connection').textContent = 'Ready to connect'; $('connection').classList.add('online');
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.has('code')) {
    $('join-code').value = params.get('code');
    await signaling.request('join-room', { code: params.get('code'), token: params.get('token') });
    history.replaceState(null, '', location.pathname);
  } else await createRoom();
}));
signaling.on('paired', data => {
  try { peer.start(data); } catch (error) {
    reset(); toast(`Could not initialize WebRTC: ${error.message}`);
    signaling.request('leave-room', { sessionId: data.sessionId }).catch(() => signaling.socket.disconnect().connect());
  }
});
signaling.on('signal', run(data => peer.signal(data)));
signaling.on('peer-left', data => {
  if (peer.sessionId && data?.sessionId !== peer.sessionId) return;
  if (data?.sessionId && !peer.sessionId && !room && !pairing) return;
  reset(); $('connection').textContent = 'Ready to connect';
});
signaling.on('room-expired', () => { reset(); toast('Connection code expired. Create a new code.'); });
signaling.on('session-expired', () => { reset(); toast('Session time limit reached. Pair again to continue.'); });
signaling.on('disconnect', () => { reset(); $('connection').textContent = 'Service disconnected'; $('connection').classList.remove('online'); toast('Signaling disconnected. Transfers stopped.'); });
signaling.on('connect_error', () => { $('connection').textContent = 'Service unavailable'; });
$('new-code').onclick = run(createRoom);
$('join-form').onsubmit = run(async e => {
  e.preventDefault(); if (pairing || connected) return;
  pairing = true; $('join').disabled = $('new-code').disabled = true;
  try { await signaling.request('join-room', { code: $('join-code').value.trim() }); }
  catch (error) { pairing = false; $('join').disabled = $('new-code').disabled = false; throw error; }
});
$('join-code').oninput = () => { $('join-code').value = $('join-code').value.replace(/\D/g, '').slice(0, 6); };
$('disconnect').onclick = run(async () => {
  const sessionId = peer.sessionId; reset();
  try { await signaling.request('leave-room', { sessionId }); }
  catch { signaling.socket.disconnect().connect(); }
  toast('Device disconnected.');
});
$('copy-code').onclick = run(async () => { await navigator.clipboard.writeText(room.code); toast('Code copied.'); });
$('copy-link').onclick = run(async () => { await navigator.clipboard.writeText(link); toast('Connection link copied.'); });
function choose(files) {
  if (transfer?.state) { toast('Finish or cancel the current transfer first.'); return; }
  if (files.length > 100) { toast('Choose up to 100 files per batch.'); return; }
  selected = Array.from(files); $('selection').replaceChildren(...selected.map((f, i) => {
    const li = fileRow(f), b = document.createElement('button'); b.className = 'text-button'; b.textContent = 'Remove'; b.setAttribute('aria-label', `Remove ${f.name}`); b.onclick = () => choose(selected.filter((_, index) => index !== i)); li.append(b); return li;
  })); $('selection-summary').textContent = selected.length ? `${selected.length} files · ${size(selected.reduce((n, f) => n + f.size, 0))}` : 'Ready when you are.'; ready();
}
$('files').onchange = e => choose(e.target.files);
$('dropzone').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('files').click(); } };
for (const type of ['dragenter', 'dragover']) $('dropzone').addEventListener(type, e => { e.preventDefault(); $('dropzone').classList.add('drag'); });
for (const type of ['dragleave', 'drop']) $('dropzone').addEventListener(type, e => { e.preventDefault(); $('dropzone').classList.remove('drag'); });
$('dropzone').addEventListener('drop', e => choose(e.dataTransfer.files));
window.addEventListener('dragover', e => e.preventDefault()); window.addEventListener('drop', e => e.preventDefault());
$('send').onclick = run(async () => { $('active').hidden = false; $('cancel').hidden = false; $('progress').value = 0; $('transfer-title').textContent = 'Sending files'; const task = transfer.send([...selected]); ready(); await task; ready(); });
$('cancel').onclick = () => transfer?.cancel();
$('reject').onclick = () => transfer?.cancel('Incoming transfer declined.');
$('incoming').addEventListener('cancel', e => { e.preventDefault(); transfer?.cancel('Incoming transfer declined.'); });
$('accept').onclick = run(async () => { await transfer.accept(); $('incoming').close(); $('cancel').hidden = false; });
$('accept-folder').onclick = run(async () => {
  const root = await window.showDirectoryPicker({ mode: 'readwrite' });
  if (!transfer?.state) return;
  const dir = await root.getDirectoryHandle(`PeerDrop-${crypto.randomUUID()}`, { create: true });
  await transfer.accept(dir); $('incoming').close(); $('cancel').hidden = false;
});
$('clear-history').onclick = clearHistory;
try { document.documentElement.dataset.theme = localStorage.getItem('peerdrop-theme') || 'dark'; } catch {}
$('theme').onclick = () => { const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; document.documentElement.dataset.theme = theme; try { localStorage.setItem('peerdrop-theme', theme); } catch {} };
ticker = setInterval(() => { if (room) $('expiry').textContent = `Expires in ${Math.max(0, Math.ceil((room.expires - Date.now()) / 1000))}s · One device only`; }, 1000);
window.addEventListener('pagehide', () => { clearInterval(ticker); transfer?.cancel(); peer.close(); signaling.socket.disconnect(); });
lucide.createIcons();
async function initialize() {
  try {
    const response = await fetch('/api/network');
    if (!response.ok) throw new Error('Could not load network configuration.');
    const config = await response.json();
    // A loopback page must never put localhost into a phone's QR link.
    // When opened on a real host, retain that reachable origin unless the
    // server explicitly supplies a canonical public origin.
    shareOrigin = config.shareOrigin;
    if (!window.isSecureContext) {
      $('connection').textContent = 'HTTPS required';
      $('new-code').disabled = $('join').disabled = true;
      $('expiry').textContent = 'Open a trusted HTTPS address to pair.';
      $('notice').hidden = false;
      $('notice').textContent = `This device reached PeerDrop over HTTP, so pairing is disabled. On the laptop: stop the old server, run npm run setup:lan, trust the certificate on Windows and Android using LAN-SETUP.md, then npm start. Open the printed https:// Network URL on both devices. Current address: ${location.origin}`;
      return;
    }
    if (!window.RTCPeerConnection || !crypto.randomUUID) {
      $('connection').textContent = 'Browser update required';
      $('new-code').disabled = $('join').disabled = true;
      $('notice').hidden = false;
      $('notice').textContent = 'This browser is missing WebRTC or secure random UUID support. Open PeerDrop in an up-to-date browser.';
      return;
    }
    if (!config.secure && config.networkUrls.length) {
      $('notice').hidden = false;
      $('notice').textContent = `Phone address: ${shareOrigin}. This HTTP address can display the page; mobile transfers require trusted HTTPS. See README.md for npm run setup:lan. QR codes and links use this network address.`;
    }
    signaling.connect();
  } catch (e) { $('connection').textContent = 'Configuration unavailable'; toast(e.message); }
}
initialize();
