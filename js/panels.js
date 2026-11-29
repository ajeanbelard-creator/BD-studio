// Panneaux de l'éditeur : réglages contextuels, calques, pages, export, aide.
import { el, ICONS, createCanvas, ctx2d, modal, toast, promptDialog, clamp } from './util.js';
import { FONTS, BLEND_MODES, BUBBLE_STYLES, TEMPLATES, layoutPanels, defaultFx, fxActive } from './model.js';
import { fitBubble, measureText, pageThumbnail } from './render.js';
import { exportPDF, exportPagePNG, exportImagesZip, exportWebtoon, exportProject } from './exporter.js';
import { importedFonts } from './library.js';

// ---------- Petits composants ----------
function section(title, ...children) {
  return el('div', { class: 'p-section' }, title ? el('h3', {}, title) : null, ...children);
}

function hint(text) { return el('p', { class: 'hint' }, text); }

function btn(label, onClick, { icon, primary, danger, title, small, disabled } = {}) {
  return el('button', {
    class: 'btn' + (primary ? ' btn-primary' : '') + (danger ? ' btn-danger' : '') + (small ? ' btn-sm' : ''),
    title: title || undefined, disabled, onclick: onClick,
  }, icon ? el('span', { html: ICONS[icon] }) : null, label);
}

function iconBtn(icon, title, onClick, { active, disabled } = {}) {
  return el('button', { class: 'icon-btn' + (active ? ' active' : ''), title, 'aria-label': title, html: ICONS[icon], disabled, onclick: onClick });
}

function range(label, value, { min = 0, max = 100, step = 1, format = v => v, live = true }, onInput) {
  const out = el('output', {}, format(value));
  const input = el('input', { type: 'range', min, max, step, value });
  const handler = () => { const v = parseFloat(input.value); out.textContent = format(v); onInput(v); };
  input.addEventListener(live ? 'input' : 'change', handler);
  if (!live) input.addEventListener('input', () => { out.textContent = format(parseFloat(input.value)); });
  return el('label', { class: 'field field-range' }, el('span', { class: 'field-top' }, el('span', {}, label), out), input);
}

function select(label, options, value, onChange) {
  const s = el('select', { class: 'input' });
  for (const [v, t] of options) s.append(el('option', { value: v, selected: v === value }, t));
  s.addEventListener('change', () => onChange(s.value));
  return el('label', { class: 'field' }, el('span', {}, label), s);
}

function toggle(label, checked, onChange) {
  const input = el('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return el('label', { class: 'toggle' }, input, el('span', { class: 'toggle-ui' }), el('span', {}, label));
}

function segmented(options, value, onChange, { label } = {}) {
  const wrap = el('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label || '' });
  for (const [v, t] of options) {
    wrap.append(el('button', {
      class: v === value ? 'on' : '', role: 'radio', 'aria-checked': v === value ? 'true' : 'false',
      onclick: () => { for (const b of wrap.children) { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); } wrap.querySelector(`[data-v="${v}"]`).classList.add('on'); onChange(v); },
      dataset: { v },
    }, t));
  }
  return wrap;
}

function colorField(label, value, onInput, { swatches } = {}) {
  const input = el('input', { type: 'color', value: normalizeHex(value) });
  input.addEventListener('input', () => onInput(input.value));
  const field = el('div', { class: 'field field-color' }, el('label', { class: 'color-row' }, el('span', {}, label), input));
  if (swatches) {
    const sw = el('div', { class: 'swatches' });
    for (const c of swatches) {
      sw.append(el('button', {
        class: 'swatch', style: { background: c }, title: c, 'aria-label': `Couleur ${c}`,
        onclick: () => { input.value = c; onInput(c); },
      }));
    }
    field.append(sw);
  }
  return field;
}

function normalizeHex(v) {
  if (!v || typeof v !== 'string') return '#000000';
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + v.slice(1).split('').map(c => c + c).join('');
  return '#000000';
}

function textArea(value, onInput, placeholder = '') {
  const ta = el('textarea', { class: 'input', rows: 3, placeholder });
  ta.value = value;
  ta.addEventListener('input', () => onInput(ta.value));
  return ta;
}

function fontOptions() {
  return [...FONTS.map(f => [f.family, f.label]), ...importedFonts().map(f => [f.family, f.family + ' (importée)'])];
}

function title(text, sub) {
  return el('div', { class: 'p-title' }, el('h2', {}, text), sub ? el('p', {}, sub) : null);
}

// ---------- Panneau des réglages ----------
export function buildPropsPanel(ed) {
  const l = ed.selected;
  switch (ed.tool) {
    case 'brush': return brushProps(ed);
    case 'eraser': return eraserProps(ed);
    case 'fill': return fillProps(ed);
    case 'magic': return magicProps(ed);
    case 'picker': return el('div', {}, title('Pipette', 'Touche la page pour prélever une couleur. Elle devient la couleur du pinceau.'));
    case 'panels': return panelsProps(ed);
    case 'bubble': return l && l.type === 'bubble' ? bubbleProps(ed, l) : bubbleToolProps(ed);
    case 'text': return l && l.type === 'text' ? textProps(ed, l) : el('div', {}, title('Onomatopée', 'Touche la page pour poser un texte : BOUM, CRAC, VROUM… Tu pourras le pivoter et l\'agrandir.'));
    case 'hand': return el('div', {}, title('Déplacer la vue', 'Fais glisser pour te déplacer. Pince avec deux doigts, ou utilise Ctrl + molette pour zoomer.'));
    default:
      if (!l) return pageProps(ed);
      if (l.type === 'raster') return rasterProps(ed, l);
      if (l.type === 'bubble') return bubbleProps(ed, l);
      if (l.type === 'text') return textProps(ed, l);
      if (l.type === 'frames') return el('div', {}, title('Cases', 'Les bordures de toutes les cases de la page.'), frameStyleSection(ed), section(null, btn('Modifier les cases', () => ed.setTool('panels'), { icon: 'panels' })));
      return el('div');
  }
}

function pageProps(ed) {
  const page = ed.page;
  return el('div', {},
    title(`Page ${ed.pageIndex + 1}`, 'Touche un élément de la page pour le modifier.'),
    section('Commencer',
      btn('Importer des images', () => ed.importImagesDialog(), { icon: 'image', primary: true }),
      hint('Photos de tes dessins sur papier, personnages, décors… Tu peux aussi les glisser sur la page ou les coller.'),
      el('ol', { class: 'steps' },
        el('li', {}, 'Importe un dessin ou une photo.'),
        el('li', {}, 'Nettoie-le ou décalque-le à l\'encre.'),
        el('li', {}, 'Place-le dans une case, ajoute des bulles.'),
        el('li', {}, 'Exporte en PDF ou pour Webtoon.'),
      )),
    section('Fond de page',
      colorField('Couleur', page.bg, v => ed.change('Couleur de fond', () => { page.bg = v; }, { refresh: 'none' }), { swatches: ['#ffffff', '#fbf7ee', '#1b1d22', '#fff3b8', '#dff1fb'] })),
  );
}

function layerCommon(ed, l) {
  const panelOpts = [['', 'Aucune (déborde)'], ...ed.page.panels.map((p, i) => [p.id, `Case ${i + 1}`])];
  const nameInput = el('input', { class: 'input', value: l.name });
  nameInput.addEventListener('change', () => ed.change('Renommer', () => { l.name = nameInput.value.trim() || l.name; }, { merge: false }));
  return section('Calque',
    el('label', { class: 'field' }, el('span', {}, 'Nom'), nameInput),
    range('Opacité', Math.round(l.opacity * 100), { min: 0, max: 100, format: v => v + ' %' }, v => ed.change('Opacité', () => { l.opacity = v / 100; }, { refresh: 'none' })),
    select('Mode de fusion', BLEND_MODES, l.blend, v => ed.change('Mode de fusion', () => { l.blend = v; }, { merge: false, refresh: 'none' })),
    ed.page.panels.length ? select('Rogner dans', panelOpts, l.clip || '', v => ed.setClip(l, v)) : null,
  );
}

function rasterProps(ed, l) {
  const isImage = l.kind === 'image';
  const wrap = el('div', {}, title(isImage ? 'Image' : 'Dessin', isImage ? 'Déplace-la, tire les poignées pour la redimensionner, la poignée ronde pour la pivoter.' : 'Ton calque de dessin. Le pinceau et la gomme travaillent dessus.'));
  if (l.locked) wrap.append(section(null, hint('Ce calque est verrouillé.'), btn('Déverrouiller', () => ed.change('Déverrouiller', () => { l.locked = false; }, { merge: false, refresh: 'all' }), { icon: 'unlock' })));

  const panelUnder = () => ed.page.panels.find(p => p.id === l.clip) || ed.panelAt({ x: l.x + l.w / 2, y: l.y + l.h / 2 });
  wrap.append(section('Position',
    el('div', { class: 'btn-row' },
      iconBtn('flipH', 'Retourner horizontalement', () => ed.change('Retourner', () => { l.flipX = !l.flipX; }, { merge: false, refresh: 'none' })),
      iconBtn('flipV', 'Retourner verticalement', () => ed.change('Retourner', () => { l.flipY = !l.flipY; }, { merge: false, refresh: 'none' })),
      iconBtn('redo', 'Pivoter de 90°', () => ed.change('Pivoter', () => { l.rot = ((l.rot || 0) + Math.PI / 2) % (Math.PI * 2); }, { merge: false, refresh: 'none' })),
      btn('Droit', () => ed.change('Redresser', () => { l.rot = 0; }, { merge: false, refresh: 'none' }), { small: true, title: 'Remettre droit' }),
    ),
    el('div', { class: 'btn-row' },
      ed.page.panels.length ? btn('Remplir la case', () => {
        const p = panelUnder();
        if (!p) { toast('Place d\'abord l\'image au-dessus d\'une case.'); return; }
        ed.change('Remplir la case', () => ed.fitIntoPanel(l, p), { merge: false, refresh: 'all' });
      }, { small: true, icon: 'panels' }) : null,
      btn('Centrer sur la page', () => ed.change('Centrer', () => { l.clip = null; l.rot = 0; ed.fitToPage(l); }, { merge: false, refresh: 'all' }), { small: true }),
    )));

  wrap.append(section('Décalquer et nettoyer',
    btn('Décalquer ce dessin', () => ed.traceLayer(l), { icon: 'trace', primary: true, disabled: l.locked }),
    hint('Le modèle devient transparent et verrouillé, un calque d\'encrage se crée au-dessus : tu repasses les traits au pinceau.'),
    toolWithSlider(ed, 'Contours automatiques', 'scan', 'Force', 'lineStrength', 55, 10, 100, v => ed.autoLineArt(l, v),
      'Détecte les contours de l\'image et les place sur un nouveau calque, prêts à être nettoyés.'),
    cleanScanTool(ed, l),
    toolWithSlider(ed, 'Supprimer le fond', 'magic', 'Tolérance', 'bgTolerance', 40, 5, 120, v => ed.removeBg(l, v),
      'Efface le fond uni autour du sujet (mur, drap, feuille). Pour un fond compliqué, utilise la gomme magique.'),
    el('div', { class: 'btn-row' },
      btn('Rogner les bords vides', () => ed.trimLayer(l), { small: true }),
      btn('Ajouter à la bibliothèque', () => ed.library.addFromLayer(l), { small: true, icon: 'library' }),
    ),
  ));

  wrap.append(effectsSection(ed, l));
  wrap.append(layerCommon(ed, l));
  const hasModel = ed.page.layers.some(x => x.traceSource);
  wrap.append(section('Actions',
    el('div', { class: 'btn-row' },
      hasModel ? btn('Afficher / masquer le modèle', () => {
        const models = ed.page.layers.filter(x => x.traceSource);
        const show = !models[0].visible;
        ed.change('Modèle de décalque', () => models.forEach(m => { m.visible = show; }), { merge: false, refresh: 'layers' });
      }, { small: true, icon: 'eye' }) : null,
      btn('Fusionner vers le bas', () => ed.mergeDown(l), { small: true, icon: 'merge' }),
      !isImage ? btn('Vider le calque', () => {
        const c = createCanvas(l.canvas.width, l.canvas.height);
        ed.replaceCanvas(l, c, 'Vider le calque');
      }, { small: true }) : null,
      btn('Dupliquer', () => ed.duplicateSelected(), { small: true, icon: 'copy' }),
      btn('Supprimer', () => ed.deleteSelected(), { small: true, icon: 'trash', danger: true }),
    )));
  return wrap;
}

function toolWithSlider(ed, label, icon, sliderLabel, key, def, min, max, run, help) {
  if (ed[key] === undefined) ed[key] = def;
  return el('div', { class: 'tool-card' },
    el('div', { class: 'tool-card-head' }, btn(label, () => run(ed[key]), { icon, small: true })),
    range(sliderLabel, ed[key], { min, max }, v => { ed[key] = v; }),
    hint(help));
}

function cleanScanTool(ed, l) {
  if (ed.scanSensitivity === undefined) ed.scanSensitivity = 50;
  if (ed.scanKeepColor === undefined) ed.scanKeepColor = false;
  return el('div', { class: 'tool-card' },
    el('div', { class: 'tool-card-head' }, btn('Nettoyer un dessin papier', () => ed.cleanScanLayer(l, { sensitivity: ed.scanSensitivity, keepColor: ed.scanKeepColor }), { icon: 'scan', small: true })),
    range('Sensibilité aux traits légers', ed.scanSensitivity, { min: 0, max: 100 }, v => { ed.scanSensitivity = v; }),
    toggle('Garder les couleurs du dessin', ed.scanKeepColor, v => { ed.scanKeepColor = v; }),
    hint('Pour une photo de dessin faite au téléphone : enlève le papier, les ombres et le grain, garde des traits nets sur fond transparent.'));
}

function effectsSection(ed, l) {
  const fx = l.fx || (l.fx = defaultFx());
  let timer;
  const set = (label, k, v) => {
    clearTimeout(timer);
    timer = setTimeout(() => ed.change('Effet : ' + label, () => { l.fx = { ...l.fx, [k]: v }; }, { refresh: 'none' }), 90);
  };
  return section('Effets BD',
    range('Luminosité', fx.brightness, { min: -100, max: 100 }, v => set('luminosité', 'brightness', v)),
    range('Contraste', fx.contrast, { min: -100, max: 100 }, v => set('contraste', 'contrast', v)),
    range('Saturation', fx.saturation, { min: -100, max: 100 }, v => set('saturation', 'saturation', v)),
    range('Encrage (noir et blanc)', fx.ink, { min: 0, max: 250, format: v => v ? v : 'non' }, v => set('encrage', 'ink', v)),
    range('Aplats de couleur', fx.posterize, { min: 0, max: 8, format: v => v >= 2 ? v + ' tons' : 'non' }, v => set('aplats', 'posterize', v < 2 ? 0 : v)),
    range('Trame (points)', fx.halftone, { min: 0, max: 30, format: v => v ? v + ' px' : 'non' }, v => set('trame', 'halftone', v)),
    range('Contours', fx.lineart, { min: 0, max: 100, format: v => v ? v : 'non' }, v => set('contours', 'lineart', v)),
    el('div', { class: 'toggles' },
      toggle('Noir et blanc', fx.gray, v => ed.change('Effet : noir et blanc', () => { l.fx = { ...l.fx, gray: v }; }, { merge: false, refresh: 'none' })),
      toggle('Négatif', fx.invert, v => ed.change('Effet : négatif', () => { l.fx = { ...l.fx, invert: v }; }, { merge: false, refresh: 'none' })),
    ),
    el('div', { class: 'btn-row' },
      btn('Réinitialiser', () => ed.change('Réinitialiser les effets', () => { l.fx = defaultFx(); }, { merge: false, refresh: 'all' }), { small: true }),
      btn('Appliquer définitivement', () => { if (!fxActive(l.fx)) { toast('Aucun effet à appliquer.'); return; } ed.bakeFx(l); }, { small: true, title: 'Grave les effets dans l\'image pour pouvoir la gommer ou la nettoyer ensuite' }),
    ));
}

function rememberBubble(ed, l) {
  ed.lastBubble = { font: l.font, size: l.size, color: l.color, fill: l.fill, stroke: l.stroke, strokeW: l.strokeW, upper: l.upper, bold: l.bold, style: l.style };
}

function bubbleToolProps(ed) {
  return el('div', {},
    title('Bulles', 'Choisis un type de bulle puis touche la page pour la poser.'),
    section('Type de bulle', segmented(BUBBLE_STYLES, ed.bubbleStyle, v => { ed.bubbleStyle = v; }, { label: 'Type de bulle' })),
    hint('Après avoir posé la bulle, tape ton texte ici. Tire le point jaune pour orienter la queue vers le personnage qui parle.'));
}

function bubbleProps(ed, l) {
  const upd = (label, fn, opts = {}) => { ed.change(label, () => { fn(); if (opts.fit && l.autoFit !== false) fitBubble(l); }, { refresh: 'none', merge: opts.merge !== false }); rememberBubble(ed, l); };
  const wrap = el('div', {}, title('Bulle', 'Double-touche une bulle pour modifier son texte.'));
  wrap.append(section('Texte',
    textArea(l.text, v => upd('Texte de la bulle', () => { l.text = v; }, { fit: true }), 'Ce que dit le personnage'),
    el('div', { class: 'toggles' },
      toggle('Majuscules', l.upper, v => upd('Majuscules', () => { l.upper = v; }, { fit: true, merge: false })),
      toggle('Gras', l.bold, v => upd('Gras', () => { l.bold = v; }, { fit: true, merge: false })),
      toggle('Italique', l.italic, v => upd('Italique', () => { l.italic = v; }, { fit: true, merge: false })),
    ),
    select('Police', fontOptions(), l.font, v => upd('Police', () => { l.font = v; }, { fit: true, merge: false })),
    range('Taille du texte', l.size, { min: 8, max: Math.round(ed.project.w * 0.08) }, v => upd('Taille du texte', () => { l.size = v; }, { fit: true })),
    segmented([['left', 'Gauche'], ['center', 'Centré'], ['right', 'Droite']], l.align || 'center', v => upd('Alignement', () => { l.align = v; }, { merge: false }), { label: 'Alignement' }),
  ));
  wrap.append(section('Forme',
    segmented(BUBBLE_STYLES, l.style, v => upd('Type de bulle', () => {
      l.style = v;
      if (v === 'caption') { l.tail = null; if (l.fill === '#ffffff') l.fill = '#fff3b8'; }
      else { if (l.fill === '#fff3b8') l.fill = '#ffffff'; if (!l.tail) l.tail = { x: Math.round(l.x + l.w * 0.3), y: Math.round(l.y + l.h * 1.5) }; }
    }, { fit: true, merge: false }), { label: 'Type de bulle' }),
    el('div', { class: 'btn-row' },
      btn('Ajuster au texte', () => { ed.change('Ajuster la bulle', () => { l.autoFit = true; fitBubble(l); }, { merge: false, refresh: 'none' }); }, { small: true }),
      l.style !== 'caption' ? btn(l.tail ? 'Retirer la queue' : 'Ajouter une queue', () => ed.change('Queue de bulle', () => {
        l.tail = l.tail ? null : { x: Math.round(l.x + l.w * 0.3), y: Math.round(l.y + l.h * 1.5) };
      }, { merge: false, refresh: 'props' }), { small: true }) : null,
    )));
  wrap.append(section('Couleurs',
    colorField('Texte', l.color, v => upd('Couleur du texte', () => { l.color = v; })),
    colorField('Fond', l.fill, v => upd('Fond de la bulle', () => { l.fill = v; }), { swatches: ['#ffffff', '#fff3b8', '#ffd23f', '#dff1fb', '#1b1d22'] }),
    colorField('Contour', l.stroke, v => upd('Contour de la bulle', () => { l.stroke = v; })),
    range('Épaisseur du contour', l.strokeW, { min: 0, max: 20 }, v => upd('Épaisseur du contour', () => { l.strokeW = v; })),
  ));
  wrap.append(section(null, ed.page.panels.length ? select('Rogner dans', [['', 'Aucune (déborde)'], ...ed.page.panels.map((p, i) => [p.id, `Case ${i + 1}`])], l.clip || '', v => ed.setClip(l, v)) : null,
    el('div', { class: 'btn-row' },
      btn('Dupliquer', () => ed.duplicateSelected(), { small: true, icon: 'copy' }),
      btn('Supprimer', () => ed.deleteSelected(), { small: true, icon: 'trash', danger: true }))));
  return wrap;
}

function textProps(ed, l) {
  const upd = (label, fn, merge = true) => ed.change(label, () => { fn(); measureText(l); }, { refresh: 'none', merge });
  return el('div', {},
    title('Onomatopée', 'Tire un coin pour l\'agrandir, la poignée ronde pour la pivoter.'),
    section('Texte',
      textArea(l.text, v => upd('Texte', () => { l.text = v; }), 'BOUM !'),
      select('Police', fontOptions(), l.font, v => upd('Police', () => { l.font = v; }, false)),
      range('Taille', Math.round(l.size), { min: 10, max: Math.round(ed.project.w * 0.4) }, v => upd('Taille', () => { const k = v / l.size; l.size = v; l.strokeW *= k; })),
      range('Espacement des lettres', l.spacing || 0, { min: -10, max: 60 }, v => upd('Espacement', () => { l.spacing = v; })),
      range('Rotation', Math.round((l.rot || 0) * 180 / Math.PI), { min: -180, max: 180, format: v => v + '°' }, v => upd('Rotation', () => { l.rot = v * Math.PI / 180; })),
    ),
    section('Couleurs',
      colorField('Remplissage', l.color, v => upd('Couleur', () => { l.color = v; }), { swatches: ['#ffd23f', '#e5484d', '#f76b15', '#3fa9e0', '#ffffff', '#1b1d22'] }),
      colorField('Contour', l.stroke, v => upd('Contour', () => { l.stroke = v; })),
      range('Épaisseur du contour', Math.round(l.strokeW), { min: 0, max: Math.max(40, Math.round(l.size * 0.3)) }, v => upd('Épaisseur du contour', () => { l.strokeW = v; })),
    ),
    section(null, el('div', { class: 'btn-row' },
      btn('Dupliquer', () => ed.duplicateSelected(), { small: true, icon: 'copy' }),
      btn('Supprimer', () => ed.deleteSelected(), { small: true, icon: 'trash', danger: true }))),
  );
}

function templatePreview(t, w = 46, h = 64) {
  const panels = layoutPanels(t.id, 600, 600 * h / w, 600 * 0.03);
  const k = w / 600;
  const rects = panels.map(p => `<rect x="${(p.x * k).toFixed(1)}" y="${(p.y * k).toFixed(1)}" width="${(p.w * k).toFixed(1)}" height="${(p.h * k).toFixed(1)}" />`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" class="tp-page"/>${rects}</svg>`;
}

export function templateGrid(ed, onPick, ratio) {
  const grid = el('div', { class: 'template-grid' });
  const w = 46, h = Math.round(46 * (ratio || ed.project.h / ed.project.w));
  for (const t of TEMPLATES) {
    grid.append(el('button', { class: 'template', title: t.name, onclick: () => onPick(t.id) },
      el('span', { html: templatePreview(t, w, Math.min(90, Math.max(20, h))) }), el('span', {}, t.name)));
  }
  return grid;
}

function frameStyleSection(ed) {
  const page = ed.page;
  return section('Bordures',
    range('Épaisseur', page.frame.width, { min: 0, max: Math.round(ed.project.w * 0.02) }, v => ed.change('Épaisseur des bordures', () => { page.frame = { ...page.frame, width: v }; }, { refresh: 'none' })),
    colorField('Couleur', page.frame.color, v => ed.change('Couleur des bordures', () => { page.frame = { ...page.frame, color: v }; }, { refresh: 'none' })),
    range('Coins arrondis', page.frame.radius || 0, { min: 0, max: Math.round(ed.project.w * 0.04) }, v => ed.change('Coins arrondis', () => { page.frame = { ...page.frame, radius: v }; }, { refresh: 'none' })),
    range('Espace entre les cases', page.gutter, { min: 0, max: Math.round(ed.project.w * 0.06) }, v => ed.change('Espace entre les cases', () => { page.gutter = v; }, { refresh: 'none' })),
    hint('L\'espace entre les cases s\'applique quand tu choisis un gabarit ou coupes une case.'),
  );
}

function panelsProps(ed) {
  const sel = ed.page.panels.find(p => p.id === ed.panelSel);
  const idx = sel ? ed.page.panels.indexOf(sel) : -1;
  const wrap = el('div', {}, title('Cases', 'Glisse une case pour la déplacer, tire ses poignées pour la redimensionner. Elle s\'aligne sur ses voisines.'));
  if (sel) {
    wrap.append(section(`Case ${idx + 1}`,
      btn('Importer une image dans cette case', () => ed.importImagesDialog(sel), { icon: 'image', primary: true }),
      el('div', { class: 'btn-row' },
        btn('Couper en deux ↕', () => ed.splitPanel('h'), { small: true, icon: 'splitH', title: 'Couper horizontalement' }),
        btn('Couper en deux ↔', () => ed.splitPanel('v'), { small: true, icon: 'splitV', title: 'Couper verticalement' }),
      ),
      toggle('Bordure visible', sel.border !== false, v => ed.change('Bordure de la case', () => { sel.border = v; }, { merge: false, refresh: 'none' })),
      el('div', { class: 'btn-row' }, btn('Supprimer la case', () => ed.deletePanel(), { small: true, icon: 'trash', danger: true })),
    ));
  } else {
    wrap.append(section(null, hint('Touche une case pour la sélectionner.')));
  }
  wrap.append(section('Gabarits', templateGrid(ed, id => ed.applyTemplate(id)), btn('Ajouter une case', () => ed.addPanel(), { icon: 'plus', small: true })));
  wrap.append(frameStyleSection(ed));
  return wrap;
}

function targetInfo(ed, kind) {
  const l = ed.selected;
  const ok = l && l.type === 'raster' && (kind === 'eraser' || l.kind === 'drawing') && !l.locked && l.visible;
  return section(null,
    el('p', { class: 'target' }, ok ? `Tu travailles sur : ${l.name}` : kind === 'eraser' ? 'Sélectionne le calque à gommer dans la liste des calques.' : 'Un calque de dessin sera créé à ton premier trait.'),
    kind !== 'eraser' ? btn('Nouveau calque de dessin', () => ed.newDrawingLayer(), { small: true, icon: 'plus' }) : null);
}

function brushProps(ed) {
  const b = ed.brush;
  const k = ed.project.w / 1240;
  const presets = Object.entries({ pencil: 'Crayon', ink: 'Plume', marker: 'Feutre', soft: 'Pinceau doux' });
  return el('div', {},
    title('Pinceau', 'Plume : le trait s\'affine selon la pression du stylet ou la vitesse du geste.'),
    targetInfo(ed, 'brush'),
    section('Outil', segmented(presets, b.preset, v => {
      const pr = { pencil: [4, 0.85], ink: [8, 1], marker: [16, 0.8], soft: [48, 0.5] }[v];
      b.preset = v; b.size = Math.round(pr[0] * k); b.opacity = pr[1];
      ed.refreshProps();
    }, { label: 'Type de pinceau' })),
    section('Réglages',
      range('Taille', b.size, { min: 1, max: Math.round(200 * k) }, v => { b.size = v; ed.requestRender(); }),
      range('Opacité', Math.round(b.opacity * 100), { min: 5, max: 100, format: v => v + ' %' }, v => { b.opacity = v / 100; }),
      range('Lissage du trait', Math.round(b.stabilizer * 100), { min: 0, max: 90, format: v => v + ' %' }, v => { b.stabilizer = v / 100; }),
      toggle('Pression et vitesse', b.pressure, v => { b.pressure = v; }),
      toggle('Stylet uniquement (le doigt déplace la page)', ed.penOnly, v => { ed.penOnly = v; }),
    ),
    section('Couleur', colorField('Couleur', b.color, v => { b.color = v; }, { swatches: PALETTE_FALLBACK })),
  );
}

const PALETTE_FALLBACK = ['#1b1d22', '#ffffff', '#9aa0a6', '#e5484d', '#f76b15', '#ffd23f', '#46a758', '#3fa9e0', '#3e63dd', '#8e4ec6', '#d6409f', '#f6d5b8', '#e0ac7e', '#b97a4b', '#8a5230', '#5c3420', '#341c10'];

function eraserProps(ed) {
  const e = ed.eraser;
  const k = ed.project.w / 1240;
  return el('div', {},
    title('Gomme', 'Efface sur le calque sélectionné : dessin ou image importée.'),
    targetInfo(ed, 'eraser'),
    section('Réglages',
      range('Taille', e.size, { min: 1, max: Math.round(300 * k) }, v => { e.size = v; ed.requestRender(); }),
      range('Force', Math.round(e.opacity * 100), { min: 5, max: 100, format: v => v + ' %' }, v => { e.opacity = v / 100; }),
    ));
}

function fillProps(ed) {
  const f = ed.fillOpts;
  return el('div', {},
    title('Pot de peinture', 'Touche une zone fermée par des traits pour la colorier.'),
    targetInfo(ed, 'fill'),
    section('Couleur', colorField('Couleur', ed.brush.color, v => { ed.brush.color = v; }, { swatches: PALETTE_FALLBACK })),
    section('Réglages',
      range('Tolérance', f.tolerance, { min: 0, max: 160 }, v => { f.tolerance = v; }),
      range('Glisser sous les traits', f.expand, { min: 0, max: 6, format: v => v + ' px' }, v => { f.expand = v; }),
      toggle('Tenir compte de tous les calques', f.sampleAll, v => { f.sampleAll = v; }),
      hint('Les couleurs vont sur un calque « Couleurs » en mode Produit : tes traits noirs restent visibles par-dessus.'),
    ));
}

function magicProps(ed) {
  const m = ed.magicOpts;
  const l = ed.selected;
  return el('div', {},
    title('Gomme magique', 'Touche une couleur sur une image : toute la zone de cette couleur disparaît.'),
    section('Réglages',
      range('Tolérance', m.tolerance, { min: 0, max: 160 }, v => { m.tolerance = v; }),
      toggle('Zone continue seulement', m.contiguous, v => { m.contiguous = v; }),
    ),
    l && l.type === 'raster' ? section(null, btn('Supprimer le fond automatiquement', () => ed.removeBg(l, ed.bgTolerance || 40), { small: true, icon: 'magic' })) : null);
}

// ---------- Panneau des calques ----------
function layerThumb(l) {
  const size = 36;
  if (l.type === 'raster') {
    const c = createCanvas(size, size);
    const cx = ctx2d(c);
    const k = Math.min(size / l.canvas.width, size / l.canvas.height);
    const w = l.canvas.width * k, h = l.canvas.height * k;
    cx.drawImage(l.canvas, (size - w) / 2, (size - h) / 2, w, h);
    c.className = 'layer-thumb checker';
    return c;
  }
  const icon = { bubble: 'bubble', text: 'text', frames: 'panels' }[l.type] || 'layers';
  return el('span', { class: 'layer-thumb layer-thumb-icon', html: ICONS[icon] });
}

export function buildLayersPanel(ed) {
  const page = ed.page;
  const list = el('ul', { class: 'layer-list', role: 'listbox', 'aria-label': 'Calques' });
  for (let i = page.layers.length - 1; i >= 0; i--) {
    const l = page.layers[i];
    const name = el('span', { class: 'layer-name' }, l.type === 'bubble' ? (String(l.text).split('\n')[0].slice(0, 22) || l.name) : l.type === 'text' ? (l.text || l.name) : l.name);
    const item = el('li', {
      class: 'layer' + (l.id === ed.selectedId ? ' selected' : '') + (l.visible ? '' : ' hidden-layer'),
      role: 'option', 'aria-selected': l.id === ed.selectedId ? 'true' : 'false',
      onclick: () => { if (['brush', 'eraser', 'fill'].includes(ed.tool) && l.type !== 'raster') ed.setTool('select'); ed.select(l.id); },
      ondblclick: async () => {
        const n = await promptDialog('Renommer le calque', 'Nom', l.name);
        if (n) ed.change('Renommer', () => { l.name = n; }, { merge: false });
      },
    },
    layerThumb(l), name,
    l.clip ? el('span', { class: 'chip', title: 'Rogné dans une case' }, 'case') : null,
    iconBtn(l.visible ? 'eye' : 'eyeOff', l.visible ? 'Masquer' : 'Afficher', (e) => { e.stopPropagation(); ed.change('Visibilité', () => { l.visible = !l.visible; }, { merge: false }); }),
    iconBtn(l.locked ? 'lock' : 'unlock', l.locked ? 'Déverrouiller' : 'Verrouiller', (e) => { e.stopPropagation(); ed.change('Verrou', () => { l.locked = !l.locked; }, { merge: false, refresh: 'all' }); }, { active: l.locked }),
    );
    list.append(item);
  }
  const sel = ed.selected;
  const idx = sel ? page.layers.indexOf(sel) : -1;
  return el('div', {},
    el('div', { class: 'layers-head' },
      el('h2', {}, 'Calques'),
      el('div', { class: 'btn-row' },
        btn('Dessin', () => ed.newDrawingLayer(), { small: true, icon: 'plus', title: 'Nouveau calque de dessin' }),
        btn('Image', () => ed.importImagesDialog(), { small: true, icon: 'plus', title: 'Importer une image' }),
      )),
    list,
    el('div', { class: 'layers-foot' },
      iconBtn('up', 'Monter le calque', () => sel && ed.moveLayer(sel, 1), { disabled: !sel || idx === page.layers.length - 1 }),
      iconBtn('down', 'Descendre le calque', () => sel && ed.moveLayer(sel, -1), { disabled: !sel || idx <= 0 }),
      iconBtn('copy', 'Dupliquer', () => ed.duplicateSelected(), { disabled: !sel || sel.type === 'frames' }),
      iconBtn('merge', 'Fusionner vers le bas', () => ed.mergeDown(), { disabled: !sel || sel.type !== 'raster' || idx <= 0 }),
      iconBtn('trash', 'Supprimer', () => ed.deleteSelected(), { disabled: !sel }),
    ));
}

// ---------- Panneau des pages ----------
export function buildPagesPanel(ed) {
  const root = el('div', { class: 'pages-panel' });
  const list = el('ol', { class: 'page-list' });
  const api = {
    el: root,
    refresh() {
      list.innerHTML = '';
      ed.pages.forEach((p, i) => {
        const thumb = pageThumbnail(p, ed.project, 120);
        thumb.className = 'page-thumb';
        const li = el('li', { class: 'page-item' + (i === ed.pageIndex ? ' current' : '') },
          el('button', { class: 'page-btn', 'aria-label': `Page ${i + 1}`, 'aria-current': i === ed.pageIndex ? 'page' : null, onclick: () => ed.goToPage(i) }, thumb, el('span', { class: 'page-num' }, String(i + 1))),
          i === ed.pageIndex ? el('div', { class: 'page-actions' },
            iconBtn('up', 'Avancer la page', () => ed.movePage(i, -1), { disabled: i === 0 }),
            iconBtn('down', 'Reculer la page', () => ed.movePage(i, 1), { disabled: i === ed.pages.length - 1 }),
            iconBtn('copy', 'Dupliquer la page', () => ed.duplicateCurrentPage()),
            iconBtn('trash', 'Supprimer la page', () => ed.deletePage(i), { disabled: ed.pages.length <= 1 }),
          ) : null);
        list.append(li);
      });
    },
    refreshThumb(i) {
      const li = list.children[i];
      if (!li) return;
      const old = li.querySelector('canvas');
      const thumb = pageThumbnail(ed.pages[i], ed.project, 120);
      thumb.className = 'page-thumb';
      if (old) old.replaceWith(thumb);
    },
  };
  root.append(
    btn('Ajouter une page', () => {
      const m = modal({
        title: 'Nouvelle page',
        body: el('div', {}, el('p', { class: 'hint' }, 'Choisis la disposition des cases. Tu pourras la modifier ensuite.'), templateGrid(ed, id => { m.close(); ed.addPage(id); })),
      });
    }, { icon: 'plus', primary: true }),
    list);
  return api;
}

// ---------- Export ----------
export function openExportDialog(ed) {
  const options = [
    ['pdf', 'Album PDF', 'Toutes les pages, prêtes à imprimer ou à partager sur WhatsApp.'],
    ['webtoon', 'Webtoon (tranches 800 px)', 'Pour Webtoon, Tapas et la lecture sur téléphone. Fichier ZIP.'],
    ['zip', 'Toutes les pages en images', 'Une image PNG par page, dans un fichier ZIP.'],
    ['png', 'Page actuelle en image', `La page ${ed.pageIndex + 1} au format PNG.`],
    ['project', 'Sauvegarde du projet', 'Fichier .bdstudio à garder ou à rouvrir sur un autre appareil.'],
  ];
  let choice = 'pdf';
  let scale = 1;
  const list = el('div', { class: 'export-list', role: 'radiogroup' });
  for (const [id, label, desc] of options) {
    const input = el('input', { type: 'radio', name: 'exp', value: id, checked: id === choice });
    input.addEventListener('change', () => { choice = id; qual.style.display = (id === 'project' || id === 'webtoon') ? 'none' : ''; });
    list.append(el('label', { class: 'export-opt' }, input, el('span', {}, el('strong', {}, label), el('small', {}, desc))));
  }
  const qual = el('div', {}, select('Résolution', [['1', 'Normale'], ['2', 'Double (plus net, fichier plus lourd)']], '1', v => { scale = parseFloat(v); }));
  const progress = el('p', { class: 'hint', 'aria-live': 'polite' });
  modal({
    title: 'Exporter',
    body: el('div', {}, list, qual, progress),
    actions: [
      { label: 'Annuler', value: null },
      {
        label: 'Exporter', primary: true, onClick: async () => {
          const onProgress = (i, n) => { progress.textContent = `Préparation… ${i + 1} / ${n}`; };
          try {
            progress.textContent = 'Préparation…';
            await ed.save();
            if (choice === 'pdf') await exportPDF(ed.project, ed.pages, scale, onProgress);
            else if (choice === 'png') await exportPagePNG(ed.project, ed.page, ed.pageIndex, scale);
            else if (choice === 'zip') await exportImagesZip(ed.project, ed.pages, scale, onProgress);
            else if (choice === 'webtoon') { const n = await exportWebtoon(ed.project, ed.pages, onProgress); toast(`${n} tranches Webtoon prêtes`); }
            else if (choice === 'project') await exportProject(ed.project, ed.pages);
            toast('Fichier téléchargé', { type: 'success' });
            return true;
          } catch (e) {
            console.error(e);
            progress.textContent = 'L\'export a échoué : ' + (e.message || 'erreur inconnue') + '. Essaie la résolution normale.';
            return false;
          }
        },
      },
    ],
  });
}

// ---------- Aide ----------
export function openHelp() {
  const shortcuts = [
    ['V', 'Sélection'], ['C', 'Cases'], ['B', 'Pinceau'], ['E', 'Gomme'], ['G', 'Pot de peinture'], ['W', 'Gomme magique'],
    ['I', 'Pipette'], ['T', 'Bulle'], ['X', 'Onomatopée'], ['H ou Espace', 'Déplacer la vue'], ['[ et ]', 'Taille du pinceau'],
    ['Ctrl + Z', 'Annuler'], ['Ctrl + Maj + Z', 'Rétablir'], ['Ctrl + D', 'Dupliquer'], ['Suppr', 'Supprimer'], ['0', 'Ajuster à l\'écran'],
    ['Page préc. / suiv.', 'Changer de page'], ['Ctrl + V', 'Coller une image'],
  ];
  modal({
    title: 'Aide',
    wide: true,
    body: el('div', { class: 'help' },
      el('h3', {}, 'Décalquer un dessin'),
      el('p', {}, 'Importe ton image, sélectionne-la puis touche « Décalquer ce dessin ». L\'image devient transparente et un calque d\'encrage apparaît au-dessus. Repasse les traits avec la plume, puis masque le modèle.'),
      el('h3', {}, 'Nettoyer une photo de dessin papier'),
      el('p', {}, 'Photographie ton dessin bien à plat, à la lumière du jour. Importe-le puis touche « Nettoyer un dessin papier » : le papier et les ombres disparaissent, les traits restent. Règle la sensibilité si des traits légers manquent.'),
      el('h3', {}, 'Colorier'),
      el('p', {}, 'Avec le pot de peinture, touche une zone fermée. Les couleurs vont sur un calque séparé, sous l\'effet Produit, pour que tes traits restent noirs. Pour les dégradés et les ombres, utilise le pinceau doux.'),
      el('h3', {}, 'Tes personnages'),
      el('p', {}, 'Dans Bibliothèque, crée un personnage et ajoute ses poses et expressions. Tu le retrouves dans toutes tes BD : touche une pose pour la poser sur la page.'),
      el('h3', {}, 'Sur téléphone et tablette'),
      el('p', {}, 'Pince avec deux doigts pour zoomer. Avec un stylet, le stylet dessine et le doigt déplace la page. Double-touche une bulle pour écrire.'),
      el('h3', {}, 'Raccourcis clavier'),
      el('dl', { class: 'shortcuts' }, ...shortcuts.flatMap(([k, v]) => [el('dt', {}, el('kbd', {}, k)), el('dd', {}, v)])),
      el('h3', {}, 'Tes données'),
      el('p', {}, 'Tout est enregistré automatiquement dans ce navigateur, sur cet appareil. Pour garder une copie ou continuer sur un autre appareil, utilise Exporter → Sauvegarde du projet.'),
    ),
  });
}

export { clamp };
