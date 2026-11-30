export const $ = id => document.getElementById(id);
export function size(bytes) { if (bytes < 1024) return `${bytes} B`; const i = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024))); return `${(bytes / 1024 ** i).toFixed(1)} ${['B', 'KiB', 'MiB', 'GiB'][i]}`; }
export function toast(message) { const el = document.createElement('div'); el.className = 'toast'; el.textContent = message; $('toasts').append(el); setTimeout(() => el.remove(), 6000); }
export function fileRow(file, detail) {
  const li = document.createElement('li'), div = document.createElement('div'), name = document.createElement('strong'), meta = document.createElement('small');
  name.textContent = file.name; meta.textContent = detail || `${size(file.size)} · ${file.type || 'Unknown file type'}`;
  div.append(name, meta); li.append(div); return li;
}
const urls = new Set();
export function clearHistory() { for (const url of urls) URL.revokeObjectURL(url); urls.clear(); $('history-list').replaceChildren(); $('history-empty').hidden = false; }
export function record(file) {
  const li = fileRow(file, `${file.direction} · ${size(file.size)} · SHA-256 verified${file.saved ? ' · Saved to folder' : ''}`);
  li.dataset.bytes = String(file.blob?.size || 0);
  if (file.blob) {
    const url = URL.createObjectURL(file.blob); urls.add(url);
    const a = document.createElement('a'); a.href = url; a.download = file.name; a.textContent = 'Download'; li.append(a);
  }
  $('history-list').prepend(li); $('history-empty').hidden = true;
  // Bound retained downloads to avoid indefinitely retaining memory.
  const retained = () => [...$('history-list').children].reduce((sum, row) => sum + Number(row.dataset.bytes || 0), 0);
  while ($('history-list').children.length > 50 || retained() > 256 * 1024 * 1024) {
    const old = $('history-list').lastElementChild, a = old.querySelector('a');
    if (a) { URL.revokeObjectURL(a.href); urls.delete(a.href); } old.remove();
  }
}
window.addEventListener('pagehide', clearHistory);
