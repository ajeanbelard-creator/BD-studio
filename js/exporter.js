// Exports : image PNG, album PDF, archive d'images, découpe Webtoon, fichier projet.
import { renderPageToCanvas, renderPage } from './render.js';
import { canvasToBlob, createCanvas, ctx2d, downloadBlob, safeFileName } from './util.js';
import { FORMATS, QUALITIES } from './model.js';
import { makePdf } from './pdf.js';
import { makeZip } from './zip.js';
import { exportProjectFile } from './store.js';

const nextFrame = () => new Promise(r => setTimeout(r, 0));

export async function exportPagePNG(project, page, index, scale = 1) {
  const c = renderPageToCanvas(page, project, scale);
  const blob = await canvasToBlob(c, 'image/png');
  downloadBlob(blob, `${safeFileName(project.name)}-page-${index + 1}.png`);
}

function pageSizePt(project) {
  const f = FORMATS[project.format];
  if (f && f.mm) return { w: f.mm[0] / 25.4 * 72, h: f.mm[1] / 25.4 * 72 };
  const factor = (QUALITIES[project.quality] || QUALITIES.standard).factor;
  return { w: project.w / factor / 150 * 72, h: project.h / factor / 150 * 72 };
}

export async function exportPDF(project, pages, scale = 1, onProgress) {
  const size = pageSizePt(project);
  const out = [];
  for (let i = 0; i < pages.length; i++) {
    onProgress && onProgress(i, pages.length);
    await nextFrame();
    const c = renderPageToCanvas(pages[i], project, scale);
    const blob = await canvasToBlob(c, 'image/jpeg', 0.93);
    out.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), pxW: c.width, pxH: c.height, ptW: size.w, ptH: size.h });
  }
  const pdf = makePdf(out);
  downloadBlob(pdf, `${safeFileName(project.name)}.pdf`);
}

export async function exportImagesZip(project, pages, scale = 1, onProgress) {
  const files = [];
  for (let i = 0; i < pages.length; i++) {
    onProgress && onProgress(i, pages.length);
    await nextFrame();
    const c = renderPageToCanvas(pages[i], project, scale);
    files.push({ name: `page-${String(i + 1).padStart(2, '0')}.png`, data: await canvasToBlob(c, 'image/png') });
  }
  downloadBlob(await makeZip(files), `${safeFileName(project.name)}-pages.zip`);
}

// Découpe en tranches de 800 × 1280 px, le format demandé par les plateformes Webtoon.
export async function exportWebtoon(project, pages, onProgress, { width = 800, sliceH = 1280, gap = 0 } = {}) {
  const k = width / project.w;
  const pageH = project.h * k;
  const totalH = pages.length * pageH + gap * (pages.length - 1);
  const slices = Math.ceil(totalH / sliceH);
  const files = [];
  for (let s = 0; s < slices; s++) {
    onProgress && onProgress(s, slices);
    await nextFrame();
    const top = s * sliceH;
    const h = Math.min(sliceH, Math.ceil(totalH - top));
    const c = createCanvas(width, h);
    const cx = ctx2d(c);
    cx.fillStyle = '#ffffff';
    cx.fillRect(0, 0, width, h);
    pages.forEach((page, i) => {
      const py = i * (pageH + gap);
      if (py + pageH < top || py > top + h) return;
      cx.save();
      cx.translate(0, py - top);
      cx.scale(k, k);
      renderPage(cx, page, project);
      cx.restore();
    });
    files.push({ name: `webtoon-${String(s + 1).padStart(3, '0')}.jpg`, data: await canvasToBlob(c, 'image/jpeg', 0.92) });
  }
  downloadBlob(await makeZip(files), `${safeFileName(project.name)}-webtoon.zip`);
  return slices;
}

export async function exportProject(project, pages) {
  const blob = await exportProjectFile(project, pages);
  downloadBlob(blob, `${safeFileName(project.name)}.bdstudio`);
}
