// Point d'entrée : chargement des polices, navigation entre l'accueil et l'éditeur.
import { $, toast } from './util.js';
import { renderHome } from './home.js';
import { Editor } from './editor.js';
import { loadProject } from './store.js';
import { requestPersistence } from './db.js';
import { initImportedFonts } from './library.js';

const app = $('#app');
let editor = null;

async function loadFonts() {
  const faces = ['400 20px "Comic Relief"', '700 20px "Comic Relief"', '400 20px "Anton"', '400 20px "Archivo Black"'];
  try { await Promise.all(faces.map(f => document.fonts.load(f))); } catch { /* polices de secours */ }
  await initImportedFonts();
}

function route() {
  const m = location.hash.match(/^#\/bd\/([\w-]+)/);
  if (m) openProject(m[1]);
  else showHome();
}

async function showHome() {
  if (editor) { const e = editor; editor = null; await e.exit().catch(() => {}); }
  document.title = 'BD Studio';
  await renderHome(app, { onOpen: id => { location.hash = `#/bd/${id}`; } });
}

async function openProject(id) {
  if (editor && editor.project.id === id) return;
  if (editor) { const e = editor; editor = null; await e.exit().catch(() => {}); }
  app.className = 'loading';
  app.innerHTML = '<p class="loading-msg">Ouverture de la BD…</p>';
  try {
    const { project, pages } = await loadProject(id);
    if (!pages.length) throw new Error('Cette BD ne contient aucune page');
    document.title = `${project.name} – BD Studio`;
    editor = new Editor(app, {
      project, pages,
      onExit: () => { editor = null; if (location.hash) location.hash = ''; },
    });
    window.__editor = editor;
  } catch (e) {
    console.error(e);
    toast(e.message || 'Impossible d\'ouvrir cette BD', { type: 'error' });
    location.hash = '';
  }
}

window.addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && editor) editor.save();
});
window.addEventListener('beforeunload', (e) => {
  if (editor && editor.saveState !== 'saved') { editor.save(); e.preventDefault(); e.returnValue = ''; }
});

(async function start() {
  await loadFonts();
  requestPersistence();
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
})();
