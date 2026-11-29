// Lecteur : page par page, case par case (lecture guidée), ou défilement vertical pour le Webtoon.
import { el, ICONS, canvasToBlob, clamp } from './util.js';
import { renderPageToCanvas } from './render.js';
import { sortPanels } from './model.js';

export function openReader(project, pages, startIndex = 0) {
  const isScroll = project.format === 'webtoon';
  let mode = isScroll ? 'scroll' : 'page';
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = clamp((window.innerHeight * dpr * 1.6) / project.h, 0.35, 1.2);
  const urls = new Map();

  async function pageUrl(i) {
    if (urls.has(i)) return urls.get(i);
    const p = (async () => {
      const c = renderPageToCanvas(pages[i], project, scale);
      const b = await canvasToBlob(c, 'image/jpeg', 0.9);
      return URL.createObjectURL(b);
    })();
    urls.set(i, p);
    return p;
  }

  // Étapes de lecture
  const steps = [];
  pages.forEach((pg, i) => {
    const panels = sortPanels(pg.panels, project.rtl);
    steps.push({ page: i, rect: null, whole: true });
    for (const r of panels) steps.push({ page: i, rect: r });
  });
  let step = steps.findIndex(s => s.page === startIndex);
  if (step < 0) step = 0;

  const root = el('div', { class: 'reader', role: 'dialog', 'aria-label': 'Lecture' });
  const img = el('img', { class: 'reader-img', alt: '' });
  const focus = el('div', { class: 'reader-focus' });
  const sheet = el('div', { class: 'reader-sheet', style: { width: project.w + 'px', height: project.h + 'px' } }, img, focus);
  const stage = el('div', { class: 'reader-stage' }, sheet);
  const counter = el('span', { class: 'reader-count' });
  const modeBtns = {};
  const mk = (id, label) => (modeBtns[id] = el('button', { class: 'chip-btn', onclick: () => setMode(id) }, label));
  const bar = el('div', { class: 'reader-bar' },
    el('button', { class: 'icon-btn', 'aria-label': 'Fermer la lecture', html: ICONS.close, onclick: close }),
    el('strong', { class: 'reader-title' }, project.name),
    el('div', { class: 'reader-modes' }, isScroll ? mk('scroll', 'Défilement') : null, mk('page', 'Page'), mk('guided', 'Case par case')),
    counter);
  const prevBtn = el('button', { class: 'reader-nav prev', 'aria-label': 'Précédent', html: ICONS.back, onclick: () => go(-1) });
  const nextBtn = el('button', { class: 'reader-nav next', 'aria-label': 'Suivant', html: ICONS.back, onclick: () => go(1) });
  const scroller = el('div', { class: 'reader-scroll' });
  root.append(bar, stage, scroller, prevBtn, nextBtn);
  document.body.append(root);

  function visibleSteps() {
    if (mode === 'guided') return steps.filter(s => !s.whole || !pages[s.page].panels.length);
    return steps.filter(s => s.whole);
  }

  async function show() {
    const list = visibleSteps();
    let cur = list.indexOf(steps[step]);
    if (cur < 0) { cur = list.findIndex(s => s.page === steps[step].page); if (cur < 0) cur = 0; step = steps.indexOf(list[cur]); }
    const s = steps[step];
    const url = await pageUrl(s.page);
    if (img.dataset.page !== String(s.page)) { img.src = url; img.dataset.page = String(s.page); }
    // Précharge la page suivante.
    if (s.page + 1 < pages.length) pageUrl(s.page + 1);
    const sw = stage.clientWidth, sh = stage.clientHeight;
    const r = s.rect || { x: 0, y: 0, w: project.w, h: project.h };
    const m = s.rect ? 18 : 12;
    const k = Math.min((sw - m * 2) / r.w, (sh - m * 2) / r.h);
    const tx = sw / 2 - (r.x + r.w / 2) * k, ty = sh / 2 - (r.y + r.h / 2) * k;
    sheet.style.transform = `translate(${tx}px, ${ty}px) scale(${k})`;
    if (s.rect) {
      Object.assign(focus.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', opacity: '1' });
    } else focus.style.opacity = '0';
    const pos = list.indexOf(s);
    counter.textContent = mode === 'guided' ? `${pos + 1} / ${list.length}` : `Page ${s.page + 1} / ${pages.length}`;
    prevBtn.disabled = pos <= 0;
    nextBtn.disabled = pos >= list.length - 1;
  }

  function go(dir) {
    const list = visibleSteps();
    const cur = list.indexOf(steps[step]);
    const nxt = list[clamp(cur + dir, 0, list.length - 1)];
    if (nxt) { step = steps.indexOf(nxt); show(); }
  }

  async function buildScroll() {
    scroller.innerHTML = '';
    for (let i = 0; i < pages.length; i++) {
      const im = el('img', { class: 'scroll-page', alt: `Page ${i + 1}`, loading: 'lazy' });
      scroller.append(im);
      pageUrl(i).then(u => { im.src = u; });
    }
  }

  function setMode(m) {
    mode = m;
    for (const [id, b] of Object.entries(modeBtns)) b.classList.toggle('on', id === m);
    root.classList.toggle('is-scroll', m === 'scroll');
    root.classList.toggle('is-guided', m === 'guided');
    if (m === 'scroll') { buildScroll(); counter.textContent = `${pages.length} pages`; }
    else show();
  }

  // Navigation tactile : toucher à droite = suivant, à gauche = précédent ; glisser aussi.
  let down = null;
  stage.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: Date.now() }; });
  stage.addEventListener('pointerup', e => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    const rtl = project.rtl;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go((dx < 0) !== rtl ? 1 : -1);
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const r = stage.getBoundingClientRect();
      const left = e.clientX - r.left < r.width / 3;
      go(left !== rtl ? -1 : 1);
    }
    down = null;
  });
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); go(project.rtl && e.key === 'ArrowRight' ? -1 : 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(project.rtl && e.key === 'ArrowLeft' ? 1 : -1); }
  };
  document.addEventListener('keydown', onKey, true);
  const onResize = () => { if (mode !== 'scroll') show(); };
  window.addEventListener('resize', onResize);

  function close() {
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    root.remove();
    for (const p of urls.values()) p.then(u => URL.revokeObjectURL(u));
  }

  setMode(mode);
  return { close };
}
