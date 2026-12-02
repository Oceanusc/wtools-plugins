import { gradients, defaultBeauty, canvas, normalizedRect, artwork, beautify, toBlob, loadImage, makeDemo } from './renderer.js';
import { listImages, keepImage, removeImage } from './library.js';

const $ = id => document.getElementById(id);
const api = window.wtools;
const key = 'screenshot-settings-v1';
const controlRoute = '/_wtools/screenshot';
const clipboardRoute = '/_wtools/screenshot-clipboard';
const saveRoute = '/_wtools/screenshot-save';
const tools = [
  ['move', '查看 / 拖动', 'hand', 'V'], ['rect', '矩形', 'rect', 'R'],
  ['ellipse', '椭圆', 'ellipse', 'E'], ['arrow', '箭头', 'arrow', 'A'],
  ['pen', '画笔', 'pen', 'P'], ['mosaic', '马赛克', 'mosaic', 'M'],
  ['text', '文字', 'text', 'T'], ['number', '序号', 'number', 'N'], ['crop', '裁剪', 'crop', 'X'],
];
let stored = {};
try {
  const value = api?.dbStorage ? api.dbStorage.getItem(key) : JSON.parse(localStorage.getItem(key));
  if (value && typeof value === 'object') stored = value;
} catch { /* Invalid settings fall back to defaults without changing stored images. */ }
const validColor = value => /^#[\da-f]{6}$/i.test(value);
const bounded = (value, min, max, fallback) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const savedBeauty = stored.beauty || {};
const settings = {
  theme: ['system', 'light', 'dark'].includes(stored.theme) ? stored.theme : 'system',
  delay: [1000, 2000, 3000, 5000].includes(stored.delay) ? stored.delay : 1000,
  defaultTool: tools.some(([id]) => id === stored.defaultTool) ? stored.defaultTool : 'move',
  autoBeauty: stored.autoBeauty === true, doubleClose: stored.doubleClose !== false,
  beauty: {
    ...defaultBeauty, type: ['gradient', 'solid', 'none'].includes(savedBeauty.type) ? savedBeauty.type : 'gradient',
    start: validColor(savedBeauty.start) ? savedBeauty.start : defaultBeauty.start,
    end: validColor(savedBeauty.end) ? savedBeauty.end : defaultBeauty.end,
    padding: bounded(savedBeauty.padding, 0, 160, 48), radius: bounded(savedBeauty.radius, 0, 64, 16),
    shadow: bounded(savedBeauty.shadow, 0, 80, 32), frame: savedBeauty.frame === true,
  },
};
const state = {
  source: null, crop: null, marks: [], tool: settings.defaultTool, color: '#f15c5c', width: 4,
  page: 'editor', beauty: { ...settings.beauty }, beautyEnabled: false, history: [], future: [],
  draft: null, zoom: null, pan: { x: 0, y: 0 }, dirty: false, busy: false, native: false,
  capture: null, gesture: null, generation: 0, libraryGeneration: 0,
};
let toastTimer, drawFrame, libraryUrls = [];
let basePreview = null, view = { width: 1, height: 1, scale: 1 }, entryGeneration = 0;

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use'); use.setAttribute('href', `#i-${name}`); svg.append(use);
  return svg;
}
function notice(message) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4400);
}
async function native(route, op, fields = {}) {
  const response = await fetch(route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, ...fields }) });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || '宿主暂不支持此能力，请使用包含截图扩展的 WTools 0.7.1 或更新版本');
  return result;
}
function applySettings() {
  if (settings.theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = settings.theme;
  $('theme-setting').value = settings.theme; $('delay-setting').value = String(settings.delay);
  $('default-tool').value = settings.defaultTool; $('auto-beauty').checked = settings.autoBeauty;
  $('double-close').checked = settings.doubleClose;
}
function saveSettings() {
  try {
    settings.beauty = { ...state.beauty };
    if (api?.dbStorage) api.dbStorage.setItem(key, settings);
    else localStorage.setItem(key, JSON.stringify(settings));
  } catch { notice('当前设置无法保存到本机，仍可继续编辑'); }
  applySettings();
}
function updateButtons() {
  for (const id of ['pin', 'keep', 'copy', 'save']) $(id).disabled = !state.source || state.busy || (id === 'pin' && !state.native);
  for (const id of ['capture', 'empty-capture', 'delayed']) $(id).disabled = state.busy || !state.native;
  $('undo').disabled = !state.history.length || state.busy;
  $('redo').disabled = !state.future.length || state.busy;
  $('import').disabled = state.busy; $('paste').disabled = state.busy;
}
async function run(action) {
  if (state.busy || state.capture) return;
  state.busy = true; updateButtons();
  try { await action(); } catch (error) { notice(error.message || '操作未完成，请重试'); }
  finally { state.busy = false; updateButtons(); }
}
function ask(id) {
  return new Promise(resolve => {
    const dialog = $(id); dialog.returnValue = 'cancel';
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
    dialog.showModal();
  });
}
async function canReplace() { return !state.dirty || await ask('replace-dialog'); }
function snapshot() { return structuredClone({ crop: state.crop, marks: state.marks, beauty: state.beauty, beautyEnabled: state.beautyEnabled }); }
function checkpoint() {
  state.history.push(snapshot()); if (state.history.length > 60) state.history.shift(); state.future = [];
}
function changed() { state.dirty = true; state.generation++; basePreview = null; updateButtons(); requestDraw(); }
function undo(redo = false) {
  if (!state.source || state.busy || state.capture) return;
  const from = redo ? state.future : state.history, to = redo ? state.history : state.future;
  if (!from.length) return;
  state.gesture = null; state.draft = null;
  to.push(snapshot()); Object.assign(state, from.pop()); syncBeauty(); changed();
}
function setSource(source, name = '截图', beauty = settings.autoBeauty) {
  state.source = source; state.crop = { x: 0, y: 0, w: source.width, h: source.height };
  state.marks = []; state.history = []; state.future = []; state.draft = null; state.gesture = null;
  state.zoom = null; state.pan = { x: 0, y: 0 }; state.beautyEnabled = beauty; state.dirty = true;
  state.name = name; selectTool(settings.defaultTool); selectPage(beauty ? 'beauty' : 'editor'); changed();
  syncBeauty();
}
async function importImage(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('请选择 PNG、JPEG、WebP、BMP、GIF 或 AVIF 图片');
  if (file.size > 48 * 1024 * 1024) throw new Error('图片文件不能超过 48 MiB');
  const image = await loadImage(file);
  if (await canReplace()) setSource(image, file.name || '粘贴图片');
}
function selectPage(page) {
  if (state.capture) return;
  state.page = page;
  document.querySelectorAll('[data-page]').forEach(button => {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    button.title = button.textContent.trim();
  });
  $('workspace').hidden = !['editor', 'beauty'].includes(page);
  $('library-page').hidden = page !== 'library'; $('settings-page').hidden = page !== 'settings';
  $('beauty-panel').hidden = page !== 'beauty';
  $('workspace-title').textContent = page === 'beauty' ? '截图美化' : '截图编辑';
  if (page === 'beauty' && state.source && !state.beautyEnabled) { checkpoint(); state.beautyEnabled = true; changed(); }
  if (page === 'library') renderLibrary();
  else requestDraw();
}
function selectTool(tool) {
  state.tool = tool; state.draft = null; state.gesture = null;
  document.querySelectorAll('[data-tool]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tool === tool)));
  $('editor-canvas').style.cursor = tool === 'move' ? 'grab' : tool === 'text' ? 'text' : 'crosshair';
  $('tool-hint').textContent = tool === 'move' ? '拖动移动画面 · Ctrl + 滚轮缩放' : tool === 'crop' ? '拖动框选裁剪区域，松开应用 · Ctrl + Z 撤销' : `${tools.find(([id]) => id === tool)?.[1] || ''} · 在截图上${['text', 'number'].includes(tool) ? '点击添加' : '拖动绘制'}`;
  requestDraw();
}
function getArtwork(draft = false) { return artwork(state.source, state.crop, state.marks, draft ? state.draft : null); }
function getOutput() {
  if (!state.source) throw new Error('请先截图或导入一张图片');
  const raw = getArtwork(); return state.beautyEnabled ? beautify(raw, state.beauty) : raw;
}
function preview() {
  if (!basePreview) basePreview = getOutput();
  if (!state.draft || state.tool === 'crop') return basePreview;
  const raw = getArtwork(true); return state.beautyEnabled ? beautify(raw, state.beauty) : raw;
}
function requestDraw() {
  if (drawFrame) return;
  drawFrame = requestAnimationFrame(() => { drawFrame = null; try { draw(); } catch (error) { notice(error.message); } });
}
function draw() {
  const hasSource = !!state.source;
  $('empty').hidden = hasSource; $('editor-canvas').hidden = !hasSource;
  $('edit-tools').hidden = !hasSource; $('zoom-controls').hidden = !hasSource;
  if (!hasSource || $('workspace').hidden || state.capture) return;
  const output = preview(), stage = $('stage'), target = $('editor-canvas');
  const fit = Math.min((stage.clientWidth - 48) / output.width, (stage.clientHeight - 48) / output.height, 1);
  const scale = state.zoom ?? Math.max(.01, fit);
  const width = Math.max(1, output.width * scale), height = Math.max(1, output.height * scale);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8_000_000 / (width * height)), 8192 / Math.max(width, height));
  target.width = Math.max(1, Math.round(width * pixelRatio)); target.height = Math.max(1, Math.round(height * pixelRatio));
  target.style.width = `${width}px`; target.style.height = `${height}px`;
  target.style.transform = `translate(${state.pan.x}px, ${state.pan.y}px)`;
  const ctx = target.getContext('2d'); ctx.scale(target.width / output.width, target.height / output.height);
  ctx.drawImage(output, 0, 0);
  view = { width: output.width, height: output.height, scale };
  if (state.draft && state.tool === 'crop') {
    const rect = state.draft, offset = contentOffset();
    ctx.fillStyle = '#151a2344'; ctx.fillRect(0, 0, output.width, output.height);
    ctx.save(); ctx.beginPath(); ctx.rect(rect.x - state.crop.x + offset.x, rect.y - state.crop.y + offset.y, rect.w, rect.h); ctx.clip(); ctx.drawImage(output, 0, 0); ctx.restore();
    ctx.strokeStyle = '#3b9a8c'; ctx.lineWidth = 1.5 / scale;
    ctx.strokeRect(rect.x - state.crop.x + offset.x, rect.y - state.crop.y + offset.y, rect.w, rect.h);
  }
  $('zoom-label').textContent = `${Math.round(scale * 100)}%`;
  $('image-info').textContent = `${state.crop.w} × ${state.crop.h} px${state.beautyEnabled ? ` → ${output.width} × ${output.height} px` : ''} · ${state.marks.length} 处标注`;
}
function contentOffset() { return state.beautyEnabled ? { x: state.beauty.padding, y: state.beauty.padding + (state.beauty.frame ? 32 : 0) } : { x: 0, y: 0 }; }
function editorPoint(event, clamp = false) {
  const rect = $('editor-canvas').getBoundingClientRect(), offset = contentOffset();
  let x = (event.clientX - rect.left) / rect.width * view.width - offset.x + state.crop.x;
  let y = (event.clientY - rect.top) / rect.height * view.height - offset.y + state.crop.y;
  if (clamp) { x = Math.max(state.crop.x, Math.min(state.crop.x + state.crop.w, x)); y = Math.max(state.crop.y, Math.min(state.crop.y + state.crop.h, y)); }
  else if (x < state.crop.x || x > state.crop.x + state.crop.w || y < state.crop.y || y > state.crop.y + state.crop.h) return null;
  return { x, y };
}
function zoomBy(factor) {
  if (!state.source || state.capture) return;
  state.zoom = Math.max(.02, Math.min(3, (state.zoom ?? view.scale) * factor)); requestDraw();
}
function startDraw(event) {
  if (!state.source || state.busy || event.button !== 0) return;
  const point = editorPoint(event); if (!point) return;
  if (state.tool === 'text') { run(() => addText(point)); return; }
  if (state.tool === 'number') {
    checkpoint(); state.marks.push({ type: 'number', color: state.color, size: state.width, ...point,
      number: Math.max(0, ...state.marks.filter(mark => mark.type === 'number').map(mark => mark.number)) + 1 }); changed(); return;
  }
  $('editor-canvas').setPointerCapture(event.pointerId);
  state.gesture = { pointerId: event.pointerId, start: point, client: { x: event.clientX, y: event.clientY }, pan: { ...state.pan } };
  if (state.tool === 'move') { $('stage').classList.add('panning'); return; }
  state.draft = { type: state.tool, color: state.color, size: state.width, ...point, w: 0, h: 0, end: point, points: [point] };
  requestDraw();
}
function moveDraw(event) {
  if (!state.gesture || state.gesture.pointerId !== event.pointerId) return;
  if (state.tool === 'move') {
    state.pan = { x: state.gesture.pan.x + event.clientX - state.gesture.client.x, y: state.gesture.pan.y + event.clientY - state.gesture.client.y }; requestDraw(); return;
  }
  const point = editorPoint(event, true), draft = state.draft; if (!point || !draft) return;
  if (state.tool === 'pen') {
    const last = draft.points.at(-1);
    if (Math.hypot(point.x - last.x, point.y - last.y) > .5) draft.points.push(point);
  } else if (state.tool === 'arrow') draft.end = point;
  else Object.assign(draft, normalizedRect(state.gesture.start, point));
  requestDraw();
}
function finishDraw(event, cancel = false) {
  if (!state.gesture || state.gesture.pointerId !== event.pointerId) return;
  const draft = state.draft; state.gesture = null; state.draft = null; $('stage').classList.remove('panning');
  if (!cancel && draft) {
    if (state.tool === 'crop') {
      if (draft.w >= 2 && draft.h >= 2) {
        checkpoint(); state.crop = { x: Math.round(draft.x), y: Math.round(draft.y), w: Math.max(1, Math.floor(draft.w)), h: Math.max(1, Math.floor(draft.h)) };
        state.zoom = null; state.pan = { x: 0, y: 0 }; changed();
      }
    } else if (state.tool === 'pen' || (state.tool === 'arrow' ? Math.hypot(draft.end.x - draft.x, draft.end.y - draft.y) >= 2 : draft.w >= 2 && draft.h >= 2)) {
      checkpoint(); state.marks.push(draft); changed();
    }
  }
  requestDraw();
}
async function addText(point) {
  $('annotation-text').value = '';
  const response = ask('text-dialog'); $('annotation-text').focus();
  if (!await response) return;
  const text = $('annotation-text').value.trim(); if (!text) return;
  checkpoint(); state.marks.push({ type: 'text', color: state.color, size: state.width, ...point, text }); changed();
}

function syncBeauty() {
  const b = state.beauty;
  $('beauty-enabled').checked = state.beautyEnabled;
  $('background-type').value = b.type; $('bg-start').value = b.start; $('bg-end').value = b.end;
  $('padding').value = String(b.padding); $('padding-value').textContent = `${b.padding} px`;
  $('radius').value = String(b.radius); $('radius-value').textContent = `${b.radius} px`;
  $('shadow').value = String(b.shadow); $('shadow-value').textContent = String(b.shadow);
  $('window-frame').checked = b.frame;
  $('presets').hidden = b.type !== 'gradient'; $('background-colors').hidden = b.type === 'none'; $('end-color-label').hidden = b.type !== 'gradient';
  document.querySelectorAll('[data-preset]').forEach(button => {
    const preset = gradients[Number(button.dataset.preset)];
    button.setAttribute('aria-pressed', String(preset[1] === b.start && preset[2] === b.end));
  });
}
function changeBeauty(fields, record = true) {
  if (state.busy || state.capture) return;
  if (record && state.source) checkpoint();
  Object.assign(state.beauty, fields); state.beautyEnabled = true;
  syncBeauty(); saveSettings(); if (state.source) changed();
}

async function capture(delayed = false) {
  if (!state.native) throw new Error('原生截图需要包含截图扩展的 WTools 0.7.1 或更新版本');
  if (!await canReplace()) return;
  $('toast').hidden = true;
  const result = await native(controlRoute, 'capture', { delay: delayed ? settings.delay : 0 });
  try {
    const source = await loadImage(result.data);
    state.capture = { source, rect: null, drag: null }; $('capture-layer').hidden = false;
    drawCapture(); await native(controlRoute, 'overlay');
    // The viewport changes after native window sizing, including mixed DPI desktops.
    requestAnimationFrame(drawCapture);
  } catch (error) {
    state.capture = null; $('capture-layer').hidden = true;
    await native(controlRoute, 'restore').catch(() => {}); throw error;
  }
}
function capturePoint(event) {
  const rect = $('capture-canvas').getBoundingClientRect(), source = state.capture.source;
  return { x: Math.round(Math.max(0, Math.min(source.width, (event.clientX - rect.left) / rect.width * source.width))),
    y: Math.round(Math.max(0, Math.min(source.height, (event.clientY - rect.top) / rect.height * source.height))) };
}
function drawCapture() {
  const session = state.capture; if (!session) return;
  const target = $('capture-canvas'), { source, rect } = session;
  target.width = source.width; target.height = source.height;
  const ctx = target.getContext('2d'), scale = source.width / Math.max(1, window.innerWidth);
  ctx.drawImage(source, 0, 0); ctx.fillStyle = '#10172480'; ctx.fillRect(0, 0, target.width, target.height);
  $('capture-actions').hidden = !rect || !!session.drag; $('capture-size').hidden = !rect;
  $('capture-tip').hidden = !!rect;
  if (!rect) return;
  ctx.drawImage(source, rect.x, rect.y, Math.max(1, rect.w), Math.max(1, rect.h), rect.x, rect.y, Math.max(1, rect.w), Math.max(1, rect.h));
  ctx.strokeStyle = '#79dfc4'; ctx.lineWidth = 1.5 * scale; ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
  ctx.fillStyle = '#fff';
  for (const x of [rect.x, rect.x + rect.w / 2, rect.x + rect.w]) for (const y of [rect.y, rect.y + rect.h / 2, rect.y + rect.h]) {
    if (x === rect.x + rect.w / 2 && y === rect.y + rect.h / 2) continue;
    ctx.fillRect(x - 3 * scale, y - 3 * scale, 6 * scale, 6 * scale);
  }
  const left = rect.x / source.width * window.innerWidth, top = rect.y / source.height * window.innerHeight;
  const right = (rect.x + rect.w) / source.width * window.innerWidth, bottom = (rect.y + rect.h) / source.height * window.innerHeight;
  $('capture-size').textContent = `${rect.w} × ${rect.h} px`;
  $('capture-size').style.left = `${Math.min(window.innerWidth - 140, Math.max(6, left))}px`;
  $('capture-size').style.top = `${Math.max(4, top - 29)}px`;
  const actions = $('capture-actions');
  actions.style.left = `${Math.max(6, Math.min(window.innerWidth - actions.offsetWidth - 6, right - actions.offsetWidth))}px`;
  actions.style.top = `${bottom + 48 < window.innerHeight ? bottom + 8 : Math.max(6, top - 49)}px`;
}
function captureHit(point) {
  const rect = state.capture.rect; if (!rect) return 'new';
  const tolerance = 9 * state.capture.source.width / Math.max(1, window.innerWidth);
  const near = (a, b) => Math.abs(a - b) < tolerance;
  if (point.x >= rect.x - tolerance && point.x <= rect.x + rect.w + tolerance && point.y >= rect.y - tolerance && point.y <= rect.y + rect.h + tolerance) {
    const vertical = near(point.y, rect.y) ? 'n' : near(point.y, rect.y + rect.h) ? 's' : '';
    const horizontal = near(point.x, rect.x) ? 'w' : near(point.x, rect.x + rect.w) ? 'e' : '';
    return vertical + horizontal || 'move';
  }
  return 'new';
}
function captureMove(event) {
  const session = state.capture; if (!session || session.finishing) return;
  const point = capturePoint(event), drag = session.drag;
  if (!drag) {
    const hit = captureHit(point); $('capture-canvas').style.cursor = hit === 'new' ? 'crosshair' : hit === 'move' ? 'move' : `${hit}-resize`; return;
  }
  if (drag.id !== event.pointerId) return;
  const dx = point.x - drag.start.x, dy = point.y - drag.start.y;
  if (drag.type === 'new') session.rect = normalizedRect(drag.start, point);
  else if (drag.type === 'move') session.rect = { ...drag.rect,
    x: Math.max(0, Math.min(session.source.width - drag.rect.w, drag.rect.x + dx)),
    y: Math.max(0, Math.min(session.source.height - drag.rect.h, drag.rect.y + dy)) };
  else {
    const a = { x: drag.rect.x, y: drag.rect.y }, b = { x: a.x + drag.rect.w, y: a.y + drag.rect.h };
    if (drag.type.includes('w')) a.x += dx; if (drag.type.includes('e')) b.x += dx;
    if (drag.type.includes('n')) a.y += dy; if (drag.type.includes('s')) b.y += dy;
    session.rect = normalizedRect(a, b);
  }
  drawCapture();
}
async function finishCapture(accept) {
  const session = state.capture; if (!session || session.finishing) return;
  session.finishing = true;
  let selection;
  try {
    if (accept) {
      const rect = session.rect || { x: 0, y: 0, w: session.source.width, h: session.source.height };
      if (rect.w < 2 || rect.h < 2) { session.finishing = false; notice('请框选至少 2 × 2 像素的区域'); return; }
      selection = canvas(rect.w, rect.h); selection.getContext('2d').drawImage(session.source, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    }
    await native(controlRoute, 'restore');
    state.capture = null; $('capture-layer').hidden = true;
    if (selection) setSource(selection); else requestDraw();
  } catch (error) {
    session.finishing = false; notice(error.message);
  }
  updateButtons();
}

async function paste() {
  if (state.native) {
    const result = await native(clipboardRoute, 'read');
    const source = await loadImage(result.data); if (await canReplace()) setSource(source, '剪贴板图片');
  } else {
    if (!navigator.clipboard?.read) throw new Error('请按 Ctrl+V 粘贴图片，或点击「导入图片」');
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find(type => type.startsWith('image/'));
      if (type) { await importImage(await item.getType(type)); return; }
    }
    throw new Error('剪贴板中没有图片');
  }
}
function download(blob) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `截图-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function exportImage(kind) {
  const output = getOutput(), generation = state.generation;
  if (kind === 'keep') {
    await keepImage(await toBlob(output), output.width, output.height); notice('已存入本机图片盒子');
  } else if (kind === 'pin') {
    await native(controlRoute, 'pin', { data: output.toDataURL('image/png') }); notice('已置顶贴图，拖动移动，双击或 Esc 关闭');
    return;
  } else if (kind === 'copy') {
    if (state.native) await native(clipboardRoute, 'write', { data: output.toDataURL('image/png') });
    else {
      if (!navigator.clipboard?.write || typeof ClipboardItem !== 'function') throw new Error('当前环境无法复制图片，请保存 PNG 后使用');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(output) })]);
    }
    notice('已复制图片');
  } else if (kind === 'save') {
    if (state.native) {
      const result = await native(saveRoute, 'save', { data: output.toDataURL('image/png') });
      if (!result.saved) return; notice(`已保存：${result.path}`);
    } else { download(await toBlob(output)); notice('已发起 PNG 下载'); }
  }
  if (generation === state.generation) state.dirty = false;
}

async function renderLibrary() {
  const generation = ++state.libraryGeneration;
  try {
    const records = await listImages(); if (generation !== state.libraryGeneration) return;
    for (const url of libraryUrls) URL.revokeObjectURL(url); libraryUrls = [];
    $('library-list').replaceChildren(); $('library-count').textContent = `${records.length} 张`;
    $('library-empty').hidden = records.length > 0;
    for (const record of records) {
      const card = document.createElement('article'); card.className = 'library-card';
      const previewButton = document.createElement('button'); previewButton.className = 'library-thumbnail'; previewButton.title = '打开截图';
      const img = document.createElement('img'), url = URL.createObjectURL(record.blob); libraryUrls.push(url);
      img.src = url; img.alt = '收藏的截图'; img.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain'; img.loading = 'lazy';
      previewButton.append(img);
      const open = () => run(async () => { const image = await loadImage(record.blob); if (await canReplace()) setSource(image, '盒子中的截图', false); });
      previewButton.addEventListener('click', open);
      const title = document.createElement('h2'); title.textContent = new Date(record.created).toLocaleString('zh-CN', { hour12: false });
      const meta = document.createElement('p'); meta.textContent = `${record.width} × ${record.height} px · ${(record.blob.size / 1024).toFixed(0)} KB`;
      const actions = document.createElement('div'); actions.className = 'card-actions';
      for (const [label, action] of [['编辑', open], ['导出', () => download(record.blob)], ['移除', () => run(async () => {
        if (await ask('remove-dialog')) { await removeImage(record.id); await renderLibrary(); notice('已从盒子移除'); }
      })]]) {
        const button = document.createElement('button'); button.textContent = label; button.addEventListener('click', action); actions.append(button);
      }
      card.append(previewButton, title, meta, actions); $('library-list').append(card);
    }
  } catch (error) { notice(error.message); $('library-empty').textContent = '无法读取图片盒子，请重试；当前编辑内容仍然保留。'; }
}

async function initializePin(data) {
  document.body.classList.add('pin-mode'); $('pin-layer').hidden = false;
  const image = $('pin-image'); image.src = data; await image.decode();
  await native(controlRoute, 'ready');
  const close = () => native(controlRoute, 'closePin').catch(error => notice(error.message));
  $('pin-close').addEventListener('click', close);
  let dragStart = null;
  image.addEventListener('pointerdown', event => { if (event.button === 0) dragStart = { x: event.clientX, y: event.clientY }; });
  image.addEventListener('pointermove', event => {
    if (!dragStart || !(event.buttons & 1)) return;
    if (Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) > 4) {
      dragStart = null; native(controlRoute, 'drag').catch(() => {});
    }
  });
  image.addEventListener('pointerup', () => { dragStart = null; });
  image.addEventListener('dblclick', () => { if (settings.doubleClose) close(); });
  window.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  let resizing = false;
  image.addEventListener('wheel', async event => {
    if (!event.ctrlKey) return; event.preventDefault(); if (resizing) return;
    resizing = true;
    try { await native(controlRoute, 'resizePin', { scale: event.deltaY < 0 ? 1.1 : 1 / 1.1 }); }
    catch (error) { notice(error.message); } finally { resizing = false; }
  }, { passive: false });
}

async function detectNative() {
  try { state.native = (await native(controlRoute, 'status')).native === true; }
  catch { state.native = false; }
  $('native-status').textContent = state.native ? '原生截图已连接 · 多屏框选、图片剪贴板、置顶贴图可用' : '原生截图未连接：请使用包含截图扩展的 WTools 0.7.1 或更新版本，并注册本插件开发目录。仍可导入、粘贴和美化图片。';
  const hint = state.native ? '开始框选截图' : '需要包含截图扩展的 WTools 0.7.1 或更新版本';
  $('capture').title = hint; $('empty-capture').title = hint; $('pin').title = state.native ? '创建独立置顶贴图' : hint;
  updateButtons();
}

function bind() {
  for (const [id, label, iconName, shortcut] of tools) {
    const button = document.createElement('button'); button.dataset.tool = id; button.title = `${label} (${shortcut})`;
    button.setAttribute('aria-label', button.title); button.append(icon(iconName)); button.addEventListener('click', () => { if (!state.busy) selectTool(id); });
    $('tool-buttons').append(button);
  }
  gradients.forEach(([name, start, end], index) => {
    const button = document.createElement('button'); button.className = 'preset'; button.dataset.preset = index;
    button.title = name; button.setAttribute('aria-label', name); button.style.background = `linear-gradient(135deg,${start},${end})`;
    button.addEventListener('click', () => changeBeauty({ start, end, type: 'gradient' })); $('presets').append(button);
  });
  document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => { if (!state.busy) selectPage(button.dataset.page); }));
  for (const id of ['capture', 'empty-capture']) $(id).addEventListener('click', () => run(() => capture()));
  $('delayed').addEventListener('click', () => run(() => capture(true)));
  $('import').addEventListener('click', () => $('file-input').click());
  $('file-input').addEventListener('change', () => { const file = $('file-input').files[0]; $('file-input').value = ''; if (file) run(() => importImage(file)); });
  $('paste').addEventListener('click', () => run(paste));
  $('try-demo').addEventListener('click', () => { if (!state.busy) setSource(makeDemo(), '示例图片', true); });
  for (const kind of ['copy', 'save', 'keep', 'pin']) $(kind).addEventListener('click', () => run(() => exportImage(kind)));
  $('undo').addEventListener('click', () => undo()); $('redo').addEventListener('click', () => undo(true));
  $('stroke-color').addEventListener('input', event => { state.color = event.target.value; });
  $('stroke-width').addEventListener('input', event => { state.width = Number(event.target.value); });
  $('zoom-in').addEventListener('click', () => zoomBy(1.2)); $('zoom-out').addEventListener('click', () => zoomBy(1 / 1.2));
  $('zoom-fit').addEventListener('click', () => { state.zoom = null; state.pan = { x: 0, y: 0 }; requestDraw(); });
  const editor = $('editor-canvas');
  editor.addEventListener('pointerdown', startDraw); editor.addEventListener('pointermove', moveDraw);
  editor.addEventListener('pointerup', event => finishDraw(event)); editor.addEventListener('pointercancel', event => finishDraw(event, true));
  editor.addEventListener('lostpointercapture', event => finishDraw(event, true));
  $('stage').addEventListener('wheel', event => { if (event.ctrlKey && state.source) { event.preventDefault(); zoomBy(event.deltaY < 0 ? 1.1 : 1 / 1.1); } }, { passive: false });
  const fieldMap = { 'background-type': 'type', 'bg-start': 'start', 'bg-end': 'end', padding: 'padding', radius: 'radius', shadow: 'shadow', 'window-frame': 'frame' };
  for (const [id, name] of Object.entries(fieldMap)) {
    const input = $(id); let recording = false;
    const begin = () => { if (!recording && state.source && !state.busy) { checkpoint(); recording = true; } };
    input.addEventListener('pointerdown', begin);
    input.addEventListener('keydown', event => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) begin(); });
    input.addEventListener('input', () => {
      if (!recording) begin();
      const value = input.type === 'checkbox' ? input.checked : input.type === 'range' ? Number(input.value) : input.value;
      changeBeauty({ [name]: value }, false);
    });
    input.addEventListener('change', () => { recording = false; });
    input.addEventListener('blur', () => { recording = false; });
  }
  $('shuffle').addEventListener('click', () => {
    const [, start, end] = gradients[Math.floor(Math.random() * gradients.length)];
    changeBeauty({ start, end, type: 'gradient', padding: [32, 48, 64, 80][Math.floor(Math.random() * 4)], radius: [8, 16, 24][Math.floor(Math.random() * 3)] });
  });
  $('reset-beauty').addEventListener('click', () => changeBeauty({ ...defaultBeauty }));
  $('beauty-enabled').addEventListener('change', event => {
    if (state.busy) { event.target.checked = state.beautyEnabled; return; }
    if (state.source) checkpoint(); state.beautyEnabled = event.target.checked; changed();
  });
  for (const [id, name] of [['theme-setting', 'theme'], ['delay-setting', 'delay'], ['default-tool', 'defaultTool'], ['auto-beauty', 'autoBeauty'], ['double-close', 'doubleClose']]) {
    $(id).addEventListener('change', event => { settings[name] = event.target.type === 'checkbox' ? event.target.checked : name === 'delay' ? Number(event.target.value) : event.target.value; saveSettings(); });
  }
  const selection = $('capture-canvas');
  selection.addEventListener('pointerdown', event => {
    if (!state.capture || state.capture.finishing || event.button !== 0) return;
    const point = capturePoint(event), type = captureHit(point);
    state.capture.drag = { id: event.pointerId, type, start: point, rect: state.capture.rect ? { ...state.capture.rect } : null };
    if (type === 'new') state.capture.rect = { ...point, w: 0, h: 0 };
    selection.setPointerCapture(event.pointerId); drawCapture();
  });
  selection.addEventListener('pointermove', captureMove);
  const endSelection = () => { if (state.capture) { state.capture.drag = null; if (state.capture.rect && (state.capture.rect.w < 2 || state.capture.rect.h < 2)) state.capture.rect = null; drawCapture(); } };
  selection.addEventListener('pointerup', endSelection); selection.addEventListener('pointercancel', endSelection);
  selection.addEventListener('dblclick', () => { if (state.capture?.rect) finishCapture(true); });
  $('capture-layer').addEventListener('contextmenu', event => { event.preventDefault(); finishCapture(false); });
  $('capture-confirm').addEventListener('click', () => finishCapture(true)); $('capture-cancel').addEventListener('click', () => finishCapture(false));
  $('capture-reselect').addEventListener('click', () => { state.capture.rect = null; drawCapture(); });
  document.addEventListener('paste', event => {
    if (document.activeElement?.matches('input,textarea,[contenteditable="true"]') || state.capture || location.hash === '#pin') return;
    const item = [...(event.clipboardData?.items || [])].find(item => item.type.startsWith('image/'));
    if (item) { event.preventDefault(); const file = item.getAsFile(); if (file) run(() => importImage(file)); }
  });
  document.addEventListener('dragover', event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); if (!state.capture) $('stage').classList.add('dragover'); } });
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) $('stage').classList.remove('dragover'); });
  document.addEventListener('drop', event => {
    event.preventDefault(); $('stage').classList.remove('dragover'); if (state.capture || location.hash === '#pin') return;
    const file = [...event.dataTransfer.files].find(file => file.type.startsWith('image/'));
    if (file) run(() => importImage(file)); else notice('请拖入图片文件');
  });
  document.addEventListener('keydown', event => {
    if (location.hash === '#pin' || document.querySelector('dialog[open]')) return;
    if (state.capture) {
      if (event.key === 'Escape') { event.preventDefault(); finishCapture(false); }
      else if (event.key === 'Enter') { event.preventDefault(); finishCapture(true); }
      else if (state.capture.rect && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault(); const step = event.shiftKey ? 10 : 1, rect = state.capture.rect;
        rect.x = Math.max(0, Math.min(state.capture.source.width - rect.w, rect.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0)));
        rect.y = Math.max(0, Math.min(state.capture.source.height - rect.h, rect.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0))); drawCapture();
      }
      return;
    }
    if (event.target.matches('input,textarea,select,[contenteditable="true"]')) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey) {
      if (key === 'o') { event.preventDefault(); if (!state.busy) $('file-input').click(); }
      if (key === 's') { event.preventDefault(); if (state.source) run(() => exportImage('save')); }
      if (key === 'c' && state.source && !window.getSelection()?.toString()) { event.preventDefault(); run(() => exportImage('copy')); }
      if (key === 'z') { event.preventDefault(); undo(event.shiftKey); }
      if (key === 'y') { event.preventDefault(); undo(true); }
    } else if (!event.altKey && !event.metaKey && ['editor', 'beauty'].includes(state.page) && !state.busy) {
      const tool = tools.find(([, , , shortcut]) => shortcut.toLowerCase() === key); if (tool) selectTool(tool[0]);
    }
  });
  new ResizeObserver(() => { if (state.capture) drawCapture(); else requestDraw(); }).observe($('stage'));
  window.addEventListener('resize', () => { if (state.capture) drawCapture(); });
  window.addEventListener('wtools-screenshot-recovered', () => { state.capture = null; $('capture-layer').hidden = true; state.busy = false; updateButtons(); requestDraw(); notice('截图未能打开，已恢复编辑器，请重试'); });
  window.addEventListener('wtools-screenshot-cancelled', () => { state.capture = null; $('capture-layer').hidden = true; state.busy = false; updateButtons(); requestDraw(); notice('截图已取消，原有编辑内容已保留'); });
  window.addEventListener('beforeunload', event => { if (state.dirty && location.hash !== '#pin') { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('pagehide', () => { for (const url of libraryUrls) URL.revokeObjectURL(url); });
}

applySettings(); syncBeauty();
if (location.hash !== '#pin') { bind(); selectTool(state.tool); updateButtons(); requestDraw(); }
const nativeReady = location.hash === '#pin' ? Promise.resolve() : detectNative();
api?.onPluginEnter(async ({ code, type, payload }) => {
  const entry = ++entryGeneration;
  if (location.hash === '#pin') {
    if (type === 'img' && typeof payload === 'string') initializePin(payload).catch(error => notice(error.message));
    return;
  }
  await nativeReady;
  if (entry !== entryGeneration) return;
  if (state.busy || state.capture) { notice('请先完成或取消当前截图操作'); return; }
  if (type === 'img' && typeof payload === 'string' && payload.startsWith('data:image/')) {
    run(async () => { const source = await loadImage(payload); if (await canReplace()) setSource(source, '剪贴板图片'); });
  } else if (type === 'files') { notice('请点击「导入图片」或将图片拖入窗口，以读取文件内容'); $('file-input').click(); }
  else if (code === 'capture' || code === 'delayed') run(() => capture(code === 'delayed'));
  else if (code === 'library') selectPage('library');
});
