// Traitements d'image pixel par pixel : effets BD, contours, nettoyage de dessin papier,
// suppression du fond, gomme magique, pot de peinture.
import { createCanvas, ctx2d, clamp, hexToRgb } from './util.js';

function getData(canvas) {
  return ctx2d(canvas, { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
}

// ---------- Effets non destructifs ----------
export function applyFx(src, fx) {
  const w = src.width, h = src.height;
  const out = createCanvas(w, h);
  const octx = ctx2d(out, { willReadFrequently: true });
  octx.drawImage(src, 0, 0);
  let img = octx.getImageData(0, 0, w, h);
  let d = img.data;

  if (fx.lineart) {
    img = lineArt(img, fx.lineart);
    d = img.data;
  }

  const b = (fx.brightness || 0) * 2.55;
  const cc = (fx.contrast || 0) * 2.55;
  const cf = (259 * (cc + 255)) / (255 * (259 - cc));
  const sat = 1 + (fx.saturation || 0) / 100;
  const post = fx.posterize >= 2 ? fx.posterize : 0;
  const ink = fx.ink || 0;
  const needPix = b || cc || sat !== 1 || fx.gray || fx.invert || post || ink;

  if (needPix) {
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      let r = d[i], g = d[i + 1], bl = d[i + 2];
      if (b) { r += b; g += b; bl += b; }
      if (cc) { r = cf * (r - 128) + 128; g = cf * (g - 128) + 128; bl = cf * (bl - 128) + 128; }
      if (sat !== 1 || fx.gray) {
        const l = 0.299 * r + 0.587 * g + 0.114 * bl;
        const s = fx.gray ? 0 : sat;
        r = l + (r - l) * s; g = l + (g - l) * s; bl = l + (bl - l) * s;
      }
      if (fx.invert) { r = 255 - r; g = 255 - g; bl = 255 - bl; }
      if (post) {
        const step = 255 / (post - 1);
        r = Math.round(clamp(r, 0, 255) / step) * step;
        g = Math.round(clamp(g, 0, 255) / step) * step;
        bl = Math.round(clamp(bl, 0, 255) / step) * step;
      }
      if (ink) {
        const l = 0.299 * r + 0.587 * g + 0.114 * bl;
        // Encrage : le sombre devient noir, le clair devient transparent (bord adouci).
        const a = clamp((ink + 10 - l) / 20, 0, 1);
        d[i + 3] = Math.round(d[i + 3] * a);
        r = g = bl = 20;
      }
      d[i] = r; d[i + 1] = g; d[i + 2] = bl;
    }
  }
  octx.putImageData(img, 0, 0);

  if (fx.halftone) return halftone(out, fx.halftone);
  return out;
}

function lineArt(img, strength) {
  const { width: w, height: h, data: d } = img;
  const n = w * h;
  const lum = new Float32Array(n);
  for (let i = 0, p = 0; p < n; i += 4, p++) {
    const a = d[i + 3] / 255;
    lum[p] = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * a + 255 * (1 - a);
  }
  // Léger flou pour réduire le bruit.
  const bl = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= w) continue;
          s += lum[yy * w + xx]; c++;
        }
      }
      bl[y * w + x] = s / c;
    }
  }
  const thr = 130 - strength * 1.1;
  const out = new ImageData(w, h);
  const o = out.data;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const gx = -bl[p - w - 1] - 2 * bl[p - 1] - bl[p + w - 1] + bl[p - w + 1] + 2 * bl[p + 1] + bl[p + w + 1];
      const gy = -bl[p - w - 1] - 2 * bl[p - w] - bl[p - w + 1] + bl[p + w - 1] + 2 * bl[p + w] + bl[p + w + 1];
      const mag = Math.sqrt(gx * gx + gy * gy);
      const a = clamp((mag - thr) * 3, 0, 255);
      const i = p * 4;
      o[i] = o[i + 1] = o[i + 2] = 18;
      o[i + 3] = a;
    }
  }
  return out;
}

function halftone(src, size) {
  const w = src.width, h = src.height;
  const data = getData(src).data;
  const out = createCanvas(w, h);
  const c = ctx2d(out);
  const cell = Math.max(3, size);
  const rowH = cell * 0.866;
  let row = 0;
  for (let y = 0; y < h + cell; y += rowH, row++) {
    const off = (row % 2) * cell / 2;
    for (let x = -cell; x < w + cell; x += cell) {
      const cx = x + off, cy = y;
      const sx = clamp(Math.round(cx), 0, w - 1), sy = clamp(Math.round(cy), 0, h - 1);
      // Moyenne sur un petit voisinage.
      let r = 0, g = 0, b = 0, a = 0, k = 0;
      const rad = Math.max(1, Math.floor(cell / 3));
      for (let yy = Math.max(0, sy - rad); yy <= Math.min(h - 1, sy + rad); yy += Math.max(1, rad)) {
        for (let xx = Math.max(0, sx - rad); xx <= Math.min(w - 1, sx + rad); xx += Math.max(1, rad)) {
          const i = (yy * w + xx) * 4;
          r += data[i]; g += data[i + 1]; b += data[i + 2]; a += data[i + 3]; k++;
        }
      }
      if (!k) continue;
      r /= k; g /= k; b /= k; a /= k;
      if (a < 8) continue;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const dark = 1 - lum;
      const radius = (cell * 0.62) * Math.sqrt(clamp(dark, 0, 1)) + 0.15;
      // Couleur du point : la couleur assombrie de la zone (noir pour une image en niveaux de gris).
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      let fr = 20, fg = 20, fb = 20;
      if (sat > 24) { const k2 = 0.85; fr = r * k2; fg = g * k2; fb = b * k2; }
      c.fillStyle = `rgba(${fr | 0},${fg | 0},${fb | 0},${(a / 255).toFixed(3)})`;
      c.beginPath();
      c.arc(cx, cy, radius, 0, Math.PI * 2);
      c.fill();
    }
  }
  return out;
}

// ---------- Nettoyage d'un dessin papier photographié ----------
// Seuil adaptatif : compare chaque pixel à la luminosité moyenne de son voisinage,
// ce qui efface les ombres et le grain du papier tout en gardant les traits.
export function cleanScan(src, { sensitivity = 50, keepColor = false, lineColor = '#16181d' } = {}) {
  const w = src.width, h = src.height;
  const img = getData(src);
  const d = img.data;
  const n = w * h;
  const lum = new Float64Array(n);
  for (let i = 0, p = 0; p < n; i += 4, p++) lum[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  // Image intégrale
  const W1 = w + 1;
  const integ = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += lum[y * w + x];
      integ[(y + 1) * W1 + (x + 1)] = integ[y * W1 + (x + 1)] + rowSum;
    }
  }
  const r = Math.max(6, Math.round(Math.min(w, h) / 36));
  const C = 32 - sensitivity * 0.28; // sensibilité élevée = traits plus légers conservés
  const [lr, lg, lb] = hexToRgb(lineColor);
  const out = new ImageData(w, h);
  const o = out.data;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = integ[(y1 + 1) * W1 + (x1 + 1)] - integ[y0 * W1 + (x1 + 1)] - integ[(y1 + 1) * W1 + x0] + integ[y0 * W1 + x0];
      const mean = sum / area;
      const p = y * w + x;
      const diff = mean - lum[p] - C;
      const a = clamp(diff * 255 / Math.max(14, mean * 0.22), 0, 255);
      const i = p * 4;
      if (keepColor) {
        o[i] = d[i] * 0.85; o[i + 1] = d[i + 1] * 0.85; o[i + 2] = d[i + 2] * 0.85;
      } else {
        o[i] = lr; o[i + 1] = lg; o[i + 2] = lb;
      }
      o[i + 3] = a * (d[i + 3] / 255);
    }
  }
  // Retire les petites poussières isolées.
  despeckle(o, w, h);
  const c = createCanvas(w, h);
  ctx2d(c).putImageData(out, 0, 0);
  return c;
}

function despeckle(o, w, h) {
  const n = w * h;
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const minSize = Math.max(4, Math.round((w * h) / 400000));
  const region = [];
  for (let p = 0; p < n; p++) {
    if (seen[p] || o[p * 4 + 3] < 40) continue;
    let sp = 0; stack[sp++] = p; seen[p] = 1; region.length = 0;
    let big = false;
    while (sp) {
      const q = stack[--sp];
      if (!big) region.push(q);
      if (region.length > minSize) big = true;
      const x = q % w, y = (q / w) | 0;
      if (x > 0) { const t = q - 1; if (!seen[t] && o[t * 4 + 3] >= 40) { seen[t] = 1; stack[sp++] = t; } }
      if (x < w - 1) { const t = q + 1; if (!seen[t] && o[t * 4 + 3] >= 40) { seen[t] = 1; stack[sp++] = t; } }
      if (y > 0) { const t = q - w; if (!seen[t] && o[t * 4 + 3] >= 40) { seen[t] = 1; stack[sp++] = t; } }
      if (y < h - 1) { const t = q + w; if (!seen[t] && o[t * 4 + 3] >= 40) { seen[t] = 1; stack[sp++] = t; } }
    }
    if (!big) for (const q of region) o[q * 4 + 3] = 0;
  }
}

// ---------- Suppression automatique du fond ----------
export function removeBackground(canvas, { tolerance = 40 } = {}) {
  const w = canvas.width, h = canvas.height;
  const ctx = ctx2d(canvas, { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = w * h;
  const mask = new Uint8Array(n);
  const stack = new Int32Array(n);
  const seeds = [];
  for (let x = 0; x < w; x += 2) { seeds.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y += 2) { seeds.push(y * w, y * w + w - 1); }
  for (const s of seeds) {
    if (mask[s]) continue;
    const si = s * 4;
    const rr = d[si], rg = d[si + 1], rb = d[si + 2], ra = d[si + 3];
    if (ra < 10) { mask[s] = 1; }
    let sp = 0; stack[sp++] = s; mask[s] = 1;
    while (sp) {
      const q = stack[--sp];
      const x = q % w, y = (q / w) | 0;
      const nb = [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, y > 0 ? q - w : -1, y < h - 1 ? q + w : -1];
      for (const t of nb) {
        if (t < 0 || mask[t]) continue;
        const i = t * 4;
        if (d[i + 3] < 10 || (Math.abs(d[i] - rr) <= tolerance && Math.abs(d[i + 1] - rg) <= tolerance && Math.abs(d[i + 2] - rb) <= tolerance)) {
          mask[t] = 1; stack[sp++] = t;
        }
      }
    }
  }
  let removed = 0;
  for (let p = 0; p < n; p++) {
    if (mask[p]) { d[p * 4 + 3] = 0; removed++; }
  }
  // Adoucit le contour d'un pixel.
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (mask[p]) continue;
      if (mask[p - 1] || mask[p + 1] || mask[p - w] || mask[p + w]) d[p * 4 + 3] = Math.round(d[p * 4 + 3] * 0.6);
    }
  }
  ctx.putImageData(img, 0, 0);
  return removed / n;
}

// ---------- Gomme magique ----------
export function magicErase(canvas, px, py, { tolerance = 32, contiguous = true } = {}) {
  const w = canvas.width, h = canvas.height;
  px = Math.floor(px); py = Math.floor(py);
  if (px < 0 || py < 0 || px >= w || py >= h) return null;
  const ctx = ctx2d(canvas, { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const s = (py * w + px) * 4;
  const ref = [d[s], d[s + 1], d[s + 2], d[s + 3]];
  if (ref[3] === 0) return null;
  const match = (i) => d[i + 3] > 0 && Math.abs(d[i] - ref[0]) <= tolerance && Math.abs(d[i + 1] - ref[1]) <= tolerance && Math.abs(d[i + 2] - ref[2]) <= tolerance;
  const box = { x0: w, y0: h, x1: 0, y1: 0 };
  const hit = (p) => { const x = p % w, y = (p / w) | 0; if (x < box.x0) box.x0 = x; if (x > box.x1) box.x1 = x; if (y < box.y0) box.y0 = y; if (y > box.y1) box.y1 = y; };
  if (!contiguous) {
    for (let p = 0; p < w * h; p++) if (match(p * 4)) { d[p * 4 + 3] = 0; hit(p); }
  } else {
    const mask = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    let sp = 0; const start = py * w + px; stack[sp++] = start; mask[start] = 1;
    while (sp) {
      const q = stack[--sp];
      d[q * 4 + 3] = 0; hit(q);
      const x = q % w, y = (q / w) | 0;
      if (x > 0 && !mask[q - 1] && match((q - 1) * 4)) { mask[q - 1] = 1; stack[sp++] = q - 1; }
      if (x < w - 1 && !mask[q + 1] && match((q + 1) * 4)) { mask[q + 1] = 1; stack[sp++] = q + 1; }
      if (y > 0 && !mask[q - w] && match((q - w) * 4)) { mask[q - w] = 1; stack[sp++] = q - w; }
      if (y < h - 1 && !mask[q + w] && match((q + w) * 4)) { mask[q + w] = 1; stack[sp++] = q + w; }
    }
  }
  if (box.x1 < box.x0) return null;
  ctx.putImageData(img, 0, 0);
  return { x: box.x0, y: box.y0, w: box.x1 - box.x0 + 1, h: box.y1 - box.y0 + 1 };
}

// ---------- Pot de peinture ----------
// target : calque à peindre ; sample : ImageData servant de référence (même taille) ou null.
export function floodFill(target, sample, px, py, color, { tolerance = 40, expand = 2, alpha = 1 } = {}) {
  const w = target.width, h = target.height;
  px = Math.floor(px); py = Math.floor(py);
  if (px < 0 || py < 0 || px >= w || py >= h) return null;
  const tctx = ctx2d(target, { willReadFrequently: true });
  const timg = tctx.getImageData(0, 0, w, h);
  const td = timg.data;
  const sd = sample ? sample.data : td;
  const s = (py * w + px) * 4;
  const ref = [sd[s], sd[s + 1], sd[s + 2], sd[s + 3]];
  const match = (i) => Math.abs(sd[i] - ref[0]) <= tolerance && Math.abs(sd[i + 1] - ref[1]) <= tolerance &&
    Math.abs(sd[i + 2] - ref[2]) <= tolerance && Math.abs(sd[i + 3] - ref[3]) <= tolerance;
  const n = w * h;
  const mask = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0; const start = py * w + px; stack[sp++] = start; mask[start] = 1;
  let x0 = px, x1 = px, y0 = py, y1 = py, count = 0;
  while (sp) {
    const q = stack[--sp];
    count++;
    const x = q % w, y = (q / w) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (x > 0 && !mask[q - 1] && match((q - 1) * 4)) { mask[q - 1] = 1; stack[sp++] = q - 1; }
    if (x < w - 1 && !mask[q + 1] && match((q + 1) * 4)) { mask[q + 1] = 1; stack[sp++] = q + 1; }
    if (y > 0 && !mask[q - w] && match((q - w) * 4)) { mask[q - w] = 1; stack[sp++] = q - w; }
    if (y < h - 1 && !mask[q + w] && match((q + w) * 4)) { mask[q + w] = 1; stack[sp++] = q + w; }
  }
  // Élargit la zone pour glisser la couleur sous les traits (anneau marqué 2, peint en dessous).
  for (let it = 0; it < expand; it++) {
    const ex0 = Math.max(0, x0 - 1), ex1 = Math.min(w - 1, x1 + 1), ey0 = Math.max(0, y0 - 1), ey1 = Math.min(h - 1, y1 + 1);
    const add = [];
    for (let y = ey0; y <= ey1; y++) {
      for (let x = ex0; x <= ex1; x++) {
        const p = y * w + x;
        if (mask[p]) continue;
        if ((x > 0 && mask[p - 1]) || (x < w - 1 && mask[p + 1]) || (y > 0 && mask[p - w]) || (y < h - 1 && mask[p + w])) add.push(p);
      }
    }
    for (const p of add) mask[p] = 2;
    x0 = ex0; x1 = ex1; y0 = ey0; y1 = ey1;
  }
  const [cr, cg, cb] = hexToRgb(color);
  const a = clamp(alpha, 0, 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const p = y * w + x;
      if (!mask[p]) continue;
      const i = p * 4;
      const da = td[i + 3] / 255;
      const oa = a + da * (1 - a);
      if (oa <= 0) continue;
      if (mask[p] === 1) {
        // Zone touchée : la couleur passe par-dessus.
        td[i] = (cr * a + td[i] * da * (1 - a)) / oa;
        td[i + 1] = (cg * a + td[i + 1] * da * (1 - a)) / oa;
        td[i + 2] = (cb * a + td[i + 2] * da * (1 - a)) / oa;
      } else {
        // Anneau élargi : la couleur passe sous les pixels existants (les traits restent intacts).
        td[i] = (td[i] * da + cr * a * (1 - da)) / oa;
        td[i + 1] = (td[i + 1] * da + cg * a * (1 - da)) / oa;
        td[i + 2] = (td[i + 2] * da + cb * a * (1 - da)) / oa;
      }
      td[i + 3] = oa * 255;
    }
  }
  tctx.putImageData(timg, 0, 0);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, count };
}

// Recadre les bords transparents. Renvoie le décalage pour garder la position.
export function trimTransparent(canvas, pad = 2) {
  const w = canvas.width, h = canvas.height;
  const d = getData(canvas).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  if (cw === w && ch === h) return { canvas, x: 0, y: 0, w, h };
  const c = createCanvas(cw, ch);
  ctx2d(c).drawImage(canvas, -x0, -y0);
  return { canvas: c, x: x0, y: y0, w: cw, h: ch };
}

// Réduit une image importée pour garder l'appli fluide (côté le plus long limité).
export function fitImageSource(source, maxSide = 2400) {
  const w = source.width, h = source.height;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = createCanvas(Math.round(w * k), Math.round(h * k));
  const cx = ctx2d(c);
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(source, 0, 0, c.width, c.height);
  return c;
}
