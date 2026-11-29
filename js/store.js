// Sauvegarde et chargement des projets, de la bibliothèque et des polices.
import { db } from './db.js';
import { uid, canvasToBlob, blobToCanvas, createCanvas, ctx2d } from './util.js';
import { serializeLayer, markCanvas } from './model.js';
import { pageThumbnail } from './render.js';
import { makeZip, readZip } from './zip.js';

// ---------- Projets ----------
export async function listProjects() {
  const list = await db.getAll('projects');
  return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

function rasterKey(projectId, canvas) {
  if (!canvas._uid) canvas._uid = uid('cv');
  return `${projectId}:r:${canvas._uid}`;
}

function serializePage(page, projectId) {
  return {
    id: page.id,
    projectId,
    bg: page.bg,
    gutter: page.gutter,
    frame: page.frame,
    panels: page.panels,
    layers: page.layers.map(l => {
      const o = serializeLayer(l);
      if (l.type === 'raster') { o.pw = l.canvas.width; o.ph = l.canvas.height; }
      return o;
    }),
  };
}

let saving = Promise.resolve();

export function saveProject(project, pages) {
  saving = saving.then(() => doSave(project, pages)).catch(e => { console.error(e); throw e; });
  return saving;
}

async function doSave(project, pages) {
  const entries = [];
  const cleared = [];
  for (const page of pages) {
    for (const l of page.layers) {
      if (l.type !== 'raster') continue;
      const c = l.canvas;
      const key = rasterKey(project.id, c);
      if (c._dirty || c._blobKey !== key) {
        const v = c._v;
        const blob = await canvasToBlob(c);
        entries.push({ store: 'blobs', value: blob, key });
        c._blobKey = key;
        cleared.push([c, v]);
      }
    }
  }
  for (const page of pages) entries.push({ store: 'pages', value: serializePage(page, project.id) });
  project.pageIds = pages.map(p => p.id);
  project.updatedAt = Date.now();
  try {
    const thumb = pageThumbnail(pages[0], project, 240);
    const tb = await canvasToBlob(thumb, 'image/jpeg', 0.82);
    entries.push({ store: 'blobs', value: tb, key: `${project.id}:thumb` });
    project.thumbKey = `${project.id}:thumb`;
  } catch { /* vignette facultative */ }
  entries.push({ store: 'projects', value: { ...project } });
  await db.putMany(entries);
  for (const [c, v] of cleared) if (c._v === v) c._dirty = false;
  // Supprime les pages retirées.
  const stored = await db.pagesOf(project.id);
  const keep = new Set(project.pageIds);
  const gone = stored.filter(p => !keep.has(p.id)).map(p => ({ store: 'pages', key: p.id }));
  if (gone.length) await db.delMany(gone);
}

async function layerFromRecord(rec) {
  const l = { ...rec };
  delete l.blob; delete l.pw; delete l.ph;
  if (rec.type === 'raster') {
    let canvas = null;
    if (rec.blob) {
      const blob = await db.get('blobs', rec.blob);
      if (blob) {
        try { canvas = await blobToCanvas(blob); } catch { canvas = null; }
      }
    }
    if (!canvas) canvas = createCanvas(rec.pw || rec.w, rec.ph || rec.h);
    if (rec.blob) {
      canvas._blobKey = rec.blob;
      canvas._uid = rec.blob.split(':r:')[1];
    }
    canvas._v = 1;
    canvas._dirty = !rec.blob;
    l.canvas = canvas;
  }
  return l;
}

export async function loadProject(id) {
  const project = await db.get('projects', id);
  if (!project) throw new Error('Projet introuvable');
  const recs = await db.pagesOf(id);
  const byId = new Map(recs.map(r => [r.id, r]));
  const ordered = (project.pageIds || []).map(pid => byId.get(pid)).filter(Boolean);
  const pages = [];
  for (const r of ordered) {
    const layers = [];
    for (const lr of r.layers) layers.push(await layerFromRecord(lr));
    pages.push({ id: r.id, projectId: id, bg: r.bg, gutter: r.gutter, frame: r.frame, panels: r.panels, layers });
  }
  // Nettoyage des images qui ne servent plus.
  try {
    const used = new Set();
    for (const p of pages) for (const l of p.layers) if (l.type === 'raster' && l.canvas._blobKey) used.add(l.canvas._blobKey);
    const keys = await db.blobKeys();
    const orphan = keys.filter(k => typeof k === 'string' && k.startsWith(id + ':r:') && !used.has(k));
    if (orphan.length) await db.delMany(orphan.map(k => ({ store: 'blobs', key: k })));
  } catch { /* nettoyage facultatif */ }
  return { project, pages };
}

export async function deleteProject(id) {
  const recs = await db.pagesOf(id);
  const keys = (await db.blobKeys()).filter(k => typeof k === 'string' && k.startsWith(id + ':'));
  await db.delMany([
    ...recs.map(r => ({ store: 'pages', key: r.id })),
    ...keys.map(k => ({ store: 'blobs', key: k })),
    { store: 'projects', key: id },
  ]);
}

export async function renameProject(id, name) {
  const p = await db.get('projects', id);
  if (!p) return;
  p.name = name;
  p.updatedAt = Date.now();
  await db.put('projects', p);
}

export async function getBlob(key) {
  return key ? db.get('blobs', key) : null;
}

// ---------- Fichier projet (.bdstudio) ----------
export async function exportProjectFile(project, pages) {
  const files = [];
  const manifest = {
    app: 'bd-studio', version: 1,
    project: { ...project, thumbKey: undefined },
    pages: [],
  };
  let n = 0;
  for (const page of pages) {
    const sp = serializePage(page, project.id);
    sp.layers = await Promise.all(page.layers.map(async (l, i) => {
      const o = sp.layers[i];
      if (l.type === 'raster') {
        const name = `images/${++n}.png`;
        files.push({ name, data: await canvasToBlob(l.canvas) });
        o.blob = name;
      }
      return o;
    }));
    manifest.pages.push(sp);
  }
  files.unshift({ name: 'projet.json', data: JSON.stringify(manifest) });
  return makeZip(files);
}

export async function importProjectFile(blob, { rename } = {}) {
  const files = await readZip(blob);
  const json = files.get('projet.json');
  if (!json) throw new Error('Ce fichier ne contient pas de projet BD Studio');
  const manifest = JSON.parse(new TextDecoder().decode(json));
  const project = { ...manifest.project, id: uid('pj'), createdAt: Date.now(), updatedAt: Date.now() };
  if (rename) project.name = rename;
  const pages = [];
  for (const sp of manifest.pages) {
    const idMap = {};
    const panels = (sp.panels || []).map(p => { const id = uid('pn'); idMap[p.id] = id; return { ...p, id }; });
    const layers = [];
    for (const lr of sp.layers) {
      const l = { ...lr, id: uid('ly') };
      if (l.clip) l.clip = idMap[l.clip] || null;
      delete l.blob; delete l.pw; delete l.ph;
      if (lr.type === 'raster') {
        const data = lr.blob && files.get(lr.blob);
        let canvas;
        if (data) canvas = await blobToCanvas(new Blob([data], { type: 'image/png' }));
        else canvas = createCanvas(lr.pw || lr.w, lr.ph || lr.h);
        l.canvas = markCanvas(canvas);
      }
      layers.push(l);
    }
    pages.push({ id: uid('pg'), projectId: project.id, bg: sp.bg, gutter: sp.gutter, frame: sp.frame, panels, layers });
  }
  project.pageIds = pages.map(p => p.id);
  await saveProject(project, pages);
  return project;
}

export async function duplicateProject(id) {
  const { project, pages } = await loadProject(id);
  const file = await exportProjectFile(project, pages);
  return importProjectFile(file, { rename: project.name + ' (copie)' });
}

// ---------- Bibliothèque ----------
export const ASSET_CATEGORIES = [
  ['personnage', 'Personnages'],
  ['decor', 'Décors'],
  ['objet', 'Objets'],
  ['autre', 'Autres'],
];

export async function listAssets() {
  const all = await db.getAll('assets');
  return all.filter(a => a.category !== 'font').sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export async function addAsset({ canvas, name, category = 'autre', group = '' }) {
  const id = uid('as');
  const blob = await canvasToBlob(canvas);
  const k = Math.min(1, 200 / Math.max(canvas.width, canvas.height));
  const t = createCanvas(canvas.width * k, canvas.height * k);
  ctx2d(t).drawImage(canvas, 0, 0, t.width, t.height);
  const thumb = await canvasToBlob(t);
  const asset = { id, name: name || 'Image', category, group, blobKey: `asset:${id}`, thumbKey: `asset:${id}:thumb`, w: canvas.width, h: canvas.height, createdAt: Date.now() };
  await db.putMany([
    { store: 'blobs', value: blob, key: asset.blobKey },
    { store: 'blobs', value: thumb, key: asset.thumbKey },
    { store: 'assets', value: asset },
  ]);
  return asset;
}

export async function updateAsset(asset) {
  await db.put('assets', asset);
}

export async function deleteAsset(asset) {
  await db.delMany([
    { store: 'assets', key: asset.id },
    { store: 'blobs', key: asset.blobKey },
    { store: 'blobs', key: asset.thumbKey },
  ]);
}

export async function assetCanvas(asset) {
  const blob = await db.get('blobs', asset.blobKey);
  if (!blob) throw new Error('Image de la bibliothèque introuvable');
  return blobToCanvas(blob);
}

// ---------- Polices importées ----------
export async function listFonts() {
  const all = await db.getAll('assets');
  return all.filter(a => a.category === 'font');
}

export async function addFont(file) {
  const buf = await file.arrayBuffer();
  const family = file.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]+/g, ' ').trim() || 'Police';
  const face = new FontFace(family, buf);
  await face.load();
  document.fonts.add(face);
  const id = uid('ft');
  const rec = { id, category: 'font', family, name: file.name, blobKey: `font:${id}`, createdAt: Date.now() };
  await db.putMany([
    { store: 'blobs', value: new Blob([buf]), key: rec.blobKey },
    { store: 'assets', value: rec },
  ]);
  return rec;
}

export async function loadImportedFonts() {
  const fonts = await listFonts();
  for (const f of fonts) {
    try {
      const blob = await db.get('blobs', f.blobKey);
      if (!blob) continue;
      const face = new FontFace(f.family, await blob.arrayBuffer());
      await face.load();
      document.fonts.add(face);
    } catch (e) { console.warn('Police non chargée', f.family, e); }
  }
  return fonts;
}
