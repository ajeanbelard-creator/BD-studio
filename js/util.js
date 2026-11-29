// Petits utilitaires partagés : DOM, identifiants, fenêtres, notifications.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(frTypo(c)));
  }
  return node;
}

// Espaces insécables fines avant ? ! : ; et à l'intérieur des guillemets, pour éviter les retours à la ligne orphelins.
export function frTypo(str) {
  return String(str).replace(/ ([?!:;»])/g, '\u202F$1').replace(/« /g, '«\u202F');
}

let uidCounter = 0;
export function uid(prefix = '') {
  uidCounter = (uidCounter + 1) % 1e6;
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + uidCounter.toString(36);
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function debounce(fn, ms) {
  let t;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.flush = (...args) => { clearTimeout(t); return fn(...args); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function createCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function ctx2d(canvas, opts) {
  return canvas.getContext('2d', opts);
}

export function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Conversion de l\'image impossible'))), type, quality);
  });
}

export async function blobToCanvas(blob) {
  const bmp = await decodeImage(blob);
  const c = createCanvas(bmp.width, bmp.height);
  ctx2d(c).drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  return c;
}

export async function decodeImage(blob) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(blob); } catch (e) { /* repli ci-dessous */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible')); };
    img.src = url;
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function safeFileName(name) {
  return (name || 'bd').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'bd';
}

export function pickFiles({ accept = 'image/*', multiple = true } = {}) {
  return new Promise(resolve => {
    const input = el('input', { type: 'file', accept, style: { display: 'none' } });
    if (multiple) input.multiple = true;
    input.addEventListener('change', () => { resolve(Array.from(input.files || [])); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

// ---------- Notifications ----------
export function toast(message, { type = 'info', duration = 2800 } = {}) {
  let host = $('#toasts');
  if (!host) { host = el('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(host); }
  const t = el('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' }, message);
  host.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, duration);
}

// ---------- Fenêtres modales ----------
export function modal({ title, body, actions = [], wide = false, onClose } = {}) {
  const backdrop = el('div', { class: 'modal-backdrop' });
  const box = el('div', { class: 'modal' + (wide ? ' modal-wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '' });
  const close = (value) => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    if (onClose) onClose(value);
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
  document.addEventListener('keydown', onKey, true);
  const head = el('div', { class: 'modal-head' },
    el('h2', {}, title || ''),
    el('button', { class: 'icon-btn', 'aria-label': 'Fermer', onclick: () => close(null), html: ICONS.close }));
  const content = el('div', { class: 'modal-body' });
  if (body) content.append(body);
  const foot = el('div', { class: 'modal-foot' });
  for (const a of actions) {
    foot.append(el('button', {
      class: 'btn ' + (a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : ''),
      onclick: async () => {
        const r = a.onClick ? await a.onClick() : a.value;
        if (r !== false) close(r === undefined ? a.value : r);
      },
    }, a.label));
  }
  box.append(head, content);
  if (actions.length) box.append(foot);
  backdrop.append(box);
  backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) close(null); });
  document.body.append(backdrop);
  const first = box.querySelector('input, textarea, select');
  if (first) setTimeout(() => first.focus(), 30);
  return { close, box, content };
}

export function confirmDialog(title, message, { okLabel = 'Confirmer', danger = false } = {}) {
  return new Promise(resolve => {
    modal({
      title,
      body: el('p', {}, message),
      actions: [
        { label: 'Annuler', value: false },
        { label: okLabel, value: true, primary: !danger, danger },
      ],
      onClose: v => resolve(!!v),
    });
  });
}

export function promptDialog(title, label, value = '', { okLabel = 'Valider' } = {}) {
  return new Promise(resolve => {
    const input = el('input', { type: 'text', value, class: 'input' });
    let done = false;
    const m = modal({
      title,
      body: el('label', { class: 'field' }, el('span', {}, label), input),
      actions: [
        { label: 'Annuler', value: null },
        { label: okLabel, primary: true, onClick: () => input.value.trim() || false },
      ],
      onClose: v => { if (!done) { done = true; resolve(v); } },
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && input.value.trim()) { done = true; m.close(); resolve(input.value.trim()); } });
    setTimeout(() => input.select(), 40);
  });
}

export function formatDate(ts) {
  try {
    return new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return ''; }
}

export function hexToRgb(hex) {
  let h = (hex || '#000000').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
}

// ---------- Icônes (SVG maison, trait 1.8) ----------
const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;

export const ICONS = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  select: svg('<path d="M5 3l14 8-6 1.5L10 19z"/>'),
  panels: svg('<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M3 11h18M12 11v10M10 3v8"/>'),
  brush: svg('<path d="M14 4l6 6-8.5 8.5a3 3 0 01-2 .9L5 20l.6-4.5a3 3 0 01.9-2z"/><path d="M12.5 5.5l6 6"/>'),
  eraser: svg('<path d="M9 20h11"/><path d="M4.5 15.5l9-9a2 2 0 012.8 0l3.2 3.2a2 2 0 010 2.8L13 19H8z"/><path d="M8.5 11.5l5.5 5.5"/>'),
  fill: svg('<path d="M5 11l7-7 7 7-7 7z"/><path d="M5 11h14"/><path d="M20 15s1.5 2 1.5 3a1.5 1.5 0 01-3 0c0-1 1.5-3 1.5-3z"/>'),
  magic: svg('<path d="M4 20L15 9"/><path d="M15 9l2-2"/><path d="M18 3v3M16.5 4.5h3M20 9v2M19 10h2M13 3v2M12 4h2"/>'),
  picker: svg('<path d="M16 3l5 5-3 3-5-5z"/><path d="M14 8l-9 9-1 3 3-1 9-9"/>'),
  bubble: svg('<path d="M12 4c5 0 9 3 9 6.5S17 17 12 17c-1 0-2-.1-2.9-.4L5 19l1.2-3.4C4.2 14.4 3 12.6 3 10.5 3 7 7 4 12 4z"/>'),
  text: svg('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
  hand: svg('<path d="M8 13V5.5a1.5 1.5 0 013 0V11M11 10.5V4a1.5 1.5 0 013 0v6.5M14 10.5V5.5a1.5 1.5 0 013 0V13M17 10.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-1.5a6 6 0 01-4.6-2.2L5 15.5a1.6 1.6 0 012.4-2L8 14"/>'),
  undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>'),
  redo: svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/>'),
  zoomIn: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5M11 8v6M8 11h6"/>'),
  zoomOut: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5M8 11h6"/>'),
  fit: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  read: svg('<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1z"/><path d="M12 6v14"/>'),
  download: svg('<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>'),
  upload: svg('<path d="M12 20V9M7 14l5-5 5 5"/><path d="M5 4h14"/>'),
  image: svg('<rect x="3" y="4" width="18" height="16" rx="1.5"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>'),
  eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: svg('<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.8 9.8 0 005.4-1.6"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="1.5"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
  unlock: svg('<rect x="5" y="11" width="14" height="10" rx="1.5"/><path d="M8 11V8a4 4 0 017.8-1.2"/>'),
  up: svg('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  down: svg('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  layers: svg('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>'),
  pages: svg('<rect x="6" y="3" width="13" height="17" rx="1"/><path d="M4 6v14a1 1 0 001 1h11"/>'),
  library: svg('<circle cx="9" cy="8" r="3.5"/><path d="M3 20c.5-3.5 3-5.5 6-5.5s5.5 2 6 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.8c1.7.8 2.8 2.6 3 5.2"/>'),
  sliders: svg('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  more: svg('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>'),
  flipH: svg('<path d="M12 3v18"/><path d="M8 7L3 12l5 5zM16 7l5 5-5 5z"/>'),
  flipV: svg('<path d="M3 12h18"/><path d="M7 8l5-5 5 5zM7 16l5 5 5-5z"/>'),
  trace: svg('<rect x="3" y="3" width="13" height="13" rx="1" stroke-dasharray="2.5 2.5"/><rect x="8" y="8" width="13" height="13" rx="1"/><path d="M11 17l3-5 2 3 1-1.5 2 3.5"/>'),
  splitH: svg('<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M3 12h18"/>'),
  splitV: svg('<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M12 3v18"/>'),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.5M12 17h0"/>'),
  merge: svg('<path d="M12 3v9M7 8l5 5 5-5"/><path d="M4 15l8 5 8-5"/>'),
  star: svg('<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  scan: svg('<path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3"/><path d="M8 14c1.5-3 3-4 4-4s2.5 1 4 4"/>'),
  font: svg('<path d="M4 20L10 4h1l6 16M6.5 14h8"/><path d="M17 11c1-1 4-1 4 1.5V20M21 16c-3-1-5 0-5 2s3 2.5 5 0"/>'),
};
