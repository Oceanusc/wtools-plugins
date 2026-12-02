import * as pdfjs from './vendor/pdf.min.js';
import { WorkerMessageHandler } from './vendor/pdf.worker.min.js';
import { textLines, parseInvoice, pause } from './invoice.js';

globalThis.pdfjsWorker = { WorkerMessageHandler };
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.js', import.meta.url).href;
const { PDFDocument, degrees, rgb } = window.PDFLib;
const MAX_PAGES = 500;
const documentOptions = data => ({
  data, isEvalSupported: false, useSystemFonts: true, stopAtErrors: true,
  cMapUrl: new URL('./vendor/cmaps/', import.meta.url).href, cMapPacked: true,
  standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href,
});
export async function openFile(file) {
  if (!/\.pdf$/i.test(file.name)) throw new Error('仅支持 PDF 文件。');
  if (!file.size) throw new Error('文件为空。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let pdf;
  try {
    // Reject encryption before PDF.js can wait for an interactive password callback.
    await PDFDocument.load(bytes, { updateMetadata: false });
    pdf = await pdfjs.getDocument(documentOptions(bytes.slice())).promise;
    if (pdf.numPages > MAX_PAGES) throw new Error('单个文件最多支持 500 页，请先拆分。');
    const page = await pdf.getPage(1), content = await page.getTextContent();
    const lines = textLines(content, page.getViewport({ scale: 1 }), pdfjs.Util.transform);
    return { id: crypto.randomUUID(), file, name: file.name, bytes, pdf, pages: pdf.numPages, hasText: lines.length > 0, info: parseInvoice(lines) };
  } catch (error) {
    await pdf?.destroy();
    if (/password|encrypt/i.test(error.name + error.message)) throw new Error('暂不支持加密 PDF，请先解除加密。');
    throw new Error(error.message || 'PDF 无法读取。');
  }
}
export async function renderPage(pdf, number, maxPixels = 2000000) {
  const page = await pdf.getPage(number), base = page.getViewport({ scale: 1 });
  const scale = Math.min(1.6, Math.sqrt(maxPixels / (base.width * base.height)), 4096 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale }), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width)); canvas.height = Math.max(1, Math.ceil(viewport.height));
  try { await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#ffffff' }).promise; return canvas; }
  catch (error) { canvas.width = canvas.height = 1; throw error; }
}
export async function renderBytes(bytes) {
  const pdf = await pdfjs.getDocument(documentOptions(bytes.slice())).promise;
  try { return await renderPage(pdf, 1); } finally { await pdf.destroy(); }
}
export function pageEntries(items) {
  return items.flatMap(item => Array.from({ length: item.pages }, (_, index) => ({ item, index })));
}
export async function merge(items, options, context, sheetOnly = null) {
  const all = pageEntries(items), capacity = options.rows * options.columns;
  if (!all.length) throw new Error('请先添加发票。');
  if (all.length > MAX_PAGES) throw new Error('单次最多处理 500 页，请减少队列中的文件。');
  const entries = sheetOnly === null ? all : all.slice(sheetOnly * capacity, (sheetOnly + 1) * capacity);
  const output = await PDFDocument.create(), sources = new Map();
  const [width, height] = options.orientation === 'landscape' ? [841.89, 595.28] : [595.28, 841.89];
  const margin = 22, gap = 16;
  const cellWidth = (width - margin * 2) / options.columns, cellHeight = (height - margin * 2) / options.rows;
  let target;
  for (let i = 0; i < entries.length; i++) {
    context.check();
    if (i % capacity === 0) {
      target = output.addPage([width, height]);
      if (options.cutLines) {
        for (let row = 1; row < options.rows; row++) {
          const y = height - margin - row * cellHeight;
          target.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: .5, color: rgb(.65, .65, .65), dashArray: [3, 3] });
        }
        for (let col = 1; col < options.columns; col++) {
          const x = margin + col * cellWidth;
          target.drawLine({ start: { x, y: margin }, end: { x, y: height - margin }, thickness: .5, color: rgb(.65, .65, .65), dashArray: [3, 3] });
        }
      }
    }
    const { item, index } = entries[i];
    if (!sources.has(item.id)) sources.set(item.id, await PDFDocument.load(item.bytes, { updateMetadata: false }));
    const source = sources.get(item.id).getPage(index), box = source.getCropBox();
    const embedded = await output.embedPage(source, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
    const rotation = ((source.getRotation().angle % 360) + 360) % 360;
    const swapped = rotation === 90 || rotation === 270;
    const contentWidth = swapped ? embedded.height : embedded.width, contentHeight = swapped ? embedded.width : embedded.height;
    const scale = Math.min((cellWidth - gap) / contentWidth, (cellHeight - gap) / contentHeight);
    const slot = i % capacity, col = slot % options.columns, row = Math.floor(slot / options.columns);
    const left = margin + col * cellWidth + (cellWidth - contentWidth * scale) / 2;
    const bottom = height - margin - (row + 1) * cellHeight + (cellHeight - contentHeight * scale) / 2;
    // PDF rotation is clockwise; translate into the cell before drawing the rotated form.
    let x = left, y = bottom;
    if (rotation === 90) y += contentHeight * scale;
    else if (rotation === 180) { x += contentWidth * scale; y += contentHeight * scale; }
    else if (rotation === 270) x += contentWidth * scale;
    target.drawPage(embedded, { x, y, xScale: scale, yScale: scale, rotate: degrees(-rotation) });
    if (options.border) target.drawRectangle({ x: left, y: bottom, width: contentWidth * scale, height: contentHeight * scale, borderWidth: .5, borderColor: rgb(.7, .7, .7) });
    context.progress(i + 1, entries.length); await pause();
  }
  context.check();
  const bytes = await output.save(); context.check(); return bytes;
}
export async function archive(plan, context) {
  const zip = new window.JSZip();
  for (let i = 0; i < plan.length; i++) {
    context.check(); zip.file(plan[i].path, plan[i].item.bytes); context.progress(i + 1, plan.length); await pause();
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, meta => { context.check(); context.progress(meta.percent, 100); });
  context.check(); return blob;
}
