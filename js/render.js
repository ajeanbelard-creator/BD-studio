// Rendu d'une planche : calques d'images et de dessin, cases, bulles, onomatopées.
import { applyFx } from './imaging.js';
import { fxActive } from './model.js';
import { createCanvas, ctx2d } from './util.js';

const measureCanvas = createCanvas(4, 4);
const mctx = ctx2d(measureCanvas);
let scratch = null;

function rand(seed, i) {
  const x = Math.sin(seed * 9301 + i * 49297) * 233280;
  return x - Math.floor(x);
}

export function fontString(l, size = l.size) {
  return `${l.italic ? 'italic ' : ''}${l.bold ? 'bold ' : ''}${Math.round(size)}px "${l.font}", "Comic Relief", sans-serif`;
}

export function rasterSource(layer, raw = false) {
  const c = layer.canvas;
  if (raw || !fxActive(layer.fx)) return c;
  const key = (c._v || 0) + '|' + JSON.stringify(layer.fx);
  if (c._fxCache && c._fxCache.key === key) return c._fxCache.out;
  const out = applyFx(c, layer.fx);
  c._fxCache = { key, out };
  return out;
}

export function panelPath(ctx, p, radius = 0) {
  ctx.beginPath();
  if (radius > 0 && ctx.roundRect) ctx.roundRect(p.x, p.y, p.w, p.h, Math.min(radius, p.w / 2, p.h / 2));
  else ctx.rect(p.x, p.y, p.w, p.h);
}

export function wrapLines(ctx, text, maxW) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (let word of words) {
      const test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width <= maxW || !line) {
        if (!line && ctx.measureText(word).width > maxW) {
          // Mot trop long : on le coupe.
          let part = '';
          for (const ch of word) {
            if (ctx.measureText(part + ch).width > maxW && part) { lines.push(part); part = ch; }
            else part += ch;
          }
          line = part;
        } else line = test;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

function bubbleTextWidth(l) {
  const k = { speech: 0.74, whisper: 0.72, thought: 0.64, shout: 0.6, caption: 1 }[l.style] ?? 0.74;
  return l.style === 'caption' ? l.w - l.size * 1.2 : l.w * k;
}

export function bubbleText(l) {
  return l.upper ? String(l.text).toLocaleUpperCase('fr-FR') : String(l.text);
}

// Calcule la taille idéale d'une bulle pour son texte.
export function fitBubble(l) {
  mctx.font = fontString(l);
  const txt = bubbleText(l);
  const lineH = l.size * 1.18;
  const longestWord = Math.max(0, ...txt.split(/\s+/).map(w => mctx.measureText(w).width));
  const target = Math.max(l.size * 4, longestWord, Math.min(l.size * 16, Math.sqrt(txt.length) * l.size * 1.5));
  const lines = wrapLines(mctx, txt, target);
  const tw = Math.max(...lines.map(s => mctx.measureText(s).width), l.size * 2);
  const th = lines.length * lineH;
  const k = { speech: 0.74, whisper: 0.72, thought: 0.64, shout: 0.6 }[l.style];
  let w, h;
  if (l.style === 'caption') { w = tw + l.size * 1.4; h = th + l.size * 1.1; }
  else { w = tw / k + l.size * 0.6; h = th / (k * 0.92) + l.size * 0.8; }
  const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
  l.w = Math.round(w); l.h = Math.round(h);
  l.x = Math.round(cx - l.w / 2); l.y = Math.round(cy - l.h / 2);
}

// Met à jour la boîte d'une onomatopée à partir de son texte.
export function measureText(l) {
  mctx.font = fontString(l);
  if ('letterSpacing' in mctx) mctx.letterSpacing = (l.spacing || 0) + 'px';
  const lines = String(l.text || ' ').split('\n');
  const w = Math.max(...lines.map(s => mctx.measureText(s).width), l.size * 0.5) + l.strokeW * 2;
  const h = lines.length * l.size * 1.08 + l.strokeW * 2;
  l.w = Math.round(w); l.h = Math.round(h);
  l.x = Math.round(l.cx - l.w / 2); l.y = Math.round(l.cy - l.h / 2);
  if ('letterSpacing' in mctx) mctx.letterSpacing = '0px';
}

function drawRaster(ctx, l, src) {
  ctx.translate(l.x + l.w / 2, l.y + l.h / 2);
  if (l.rot) ctx.rotate(l.rot);
  if (l.flipX || l.flipY) ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  ctx.drawImage(src, -l.w / 2, -l.h / 2, l.w, l.h);
}

function drawFrames(ctx, page) {
  const f = page.frame;
  if (!f || f.width <= 0) return;
  ctx.strokeStyle = f.color;
  ctx.lineWidth = f.width;
  ctx.lineJoin = 'miter';
  for (const p of page.panels) {
    if (p.border === false) continue;
    const half = f.width / 2;
    panelPath(ctx, { x: p.x + half, y: p.y + half, w: p.w - f.width, h: p.h - f.width }, Math.max(0, (f.radius || 0) - half));
    ctx.stroke();
  }
}

function tailGeometry(rx, ry, tip, spread, inset = 0.86) {
  const th = Math.atan2(tip.y / ry, tip.x / rx);
  const p1 = { x: rx * inset * Math.cos(th - spread), y: ry * inset * Math.sin(th - spread) };
  const p2 = { x: rx * inset * Math.cos(th + spread), y: ry * inset * Math.sin(th + spread) };
  return { th, p1, p2 };
}

function bubblePaths(l, tip) {
  const rx = l.w / 2, ry = l.h / 2;
  const paths = [];
  const P = (fn) => { const p = new Path2D(); fn(p); paths.push(p); return p; };
  const len = tip ? Math.hypot(tip.x, tip.y) : 0;

  if (l.style === 'caption') {
    P(p => { if (p.roundRect) p.roundRect(-rx, -ry, l.w, l.h, Math.min(8, l.h / 6)); else p.rect(-rx, -ry, l.w, l.h); });
    return paths;
  }

  if (l.style === 'shout') {
    const N = 16;
    P(p => {
      for (let i = 0; i < N * 2; i++) {
        const a = Math.PI * i / N + 0.1;
        const r = i % 2 === 0 ? 1 + rand(l.seed, i) * 0.14 : 0.74 + rand(l.seed, i) * 0.08;
        const x = rx * r * Math.cos(a) / 1.1, y = ry * r * Math.sin(a) / 1.1;
        if (i === 0) p.moveTo(x, y); else p.lineTo(x, y);
      }
      p.closePath();
    });
    if (tip) {
      const { p1, p2 } = tailGeometry(rx, ry, tip, 0.16, 0.7);
      P(p => { p.moveTo(p1.x, p1.y); p.lineTo(tip.x, tip.y); p.lineTo(p2.x, p2.y); p.closePath(); });
    }
    return paths;
  }

  if (l.style === 'thought') {
    const base = Math.min(rx, ry);
    const bump = base * 0.36;
    const perim = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    const N = Math.max(8, Math.round(perim / (bump * 1.55)));
    P(p => p.ellipse(0, 0, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2));
    for (let i = 0; i < N; i++) {
      const a = Math.PI * 2 * i / N;
      const r = bump * (0.88 + rand(l.seed, i) * 0.26);
      const x = (rx - bump * 0.85) * Math.cos(a), y = (ry - bump * 0.85) * Math.sin(a);
      P(p => p.arc(x, y, r, 0, Math.PI * 2));
    }
    if (tip) {
      const th = Math.atan2(tip.y / ry, tip.x / rx);
      const ex = rx * Math.cos(th), ey = ry * Math.sin(th);
      [[0.25, 0.42], [0.58, 0.3], [0.9, 0.19]].forEach(([t, k]) => {
        const x = ex + (tip.x - ex) * t, y = ey + (tip.y - ey) * t;
        P(p => p.ellipse(x, y, bump * k * 1.25, bump * k, 0, 0, Math.PI * 2));
      });
    }
    return paths;
  }

  // Parole et murmure : ellipse + queue courbe.
  P(p => p.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2));
  if (tip) {
    const spread = Math.max(0.1, Math.min(0.3, (Math.min(rx, ry) * 0.55) / Math.max(1, len)));
    const { p1, p2 } = tailGeometry(rx, ry, tip, spread);
    const dirx = tip.x / (len || 1), diry = tip.y / (len || 1);
    const bend = len * 0.12;
    const nx = -diry * bend, ny = dirx * bend;
    const q1 = { x: (p1.x + tip.x) / 2 + nx, y: (p1.y + tip.y) / 2 + ny };
    const q2 = { x: (p2.x + tip.x) / 2 + nx, y: (p2.y + tip.y) / 2 + ny };
    P(p => { p.moveTo(p1.x, p1.y); p.quadraticCurveTo(q1.x, q1.y, tip.x, tip.y); p.quadraticCurveTo(q2.x, q2.y, p2.x, p2.y); p.closePath(); });
  }
  return paths;
}

export function bubbleTipLocal(l) {
  if (!l.tail || l.style === 'caption') return null;
  const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
  const dx = l.tail.x - cx, dy = l.tail.y - cy;
  const r = -(l.rot || 0);
  const c = Math.cos(r), s = Math.sin(r);
  const tip = { x: dx * c - dy * s, y: dx * s + dy * c };
  const rx = l.w / 2, ry = l.h / 2;
  if ((tip.x * tip.x) / (rx * rx) + (tip.y * tip.y) / (ry * ry) < 1.1) return null;
  return tip;
}

function drawBubble(ctx, l) {
  ctx.translate(l.x + l.w / 2, l.y + l.h / 2);
  if (l.rot) ctx.rotate(l.rot);
  const tip = bubbleTipLocal(l);
  const paths = bubblePaths(l, tip);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (l.strokeW > 0) {
    ctx.strokeStyle = l.stroke;
    ctx.lineWidth = l.strokeW * 2;
    if (l.style === 'whisper') ctx.setLineDash([l.strokeW * 3.2, l.strokeW * 2.6]);
    for (const p of paths) ctx.stroke(p);
    ctx.setLineDash([]);
  }
  ctx.fillStyle = l.fill;
  for (const p of paths) ctx.fill(p);
  // Texte
  ctx.font = fontString(l);
  ctx.fillStyle = l.color;
  ctx.textBaseline = 'middle';
  const txt = bubbleText(l);
  const maxW = bubbleTextWidth(l);
  const lines = wrapLines(ctx, txt, maxW);
  const lineH = l.size * 1.18;
  const startY = -((lines.length - 1) * lineH) / 2;
  const align = l.align || 'center';
  ctx.textAlign = align;
  const x = align === 'left' ? -maxW / 2 : align === 'right' ? maxW / 2 : 0;
  lines.forEach((s, i) => ctx.fillText(s, x, startY + i * lineH));
}

function drawText(ctx, l) {
  ctx.translate(l.cx, l.cy);
  if (l.rot) ctx.rotate(l.rot);
  ctx.font = fontString(l);
  if ('letterSpacing' in ctx) ctx.letterSpacing = (l.spacing || 0) + 'px';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const lines = String(l.text || '').split('\n');
  const lineH = l.size * 1.08;
  const startY = -((lines.length - 1) * lineH) / 2;
  lines.forEach((s, i) => {
    if (l.strokeW > 0) {
      ctx.strokeStyle = l.stroke;
      ctx.lineWidth = l.strokeW * 2;
      ctx.strokeText(s, 0, startY + i * lineH);
    }
    ctx.fillStyle = l.color;
    ctx.fillText(s, 0, startY + i * lineH);
  });
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

function getScratch(w, h) {
  if (!scratch || scratch.width !== w || scratch.height !== h) scratch = createCanvas(w, h);
  return scratch;
}

/**
 * Dessine la planche dans ctx (déjà transformé en coordonnées de page).
 * opts.live : { canvas, buffer, alpha, erase } trait en cours de dessin.
 * opts.hidden : identifiant de calque à ne pas dessiner.
 */
export function renderPage(ctx, page, project, opts = {}) {
  ctx.save();
  if (opts.background !== false) {
    ctx.fillStyle = page.bg || '#ffffff';
    ctx.fillRect(0, 0, project.w, project.h);
  }
  const panelsById = {};
  for (const p of page.panels) panelsById[p.id] = p;
  for (const l of page.layers) {
    if (!l.visible || l.id === opts.hidden) continue;
    if (opts.only && !opts.only(l)) continue;
    ctx.save();
    ctx.globalAlpha = l.opacity ?? 1;
    ctx.globalCompositeOperation = l.blend || 'source-over';
    const clipPanel = l.clip && panelsById[l.clip];
    if (clipPanel) {
      panelPath(ctx, clipPanel, page.frame?.radius || 0);
      ctx.clip();
    }
    try {
      if (l.type === 'raster') {
        const live = opts.live && opts.live.canvas === l.canvas ? opts.live : null;
        if (live) {
          if (live.erase) {
            const s = getScratch(l.canvas.width, l.canvas.height);
            const sc = ctx2d(s);
            sc.globalCompositeOperation = 'copy';
            sc.globalAlpha = 1;
            sc.drawImage(l.canvas, 0, 0);
            sc.globalCompositeOperation = 'destination-out';
            sc.globalAlpha = live.alpha;
            sc.drawImage(live.buffer, 0, 0);
            sc.globalCompositeOperation = 'source-over';
            sc.globalAlpha = 1;
            drawRaster(ctx, l, s);
          } else {
            drawRaster(ctx, l, l.canvas);
            ctx.globalAlpha = (l.opacity ?? 1) * live.alpha;
            ctx.drawImage(live.buffer, -l.w / 2, -l.h / 2, l.w, l.h);
          }
        } else {
          drawRaster(ctx, l, rasterSource(l, opts.raw === l.canvas));
        }
      } else if (l.type === 'frames') drawFrames(ctx, page);
      else if (l.type === 'bubble') drawBubble(ctx, l);
      else if (l.type === 'text') drawText(ctx, l);
    } catch (e) {
      console.warn('Rendu du calque impossible', l, e);
    }
    ctx.restore();
  }
  ctx.restore();
}

export function renderPageToCanvas(page, project, scale = 1, opts = {}) {
  const c = createCanvas(project.w * scale, project.h * scale);
  const cx = ctx2d(c);
  cx.imageSmoothingQuality = 'high';
  cx.scale(scale, scale);
  renderPage(cx, page, project, opts);
  return c;
}

export function pageThumbnail(page, project, maxW = 220) {
  const k = Math.min(maxW / project.w, (maxW * 1.6) / project.h);
  return renderPageToCanvas(page, project, k);
}
