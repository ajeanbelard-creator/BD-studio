// Accueil : créer une BD, retrouver ses projets.
import { el, ICONS, modal, toast, promptDialog, confirmDialog, formatDate, pickFiles } from './util.js';
import { FORMATS, QUALITIES, TEMPLATES, newProject, defaultTemplateFor, layoutPanels } from './model.js';
import { listProjects, saveProject, deleteProject, renameProject, duplicateProject, importProjectFile, getBlob, loadProject } from './store.js';
import { exportProject } from './exporter.js';

export async function renderHome(root, { onOpen }) {
  root.className = 'home';
  root.innerHTML = '';
  const urls = [];

  const hero = el('section', { class: 'hero', 'aria-labelledby': 'hero-title' },
    el('div', { class: 'hero-page' },
      el('div', { class: 'hp hp-title' },
        el('h1', { id: 'hero-title' }, 'BD Studio'),
        el('p', { class: 'hero-lead' }, 'Importe tes dessins, décalque-les, monte tes planches et publie ta bande dessinée. Sur ordinateur, tablette ou téléphone.')),
      el('div', { class: 'hp hp-bubble' },
        el('div', { class: 'hero-bubble' }, 'Et si ta prochaine page commençait ici ?')),
      el('div', { class: 'hp hp-cta' },
        el('button', { class: 'btn btn-primary btn-lg', onclick: () => newProjectDialog(onOpen) }, el('span', { html: ICONS.plus }), 'Créer une BD'),
        el('button', { class: 'btn btn-ghost', onclick: () => importDialog(onOpen) }, el('span', { html: ICONS.upload }), 'Ouvrir une sauvegarde')),
      el('div', { class: 'hp hp-feat' },
        el('h2', {}, 'Ce que tu peux faire'),
        el('ul', {},
          el('li', {}, 'Transformer une photo de dessin papier en traits nets'),
          el('li', {}, 'Décalquer n\'importe quelle image à la plume'),
          el('li', {}, 'Garder tes personnages et leurs poses d\'une BD à l\'autre'),
          el('li', {}, 'Exporter en PDF, en images ou pour Webtoon'))),
    ));

  const shelf = el('section', { class: 'shelf', 'aria-labelledby': 'shelf-title' },
    el('div', { class: 'shelf-head' }, el('h2', { id: 'shelf-title' }, 'Mes BD')));
  const grid = el('div', { class: 'covers' });
  shelf.append(grid);
  root.append(hero, shelf,
    el('footer', { class: 'home-foot' },
      window.BD_PREVIEW ? el('p', { class: 'preview-note' }, 'Aperçu dans Claude : les exports (PDF, images, sauvegarde) et l\'enregistrement durable fonctionnent dans la version mise en ligne de BD Studio, pas dans cet aperçu.') : null,
      el('p', {}, 'Tes BD sont enregistrées dans ce navigateur, sur cet appareil, et l\'appli fonctionne même sans connexion. Pense à exporter une sauvegarde de temps en temps.')));

  async function fill() {
    for (const u of urls) URL.revokeObjectURL(u);
    urls.length = 0;
    grid.innerHTML = '';
    let projects = [];
    try { projects = await listProjects(); } catch (e) { console.error(e); }
    if (!projects.length) {
      grid.append(el('div', { class: 'shelf-empty' },
        el('p', {}, 'Ton étagère est vide.'),
        el('p', { class: 'hint' }, 'Crée ta première BD : choisis un format, une disposition de cases, puis importe tes dessins.'),
        el('button', { class: 'btn btn-primary', onclick: () => newProjectDialog(onOpen) }, el('span', { html: ICONS.plus }), 'Créer une BD')));
      return;
    }
    for (const p of projects) {
      const img = el('img', { alt: '' });
      getBlob(p.thumbKey).then(b => { if (b) { const u = URL.createObjectURL(b); urls.push(u); img.src = u; } });
      const ratio = (p.h / p.w).toFixed(4);
      grid.append(el('article', { class: 'cover' },
        el('button', { class: 'cover-img', style: { aspectRatio: `${p.w} / ${p.h}`, '--r': ratio }, 'aria-label': `Ouvrir ${p.name}`, onclick: () => onOpen(p.id) }, img),
        el('div', { class: 'cover-meta' },
          el('div', {},
            el('h3', {}, p.name),
            el('p', {}, `${(p.pageIds || []).length} page${(p.pageIds || []).length > 1 ? 's' : ''}, modifiée le ${formatDate(p.updatedAt)}`)),
          el('button', { class: 'icon-btn', 'aria-label': `Options de ${p.name}`, html: ICONS.more, onclick: (e) => projectMenu(p, e.currentTarget) }))));
    }
  }

  function projectMenu(p, anchor) {
    const menu = el('div', { class: 'menu', role: 'menu' });
    const close = () => { menu.remove(); document.removeEventListener('pointerdown', onDoc, true); };
    const onDoc = (e) => { if (!menu.contains(e.target)) close(); };
    const item = (label, fn) => menu.append(el('button', { role: 'menuitem', onclick: () => { close(); fn(); } }, label));
    item('Ouvrir', () => onOpen(p.id));
    item('Renommer', async () => { const n = await promptDialog('Renommer la BD', 'Titre', p.name); if (n) { await renameProject(p.id, n); fill(); } });
    item('Dupliquer', async () => { try { await duplicateProject(p.id); toast('BD dupliquée'); fill(); } catch (e) { toast('Duplication impossible : ' + e.message, { type: 'error' }); } });
    item('Exporter la sauvegarde', async () => { try { const { project, pages } = await loadProject(p.id); await exportProject(project, pages); } catch (e) { toast('Export impossible : ' + e.message, { type: 'error' }); } });
    item('Supprimer', async () => {
      if (await confirmDialog('Supprimer cette BD ?', `« ${p.name} » et toutes ses pages seront supprimées de cet appareil. Exporte une sauvegarde avant si tu veux la garder.`, { okLabel: 'Supprimer', danger: true })) {
        await deleteProject(p.id); toast('BD supprimée'); fill();
      }
    });
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.top = Math.min(window.innerHeight - 240, r.bottom + 4) + 'px';
    menu.style.left = Math.max(8, Math.min(window.innerWidth - 230, r.right - 220)) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', onDoc, true), 0);
  }

  await fill();
}

async function importDialog(onOpen) {
  const files = await pickFiles({ accept: '.bdstudio,.zip,application/zip', multiple: false });
  if (!files.length) return;
  try {
    const project = await importProjectFile(files[0]);
    toast(`« ${project.name} » ouverte`, { type: 'success' });
    onOpen(project.id);
  } catch (e) {
    console.error(e);
    toast(e.message || 'Ce fichier n\'a pas pu être ouvert.', { type: 'error', duration: 5000 });
  }
}

function formatPreview(f) {
  const k = 54 / Math.max(f.w, f.h);
  return el('span', { class: 'fmt-shape', style: { width: Math.round(f.w * k) + 'px', height: Math.round(f.h * k) + 'px' } });
}

export function newProjectDialog(onOpen) {
  let format = 'a4', quality = 'standard', rtl = false, template = null;
  const name = el('input', { class: 'input', value: 'Ma bande dessinée', 'aria-label': 'Titre' });
  const fmtGrid = el('div', { class: 'fmt-grid', role: 'radiogroup', 'aria-label': 'Format' });
  const tplWrap = el('div', {});
  const renderTemplates = () => {
    const f = FORMATS[format];
    const cur = template || defaultTemplateFor(format);
    tplWrap.innerHTML = '';
    const grid = el('div', { class: 'template-grid' });
    const w = 40, h = Math.max(16, Math.min(90, Math.round(40 * f.h / f.w)));
    for (const t of TEMPLATES) {
      const panels = layoutPanels(t.id, 600, 600 * h / w, 18);
      const k = w / 600;
      const svg = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" class="tp-page"/>${panels.map(p => `<rect x="${(p.x * k).toFixed(1)}" y="${(p.y * k).toFixed(1)}" width="${(p.w * k).toFixed(1)}" height="${(p.h * k).toFixed(1)}"/>`).join('')}</svg>`;
      grid.append(el('button', {
        class: 'template' + (t.id === cur ? ' on' : ''), 'aria-pressed': t.id === cur ? 'true' : 'false',
        onclick: () => { template = t.id; renderTemplates(); },
      }, el('span', { html: svg }), el('span', {}, t.name)));
    }
    tplWrap.append(grid);
  };
  for (const [id, f] of Object.entries(FORMATS)) {
    fmtGrid.append(el('button', {
      class: 'fmt' + (id === format ? ' on' : ''), role: 'radio', 'aria-checked': id === format ? 'true' : 'false', dataset: { id },
      onclick: (e) => {
        format = id; template = null;
        for (const b of fmtGrid.children) { b.classList.toggle('on', b.dataset.id === id); b.setAttribute('aria-checked', b.dataset.id === id ? 'true' : 'false'); }
        renderTemplates();
      },
    }, formatPreview(f), el('span', { class: 'fmt-txt' }, el('strong', {}, f.label), el('small', {}, f.hint))));
  }
  renderTemplates();
  const qual = el('select', { class: 'input' }, ...Object.entries(QUALITIES).map(([id, q]) => el('option', { value: id }, q.label)));
  qual.addEventListener('change', () => { quality = qual.value; });
  const dir = el('select', { class: 'input' }, el('option', { value: 'ltr' }, 'De gauche à droite'), el('option', { value: 'rtl' }, 'De droite à gauche (manga)'));
  dir.addEventListener('change', () => { rtl = dir.value === 'rtl'; });

  modal({
    title: 'Nouvelle BD',
    wide: true,
    body: el('div', { class: 'new-project' },
      el('label', { class: 'field' }, el('span', {}, 'Titre'), name),
      el('div', { class: 'field' }, el('span', {}, 'Format'), fmtGrid),
      el('div', { class: 'field' }, el('span', {}, 'Cases de la première page'), tplWrap),
      el('div', { class: 'field-pair' },
        el('label', { class: 'field' }, el('span', {}, 'Qualité'), qual),
        el('label', { class: 'field' }, el('span', {}, 'Sens de lecture'), dir)),
      el('p', { class: 'hint' }, 'La qualité « Impression » donne des pages plus nettes sur papier mais demande plus de mémoire. Sur téléphone, garde « Standard ».')),
    actions: [
      { label: 'Annuler', value: null },
      {
        label: 'Créer la BD', primary: true, onClick: async () => {
          const { project, pages } = newProject({ name: name.value.trim() || 'Ma bande dessinée', format, quality, template: template || defaultTemplateFor(format), rtl });
          try {
            await saveProject(project, pages);
            onOpen(project.id);
          } catch (e) {
            console.error(e);
            toast('Création impossible : le navigateur refuse l\'enregistrement (navigation privée ?).', { type: 'error', duration: 6000 });
            return false;
          }
        },
      },
    ],
  });
}
