// Éditeur de planches : vue, outils, calques, cases, historique, sauvegarde.
import { el, uid, clamp, debounce, createCanvas, ctx2d, toast, confirmDialog, decodeImage, pickFiles, ICONS, rgbToHex } from './util.js';
import {
  rasterLayer, drawingLayer, bubbleLayer, textLayer, framesLayer, newPage, duplicatePage, duplicateLayer,
  snapshotPage, restorePage, markCanvas, copyCanvas, layoutPanels, isPageAligned, defaultFx, pageMetrics,
} from './model.js';
import { renderPage, renderPageToCanvas, measureText, fitBubble, rasterSource } from './render.js';
import { floodFill, magicErase, fitImageSource, applyFx, cleanScan, removeBackground, trimTransparent } from './imaging.js';
import { History } from './history.js';
import { saveProject } from './store.js';
import { buildPropsPanel, buildLayersPanel, buildPagesPanel, openExportDialog, openHelp } from './panels.js';
import { LibraryPanel } from './library.js';
import { openReader } from './reader.js';

export const TOOLS = [
  { id: 'select', label: 'Sélection', short: 'Sélection', key: 'v', icon: 'select' },
  { id: 'panels', label: 'Cases', short: 'Cases', key: 'c', icon: 'panels' },
  { id: 'brush', label: 'Pinceau', short: 'Pinceau', key: 'b', icon: 'brush' },
  { id: 'eraser', label: 'Gomme', short: 'Gomme', key: 'e', icon: 'eraser' },
  { id: 'fill', label: 'Pot de peinture', short: 'Remplir', key: 'g', icon: 'fill' },
  { id: 'magic', label: 'Gomme magique', short: 'Magique', key: 'w', icon: 'magic' },
  { id: 'picker', label: 'Pipette', short: 'Pipette', key: 'i', icon: 'picker' },
  { id: 'bubble', label: 'Bulle', short: 'Bulle', key: 't', icon: 'bubble' },
  { id: 'text', label: 'Onomatopée', short: 'Texte', key: 'x', icon: 'text' },
  { id: 'hand', label: 'Déplacer la vue', short: 'Main', key: 'h', icon: 'hand' },
];

export const BRUSH_PRESETS = {
  pencil: { label: 'Crayon', size: 4, opacity: 0.85, hard: true },
  ink: { label: 'Plume', size: 8, opacity: 1, hard: true },
  marker: { label: 'Feutre', size: 16, opacity: 0.8, hard: true },
  soft: { label: 'Pinceau doux', size: 48, opacity: 0.5, hard: false },
};

export const PALETTE = [
  '#1b1d22', '#ffffff', '#9aa0a6', '#e5484d', '#f76b15', '#ffd23f', '#46a758', '#3fa9e0', '#3e63dd', '#8e4ec6', '#d6409f',
  '#f6d5b8', '#e0ac7e', '#b97a4b', '#8a5230', '#5c3420', '#341c10',
];

const HANDLE = 9;

export function layerMatrix(l) {
  const cw = l.canvas.width, ch = l.canvas.height;
  return new DOMMatrix()
    .translate(l.x + l.w / 2, l.y + l.h / 2)
    .rotate((l.rot || 0) * 180 / Math.PI)
    .scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1)
    .translate(-l.w / 2, -l.h / 2)
    .scale(l.w / cw, l.h / ch);
}

function rotate(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

export class Editor {
  constructor(root, { project, pages, onExit }) {
    this.root = root;
    this.project = project;
    this.pages = pages;
    this.onExit = onExit;
    this.pageIndex = 0;
    this.tool = 'select';
    this.selectedId = null;
    this.panelSel = null;
    this.view = { s: 1, ox: 0, oy: 0 };
    const k = project.w / 1240;
    this.brush = { preset: 'ink', size: Math.round(8 * k), opacity: 1, color: '#1b1d22', stabilizer: 0.35, pressure: true };
    this.eraser = { size: Math.round(24 * k), opacity: 1 };
    this.fillOpts = { tolerance: 48, expand: 2, sampleAll: true };
    this.magicOpts = { tolerance: 36, contiguous: true };
    this.bubbleStyle = 'speech';
    this.penOnly = false;
    this.penDetected = false;
    this.lightTable = false;
    this.history = new History(80);
    this.history.onChange = () => this.updateUndoButtons();
    this.pointers = new Map();
    this.drag = null;
    this.lastEdit = null;
    this.saveState = 'saved';
    this.scheduleSave = debounce(() => this.save(), 1500);
    this.refreshThumbSoon = debounce(() => this.pagesUI && this.pagesUI.refreshThumb(this.pageIndex), 700);
    this.needsRender = false;
    this.cursor = null;
    this.spaceDown = false;
    this.build();
    this.bindEvents();
    this.setTool('select');
    requestAnimationFrame(() => { this.resize(); this.fit(); });
  }

  get page() { return this.pages[this.pageIndex]; }
  get selected() { return this.page.layers.find(l => l.id === this.selectedId) || null; }

  // ---------------- Construction de l'interface ----------------
  build() {
    const r = this.root;
    r.innerHTML = '';
    r.className = 'editor';
    this.nameInput = el('input', { class: 'ed-name', value: this.project.name, 'aria-label': 'Titre de la BD' });
    this.nameInput.addEventListener('change', () => {
      this.project.name = this.nameInput.value.trim() || 'Sans titre';
      this.markDirty();
    });
    this.saveLabel = el('span', { class: 'ed-save', 'aria-live': 'polite' }, 'Enregistré');
    this.undoBtn = el('button', { class: 'icon-btn', title: 'Annuler (Ctrl+Z)', 'aria-label': 'Annuler', html: ICONS.undo, onclick: () => this.undo() });
    this.redoBtn = el('button', { class: 'icon-btn', title: 'Rétablir (Ctrl+Maj+Z)', 'aria-label': 'Rétablir', html: ICONS.redo, onclick: () => this.redo() });
    this.zoomLabel = el('button', { class: 'zoom-label', title: 'Ajuster à l\'écran (0)', onclick: () => this.fit() }, '100 %');
    this.lightBtn = el('button', { class: 'icon-btn', title: 'Table lumineuse : voir la page précédente en transparence', 'aria-label': 'Table lumineuse', 'aria-pressed': 'false', html: ICONS.trace, onclick: () => this.toggleLightTable() });

    const top = el('header', { class: 'ed-top' },
      el('button', { class: 'icon-btn', title: 'Retour aux projets', 'aria-label': 'Retour aux projets', html: ICONS.back, onclick: () => this.exit() }),
      el('div', { class: 'ed-title' }, this.nameInput, this.saveLabel),
      el('div', { class: 'ed-top-actions' },
        this.undoBtn, this.redoBtn,
        el('span', { class: 'sep hide-sm' }),
        el('button', { class: 'icon-btn hide-sm', title: 'Dézoomer', 'aria-label': 'Dézoomer', html: ICONS.zoomOut, onclick: () => this.zoomBy(1 / 1.25) }),
        el('span', { class: 'hide-xs' }, this.zoomLabel),
        el('button', { class: 'icon-btn hide-sm', title: 'Zoomer', 'aria-label': 'Zoomer', html: ICONS.zoomIn, onclick: () => this.zoomBy(1.25) }),
        el('span', { class: 'sep hide-sm' }),
        el('span', { class: 'hide-xs' }, this.lightBtn),
        el('button', { class: 'btn btn-ghost hide-sm', onclick: () => this.read() }, el('span', { html: ICONS.read }), 'Lire'),
        el('button', { class: 'btn btn-primary', onclick: () => openExportDialog(this) }, el('span', { html: ICONS.download }), el('span', { class: 'hide-xs' }, 'Exporter')),
        el('button', { class: 'icon-btn', title: 'Plus', 'aria-label': 'Plus d\'options', html: ICONS.more, onclick: (e) => this.openMoreMenu(e.currentTarget) }),
      ));

    this.toolButtons = {};
    const tools = el('nav', { class: 'ed-tools', 'aria-label': 'Outils' });
    for (const t of TOOLS) {
      const b = el('button', { class: 'tool-btn', title: `${t.label} (${t.key.toUpperCase()})`, 'aria-label': t.label, html: ICONS[t.icon], onclick: () => this.setTool(t.id) });
      b.append(el('span', { class: 'tool-name' }, t.short));
      this.toolButtons[t.id] = b;
      tools.append(b);
    }
    this.importBtn = el('button', { class: 'tool-btn tool-import', title: 'Importer des images', 'aria-label': 'Importer des images', html: ICONS.image, onclick: () => this.importImagesDialog() });
    this.importBtn.append(el('span', { class: 'tool-name' }, 'Importer'));
    tools.append(el('span', { class: 'tools-sep' }), this.importBtn);

    // Panneau gauche : pages et bibliothèque
    this.leftTabs = el('div', { class: 'tabs', role: 'tablist' });
    this.leftBody = el('div', { class: 'panel-body' });
    this.left = el('aside', { class: 'ed-left sheet', 'aria-label': 'Pages et bibliothèque' },
      el('div', { class: 'sheet-grip', onclick: () => this.closeSheets() }), this.leftTabs, this.leftBody);
    this.pagesUI = buildPagesPanel(this);
    this.library = new LibraryPanel(this);
    this.leftTab = 'pages';
    const tabBtn = (id, label) => el('button', { class: 'tab', role: 'tab', dataset: { tab: id }, onclick: () => this.showLeftTab(id) }, label);
    this.leftTabs.append(tabBtn('pages', 'Pages'), tabBtn('library', 'Bibliothèque'));

    // Zone de travail
    this.canvas = el('canvas', { class: 'ed-canvas', tabindex: '0', 'aria-label': 'Planche' });
    this.ctx = ctx2d(this.canvas);
    this.pageBadge = el('div', { class: 'page-badge' });
    this.stage = el('div', { class: 'ed-stage' }, this.canvas, this.pageBadge,
      el('div', { class: 'stage-fabs' },
        el('button', { class: 'fab', 'aria-label': 'Pages et bibliothèque', html: ICONS.pages, onclick: () => this.openSheet('left') }),
        el('button', { class: 'fab', 'aria-label': 'Réglages et calques', html: ICONS.layers, onclick: () => this.openSheet('right') }),
      ));

    // Panneau droit : réglages et calques
    this.propsEl = el('section', { class: 'props' });
    this.layersEl = el('section', { class: 'layers' });
    this.right = el('aside', { class: 'ed-right sheet', 'aria-label': 'Réglages et calques' },
      el('div', { class: 'sheet-grip', onclick: () => this.closeSheets() }), this.propsEl, this.layersEl);

    const main = el('div', { class: 'ed-main' }, tools, this.left, this.stage, this.right);
    // Fermeture au toucher (pointerdown) : évite le « clic fantôme » qui suit un toucher et refermerait le panneau aussitôt.
    this.scrim = el('div', { class: 'sheet-scrim', onpointerdown: (e) => { e.preventDefault(); if (Date.now() - (this.sheetOpenedAt || 0) > 400) this.closeSheets(); } });
    r.append(top, main, this.scrim);
    this.showLeftTab('pages');
    this.refreshAll();
  }

  showLeftTab(id) {
    this.leftTab = id;
    for (const b of this.leftTabs.children) b.setAttribute('aria-selected', b.dataset.tab === id ? 'true' : 'false');
    this.leftBody.innerHTML = '';
    this.leftBody.append(id === 'pages' ? this.pagesUI.el : this.library.el);
    if (id === 'library') this.library.refresh();
  }

  openSheet(which) {
    this.sheetOpenedAt = Date.now();
    this.root.classList.toggle('sheet-left', which === 'left');
    this.root.classList.toggle('sheet-right', which === 'right');
  }

  closeSheets() {
    this.root.classList.remove('sheet-left', 'sheet-right');
  }

  openMoreMenu(anchor) {
    const items = [
      ['Lire la BD', () => this.read()],
      ['Ajuster à l\'écran', () => this.fit()],
      [this.lightTable ? 'Masquer la table lumineuse' : 'Table lumineuse (page précédente en transparence)', () => this.toggleLightTable()],
      ['Importer des images', () => this.importImagesDialog()],
      ['Taille réelle (100 %)', () => this.setZoom(1)],
      [this.penOnly ? 'Le doigt dessine aussi' : 'Stylet uniquement (le doigt déplace)', () => { this.penOnly = !this.penOnly; toast(this.penOnly ? 'Seul le stylet dessine. Le doigt déplace la page.' : 'Le doigt dessine de nouveau.'); }],
      ['Importer une police', () => this.library.importFont()],
      ['Aide et raccourcis', () => openHelp()],
    ];
    const menu = el('div', { class: 'menu', role: 'menu' });
    const close = () => { menu.remove(); document.removeEventListener('pointerdown', onDoc, true); };
    const onDoc = (e) => { if (!menu.contains(e.target)) close(); };
    for (const [label, fn] of items) menu.append(el('button', { role: 'menuitem', onclick: () => { close(); fn(); } }, label));
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.top = (r.bottom + 6) + 'px';
    menu.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', onDoc, true), 0);
  }

  refreshAll() {
    this.refreshProps();
    this.refreshLayers();
    this.pagesUI.refresh();
    this.updateUndoButtons();
    this.updateBadge();
    this.requestRender();
  }

  refreshProps() {
    this.propsEl.innerHTML = '';
    this.propsEl.append(buildPropsPanel(this));
  }

  refreshLayers() {
    this.layersEl.innerHTML = '';
    this.layersEl.append(buildLayersPanel(this));
  }

  updateBadge() {
    this.pageBadge.textContent = `Page ${this.pageIndex + 1} / ${this.pages.length}`;
  }

  updateUndoButtons() {
    if (!this.undoBtn) return;
    this.undoBtn.disabled = !this.history.canUndo();
    this.redoBtn.disabled = !this.history.canRedo();
  }

  // ---------------- Outils ----------------
  setTool(id) {
    if (this.drag) return;
    this.tool = id;
    for (const [tid, b] of Object.entries(this.toolButtons)) b.classList.toggle('active', tid === id);
    this.canvas.dataset.tool = id;
    if (id !== 'panels') this.panelSel = this.panelSel; // conservé pour l'import dans une case
    this.refreshProps();
    this.requestRender();
  }

  select(id) {
    this.selectedId = id;
    this.refreshProps();
    this.refreshLayers();
    this.requestRender();
  }

  // ---------------- Vue ----------------
  resize() {
    const rect = this.stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.cw = Math.max(50, rect.width);
    this.ch = Math.max(50, rect.height);
    this.canvas.width = Math.round(this.cw * dpr);
    this.canvas.height = Math.round(this.ch * dpr);
    this.canvas.style.width = this.cw + 'px';
    this.canvas.style.height = this.ch + 'px';
    this.requestRender();
  }

  fit() {
    const pad = this.cw < 600 ? 14 : 36;
    const s = Math.min((this.cw - pad * 2) / this.project.w, (this.ch - pad * 2) / this.project.h);
    this.view.s = s;
    this.view.ox = (this.cw - this.project.w * s) / 2;
    this.view.oy = (this.ch - this.project.h * s) / 2;
    this.updateZoomLabel();
    this.requestRender();
  }

  setZoom(s, cx = this.cw / 2, cy = this.ch / 2) {
    s = clamp(s, 0.05, 16);
    const v = this.view;
    v.ox = cx - (cx - v.ox) * (s / v.s);
    v.oy = cy - (cy - v.oy) * (s / v.s);
    v.s = s;
    this.updateZoomLabel();
    this.requestRender();
  }

  zoomBy(k, cx, cy) { this.setZoom(this.view.s * k, cx, cy); }

  updateZoomLabel() {
    this.zoomLabel.textContent = Math.round(this.view.s * 100) + ' %';
  }

  toPage(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (clientX - r.left - this.view.ox) / this.view.s, y: (clientY - r.top - this.view.oy) / this.view.s };
  }

  toScreen(p) {
    return { x: p.x * this.view.s + this.view.ox, y: p.y * this.view.s + this.view.oy };
  }

  toggleLightTable() {
    this.lightTable = !this.lightTable;
    this.lightCache = null;
    this.lightBtn.setAttribute('aria-pressed', String(this.lightTable));
    this.lightBtn.classList.toggle('active', this.lightTable);
    if (this.lightTable && this.pageIndex === 0) toast('La table lumineuse montre la page précédente. Tu es sur la première page.');
    this.requestRender();
  }

  // ---------------- Rendu ----------------
  requestRender() {
    if (this.needsRender) return;
    this.needsRender = true;
    requestAnimationFrame(() => { this.needsRender = false; this.draw(); });
  }

  draw() {
    const ctx = this.ctx, dpr = this.dpr || 1, v = this.view, P = this.project;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.cw, this.ch);
    // Ombre de la feuille
    ctx.fillStyle = 'rgba(30, 40, 60, 0.18)';
    ctx.fillRect(v.ox + 4, v.oy + 6, P.w * v.s, P.h * v.s);
    ctx.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * v.ox, dpr * v.oy);
    ctx.imageSmoothingQuality = v.s < 1 ? 'medium' : 'low';
    renderPage(ctx, this.page, P, { live: this.live, raw: this.live ? this.live.canvas : null });
    if (this.lightTable && this.pageIndex > 0) {
      if (!this.lightCache) this.lightCache = renderPageToCanvas(this.pages[this.pageIndex - 1], P, 0.5);
      ctx.globalAlpha = 0.28;
      ctx.drawImage(this.lightCache, 0, 0, P.w, P.h);
      ctx.globalAlpha = 1;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawOverlay(ctx);
  }

  drawOverlay(ctx) {
    const blue = '#2f9bd6';
    const touch = this.lastPointerType === 'touch';
    const hs = touch ? HANDLE + 5 : HANDLE;
    if (this.tool === 'panels') {
      const { margin } = pageMetrics(this.project.w, this.project.h);
      const a = this.toScreen({ x: margin, y: margin }), b = this.toScreen({ x: this.project.w - margin, y: this.project.h - margin });
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(47,155,214,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([]);
      this.page.panels.forEach((p, i) => {
        const s = this.toScreen(p);
        const w = p.w * this.view.s, h = p.h * this.view.s;
        const sel = p.id === this.panelSel;
        ctx.fillStyle = sel ? 'rgba(47,155,214,0.12)' : 'rgba(47,155,214,0.04)';
        ctx.fillRect(s.x, s.y, w, h);
        ctx.strokeStyle = blue;
        ctx.lineWidth = sel ? 2 : 1;
        ctx.strokeRect(s.x + 0.5, s.y + 0.5, w, h);
        ctx.fillStyle = blue;
        ctx.font = '600 12px system-ui, sans-serif';
        ctx.fillText(String(i + 1), s.x + 6, s.y + 16);
        if (sel) {
          for (const [hx, hy] of this.panelHandles()) {
            const q = this.toScreen({ x: p.x + (hx + 1) / 2 * p.w, y: p.y + (hy + 1) / 2 * p.h });
            ctx.fillStyle = '#fff';
            ctx.fillRect(q.x - hs / 2, q.y - hs / 2, hs, hs);
            ctx.strokeRect(q.x - hs / 2 + 0.5, q.y - hs / 2 + 0.5, hs, hs);
          }
        }
      });
    }
    const l = this.selected;
    if (l && l.type !== 'frames' && l.visible && (this.tool === 'select' || this.tool === 'bubble' || this.tool === 'text')) {
      const corners = this.layerCorners(l).map(p => this.toScreen(p));
      ctx.strokeStyle = blue;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      if (!l.locked) {
        for (const h of this.selectionHandles(l)) {
          const q = this.toScreen(h.p);
          if (h.kind === 'rotate') {
            const topMid = this.toScreen(h.anchor);
            ctx.beginPath(); ctx.moveTo(topMid.x, topMid.y); ctx.lineTo(q.x, q.y); ctx.stroke();
            ctx.beginPath(); ctx.arc(q.x, q.y, hs * 0.65, 0, Math.PI * 2);
            ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
          } else if (h.kind === 'tail') {
            ctx.beginPath(); ctx.arc(q.x, q.y, hs * 0.7, 0, Math.PI * 2);
            ctx.fillStyle = '#ffd23f'; ctx.fill(); ctx.strokeStyle = '#1b1d22'; ctx.stroke(); ctx.strokeStyle = blue;
          } else {
            ctx.fillStyle = '#fff';
            ctx.fillRect(q.x - hs / 2, q.y - hs / 2, hs, hs);
            ctx.strokeRect(q.x - hs / 2 + 0.5, q.y - hs / 2 + 0.5, hs, hs);
          }
        }
      }
    }
    // Curseur du pinceau
    if (this.cursor && (this.tool === 'brush' || this.tool === 'eraser') && this.lastPointerType !== 'touch') {
      const size = this.tool === 'brush' ? this.brush.size : this.eraser.size;
      const r = Math.max(1.5, size * this.view.s / 2);
      const q = this.toScreen(this.cursor);
      ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(27,29,34,0.85)'; ctx.lineWidth = 1; ctx.stroke();
    }
  }

  // ---------------- Géométrie des calques ----------------
  layerBox(l) {
    if (l.type === 'text') { measureText(l); return { cx: l.cx, cy: l.cy, w: l.w, h: l.h, rot: l.rot || 0 }; }
    return { cx: l.x + l.w / 2, cy: l.y + l.h / 2, w: l.w, h: l.h, rot: l.rot || 0 };
  }

  layerCorners(l) {
    const b = this.layerBox(l);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
      const r = rotate({ x: sx * b.w / 2, y: sy * b.h / 2 }, b.rot);
      return { x: b.cx + r.x, y: b.cy + r.y };
    });
  }

  selectionHandles(l) {
    const b = this.layerBox(l);
    const out = [];
    const pts = l.type === 'text'
      ? [[-1, -1], [1, -1], [1, 1], [-1, 1]]
      : [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
    for (const [hx, hy] of pts) {
      const r = rotate({ x: hx * b.w / 2, y: hy * b.h / 2 }, b.rot);
      out.push({ kind: 'scale', hx, hy, p: { x: b.cx + r.x, y: b.cy + r.y } });
    }
    const off = 30 / this.view.s;
    const top = rotate({ x: 0, y: -b.h / 2 }, b.rot);
    const rot = rotate({ x: 0, y: -b.h / 2 - off }, b.rot);
    out.push({ kind: 'rotate', p: { x: b.cx + rot.x, y: b.cy + rot.y }, anchor: { x: b.cx + top.x, y: b.cy + top.y } });
    if (l.type === 'bubble' && l.tail && l.style !== 'caption') out.push({ kind: 'tail', p: { ...l.tail } });
    return out;
  }

  hitHandle(l, screen) {
    const tol = this.lastPointerType === 'touch' ? 22 : 11;
    const hs = this.selectionHandles(l);
    // La queue et la rotation passent en priorité.
    hs.sort((a, b) => (a.kind === 'scale') - (b.kind === 'scale'));
    for (const h of hs) {
      const q = this.toScreen(h.p);
      if (Math.abs(q.x - screen.x) <= tol && Math.abs(q.y - screen.y) <= tol) return h;
    }
    return null;
  }

  pointInLayer(l, p, precise = true) {
    if (l.type === 'frames') return false;
    if (l.clip) {
      const pn = this.page.panels.find(x => x.id === l.clip);
      if (pn && (p.x < pn.x || p.y < pn.y || p.x > pn.x + pn.w || p.y > pn.y + pn.h)) return false;
    }
    const b = this.layerBox(l);
    const q = rotate({ x: p.x - b.cx, y: p.y - b.cy }, -b.rot);
    const pad = 4 / this.view.s;
    if (Math.abs(q.x) > b.w / 2 + pad || Math.abs(q.y) > b.h / 2 + pad) return false;
    if (l.type === 'raster' && precise) {
      const px = layerMatrix(l).inverse().transformPoint(new DOMPoint(p.x, p.y));
      const c = l.canvas;
      const r = Math.max(2, Math.round(6 / this.view.s * c.width / l.w));
      const x0 = clamp(Math.round(px.x) - r, 0, c.width - 1), y0 = clamp(Math.round(px.y) - r, 0, c.height - 1);
      const w = Math.min(r * 2 + 1, c.width - x0), h = Math.min(r * 2 + 1, c.height - y0);
      if (w <= 0 || h <= 0) return false;
      if (!this.probe) this.probe = createCanvas(64, 64);
      const pw = Math.min(64, w), ph = Math.min(64, h);
      const pc = ctx2d(this.probe, { willReadFrequently: true });
      pc.clearRect(0, 0, 64, 64);
      pc.drawImage(c, x0, y0, w, h, 0, 0, pw, ph);
      const d = pc.getImageData(0, 0, pw, ph).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 10) return true;
      return false;
    }
    return true;
  }

  hitLayer(p) {
    const layers = this.page.layers;
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (!l.visible || l.locked || l.type === 'frames') continue;
      if (this.pointInLayer(l, p)) return l;
    }
    return null;
  }

  panelAt(p) {
    const list = this.page.panels;
    for (let i = list.length - 1; i >= 0; i--) {
      const pn = list[i];
      if (p.x >= pn.x && p.y >= pn.y && p.x <= pn.x + pn.w && p.y <= pn.y + pn.h) return pn;
    }
    return null;
  }

  panelHandles() {
    return [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  }

  // ---------------- Historique ----------------
  docEntry(page, before, after, label) {
    return {
      label, pageId: page.id,
      undo: () => { restorePage(page, before); this.afterHistory(page); },
      redo: () => { restorePage(page, after); this.afterHistory(page); },
    };
  }

  // Applique une modification du document avec annulation possible.
  change(label, fn, { merge = true, refresh = 'layers' } = {}) {
    const page = this.page;
    const now = Date.now();
    const le = this.lastEdit;
    if (merge && le && le.label === label && le.pageId === page.id && now - le.time < 1200 && this.history.top() === le.entry) {
      fn();
      le.entry.after = snapshotPage(page);
      le.time = now;
      le.entry.redo = () => { restorePage(page, le.entry.after); this.afterHistory(page); };
    } else {
      const before = snapshotPage(page);
      fn();
      const entry = this.docEntry(page, before, snapshotPage(page), label);
      this.history.push(entry);
      this.lastEdit = { label, time: now, entry, pageId: page.id };
    }
    this.markDirty();
    if (refresh === 'layers' || refresh === 'all') this.refreshLayers();
    if (refresh === 'props' || refresh === 'all') this.refreshProps();
    this.requestRender();
  }

  pushPixels(canvas, rect, before, after, label) {
    const page = this.page;
    const put = (img) => { ctx2d(canvas).putImageData(img, rect.x, rect.y); markCanvas(canvas); };
    this.history.push({
      label, pageId: page.id,
      undo: () => { put(before); this.afterHistory(page); },
      redo: () => { put(after); this.afterHistory(page); },
    });
    this.lastEdit = null;
    markCanvas(canvas);
    this.markDirty();
  }

  afterHistory(page) {
    const idx = this.pages.indexOf(page);
    if (idx >= 0 && idx !== this.pageIndex) { this.pageIndex = idx; this.lightCache = null; this.pagesUI.refresh(); this.updateBadge(); }
    if (this.selectedId && !this.page.layers.some(l => l.id === this.selectedId)) this.selectedId = null;
    if (this.panelSel && !this.page.panels.some(p => p.id === this.panelSel)) this.panelSel = null;
    this.lastEdit = null;
    this.markDirty();
    this.refreshProps();
    this.refreshLayers();
    this.requestRender();
  }

  undo() { if (this.drag) return; const e = this.history.undo(); if (e) toast(`Annulé : ${e.label}`, { duration: 1400 }); }
  redo() { if (this.drag) return; const e = this.history.redo(); if (e) toast(`Rétabli : ${e.label}`, { duration: 1400 }); }

  // ---------------- Sauvegarde ----------------
  markDirty() {
    this.setSaveState('dirty');
    this.scheduleSave();
    this.refreshThumbSoon();
  }

  setSaveState(s) {
    this.saveState = s;
    if (!this.saveLabel) return;
    this.saveLabel.textContent = s === 'saving' ? 'Enregistrement…' : s === 'dirty' ? 'Modifié' : s === 'error' ? 'Non enregistré' : 'Enregistré';
    this.saveLabel.dataset.state = s;
  }

  async save() {
    if (this.drag) { this.scheduleSave(); return; }
    this.setSaveState('saving');
    try {
      await saveProject(this.project, this.pages);
      if (this.saveState === 'saving') this.setSaveState('saved');
    } catch (e) {
      console.error(e);
      this.setSaveState('error');
      toast('Enregistrement impossible : l\'espace de stockage du navigateur est peut-être plein. Exporte ton projet pour le garder.', { type: 'error', duration: 6000 });
    }
  }

  async exit() {
    this.scheduleSave.cancel();
    await this.save();
    this.destroy();
    this.onExit && this.onExit();
  }

  destroy() {
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('paste', this.onPaste);
    if (this.ro) this.ro.disconnect();
  }

  read() {
    openReader(this.project, this.pages, this.pageIndex);
  }

  // ---------------- Pages ----------------
  goToPage(i) {
    if (i < 0 || i >= this.pages.length || i === this.pageIndex) return;
    this.pageIndex = i;
    this.selectedId = null;
    this.panelSel = null;
    this.lightCache = null;
    this.lastEdit = null;
    this.refreshAll();
  }

  addPage(templateId) {
    const p = newPage(this.project, templateId || 'classic');
    this.pages.splice(this.pageIndex + 1, 0, p);
    this.pageIndex++;
    this.selectedId = null;
    this.lightCache = null;
    this.markDirty();
    this.refreshAll();
    toast(`Page ${this.pageIndex + 1} ajoutée`);
  }

  duplicateCurrentPage() {
    const p = duplicatePage(this.page);
    this.pages.splice(this.pageIndex + 1, 0, p);
    this.pageIndex++;
    this.lightCache = null;
    this.markDirty();
    this.refreshAll();
    toast('Page dupliquée');
  }

  async deletePage(i = this.pageIndex) {
    if (this.pages.length <= 1) { toast('Une BD garde au moins une page.'); return; }
    const ok = await confirmDialog('Supprimer la page ?', `La page ${i + 1} et tout son contenu seront supprimés. Cette action ne peut pas être annulée.`, { okLabel: 'Supprimer', danger: true });
    if (!ok) return;
    this.pages.splice(i, 1);
    this.history.clear();
    this.pageIndex = clamp(this.pageIndex >= i ? this.pageIndex - 1 : this.pageIndex, 0, this.pages.length - 1);
    this.selectedId = null;
    this.lightCache = null;
    this.markDirty();
    this.refreshAll();
  }

  movePage(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= this.pages.length) return;
    const [p] = this.pages.splice(i, 1);
    this.pages.splice(j, 0, p);
    if (this.pageIndex === i) this.pageIndex = j;
    else if (this.pageIndex === j) this.pageIndex = i;
    this.lightCache = null;
    this.markDirty();
    this.refreshAll();
  }

  // ---------------- Calques ----------------
  indexOfFrames() {
    return this.page.layers.findIndex(l => l.type === 'frames');
  }

  // Position d'insertion d'une image ou d'un dessin : au-dessus du calque raster sélectionné,
  // sinon juste sous les cases.
  insertIndexForRaster() {
    const layers = this.page.layers;
    const sel = this.selected;
    if (sel && sel.type === 'raster') return layers.indexOf(sel) + 1;
    const fi = this.indexOfFrames();
    if (fi >= 0) return fi;
    const firstTop = layers.findIndex(l => l.type === 'bubble' || l.type === 'text');
    return firstTop >= 0 ? firstTop : layers.length;
  }

  addLayer(layer, index, label = 'Ajouter un calque') {
    this.change(label, () => {
      const layers = this.page.layers;
      layers.splice(index ?? layers.length, 0, layer);
    }, { merge: false, refresh: 'none' });
    this.select(layer.id);
    return layer;
  }

  newDrawingLayer(name, { index, blend } = {}) {
    const n = this.page.layers.filter(l => l.type === 'raster' && l.kind === 'drawing').length + 1;
    const l = drawingLayer(this.project, name || `Dessin ${n}`);
    if (blend) l.blend = blend;
    return this.addLayer(l, index ?? this.insertIndexForRaster(), 'Nouveau calque de dessin');
  }

  ensureFramesLayer() {
    if (this.indexOfFrames() < 0) {
      const layers = this.page.layers;
      const firstTop = layers.findIndex(l => l.type === 'bubble' || l.type === 'text');
      layers.splice(firstTop >= 0 ? firstTop : layers.length, 0, framesLayer());
    }
  }

  deleteSelected() {
    if (this.tool === 'panels' && this.panelSel) { this.deletePanel(); return; }
    const l = this.selected;
    if (!l) return;
    if (l.type === 'frames') {
      this.change('Masquer les cases', () => { l.visible = false; }, { merge: false, refresh: 'all' });
      toast('Les bordures des cases sont masquées. Réaffiche-les avec l\'œil dans les calques.');
      return;
    }
    this.change('Supprimer le calque', () => {
      this.page.layers = this.page.layers.filter(x => x.id !== l.id);
    }, { merge: false, refresh: 'none' });
    this.select(null);
  }

  duplicateSelected() {
    const l = this.selected;
    if (!l || l.type === 'frames') return;
    const c = duplicateLayer(l);
    const i = this.page.layers.indexOf(l);
    this.addLayer(c, i + 1, 'Dupliquer le calque');
  }

  moveLayer(l, dir) {
    const layers = this.page.layers;
    const i = layers.indexOf(l);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= layers.length) return;
    this.change('Déplacer le calque', () => {
      const arr = this.page.layers;
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }, { merge: false, refresh: 'layers' });
  }

  mergeDown(l = this.selected) {
    if (!l || l.type !== 'raster') return;
    const layers = this.page.layers;
    const i = layers.indexOf(l);
    const below = layers[i - 1];
    if (!below || below.type !== 'raster') { toast('Fusion possible seulement avec une image ou un dessin juste en dessous.'); return; }
    const out = copyCanvas(below.canvas);
    const c = ctx2d(out);
    c.setTransform(layerMatrix(below).inverse());
    const tmpPage = { ...this.page, layers: [{ ...l }] };
    renderPage(c, tmpPage, this.project, { background: false });
    this.change('Fusionner les calques', () => {
      below.canvas = markCanvas(out);
      this.page.layers = this.page.layers.filter(x => x.id !== l.id);
    }, { merge: false, refresh: 'none' });
    this.select(below.id);
  }

  setClip(l, panelId) {
    this.change('Rogner dans une case', () => { l.clip = panelId || null; }, { merge: false, refresh: 'none' });
    this.refreshProps();
  }

  // Place un calque image pour remplir une case (recadrage « cover »).
  fitIntoPanel(l, panel, { cover = true } = {}) {
    const ar = l.canvas.width / l.canvas.height;
    let w, h;
    if (cover ? panel.w / panel.h > ar : panel.w / panel.h < ar) { w = panel.w; h = w / ar; }
    else { h = panel.h; w = h * ar; }
    l.w = Math.round(w); l.h = Math.round(h);
    l.x = Math.round(panel.x + (panel.w - w) / 2);
    l.y = Math.round(panel.y + (panel.h - h) / 2);
    l.rot = 0;
    l.clip = panel.id;
  }

  fitToPage(l) {
    const P = this.project;
    const ar = l.canvas.width / l.canvas.height;
    let w = P.w * 0.7, h = w / ar;
    if (h > P.h * 0.7) { h = P.h * 0.7; w = h * ar; }
    l.w = Math.round(w); l.h = Math.round(h);
    l.x = Math.round((P.w - w) / 2); l.y = Math.round((P.h - h) / 2);
  }

  // ---------------- Import d'images ----------------
  async importImagesDialog(targetPanel) {
    const files = await pickFiles({ accept: 'image/*', multiple: true });
    if (files.length) await this.importImageFiles(files, { panel: targetPanel || (this.tool === 'panels' ? this.page.panels.find(p => p.id === this.panelSel) : null) });
  }

  async importImageFiles(files, { panel = null, at = null } = {}) {
    const imgs = files.filter(f => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(f.name));
    if (!imgs.length) { toast('Ce fichier n\'est pas une image.'); return; }
    let lastId = null;
    const maxSide = Math.max(2400, Math.max(this.project.w, this.project.h) * 1.4);
    for (const f of imgs) {
      try {
        const bmp = await decodeImage(f);
        const canvas = fitImageSource(bmp, maxSide);
        if (bmp.close) bmp.close();
        const name = f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Image';
        const layer = this.placeImage(canvas, name, { panel: panel || (at ? this.panelAt(at) : null), at, quiet: true });
        lastId = layer.id;
      } catch (e) {
        console.error(e);
        toast(`Impossible d'ouvrir « ${f.name} ». Essaie un fichier JPG ou PNG.`, { type: 'error' });
      }
    }
    if (lastId) {
      this.select(lastId);
      if (this.tool !== 'select') this.setTool('select');
      toast(imgs.length > 1 ? `${imgs.length} images importées` : 'Image importée. Utilise « Décalquer » pour dessiner par-dessus.');
    }
  }

  placeImage(canvas, name, { panel = null, at = null, quiet = false } = {}) {
    const layer = rasterLayer({ kind: 'image', name, canvas });
    if (panel) this.fitIntoPanel(layer, panel);
    else {
      this.fitToPage(layer);
      if (at) { layer.x = Math.round(at.x - layer.w / 2); layer.y = Math.round(at.y - layer.h / 2); }
    }
    this.addLayer(layer, this.insertIndexForRaster(), 'Importer une image');
    if (!quiet) toast('Image ajoutée');
    return layer;
  }

  // ---------------- Actions sur les images ----------------
  traceLayer(l) {
    if (!l || l.type !== 'raster') return;
    const idx = this.page.layers.indexOf(l) + 1;
    const n = drawingLayer(this.project, `Encrage – ${l.name}`);
    this.change('Préparer le décalque', () => {
      l.opacity = 0.35;
      l.locked = true;
      l.traceSource = true;
      this.page.layers.splice(idx, 0, n);
    }, { merge: false, refresh: 'none' });
    this.brush.preset = 'ink';
    this.brush.color = '#1b1d22';
    this.brush.opacity = 1;
    this.selectedId = n.id;
    this.setTool('brush');
    this.refreshLayers();
    toast('Décalque prêt : dessine par-dessus le modèle. Masque-le avec l\'œil quand tu as fini.', { duration: 4500 });
  }

  autoLineArt(l, strength = 55) {
    if (!l || l.type !== 'raster') return;
    const lines = applyFx(l.canvas, { ...defaultFx(), lineart: strength });
    const n = rasterLayer({ kind: 'image', name: `Contours – ${l.name}`, canvas: lines });
    Object.assign(n, { x: l.x, y: l.y, w: l.w, h: l.h, rot: l.rot, flipX: l.flipX, flipY: l.flipY, clip: l.clip });
    const idx = this.page.layers.indexOf(l) + 1;
    this.change('Contours automatiques', () => {
      l.opacity = Math.min(l.opacity, 0.35);
      this.page.layers.splice(idx, 0, n);
    }, { merge: false, refresh: 'none' });
    this.select(n.id);
    toast('Contours créés sur un nouveau calque. Gomme les traits en trop puis repasse à l\'encre.', { duration: 4500 });
  }

  replaceCanvas(l, canvas, label, extra) {
    this.change(label, () => { l.canvas = markCanvas(canvas); if (extra) extra(l); }, { merge: false, refresh: 'all' });
  }

  cleanScanLayer(l, opts) {
    const out = cleanScan(l.canvas, opts);
    this.replaceCanvas(l, out, 'Nettoyer le dessin', x => { x.fx = defaultFx(); });
    toast('Dessin nettoyé : le papier est devenu transparent.');
  }

  removeBg(l, tolerance) {
    const c = copyCanvas(l.canvas);
    const ratio = removeBackground(c, { tolerance });
    if (ratio < 0.01) { toast('Aucun fond uni trouvé sur les bords. Essaie la gomme magique.'); return; }
    const t = trimTransparent(c);
    const geom = t && t.canvas !== c ? this.trimGeometry(l, t) : null;
    this.replaceCanvas(l, geom ? t.canvas : c, 'Supprimer le fond', x => { if (geom) Object.assign(x, geom); });
    toast(`Fond supprimé (${Math.round(ratio * 100)} % de l'image).`);
  }

  // Nouvelle position d'un calque après recadrage de ses pixels.
  trimGeometry(l, t) {
    const k = l.w / l.canvas.width, kh = l.h / l.canvas.height;
    const dx = (t.x + t.w / 2 - l.canvas.width / 2) * k * (l.flipX ? -1 : 1);
    const dy = (t.y + t.h / 2 - l.canvas.height / 2) * kh * (l.flipY ? -1 : 1);
    const off = rotate({ x: dx, y: dy }, l.rot || 0);
    const cx = l.x + l.w / 2 + off.x, cy = l.y + l.h / 2 + off.y;
    const w = Math.round(t.w * k), h = Math.round(t.h * kh);
    return { w, h, x: Math.round(cx - w / 2), y: Math.round(cy - h / 2) };
  }

  trimLayer(l) {
    const t = trimTransparent(l.canvas);
    if (!t) { toast('Ce calque est vide.'); return; }
    if (t.canvas === l.canvas) { toast('Rien à rogner.'); return; }
    const geom = this.trimGeometry(l, t);
    this.replaceCanvas(l, t.canvas, 'Rogner les bords vides', x => { Object.assign(x, geom); x.kind = 'image'; });
  }

  bakeFx(l) {
    const out = createCanvas(l.canvas.width, l.canvas.height);
    ctx2d(out).drawImage(rasterSource(l), 0, 0);
    this.replaceCanvas(l, out, 'Appliquer les effets', x => { x.fx = defaultFx(); });
  }

  // ---------------- Cases ----------------
  applyTemplate(id) {
    const keepClip = this.page.panels.length;
    this.change('Changer le gabarit', () => {
      const panels = layoutPanels(id, this.project.w, this.project.h, this.page.gutter);
      // On réattribue les images rognées aux nouvelles cases dans l'ordre.
      const old = this.page.panels;
      const map = {};
      old.forEach((p, i) => { map[p.id] = panels[i] ? panels[i].id : null; });
      this.page.panels = panels;
      for (const l of this.page.layers) if (l.clip) l.clip = map[l.clip] || null;
      this.ensureFramesLayer();
    }, { merge: false, refresh: 'all' });
    this.panelSel = null;
    if (keepClip) toast('Gabarit appliqué. Les images restent dans les cases correspondantes.');
  }

  splitPanel(dir) {
    const p = this.page.panels.find(x => x.id === this.panelSel);
    if (!p) return;
    const g = this.page.gutter;
    const n = { ...p, id: uid('pn') };
    this.change('Couper la case', () => {
      if (dir === 'h') {
        const h1 = Math.round((p.h - g) / 2);
        n.y = p.y + h1 + g; n.h = p.h - h1 - g; p.h = h1;
      } else {
        const w1 = Math.round((p.w - g) / 2);
        n.x = p.x + w1 + g; n.w = p.w - w1 - g; p.w = w1;
      }
      const i = this.page.panels.indexOf(p);
      this.page.panels.splice(i + 1, 0, n);
    }, { merge: false, refresh: 'all' });
  }

  addPanel() {
    const P = this.project;
    const p = { id: uid('pn'), x: Math.round(P.w * 0.3), y: Math.round(P.h * 0.35), w: Math.round(P.w * 0.4), h: Math.round(P.h * 0.25), border: true };
    this.change('Ajouter une case', () => { this.page.panels.push(p); this.ensureFramesLayer(); }, { merge: false, refresh: 'all' });
    this.panelSel = p.id;
    this.refreshProps();
  }

  deletePanel() {
    const id = this.panelSel;
    if (!id) return;
    this.change('Supprimer la case', () => {
      this.page.panels = this.page.panels.filter(p => p.id !== id);
      for (const l of this.page.layers) if (l.clip === id) l.clip = null;
    }, { merge: false, refresh: 'all' });
    this.panelSel = null;
    this.refreshProps();
  }

  snapValue(v, candidates, thr) {
    let best = null, bd = thr;
    for (const c of candidates) { const d = Math.abs(v - c); if (d < bd) { bd = d; best = c; } }
    return best;
  }

  panelSnapLines(exceptId) {
    const P = this.project, g = this.page.gutter;
    const { margin } = pageMetrics(P.w, P.h);
    const xs = [0, P.w, margin, P.w - margin], ys = [0, P.h, margin, P.h - margin];
    for (const p of this.page.panels) {
      if (p.id === exceptId) continue;
      xs.push(p.x, p.x + p.w, p.x - g, p.x + p.w + g);
      ys.push(p.y, p.y + p.h, p.y - g, p.y + p.h + g);
    }
    return { xs, ys };
  }

  // ---------------- Événements ----------------
  bindEvents() {
    const c = this.canvas;
    c.addEventListener('pointerdown', e => this.onPointerDown(e));
    c.addEventListener('pointermove', e => this.onPointerMove(e));
    c.addEventListener('pointerup', e => this.onPointerUp(e));
    c.addEventListener('pointercancel', e => this.onPointerUp(e, true));
    c.addEventListener('pointerleave', () => { this.cursor = null; this.requestRender(); });
    c.addEventListener('dblclick', e => this.onDoubleClick(e));
    c.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    c.addEventListener('contextmenu', e => e.preventDefault());
    this.stage.addEventListener('dragover', e => { e.preventDefault(); this.stage.classList.add('dropping'); });
    this.stage.addEventListener('dragleave', () => this.stage.classList.remove('dropping'));
    this.stage.addEventListener('drop', e => this.onDrop(e));
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    if (window.ResizeObserver) { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.stage); }
    this.onKeyDown = e => this.handleKey(e, true);
    this.onKeyUp = e => this.handleKey(e, false);
    document.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('keyup', this.onKeyUp);
    this.onPaste = e => this.handlePaste(e);
    document.addEventListener('paste', this.onPaste);
  }

  async onDrop(e) {
    e.preventDefault();
    this.stage.classList.remove('dropping');
    const at = this.toPage(e.clientX, e.clientY);
    const assetId = e.dataTransfer.getData('text/bd-asset');
    if (assetId) { this.library.insertAssetById(assetId, at); return; }
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) await this.importImageFiles(files, { at });
  }

  async handlePaste(e) {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const items = Array.from(e.clipboardData?.items || []);
    const files = items.filter(i => i.kind === 'file' && i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean);
    if (files.length) { e.preventDefault(); await this.importImageFiles(files); }
  }

  handleKey(e, down) {
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (document.querySelector('.modal-backdrop, .reader')) return;
    if (e.code === 'Space' && !typing) {
      if (down && !this.spaceDown) { this.spaceDown = true; this.canvas.dataset.tool = 'hand'; }
      if (!down) { this.spaceDown = false; this.canvas.dataset.tool = this.tool; }
      e.preventDefault();
      return;
    }
    if (!down || typing) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); this.redo(); return; }
    if (mod && k === 'd') { e.preventDefault(); this.duplicateSelected(); return; }
    if (mod && k === 's') { e.preventDefault(); this.save(); return; }
    if (mod) return;
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); this.deleteSelected(); return; }
    if (k === 'escape') { this.select(null); this.panelSel = null; this.requestRender(); return; }
    if (k === '0') { this.fit(); return; }
    if (k === '+' || k === '=') { this.zoomBy(1.25); return; }
    if (k === '-') { this.zoomBy(1 / 1.25); return; }
    if (k === '[' || k === ']') {
      const target = this.tool === 'eraser' ? this.eraser : this.brush;
      target.size = clamp(Math.round(target.size * (k === ']' ? 1.2 : 1 / 1.2)), 1, 400);
      this.refreshProps(); this.requestRender(); return;
    }
    if (k === 'pagedown') { this.goToPage(this.pageIndex + 1); return; }
    if (k === 'pageup') { this.goToPage(this.pageIndex - 1); return; }
    if (k.startsWith('arrow') && this.selected && this.tool === 'select') {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0;
      const dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0;
      const l = this.selected;
      this.change('Déplacer', () => this.translateLayer(l, dx, dy), { refresh: 'none' });
      return;
    }
    const tool = TOOLS.find(x => x.key === k);
    if (tool) this.setTool(tool.id);
  }

  onWheel(e) {
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    const cx = e.clientX - r.left, cy = e.clientY - r.top;
    if (e.ctrlKey || e.metaKey) {
      this.zoomBy(Math.exp(-e.deltaY * 0.01), cx, cy);
    } else {
      this.view.ox -= e.deltaX;
      this.view.oy -= e.deltaY;
      this.requestRender();
    }
  }

  onDoubleClick(e) {
    const p = this.toPage(e.clientX, e.clientY);
    const l = this.hitLayer(p);
    if (l && (l.type === 'bubble' || l.type === 'text')) {
      this.select(l.id);
      this.focusTextField();
    }
  }

  focusTextField() {
    const mobile = window.matchMedia('(max-width: 899px)').matches;
    if (mobile) this.openSheet('right');
    setTimeout(() => {
      const ta = this.propsEl.querySelector('textarea');
      if (ta) { ta.focus({ preventScroll: true }); ta.select(); }
    }, 60);
    if (mobile) setTimeout(() => this.revealSelectionAboveSheet(), 280);
  }

  // Sur téléphone : déplace la vue pour que l'élément sélectionné reste visible au-dessus du panneau.
  revealSelectionAboveSheet() {
    const l = this.selected;
    if (!l) return;
    const b = this.layerBox(l);
    const stage = this.stage.getBoundingClientRect();
    const sheetTop = Math.min(this.right.getBoundingClientRect().top, window.visualViewport ? window.visualViewport.height : window.innerHeight);
    const visH = sheetTop - stage.top;
    if (visH < 80) return;
    const s = Math.min(this.view.s, (visH - 24) / Math.max(1, b.h), (this.cw - 24) / Math.max(1, b.w));
    this.view.s = Math.max(0.05, s);
    this.view.ox = this.cw / 2 - b.cx * this.view.s;
    this.view.oy = visH / 2 - b.cy * this.view.s;
    this.updateZoomLabel();
    this.requestRender();
  }

  translateLayer(l, dx, dy) {
    if (l.type === 'text') { l.cx += dx; l.cy += dy; measureText(l); return; }
    l.x += dx; l.y += dy;
    if (l.tail) { l.tail.x += dx; l.tail.y += dy; }
  }

  onPointerDown(e) {
    this.lastPointerType = e.pointerType;
    this.canvas.focus({ preventScroll: true });
    if (e.pointerType === 'pen' && !this.penDetected) {
      this.penDetected = true;
      if (!this.penOnly) { this.penOnly = true; toast('Stylet détecté : le stylet dessine, le doigt déplace la page.', { duration: 3500 }); }
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignoré */ }

    // Deux doigts : zoom et déplacement.
    const touches = [...this.pointers.values()].filter(p => p.type === 'touch');
    if (touches.length >= 2) {
      this.cancelDrag();
      this.startGesture();
      return;
    }
    if (this.gesture) return;

    const isPanButton = e.button === 1 || e.button === 2;
    const touchPans = this.penOnly && e.pointerType === 'touch' && ['brush', 'eraser', 'fill', 'magic', 'picker'].includes(this.tool);
    if (this.spaceDown || this.tool === 'hand' || isPanButton || touchPans) {
      this.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, ox: this.view.ox, oy: this.view.oy, id: e.pointerId };
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const p = this.toPage(e.clientX, e.clientY);
    const r = this.canvas.getBoundingClientRect();
    const screen = { x: e.clientX - r.left, y: e.clientY - r.top };
    switch (this.tool) {
      case 'select': this.downSelect(e, p, screen); break;
      case 'bubble': case 'text': this.downCreate(e, p, screen); break;
      case 'panels': this.downPanels(e, p, screen); break;
      case 'brush': case 'eraser': this.startStroke(e, p); break;
      case 'fill': this.doFill(p); break;
      case 'magic': this.doMagic(p); break;
      case 'picker': this.doPick(p); break;
      default: break;
    }
  }

  startGesture() {
    const pts = [...this.pointers.values()].filter(p => p.type === 'touch').slice(0, 2);
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const r = this.canvas.getBoundingClientRect();
    this.gesture = { mid, dist, s: this.view.s, ox: this.view.ox, oy: this.view.oy, rect: r };
  }

  updateGesture() {
    const g = this.gesture;
    const pts = [...this.pointers.values()].filter(p => p.type === 'touch').slice(0, 2);
    if (pts.length < 2) return;
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const s = clamp(g.s * dist / Math.max(1, g.dist), 0.05, 16);
    const m0x = g.mid.x - g.rect.left, m0y = g.mid.y - g.rect.top;
    const m1x = mid.x - g.rect.left, m1y = mid.y - g.rect.top;
    const px = (m0x - g.ox) / g.s, py = (m0y - g.oy) / g.s;
    this.view.s = s;
    this.view.ox = m1x - px * s;
    this.view.oy = m1y - py * s;
    this.updateZoomLabel();
    this.requestRender();
  }

  cancelDrag() {
    const d = this.drag;
    if (!d) return;
    if (d.type === 'stroke') { this.live = null; this.clearBuffer(); }
    else if (d.before) restorePage(this.page, d.before);
    this.drag = null;
    this.requestRender();
  }

  downSelect(e, p, screen) {
    const sel = this.selected;
    if (sel && sel.visible && !sel.locked && sel.type !== 'frames') {
      const h = this.hitHandle(sel, screen);
      if (h) { this.startTransform(sel, h, p); return; }
    }
    const hit = this.hitLayer(p);
    if (hit) {
      // Double-touche sur une bulle ou un texte : édition du texte.
      const now = Date.now();
      if ((hit.type === 'bubble' || hit.type === 'text') && this.lastTap && this.lastTap.id === hit.id && now - this.lastTap.t < 380) {
        this.lastTap = null;
        this.focusTextField();
        return;
      }
      this.lastTap = { id: hit.id, t: now };
      if (hit.id !== this.selectedId) this.select(hit.id);
      this.drag = { type: 'move', layer: hit, start: p, last: p, before: snapshotPage(this.page), moved: false };
    } else {
      if (this.selectedId) this.select(null);
    }
  }

  downCreate(e, p, screen) {
    const sel = this.selected;
    if (sel && (sel.type === 'bubble' || sel.type === 'text') && !sel.locked) {
      const h = this.hitHandle(sel, screen);
      if (h) { this.startTransform(sel, h, p); return; }
    }
    const hit = this.hitLayer(p);
    if (hit && (hit.type === 'bubble' || hit.type === 'text')) {
      this.select(hit.id);
      this.drag = { type: 'move', layer: hit, start: p, last: p, before: snapshotPage(this.page), moved: false };
      return;
    }
    let l;
    if (this.tool === 'bubble') {
      l = bubbleLayer(this.project, { x: p.x, y: p.y, style: this.bubbleStyle });
      if (this.lastBubble) for (const k of ['font', 'size', 'color', 'fill', 'stroke', 'strokeW', 'upper', 'bold']) if (this.lastBubble[k] !== undefined) l[k] = this.lastBubble[k];
      if (this.bubbleStyle === 'caption' && this.lastBubble && this.lastBubble.style !== 'caption') l.fill = '#fff3b8';
      if (this.bubbleStyle !== 'caption' && l.fill === '#fff3b8') l.fill = '#ffffff';
      fitBubble(l);
      if (l.tail) { l.tail = { x: Math.round(l.x + l.w * 0.3), y: Math.round(l.y + l.h + l.h * 0.6) }; }
    } else {
      l = textLayer(this.project, { x: p.x, y: p.y });
      measureText(l);
    }
    this.addLayer(l, this.page.layers.length, this.tool === 'bubble' ? 'Ajouter une bulle' : 'Ajouter une onomatopée');
    this.focusTextField();
  }

  startTransform(l, h, p) {
    const b = this.layerBox(l);
    this.drag = {
      type: h.kind, layer: l, handle: h, start: p, before: snapshotPage(this.page), moved: false,
      box: b, size0: l.size, strokeW0: l.strokeW,
      angle0: Math.atan2(p.y - b.cy, p.x - b.cx),
    };
  }

  downPanels(e, p, screen) {
    const sel = this.page.panels.find(x => x.id === this.panelSel);
    const tol = this.lastPointerType === 'touch' ? 22 : 11;
    if (sel) {
      for (const [hx, hy] of this.panelHandles()) {
        const q = this.toScreen({ x: sel.x + (hx + 1) / 2 * sel.w, y: sel.y + (hy + 1) / 2 * sel.h });
        if (Math.abs(q.x - screen.x) <= tol && Math.abs(q.y - screen.y) <= tol) {
          this.drag = { type: 'panel-resize', panel: sel, hx, hy, start: p, orig: { ...sel }, before: snapshotPage(this.page), moved: false };
          return;
        }
      }
    }
    const hit = this.panelAt(p);
    if (hit) {
      if (hit.id !== this.panelSel) { this.panelSel = hit.id; this.refreshProps(); }
      this.drag = { type: 'panel-move', panel: hit, start: p, orig: { ...hit }, before: snapshotPage(this.page), moved: false };
    } else {
      this.panelSel = null;
      this.refreshProps();
    }
    this.requestRender();
  }

  onPointerMove(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    this.lastPointerType = e.pointerType;
    if (this.gesture) { this.updateGesture(); return; }
    const p = this.toPage(e.clientX, e.clientY);
    if (this.tool === 'brush' || this.tool === 'eraser') { this.cursor = p; if (!this.drag) this.requestRender(); }
    const d = this.drag;
    if (!d) return;
    if (d.type === 'pan') {
      this.view.ox = d.ox + (e.clientX - d.sx);
      this.view.oy = d.oy + (e.clientY - d.sy);
      this.requestRender();
      return;
    }
    if (d.type === 'stroke') { this.continueStroke(e); return; }
    const l = d.layer;
    if (d.type === 'move') {
      const dx = p.x - d.last.x, dy = p.y - d.last.y;
      if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) * this.view.s < 3) return;
      d.moved = true;
      this.translateLayer(l, dx, dy);
      d.last = p;
    } else if (d.type === 'scale') {
      d.moved = true;
      this.applyScale(d, p, e.shiftKey);
    } else if (d.type === 'rotate') {
      d.moved = true;
      let a = d.box.rot + Math.atan2(p.y - d.box.cy, p.x - d.box.cx) - d.angle0;
      const step = Math.PI / 12;
      const snapped = Math.round(a / step) * step;
      if (Math.abs(a - snapped) < 0.06 || e.shiftKey) a = snapped;
      l.rot = a;
    } else if (d.type === 'tail') {
      d.moved = true;
      l.tail = { x: Math.round(p.x), y: Math.round(p.y) };
    } else if (d.type === 'panel-move') {
      d.moved = true;
      const pn = d.panel, o = d.orig;
      let nx = o.x + (p.x - d.start.x), ny = o.y + (p.y - d.start.y);
      const thr = 10 / this.view.s;
      const { xs, ys } = this.panelSnapLines(pn.id);
      const sl = this.snapValue(nx, xs, thr), sr = this.snapValue(nx + o.w, xs, thr);
      if (sl !== null) nx = sl; else if (sr !== null) nx = sr - o.w;
      const st = this.snapValue(ny, ys, thr), sb = this.snapValue(ny + o.h, ys, thr);
      if (st !== null) ny = st; else if (sb !== null) ny = sb - o.h;
      const ddx = Math.round(nx) - pn.x, ddy = Math.round(ny) - pn.y;
      pn.x += ddx; pn.y += ddy;
      // Le contenu rogné dans la case suit la case.
      for (const ly of this.page.layers) if (ly.clip === pn.id) this.translateLayer(ly, ddx, ddy);
    } else if (d.type === 'panel-resize') {
      d.moved = true;
      const pn = d.panel, o = d.orig;
      const thr = 10 / this.view.s;
      const { xs, ys } = this.panelSnapLines(pn.id);
      let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
      const snap = (v, list) => { const s = this.snapValue(v, list, thr); return s === null ? v : s; };
      if (d.hx === -1) x0 = snap(o.x + p.x - d.start.x, xs);
      if (d.hx === 1) x1 = snap(o.x + o.w + p.x - d.start.x, xs);
      if (d.hy === -1) y0 = snap(o.y + p.y - d.start.y, ys);
      if (d.hy === 1) y1 = snap(o.y + o.h + p.y - d.start.y, ys);
      const min = 30;
      if (x1 - x0 < min) { if (d.hx === -1) x0 = x1 - min; else x1 = x0 + min; }
      if (y1 - y0 < min) { if (d.hy === -1) y0 = y1 - min; else y1 = y0 + min; }
      pn.x = Math.round(x0); pn.y = Math.round(y0); pn.w = Math.round(x1 - x0); pn.h = Math.round(y1 - y0);
    }
    this.requestRender();
  }

  applyScale(d, p, free) {
    const l = d.layer, b = d.box, h = d.handle;
    const q = rotate({ x: p.x - b.cx, y: p.y - b.cy }, -b.rot);
    const anchor = { x: -h.hx * b.w / 2, y: -h.hy * b.h / 2 };
    let w = b.w, hh = b.h;
    const corner = h.hx !== 0 && h.hy !== 0;
    const keepAspect = (l.type === 'raster' || l.type === 'text') ? (corner && !free) : (corner && free);
    if (keepAspect) {
      const cx = h.hx * b.w / 2 - anchor.x, cy = h.hy * b.h / 2 - anchor.y;
      const k = Math.max(0.02, ((q.x - anchor.x) * cx + (q.y - anchor.y) * cy) / (cx * cx + cy * cy));
      w = b.w * k; hh = b.h * k;
    } else {
      if (h.hx) w = Math.max(10, Math.abs(q.x - anchor.x));
      if (h.hy) hh = Math.max(10, Math.abs(q.y - anchor.y));
    }
    const nc = { x: h.hx ? anchor.x + h.hx * w / 2 : 0, y: h.hy ? anchor.y + h.hy * hh / 2 : 0 };
    const off = rotate(nc, b.rot);
    const cx = b.cx + off.x, cy = b.cy + off.y;
    if (l.type === 'text') {
      const k = w / b.w;
      l.size = Math.max(6, d.size0 * k);
      l.strokeW = d.strokeW0 * k;
      l.cx = cx; l.cy = cy;
      measureText(l);
    } else {
      l.w = Math.round(w); l.h = Math.round(hh);
      l.x = Math.round(cx - w / 2); l.y = Math.round(cy - hh / 2);
      if (l.type === 'bubble') l.autoFit = false;
    }
  }

  onPointerUp(e, cancelled = false) {
    this.pointers.delete(e.pointerId);
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* ignoré */ }
    if (this.gesture) {
      if ([...this.pointers.values()].filter(p => p.type === 'touch').length < 2) {
        this.gesture = null;
        this.pointers.clear();
      }
      return;
    }
    const d = this.drag;
    if (!d) return;
    if (d.type === 'stroke') { cancelled ? this.cancelDrag() : this.endStroke(e); return; }
    this.drag = null;
    if (d.type === 'pan') return;
    if (d.moved && d.before) {
      const labels = { move: 'Déplacer', scale: 'Redimensionner', rotate: 'Pivoter', tail: 'Déplacer la queue', 'panel-move': 'Déplacer la case', 'panel-resize': 'Redimensionner la case' };
      this.history.push(this.docEntry(this.page, d.before, snapshotPage(this.page), labels[d.type] || 'Modifier'));
      this.lastEdit = null;
      this.markDirty();
      if (d.type === 'scale' || d.type === 'rotate') this.refreshProps();
    }
    this.requestRender();
  }

  // ---------------- Dessin ----------------
  drawTarget(forTool) {
    const sel = this.selected;
    if (forTool === 'eraser') {
      if (sel && sel.type === 'raster' && sel.visible && !sel.locked) return sel;
      toast('Choisis d\'abord un calque d\'image ou de dessin à gommer.');
      return null;
    }
    if (sel && sel.type === 'raster' && sel.kind === 'drawing' && sel.visible && !sel.locked) return sel;
    const above = sel && sel.type === 'raster' ? this.page.layers.indexOf(sel) + 1 : undefined;
    const name = forTool === 'fill' ? 'Couleurs' : undefined;
    const l = this.newDrawingLayer(name, { index: above, blend: forTool === 'fill' ? 'multiply' : undefined });
    toast(forTool === 'fill' ? 'Calque « Couleurs » créé (mode Produit : les traits noirs restent visibles).' : 'Nouveau calque de dessin créé.', { duration: 2600 });
    return l;
  }

  getBuffer(w, h) {
    if (!this.buffer || this.buffer.width !== w || this.buffer.height !== h) this.buffer = createCanvas(w, h);
    return this.buffer;
  }

  clearBuffer() {
    if (this.buffer) ctx2d(this.buffer).clearRect(0, 0, this.buffer.width, this.buffer.height);
  }

  startStroke(e, p) {
    const layer = this.drawTarget(this.tool);
    if (!layer) return;
    const erase = this.tool === 'eraser';
    const c = layer.canvas;
    const buf = this.getBuffer(c.width, c.height);
    ctx2d(buf).clearRect(0, 0, buf.width, buf.height);
    const inv = layerMatrix(layer).inverse();
    const scale = c.width / layer.w;
    const preset = BRUSH_PRESETS[this.brush.preset] || BRUSH_PRESETS.ink;
    const size = erase ? this.eraser.size : this.brush.size;
    const alpha = erase ? this.eraser.opacity : this.brush.opacity;
    this.live = { canvas: c, buffer: buf, alpha, erase };
    const pt = this.strokePoint(inv, p, e);
    this.drag = {
      type: 'stroke', layer, inv, scale, erase, preset: erase ? BRUSH_PRESETS.marker : preset,
      radius: size * scale / 2, color: erase ? '#000000' : this.brush.color,
      smooth: { x: pt.x, y: pt.y, p: pt.p }, last: { x: pt.x, y: pt.y, p: pt.p }, raw: pt,
      bbox: { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }, t: performance.now(), vp: 1, count: 0,
      pointerType: e.pointerType, id: e.pointerId,
    };
    this.stamp(this.drag, pt.x, pt.y, this.pressureFor(this.drag, pt.p, 0));
    this.requestRender();
  }

  strokePoint(inv, p, e) {
    const q = inv.transformPoint(new DOMPoint(p.x, p.y));
    return { x: q.x, y: q.y, p: e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5 };
  }

  pressureFor(d, rawP, speed) {
    if (!this.brush.pressure && !d.erase) return 1;
    if (d.pointerType === 'pen') return clamp(rawP, 0.05, 1);
    if (d.erase) return 1;
    // Souris ou doigt : on simule la pression avec la vitesse (plus vite = plus fin).
    const target = clamp(1.15 - speed * 0.9, 0.35, 1);
    d.vp = d.vp + (target - d.vp) * 0.25;
    return d.vp;
  }

  continueStroke(e) {
    const d = this.drag;
    if (e.pointerId !== d.id) return;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const stab = d.erase ? 0 : clamp(this.brush.stabilizer, 0, 0.95);
    for (const ev of (events.length ? events : [e])) {
      const p = this.toPage(ev.clientX, ev.clientY);
      const raw = this.strokePoint(d.inv, p, ev);
      d.raw = raw;
      const k = 1 - stab * 0.92;
      d.smooth.x += (raw.x - d.smooth.x) * k;
      d.smooth.y += (raw.y - d.smooth.y) * k;
      d.smooth.p += (raw.p - d.smooth.p) * Math.min(1, k * 1.5);
      this.strokeTo(d, d.smooth.x, d.smooth.y, d.smooth.p);
    }
    this.requestRender();
  }

  strokeTo(d, x, y, rawP) {
    const now = performance.now();
    const dist = Math.hypot(x - d.last.x, y - d.last.y);
    const dt = Math.max(1, now - d.t);
    const speed = (dist / d.scale) / dt;
    d.t = now;
    const pr = this.pressureFor(d, rawP, speed);
    const spacing = Math.max(0.6, d.radius * (d.preset.hard ? 0.18 : 0.3));
    const steps = Math.floor(dist / spacing);
    const lp = d.last.pp ?? pr;
    for (let i = 1; i <= steps; i++) {
      const t = i * spacing / dist;
      this.stamp(d, d.last.x + (x - d.last.x) * t, d.last.y + (y - d.last.y) * t, lp + (pr - lp) * t);
    }
    if (steps > 0) {
      const t = steps * spacing / dist;
      d.last = { x: d.last.x + (x - d.last.x) * t, y: d.last.y + (y - d.last.y) * t, pp: lp + (pr - lp) * t };
    }
  }

  stamp(d, x, y, pr) {
    const c = ctx2d(this.buffer);
    const preset = d.preset;
    let r = d.radius;
    if (this.brush.preset === 'ink' && !d.erase) r *= 0.12 + 0.88 * Math.pow(pr, 1.2);
    else if (this.brush.preset === 'pencil' && !d.erase) r *= 0.55 + 0.45 * pr;
    else if (this.brush.preset === 'soft' && !d.erase) r *= 0.7 + 0.3 * pr;
    // Affinage au début du trait.
    d.count++;
    if (!d.erase && this.brush.preset === 'ink' && d.count < 6) r *= 0.4 + d.count * 0.1;
    r = Math.max(0.5, r);
    if (preset.hard) {
      c.fillStyle = d.color;
      c.globalAlpha = 1;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    } else {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, d.color);
      g.addColorStop(1, d.color + '00');
      c.globalAlpha = 0.12 + 0.18 * pr;
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
    }
    const b = d.bbox;
    if (x - r < b.x0) b.x0 = x - r; if (y - r < b.y0) b.y0 = y - r;
    if (x + r > b.x1) b.x1 = x + r; if (y + r > b.y1) b.y1 = y + r;
  }

  endStroke(e) {
    const d = this.drag;
    // Rattrape le stabilisateur jusqu'au point final.
    if (d.raw) this.strokeTo(d, d.raw.x, d.raw.y, d.raw.p);
    const c = d.layer.canvas;
    const cx = ctx2d(c);
    const x0 = clamp(Math.floor(d.bbox.x0) - 2, 0, c.width), y0 = clamp(Math.floor(d.bbox.y0) - 2, 0, c.height);
    const x1 = clamp(Math.ceil(d.bbox.x1) + 2, 0, c.width), y1 = clamp(Math.ceil(d.bbox.y1) + 2, 0, c.height);
    this.live = null;
    this.drag = null;
    if (x1 - x0 <= 0 || y1 - y0 <= 0) { this.clearBuffer(); this.requestRender(); return; }
    const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const before = cx.getImageData(rect.x, rect.y, rect.w, rect.h);
    cx.save();
    cx.globalAlpha = d.erase ? this.eraser.opacity : this.brush.opacity;
    cx.globalCompositeOperation = d.erase ? 'destination-out' : 'source-over';
    cx.drawImage(this.buffer, rect.x, rect.y, rect.w, rect.h, rect.x, rect.y, rect.w, rect.h);
    cx.restore();
    const after = cx.getImageData(rect.x, rect.y, rect.w, rect.h);
    ctx2d(this.buffer).clearRect(rect.x, rect.y, rect.w, rect.h);
    this.pushPixels(c, rect, before, after, d.erase ? 'Gommer' : 'Trait de pinceau');
    this.refreshLayersSoon();
    this.requestRender();
  }

  refreshLayersSoon() {
    clearTimeout(this._rl);
    this._rl = setTimeout(() => this.refreshLayers(), 400);
  }

  doFill(p) {
    const layer = this.drawTarget('fill');
    if (!layer) return;
    const c = layer.canvas;
    const px = layerMatrix(layer).inverse().transformPoint(new DOMPoint(p.x, p.y));
    if (px.x < 0 || px.y < 0 || px.x >= c.width || px.y >= c.height) { toast('Touche une zone à l\'intérieur de la page.'); return; }
    let sample = null;
    if (this.fillOpts.sampleAll && isPageAligned(layer, this.project)) {
      const k = c.width / this.project.w;
      const sc = createCanvas(c.width, c.height);
      const sctx = ctx2d(sc, { willReadFrequently: true });
      sctx.scale(k, k);
      renderPage(sctx, this.page, this.project);
      sample = sctx.getImageData(0, 0, sc.width, sc.height);
    }
    const cx = ctx2d(c, { willReadFrequently: true });
    const full = cx.getImageData(0, 0, c.width, c.height);
    const res = floodFill(c, sample, px.x, px.y, this.brush.color, { tolerance: this.fillOpts.tolerance, expand: this.fillOpts.expand, alpha: this.brush.opacity });
    if (!res) return;
    if (res.count > c.width * c.height * 0.92) toast('La couleur a rempli presque toute la page : la zone n\'est sans doute pas fermée.', { duration: 3500 });
    const before = cropImageData(full, res);
    const after = cx.getImageData(res.x, res.y, res.w, res.h);
    this.pushPixels(c, res, before, after, 'Remplir');
    this.refreshLayersSoon();
    this.requestRender();
  }

  doMagic(p) {
    const sel = this.selected;
    let layer = sel && sel.type === 'raster' && sel.visible && !sel.locked ? sel : null;
    if (!layer) {
      const hit = this.hitLayer(p);
      layer = hit && hit.type === 'raster' ? hit : null;
      if (layer) this.select(layer.id);
    }
    if (!layer) { toast('Touche une image pour effacer la zone de couleur choisie.'); return; }
    const c = layer.canvas;
    const px = layerMatrix(layer).inverse().transformPoint(new DOMPoint(p.x, p.y));
    const cx = ctx2d(c, { willReadFrequently: true });
    const full = cx.getImageData(0, 0, c.width, c.height);
    const res = magicErase(c, px.x, px.y, this.magicOpts);
    if (!res) return;
    const before = cropImageData(full, res);
    const after = cx.getImageData(res.x, res.y, res.w, res.h);
    this.pushPixels(c, res, before, after, 'Gomme magique');
    this.refreshLayersSoon();
    this.requestRender();
  }

  doPick(p) {
    const c = createCanvas(1, 1);
    const cx = ctx2d(c, { willReadFrequently: true });
    cx.translate(-Math.floor(p.x), -Math.floor(p.y));
    renderPage(cx, this.page, this.project);
    const d = cx.getImageData(0, 0, 1, 1).data;
    this.brush.color = rgbToHex(d[0], d[1], d[2]);
    toast(`Couleur prélevée : ${this.brush.color}`, { duration: 1500 });
    this.setTool('brush');
  }
}

function cropImageData(full, r) {
  const out = new ImageData(r.w, r.h);
  for (let y = 0; y < r.h; y++) {
    const s = ((r.y + y) * full.width + r.x) * 4;
    out.data.set(full.data.subarray(s, s + r.w * 4), y * r.w * 4);
  }
  return out;
}
