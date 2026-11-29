// Modèle de données : formats, gabarits de cases, calques, instantanés pour l'historique.
import { uid, createCanvas, ctx2d } from './util.js';

// Dimensions de base à 150 dpi (qualité standard). La qualité « impression » double tout.
export const FORMATS = {
  a4: { label: 'Album A4', hint: 'Portrait, format album franco-belge', w: 1240, h: 1754, mm: [210, 297] },
  comic: { label: 'Comic US', hint: 'Portrait, format comics américain', w: 1013, h: 1538, mm: [171.5, 260.4] },
  manga: { label: 'Manga / tankōbon', hint: 'Portrait, petit format', w: 768, h: 1087, mm: [130, 184] },
  a4l: { label: 'A4 paysage', hint: 'Pour les strips et l\'humour', w: 1754, h: 1240, mm: [297, 210] },
  square: { label: 'Carré', hint: 'Instagram, Facebook', w: 1350, h: 1350, mm: [228.6, 228.6] },
  story: { label: 'Vertical 9:16', hint: 'Stories, TikTok, WhatsApp', w: 1080, h: 1920, mm: [152.4, 270.9] },
  webtoon: { label: 'Webtoon', hint: 'Lecture verticale sur téléphone', w: 800, h: 2560, mm: null },
  strip: { label: 'Strip', hint: 'Bande horizontale de journal', w: 2400, h: 800, mm: [406, 135] },
};

export const QUALITIES = {
  standard: { label: 'Standard (écran, 150 dpi)', factor: 1 },
  print: { label: 'Impression (300 dpi)', factor: 2 },
};

export const FONTS = [
  { family: 'Comic Relief', label: 'Comic Relief (lettrage)' },
  { family: 'Anton', label: 'Anton (titres, onomatopées)' },
  { family: 'Archivo Black', label: 'Archivo Black (impact)' },
  { family: 'Georgia', label: 'Georgia (narration)' },
  { family: 'Arial', label: 'Arial' },
  { family: 'Impact', label: 'Impact' },
  { family: 'Courier New', label: 'Courier (machine à écrire)' },
];

export const BLEND_MODES = [
  ['source-over', 'Normal'],
  ['multiply', 'Produit (idéal pour l\'encrage)'],
  ['screen', 'Superposition claire'],
  ['overlay', 'Incrustation'],
  ['soft-light', 'Lumière douce'],
  ['darken', 'Obscurcir'],
  ['lighten', 'Éclaircir'],
  ['color', 'Couleur'],
];

export const BUBBLE_STYLES = [
  ['speech', 'Parole'],
  ['thought', 'Pensée'],
  ['shout', 'Cri'],
  ['whisper', 'Murmure'],
  ['caption', 'Récitatif'],
];

// Gabarits : rangées de cases, avec largeurs relatives et hauteurs relatives.
export const TEMPLATES = [
  { id: 'classic', name: 'Classique', rows: [[1, 2], [1, 1, 1], [2, 1], [1, 1]] },
  { id: '6', name: '6 cases', rows: [[1, 1], [1, 1], [1, 1]] },
  { id: '4', name: '4 cases', rows: [[1, 1], [1, 1]] },
  { id: '9', name: 'Gaufrier 9', rows: [[1, 1, 1], [1, 1, 1], [1, 1, 1]] },
  { id: 'hero', name: 'Grande case', rows: [[1], [1, 1, 1]], heights: [2.2, 1] },
  { id: 'dyn', name: 'Dynamique', rows: [[2, 1], [1], [1, 1.4]], heights: [1, 1.25, 1] },
  { id: '3h', name: '3 bandes', rows: [[1], [1], [1]] },
  { id: '2h', name: '2 bandes', rows: [[1], [1]] },
  { id: '1', name: 'Pleine page', rows: [[1]] },
  { id: 'strip3', name: 'Strip 3', rows: [[1, 1, 1]] },
  { id: 'strip4', name: 'Strip 4', rows: [[1, 1, 1, 1]] },
  { id: 'webtoon', name: 'Défilement', rows: [[1], [1], [1]], heights: [1, 1.5, 1.1] },
  { id: 'none', name: 'Sans cases', rows: [] },
];

export function defaultTemplateFor(formatId) {
  if (formatId === 'strip' || formatId === 'a4l') return 'strip3';
  if (formatId === 'webtoon') return 'webtoon';
  if (formatId === 'square' || formatId === 'story') return '4';
  return 'classic';
}

export function pageMetrics(w, h) {
  const m = Math.round(Math.min(w, h) * 0.05);
  const g = Math.round(Math.min(w, h) * 0.022);
  return { margin: m, gutter: g };
}

export function layoutPanels(templateId, w, h, gutterOverride) {
  const t = TEMPLATES.find(x => x.id === templateId) || TEMPLATES[0];
  const { margin } = pageMetrics(w, h);
  const gutter = gutterOverride ?? pageMetrics(w, h).gutter;
  const rows = t.rows;
  if (!rows.length) return [];
  const heights = t.heights || rows.map(() => 1);
  const totalH = h - margin * 2 - gutter * (rows.length - 1);
  const sumH = heights.reduce((a, b) => a + b, 0);
  const panels = [];
  let y = margin;
  rows.forEach((cols, i) => {
    const rh = totalH * heights[i] / sumH;
    const totalW = w - margin * 2 - gutter * (cols.length - 1);
    const sumW = cols.reduce((a, b) => a + b, 0);
    let x = margin;
    cols.forEach(c => {
      const cw = totalW * c / sumW;
      panels.push({ id: uid('pn'), x: Math.round(x), y: Math.round(y), w: Math.round(cw), h: Math.round(rh), border: true });
      x += cw + gutter;
    });
    y += rh + gutter;
  });
  return panels;
}

// Ordre de lecture : par rangées, de gauche à droite (ou droite à gauche pour le manga).
export function sortPanels(panels, rtl = false) {
  const list = panels.slice().sort((a, b) => a.y - b.y);
  const rows = [];
  for (const p of list) {
    const cy = p.y + p.h / 2;
    const row = rows.find(r => cy >= r.top && cy <= r.bottom);
    if (row) { row.items.push(p); row.top = Math.min(row.top, p.y); row.bottom = Math.max(row.bottom, p.y + p.h); }
    else rows.push({ top: p.y, bottom: p.y + p.h, items: [p] });
  }
  rows.sort((a, b) => a.top - b.top);
  return rows.flatMap(r => r.items.sort((a, b) => rtl ? (b.x - a.x) : (a.x - b.x)));
}

// ---------- Effets d'image ----------
export function defaultFx() {
  return { brightness: 0, contrast: 0, saturation: 0, gray: false, invert: false, ink: 0, posterize: 0, halftone: 0, lineart: 0 };
}

export function fxActive(fx) {
  if (!fx) return false;
  return !!(fx.brightness || fx.contrast || fx.saturation || fx.gray || fx.invert || fx.ink || fx.posterize || fx.halftone || fx.lineart);
}

// ---------- Calques ----------
function base(type, name) {
  return { id: uid('ly'), type, name, visible: true, locked: false, opacity: 1, blend: 'source-over', clip: null };
}

export function markCanvas(canvas) {
  if (!canvas._uid) canvas._uid = uid('cv');
  canvas._v = (canvas._v || 0) + 1;
  canvas._dirty = true;
  return canvas;
}

export function rasterLayer({ kind = 'drawing', name, canvas, x = 0, y = 0, w, h }) {
  const l = base('raster', name || (kind === 'image' ? 'Image' : 'Dessin'));
  Object.assign(l, { kind, x, y, w: w ?? canvas.width, h: h ?? canvas.height, rot: 0, flipX: false, flipY: false, fx: defaultFx(), canvas });
  markCanvas(canvas);
  return l;
}

export function drawingLayer(project, name = 'Dessin') {
  const c = createCanvas(project.w, project.h);
  return rasterLayer({ kind: 'drawing', name, canvas: c, x: 0, y: 0, w: project.w, h: project.h });
}

export function framesLayer() {
  const l = base('frames', 'Cases');
  return l;
}

export function bubbleLayer(project, { x, y, style = 'speech', text = '' } = {}) {
  const W = project.w;
  const l = base('bubble', BUBBLE_STYLES.find(s => s[0] === style)?.[1] || 'Bulle');
  const w = Math.round(W * 0.3), h = Math.round(W * 0.15);
  const cx = x ?? project.w / 2, cy = y ?? project.h / 3;
  Object.assign(l, {
    style, x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h, rot: 0,
    tail: style === 'caption' ? null : { x: Math.round(cx - w * 0.15), y: Math.round(cy + h * 1.1) },
    text: text || (style === 'caption' ? 'Pendant ce temps…' : 'Ton texte ici'),
    font: 'Comic Relief', size: Math.max(14, Math.round(W * 0.022)), bold: false, italic: false, upper: true,
    color: '#1b1d22', fill: style === 'caption' ? '#fff3b8' : '#ffffff', stroke: '#1b1d22',
    strokeW: Math.max(2, Math.round(W * 0.0028)), align: 'center', seed: Math.floor(Math.random() * 1e6),
  });
  return l;
}

export function textLayer(project, { x, y, text = 'BOUM\u202F!' } = {}) {
  const W = project.w;
  const l = base('text', 'Onomatopée');
  const size = Math.round(W * 0.09);
  Object.assign(l, {
    text, font: 'Anton', size, bold: false, italic: false, color: '#ffd23f', stroke: '#1b1d22',
    strokeW: Math.round(size * 0.08), align: 'center', spacing: 0, rot: -0.12,
    x: 0, y: 0, w: 10, h: 10, cx: x ?? project.w / 2, cy: y ?? project.h / 2,
  });
  return l;
}

// ---------- Pages ----------
export function newPage(project, templateId = 'classic') {
  const panels = layoutPanels(templateId, project.w, project.h);
  const { gutter } = pageMetrics(project.w, project.h);
  return {
    id: uid('pg'),
    projectId: project.id,
    bg: '#ffffff',
    gutter,
    frame: { width: Math.max(3, Math.round(project.w * 0.0045)), color: '#1b1d22', radius: 0 },
    panels,
    layers: [framesLayer()],
  };
}

export function newProject({ name, format = 'a4', quality = 'standard', template, rtl = false }) {
  const f = FORMATS[format] || FORMATS.a4;
  const factor = (QUALITIES[quality] || QUALITIES.standard).factor;
  const project = {
    id: uid('pj'),
    name: name || 'Ma bande dessinée',
    format, quality,
    w: f.w * factor, h: f.h * factor,
    rtl,
    createdAt: Date.now(), updatedAt: Date.now(),
    pageIds: [],
  };
  const page = newPage(project, template || defaultTemplateFor(format));
  project.pageIds.push(page.id);
  return { project, pages: [page] };
}

// ---------- Copies & instantanés ----------
export function cloneLayer(l) {
  const c = { ...l };
  if (l.fx) c.fx = { ...l.fx };
  if (l.tail) c.tail = { ...l.tail };
  return c;
}

export function snapshotPage(page) {
  return {
    bg: page.bg,
    gutter: page.gutter,
    frame: { ...page.frame },
    panels: page.panels.map(p => ({ ...p })),
    layers: page.layers.map(cloneLayer),
  };
}

export function restorePage(page, snap) {
  page.bg = snap.bg;
  page.gutter = snap.gutter;
  page.frame = { ...snap.frame };
  page.panels = snap.panels.map(p => ({ ...p }));
  page.layers = snap.layers.map(cloneLayer);
}

export function copyCanvas(src) {
  const c = createCanvas(src.width, src.height);
  ctx2d(c).drawImage(src, 0, 0);
  return markCanvas(c);
}

export function duplicateLayer(l) {
  const c = cloneLayer(l);
  c.id = uid('ly');
  c.name = l.name + ' (copie)';
  if (l.type === 'raster') c.canvas = copyCanvas(l.canvas);
  if (l.type === 'bubble' || l.type === 'raster') { c.x += 24; c.y += 24; if (c.tail) { c.tail.x += 24; c.tail.y += 24; } }
  if (l.type === 'text') { c.cx += 24; c.cy += 24; }
  return c;
}

export function duplicatePage(page) {
  const p = {
    ...snapshotPage(page),
    id: uid('pg'),
    projectId: page.projectId,
  };
  const idMap = {};
  p.panels = p.panels.map(pn => { const id = uid('pn'); idMap[pn.id] = id; return { ...pn, id }; });
  p.layers = p.layers.map(l => {
    const c = cloneLayer(l);
    c.id = uid('ly');
    if (c.clip) c.clip = idMap[c.clip] || null;
    if (l.type === 'raster') c.canvas = copyCanvas(l.canvas);
    return c;
  });
  return p;
}

// ---------- Sérialisation ----------
export function serializeLayer(l) {
  const o = { ...l };
  delete o.canvas;
  delete o._fx;
  if (l.type === 'raster') o.blob = l.canvas._blobKey || null;
  return o;
}

export function isPageAligned(layer, project) {
  return layer.type === 'raster' && !layer.rot && layer.x === 0 && layer.y === 0 &&
    layer.w === project.w && layer.h === project.h && !layer.flipX && !layer.flipY;
}

export function layerCount(page, type) {
  return page.layers.filter(l => l.type === type).length;
}
