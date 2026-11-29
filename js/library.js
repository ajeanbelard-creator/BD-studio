// Bibliothèque : personnages (avec leurs poses), décors, objets, réutilisables dans toutes les BD.
import { el, ICONS, toast, pickFiles, promptDialog, confirmDialog, modal, decodeImage, createCanvas, ctx2d } from './util.js';
import { listAssets, addAsset, updateAsset, deleteAsset, assetCanvas, getBlob, ASSET_CATEGORIES, addFont, loadImportedFonts } from './store.js';
import { fitImageSource, trimTransparent } from './imaging.js';
import { rasterLayer } from './model.js';
import { rasterSource } from './render.js';

let fontsCache = [];
export function importedFonts() { return fontsCache; }
export async function initImportedFonts() {
  try { fontsCache = await loadImportedFonts(); } catch { fontsCache = []; }
}

export class LibraryPanel {
  constructor(ed) {
    this.ed = ed;
    this.el = el('div', { class: 'library' });
    this.category = 'personnage';
    this.assets = [];
    this.urls = [];
    this.el.append(el('p', { class: 'hint' }, 'Chargement…'));
  }

  async refresh() {
    try { this.assets = await listAssets(); } catch { this.assets = []; }
    this.render();
  }

  revoke() {
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
  }

  render() {
    this.revoke();
    const root = this.el;
    root.innerHTML = '';
    const tabs = el('div', { class: 'chips', role: 'tablist' });
    for (const [id, label] of ASSET_CATEGORIES) {
      const n = this.assets.filter(a => a.category === id).length;
      tabs.append(el('button', {
        class: 'chip-btn' + (id === this.category ? ' on' : ''), role: 'tab', 'aria-selected': id === this.category ? 'true' : 'false',
        onclick: () => { this.category = id; this.render(); },
      }, label, n ? el('span', { class: 'count' }, String(n)) : null));
    }
    root.append(tabs);
    const items = this.assets.filter(a => a.category === this.category);
    if (this.category === 'personnage') {
      root.append(el('div', { class: 'btn-row' },
        el('button', { class: 'btn btn-primary btn-sm', onclick: () => this.newCharacter() }, el('span', { html: ICONS.plus }), 'Nouveau personnage')));
      const groups = new Map();
      for (const a of items) {
        const g = a.group || 'Sans nom';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(a);
      }
      if (!groups.size) {
        root.append(el('div', { class: 'empty' },
          el('p', {}, 'Crée tes personnages une fois, retrouve-les dans toutes tes BD.'),
          el('p', { class: 'hint' }, 'Ajoute pour chacun ses poses et ses expressions : face, profil, en colère, qui rit… Des images sur fond transparent donnent le meilleur résultat. Le bouton « Supprimer le fond » d\'une image t\'aide à les préparer.')));
      }
      for (const [g, list] of groups) {
        root.append(el('div', { class: 'char-group' },
          el('div', { class: 'char-head' },
            el('h3', {}, g),
            el('button', { class: 'icon-btn', title: `Ajouter des poses à ${g}`, 'aria-label': `Ajouter des poses à ${g}`, html: ICONS.plus, onclick: () => this.importTo('personnage', g === 'Sans nom' ? '' : g) }),
            el('button', { class: 'icon-btn', title: 'Renommer le personnage', 'aria-label': 'Renommer le personnage', html: ICONS.text, onclick: () => this.renameGroup(g, list) })),
          this.grid(list)));
      }
    } else {
      root.append(el('div', { class: 'btn-row' },
        el('button', { class: 'btn btn-primary btn-sm', onclick: () => this.importTo(this.category, '') }, el('span', { html: ICONS.upload }), 'Ajouter des images')));
      if (!items.length) {
        const label = ASSET_CATEGORIES.find(c => c[0] === this.category)[1].toLowerCase();
        root.append(el('div', { class: 'empty' }, el('p', {}, `Aucun élément dans « ${label} ».`), el('p', { class: 'hint' }, 'Ajoute ici les images que tu réutilises souvent : une rue, une maison, une voiture, un logo…')));
      } else root.append(this.grid(items));
    }
    root.append(el('p', { class: 'hint lib-foot' }, 'Touche une image pour la poser sur la page. Sur ordinateur, tu peux aussi la glisser dans une case.'));
  }

  grid(list) {
    const g = el('div', { class: 'asset-grid' });
    for (const a of list) {
      const img = el('img', { alt: a.name, draggable: 'false' });
      getBlob(a.thumbKey).then(b => { if (b) { const u = URL.createObjectURL(b); this.urls.push(u); img.src = u; } });
      const card = el('div', { class: 'asset' },
        el('button', {
          class: 'asset-img checker', title: `Poser « ${a.name} » sur la page`, draggable: 'true',
          onclick: () => this.insertAsset(a),
          ondragstart: (e) => { e.dataTransfer.setData('text/bd-asset', a.id); e.dataTransfer.effectAllowed = 'copy'; },
        }, img),
        el('div', { class: 'asset-meta' },
          el('span', { class: 'asset-name', title: a.name }, a.name),
          el('button', { class: 'icon-btn icon-btn-sm', 'aria-label': `Options de ${a.name}`, html: ICONS.more, onclick: (e) => this.assetMenu(a, e.currentTarget) })));
      g.append(card);
    }
    return g;
  }

  assetMenu(a, anchor) {
    const menu = el('div', { class: 'menu', role: 'menu' });
    const close = () => { menu.remove(); document.removeEventListener('pointerdown', onDoc, true); };
    const onDoc = (e) => { if (!menu.contains(e.target)) close(); };
    const item = (label, fn) => menu.append(el('button', { role: 'menuitem', onclick: () => { close(); fn(); } }, label));
    item('Poser sur la page', () => this.insertAsset(a));
    item('Renommer', async () => { const n = await promptDialog('Renommer', 'Nom', a.name); if (n) { a.name = n; await updateAsset(a); this.render(); } });
    item('Changer de catégorie', () => this.moveDialog(a));
    item('Supprimer', async () => {
      if (await confirmDialog('Supprimer de la bibliothèque ?', `« ${a.name} » sera retiré de la bibliothèque. Les pages qui l'utilisent déjà ne changent pas.`, { okLabel: 'Supprimer', danger: true })) {
        await deleteAsset(a); await this.refresh();
      }
    });
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.top = Math.min(window.innerHeight - 200, r.bottom + 4) + 'px';
    menu.style.left = Math.max(8, Math.min(window.innerWidth - 220, r.left - 160)) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', onDoc, true), 0);
  }

  moveDialog(a) {
    const sel = el('select', { class: 'input' });
    for (const [id, label] of ASSET_CATEGORIES) sel.append(el('option', { value: id, selected: id === a.category }, label));
    const group = el('input', { class: 'input', value: a.group || '', placeholder: 'Nom du personnage', list: 'char-names' });
    const dl = el('datalist', { id: 'char-names' }, ...this.groupNames().map(n => el('option', { value: n })));
    modal({
      title: 'Changer de catégorie',
      body: el('div', {}, el('label', { class: 'field' }, el('span', {}, 'Catégorie'), sel), el('label', { class: 'field' }, el('span', {}, 'Personnage (si c\'est un personnage)'), group), dl),
      actions: [{ label: 'Annuler', value: null }, {
        label: 'Enregistrer', primary: true, onClick: async () => {
          a.category = sel.value; a.group = sel.value === 'personnage' ? group.value.trim() : '';
          await updateAsset(a); this.category = a.category; this.render();
        },
      }],
    });
  }

  groupNames() {
    return [...new Set(this.assets.filter(a => a.category === 'personnage' && a.group).map(a => a.group))];
  }

  async renameGroup(g, list) {
    const n = await promptDialog('Renommer le personnage', 'Nom', g === 'Sans nom' ? '' : g);
    if (!n) return;
    for (const a of list) { a.group = n; await updateAsset(a); }
    this.render();
  }

  async newCharacter() {
    const name = await promptDialog('Nouveau personnage', 'Nom du personnage', '', { okLabel: 'Choisir ses images' });
    if (!name) return;
    if (this.groupNames().includes(name)) toast(`${name} existe déjà : les images seront ajoutées à ses poses.`);
    await this.importTo('personnage', name);
  }

  async importTo(category, group) {
    const files = await pickFiles({ accept: 'image/*', multiple: true });
    if (!files.length) return;
    let n = 0;
    for (const f of files) {
      try {
        const bmp = await decodeImage(f);
        const canvas = fitImageSource(bmp, 2000);
        if (bmp.close) bmp.close();
        await addAsset({ canvas, name: f.name.replace(/\.[^.]+$/, '').slice(0, 40), category, group });
        n++;
      } catch (e) {
        console.error(e);
        toast(`Impossible d'ouvrir « ${f.name} ».`, { type: 'error' });
      }
    }
    this.category = category;
    await this.refresh();
    if (n) toast(n > 1 ? `${n} images ajoutées à la bibliothèque` : 'Image ajoutée à la bibliothèque');
  }

  async insertAssetById(id, at) {
    if (!this.assets.length) this.assets = await listAssets();
    const a = this.assets.find(x => x.id === id);
    if (a) await this.insertAsset(a, at);
  }

  async insertAsset(a, at) {
    const ed = this.ed;
    try {
      const canvas = await assetCanvas(a);
      const layer = rasterLayer({ kind: 'image', name: a.group ? `${a.group} – ${a.name}` : a.name, canvas });
      const panel = ed.tool === 'panels' && ed.panelSel ? ed.page.panels.find(p => p.id === ed.panelSel) : (at ? ed.panelAt(at) : null);
      const P = ed.project;
      const ar = canvas.width / canvas.height;
      if (a.category === 'decor' && panel) {
        ed.fitIntoPanel(layer, panel);
      } else {
        // Personnages et objets : taille raisonnable, posés dans la case ou au centre.
        const box = panel || { x: 0, y: 0, w: P.w, h: P.h };
        let h = box.h * (panel ? 0.85 : 0.45), w = h * ar;
        if (w > box.w * 0.9) { w = box.w * 0.9; h = w / ar; }
        layer.w = Math.round(w); layer.h = Math.round(h);
        const cx = at ? at.x : box.x + box.w / 2;
        const cy = at ? at.y : box.y + box.h - h / 2 - (panel ? 0 : box.h * 0.1);
        layer.x = Math.round(cx - w / 2); layer.y = Math.round(at ? cy - h / 2 : cy - h / 2);
        if (panel) { layer.clip = panel.id; layer.y = Math.round(panel.y + panel.h - h); }
      }
      ed.addLayer(layer, ed.insertIndexForRaster(), 'Poser depuis la bibliothèque');
      if (ed.tool !== 'select') ed.setTool('select');
      ed.closeSheets();
      toast(`« ${a.name} » posé sur la page`);
    } catch (e) {
      console.error(e);
      toast('Impossible de poser cette image.', { type: 'error' });
    }
  }

  async addFromLayer(l) {
    const src = rasterSource(l);
    const copy = createCanvas(src.width, src.height);
    ctx2d(copy).drawImage(src, 0, 0);
    const t = trimTransparent(copy);
    if (!t) { toast('Ce calque est vide.'); return; }
    const name = el('input', { class: 'input', value: l.name.replace(/^(Encrage|Contours) – /, '') });
    const sel = el('select', { class: 'input' });
    for (const [id, label] of ASSET_CATEGORIES) sel.append(el('option', { value: id, selected: id === 'personnage' }, label));
    const group = el('input', { class: 'input', placeholder: 'Ex. : Awa, Moussa, le chef du village', list: 'char-names-add' });
    const dl = el('datalist', { id: 'char-names-add' }, ...this.groupNames().map(n => el('option', { value: n })));
    const groupField = el('label', { class: 'field' }, el('span', {}, 'Personnage'), group);
    sel.addEventListener('change', () => { groupField.style.display = sel.value === 'personnage' ? '' : 'none'; });
    modal({
      title: 'Ajouter à la bibliothèque',
      body: el('div', {},
        el('label', { class: 'field' }, el('span', {}, 'Nom de l\'image (pose, expression…)'), name),
        el('label', { class: 'field' }, el('span', {}, 'Catégorie'), sel),
        groupField, dl,
        el('p', { class: 'hint' }, 'Les effets et la transparence sont conservés. Tu retrouveras cette image dans toutes tes BD.')),
      actions: [{ label: 'Annuler', value: null }, {
        label: 'Ajouter', primary: true, onClick: async () => {
          try {
            await addAsset({ canvas: t.canvas, name: name.value.trim() || 'Image', category: sel.value, group: sel.value === 'personnage' ? group.value.trim() : '' });
            this.category = sel.value;
            if (this.ed.leftTab === 'library') await this.refresh(); else this.assets = await listAssets();
            toast('Ajouté à la bibliothèque', { type: 'success' });
          } catch (e) {
            console.error(e);
            toast('Ajout impossible : espace de stockage plein ?', { type: 'error' });
            return false;
          }
        },
      }],
    });
  }

  async importFont() {
    const files = await pickFiles({ accept: '.ttf,.otf,.woff,.woff2,font/*', multiple: true });
    for (const f of files) {
      try {
        const rec = await addFont(f);
        fontsCache.push(rec);
        toast(`Police « ${rec.family} » ajoutée. Choisis-la dans les réglages d'une bulle.`, { type: 'success', duration: 4000 });
      } catch (e) {
        console.error(e);
        toast(`« ${f.name} » n'est pas une police lisible (TTF, OTF ou WOFF).`, { type: 'error' });
      }
    }
    this.ed.refreshProps();
  }
}
