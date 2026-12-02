import { fields, money, cents, validDate, warnings, duplicates, tokens, planPaths, pause } from './invoice.js';
import { exportExcel } from './excel.js';

const $ = id => document.getElementById(id);
const modes = {
  merge: ['发票合并打印', 'PDF 发票智能排版与合并', '将多张发票，整齐放进一张纸', '合并并下载'],
  extract: ['发票信息提取', '提取关键信息，导出 Excel 明细', '告别逐张录入，轻松整理发票明细', '生成 Excel 表格'],
  rename: ['发票重命名', '按发票信息批量生成规范文件名', '用清晰的名字，让每张发票都有序可寻', '下载重命名 ZIP'],
  archive: ['发票划分文件夹', '按日期、购买方、开票方分类整理', '自动分门别类，让归档井然有序', '下载归档 ZIP'],
};
const state = { mode: 'merge', files: [], task: null, sheet: 0, showList: false };
let engine = null, sheetVersion = 0, sheetRunning = false, sheetTimer, sheetDirty = false;
let previewItem = null, previewPage = 1, previewVersion = 0, editItem = null, dropDepth = 0;
const locked = () => Boolean(state.task);
function node(tag, className = '', text) {
  const result = document.createElement(tag); result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon'); svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svg.namespaceURI, 'use'); use.setAttribute('href', `#i-${name}`); svg.append(use); return svg;
}
function button(label, iconName, handler) {
  const result = node('button', 'icon-button'); result.type = 'button'; result.title = label; result.setAttribute('aria-label', label);
  result.append(icon(iconName)); result.onclick = handler; result.disabled = locked(); return result;
}
function status(text, error = false) { $('status').textContent = text; $('status').classList.toggle('error', error); }
function storageRead(key) {
  const host = window.wtools?.dbStorage;
  return host ? host.getItem('invoice-' + key) : JSON.parse(localStorage.getItem('invoice-' + key) || 'null');
}
function storageWrite(key, value) {
  const host = window.wtools?.dbStorage;
  if (host) host.setItem('invoice-' + key, value); else localStorage.setItem('invoice-' + key, JSON.stringify(value));
}
function readPreference(key) { try { return storageRead(key); } catch { return null; } }
function options() {
  return { orientation: document.querySelector('[name=orientation]:checked').value, rows: +$('rows').value, columns: +$('columns').value, cutLines: $('cut-lines').checked, border: $('invoice-border').checked };
}
function orderedFiles() {
  const files = state.files.slice(), sort = $('sort').value;
  if (sort === 'name') files.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  if (sort === 'date') files.sort((a, b) => (a.info.date || '9999').localeCompare(b.info.date || '9999'));
  if (sort === 'total') files.sort((a, b) => (a.info.total ?? Infinity) - (b.info.total ?? Infinity));
  return files;
}
function outputFiles() {
  const repeated = duplicates(state.files);
  return orderedFiles().filter(item => state.mode === 'merge' || !$('exclude-duplicates').checked || !repeated.has(item.id));
}
function currentPlan() { return planPaths(outputFiles(), state.mode, $('name-template').value, $('folder-template').value, $('archive-rename').checked); }
function sheetCount() { const config = options(); return Math.ceil(state.files.reduce((sum, item) => sum + item.pages, 0) / (config.rows * config.columns)); }
function cancelled() { return new DOMException('处理已取消。', 'AbortError'); }
function updateControls() {
  const busy = locked();
  document.querySelectorAll('.nav-item, #options input, #options select, #options button, #sort, #exclude-duplicates, #file-list button, #clear-files, #add-files, #empty-add, #file-input, #toggle-list').forEach(control => { control.disabled = busy; });
  for (const id of ['add-files', 'empty-add', 'file-input']) $(id).disabled = busy || !engine;
  $('clear-files').disabled = busy || !state.files.length;
  let invalid = false;
  if (state.files.length && ['rename', 'archive'].includes(state.mode)) {
    try { currentPlan(); } catch { invalid = true; }
  }
  $('start').disabled = busy || !engine || !state.files.length || invalid;
  $('start-label').textContent = busy ? '处理中…' : state.mode === 'merge' && state.files.length ? `合并成 ${sheetCount()} 张并下载` : modes[state.mode][3];
  $('cancel-task').hidden = !busy;
  $('cancel-task').disabled = Boolean(state.task?.cancelled);
  $('cancel-task').textContent = state.task?.cancelled ? '正在取消…' : '取消处理';
  $('sheet-prev').disabled = busy || state.sheet <= 0;
  $('sheet-next').disabled = busy || state.sheet >= sheetCount() - 1;
}
function summary() {
  if (!state.files.length) { $('summary').textContent = '支持 PDF 电子发票 · 文件无需上传'; return; }
  const items = outputFiles(), repeated = duplicates(state.files);
  const total = items.reduce((sum, item) => sum + (item.info.total ?? 0), 0), tax = items.reduce((sum, item) => sum + (item.info.tax ?? 0), 0);
  const missing = items.filter(item => item.info.total === null || item.info.tax === null).length;
  $('summary').textContent = `共 ${state.files.length} 份 · 重复 ${repeated.size} 份${items.length !== state.files.length ? ` · 导出 ${items.length} 份` : ''}　合计 ${money(total)} · 税额 ${money(tax)}${missing ? `（${missing} 份金额/税额缺失）` : ''}`;
}
function renderRow(item, index, repeated, path) {
  const row = node('article', 'invoice-row' + (repeated.has(item.id) ? ' duplicate' : ''));
  row.append(node('span', 'row-index', index + 1));
  if (path !== undefined) {
    const mapping = node('div', 'mapping'); mapping.append(node('div', 'mapping-old', item.name), node('div', 'mapping-new', path)); row.append(mapping);
  } else {
    const main = node('div', 'row-main'), title = node('button', 'file-name', item.name); title.type = 'button'; title.onclick = () => openPreview(item); title.disabled = locked();
    main.append(title, node('div', 'file-meta', `${item.info.number || '发票号码未识别'} · ${item.info.date || '日期未识别'} · ${item.pages} 页`));
    const details = node('div', 'row-details'), messages = warnings(item);
    details.append(node('span', 'badge' + (repeated.has(item.id) || !item.info.number ? ' warn' : ''), repeated.has(item.id) ? '重复' : item.info.number ? '唯一' : '无法查重'));
    if (messages.length) { const warning = node('span', 'file-meta', messages.join('；')); details.append(warning); }
    main.append(details); row.append(main);
    const amounts = node('div', 'row-amounts');
    for (const [key, label] of [['amount', '金额'], ['tax', '税额'], ['total', '价税合计']]) {
      const cell = node('div', 'amount-cell' + (key === 'total' ? ' total' : '')); cell.append(node('small', '', label), node('strong', '', money(item.info[key]))); amounts.append(cell);
    }
    row.append(amounts);
  }
  const actions = node('div', 'row-actions');
  actions.append(button(`预览 ${item.name}`, 'eye', () => openPreview(item)), button(`核对 ${item.name} 的信息`, 'edit', () => openEditor(item)), button(`从队列移除 ${item.name}`, 'trash', () => void removeFile(item)));
  row.append(actions); return row;
}
function renderList() {
  const list = $('file-list'); list.replaceChildren();
  const repeated = duplicates(state.files), files = state.mode === 'merge' ? orderedFiles() : outputFiles();
  let plan;
  if (['rename', 'archive'].includes(state.mode)) {
    try { plan = currentPlan(); }
    catch (error) { list.append(node('div', 'rule-error', error.message)); return; }
  }
  files.forEach((item, index) => list.append(renderRow(item, index, repeated, plan?.[index].path)));
}
function render(invalidateSheet = true) {
  const hasFiles = state.files.length > 0, merge = state.mode === 'merge';
  $('empty-state').hidden = hasFiles; $('workspace').hidden = !hasFiles;
  $('options').hidden = state.mode === 'extract';
  document.querySelectorAll('[data-options]').forEach(section => { section.hidden = section.dataset.options !== state.mode; });
  $('merge-preview').hidden = !merge || state.showList;
  $('file-list').hidden = merge && !state.showList;
  $('toggle-list').hidden = !merge;
  $('toggle-list').textContent = state.showList ? '返回打印预览' : '查看文件列表';
  $('dedupe-control').hidden = merge || !hasFiles;
  $('content-title').textContent = merge ? state.showList ? '已选发票' : '打印预览' : state.mode === 'extract' ? '发票明细' : state.mode === 'rename' ? '重命名预览' : '归档预览';
  $('file-count').textContent = `${outputFiles().length} 份文件`;
  state.sheet = Math.max(0, Math.min(state.sheet, sheetCount() - 1));
  $('sheet-page').textContent = `${state.sheet + 1} / ${Math.max(1, sheetCount())}`;
  renderList(); summary(); updateControls();
  if (invalidateSheet) requestSheet();
}
function switchMode(mode) {
  if (!modes[mode] || locked()) return;
  state.mode = mode; state.showList = false;
  $('tool-title').textContent = $('empty-title').textContent = modes[mode][0];
  $('tool-description').textContent = modes[mode][1]; $('empty-description').textContent = modes[mode][2];
  document.querySelectorAll('[data-mode]').forEach(item => {
    item.classList.toggle('active', item.dataset.mode === mode);
    if (item.dataset.mode === mode) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
  });
  render();
}
function requestSheet() {
  sheetVersion++; sheetDirty = true; clearTimeout(sheetTimer);
  if (state.mode !== 'merge' || state.showList || !state.files.length) return;
  $('sheet-canvas').hidden = true; $('sheet-message').hidden = false; $('sheet-message').textContent = '正在准备排版…';
  sheetTimer = setTimeout(() => void drawSheet(), 220);
}
async function drawSheet() {
  if (sheetRunning || !sheetDirty || !engine || locked() || state.mode !== 'merge' || state.showList || !state.files.length) return;
  const version = sheetVersion, files = orderedFiles(), config = options(), page = state.sheet;
  sheetDirty = false; sheetRunning = true;
  const context = { check() { if (version !== sheetVersion || locked()) throw cancelled(); }, progress() {} };
  let canvas;
  try {
    const bytes = await engine.merge(files, config, context, page); context.check();
    canvas = await engine.renderBytes(bytes); context.check();
    const destination = $('sheet-canvas'); destination.width = canvas.width; destination.height = canvas.height; destination.getContext('2d').drawImage(canvas, 0, 0);
    destination.hidden = false; $('sheet-message').hidden = true;
  } catch (error) {
    if (version === sheetVersion && error.name !== 'AbortError') { $('sheet-message').hidden = false; $('sheet-message').textContent = '排版预览失败：' + error.message; }
  } finally {
    if (canvas) canvas.width = canvas.height = 1;
    sheetRunning = false;
    if (sheetDirty && !locked()) sheetTimer = setTimeout(() => void drawSheet(), 120);
  }
}
async function addFiles(input) {
  if (!engine || locked() || !input.length || $('editor').open || $('preview').open) return;
  const files = Array.from(input), task = { cancelled: false }; state.task = task; sheetVersion++; updateControls();
  let added = 0; const errors = [];
  try {
    for (const file of files) {
      if (task.cancelled) break;
      if (state.files.length >= 50) { errors.push('队列最多 50 份文件，其余文件未添加。'); break; }
      if (file.size > 100 * 1024 ** 2) { errors.push(`${file.name}：超过单文件 100 MB 限制`); continue; }
      if (file.size + state.files.reduce((sum, item) => sum + item.file.size, 0) > 200 * 1024 ** 2) { errors.push(`${file.name}：队列合计超过 200 MB`); continue; }
      status(`正在读取 ${added + 1}/${files.length}：${file.name}`);
      try {
        const item = await engine.openFile(file);
        if (task.cancelled) { await item.pdf.destroy(); break; }
        if (item.pages + state.files.reduce((sum, old) => sum + old.pages, 0) > 500) { await item.pdf.destroy(); errors.push(`${file.name}：队列总页数超过 500 页`); continue; }
        state.files.push(item); added++;
      } catch (error) { errors.push(`${file.name}：${error.message}`); }
      await pause();
    }
  } finally {
    state.task = null; $('file-input').value = ''; state.sheet = 0; render();
    status(`${task.cancelled ? '已取消读取；' : ''}已添加 ${added} 份发票。${errors.length ? '\n' + errors.join('\n') : ' 点击文件名可预览，使用铅笔按钮核对信息。'}`, errors.length > 0);
  }
}
async function removeFile(item) {
  if (locked()) return;
  state.files = state.files.filter(file => file !== item); render(); await item.pdf.destroy();
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob), anchor = node('a'); anchor.href = url; anchor.download = name;
  document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  status(`已发起下载：${name}。请在下载位置查看文件。`);
}
async function run() {
  if (!engine || locked() || !state.files.length || $('editor').open || $('preview').open) return;
  const task = { cancelled: false }, mode = state.mode, items = outputFiles(), config = options();
  let plan;
  try { if (['rename', 'archive'].includes(mode)) plan = currentPlan(); }
  catch (error) { status(error.message, true); return; }
  state.task = task; sheetVersion++; updateControls();
  const context = {
    check() { if (task.cancelled) throw cancelled(); },
    progress(done, total) { status(`正在${mode === 'merge' ? '合并排版' : mode === 'extract' ? '导出明细' : '打包文件'}… ${Math.round(done / total * 100)}%`); },
  };
  try {
    let blob, name;
    if (mode === 'merge') { blob = new Blob([await engine.merge(items, config, context)], { type: 'application/pdf' }); name = '发票合并打印.pdf'; }
    else if (mode === 'extract') { blob = await exportExcel(items, duplicates(state.files), context); name = '发票信息.xlsx'; }
    else { blob = await engine.archive(plan, context); name = mode === 'rename' ? '发票重命名.zip' : '发票分类归档.zip'; }
    context.check();
    if (blob.size > 256 * 1024 ** 2) throw new Error('结果超过 256 MB，请减少文件数量后重试。');
    saveBlob(blob, name);
  } catch (error) { status(error.name === 'AbortError' ? '已取消处理，原文件保留。' : '处理失败：' + error.message, error.name !== 'AbortError'); }
  finally { state.task = null; updateControls(); requestSheet(); }
}
function openPreview(item) {
  if (locked()) return;
  previewItem = item; previewPage = 1; $('preview-title').textContent = item.name; $('preview').showModal(); void drawPreview();
}
function closePreview() {
  previewVersion++; previewItem = null; $('preview').close(); $('preview-canvas').width = $('preview-canvas').height = 1;
}
async function drawPreview() {
  const version = ++previewVersion, item = previewItem, page = previewPage;
  $('preview-message').textContent = '正在加载…'; $('preview-canvas').hidden = true;
  $('preview-prev').disabled = page <= 1; $('preview-next').disabled = page >= item.pages;
  $('preview-page').textContent = `${page} / ${item.pages}`;
  let canvas;
  try {
    canvas = await engine.renderPage(item.pdf, page, 4000000);
    if (version !== previewVersion) return;
    const destination = $('preview-canvas'); destination.width = canvas.width; destination.height = canvas.height; destination.getContext('2d').drawImage(canvas, 0, 0);
    destination.hidden = false; $('preview-message').textContent = '';
  } catch (error) { if (version === previewVersion) $('preview-message').textContent = '预览失败：' + error.message; }
  finally { if (canvas) canvas.width = canvas.height = 1; }
}
function openEditor(item) {
  if (locked()) return;
  editItem = item; const container = $('edit-fields'); container.replaceChildren(); $('edit-error').textContent = '';
  for (const [key, title] of Object.entries(fields)) {
    const label = node('label', '', title), input = node('input'); input.name = key; input.id = 'edit-' + key;
    const monetary = ['amount', 'tax', 'total'].includes(key);
    input.type = key === 'date' ? 'date' : 'text'; input.maxLength = monetary ? 17 : 240;
    input.value = monetary ? item.info[key] === null ? '' : (item.info[key] / 100).toFixed(2) : item.info[key];
    if (monetary) input.inputMode = 'decimal';
    label.append(input); container.append(label);
  }
  $('editor').showModal();
}
function closeEditor() { $('editor').close(); editItem = null; }
function submitEditor(event) {
  event.preventDefault(); if (!editItem) return;
  const info = {};
  for (const [key, label] of Object.entries(fields)) {
    const input = $('edit-' + key), value = input.value.trim();
    let problem = '';
    if (['amount', 'tax', 'total'].includes(key)) {
      info[key] = value === '' ? null : cents(value);
      if (value !== '' && info[key] === null) problem = `${label}请填写最多两位小数的金额。`;
    } else {
      info[key] = value;
      if (key === 'date' && value && !validDate(value)) problem = '开票日期无效。';
      if (key === 'number' && value && !/^(?:\d{8}|\d{20})$/.test(value)) problem = '发票号码应为 8 位或 20 位数字。';
      if (key === 'code' && value && !/^(?:\d{10}|\d{12})$/.test(value)) problem = '发票代码应为 10 位或 12 位数字，也可留空。';
    }
    if (problem) { $('edit-error').textContent = problem; input.focus(); return; }
  }
  editItem.info = info; editItem.corrected = true; closeEditor(); render(); status('本次队列中的信息已更新，原 PDF 内容保留。');
}
function saveRule(kind) {
  try {
    const value = kind === 'name' ? $('name-template').value : { template: $('folder-template').value, rename: $('archive-rename').checked };
    // Validate against a blank sample even before files have been selected.
    const sample = state.files[0] || { name: '发票.pdf', info: { code: '', number: '', date: '', buyer: '', seller: '', amount: null, tax: null, total: null } };
    planPaths([sample], kind === 'name' ? 'rename' : 'archive', $('name-template').value, $('folder-template').value, $('archive-rename').checked);
    storageWrite(kind + '-rule', value); status('规则已保存，下次打开自动恢复。');
  } catch (error) { status('规则未保存：' + error.message, true); }
}
function loadRule(kind, quiet = false) {
  const value = readPreference(kind + '-rule');
  if (kind === 'name' && typeof value === 'string') $('name-template').value = value;
  else if (kind === 'folder' && typeof value?.template === 'string') { $('folder-template').value = value.template; $('archive-rename').checked = Boolean(value.rename); syncFolderPreset(); }
  else { if (!quiet) status('还没有保存过此规则。'); return; }
  render(); if (!quiet) status('已恢复保存的规则。');
}
function syncFolderPreset() {
  const preset = [...$('folder-preset').options].find(option => option.value === $('folder-template').value);
  $('folder-preset').value = preset ? preset.value : 'custom';
}
function setTheme(value) {
  document.documentElement.dataset.theme = value === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' : value;
}
async function initialize() {
  const savedTheme = readPreference('theme'); $('theme').value = ['light', 'dark', 'system'].includes(savedTheme) ? savedTheme : 'system'; setTheme($('theme').value);
  $('theme').onchange = () => { setTheme($('theme').value); try { storageWrite('theme', $('theme').value); } catch { status('外观已应用，但偏好无法保存。', true); } };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTheme($('theme').value));
  document.querySelectorAll('[data-mode]').forEach(control => { control.onclick = () => switchMode(control.dataset.mode); });
  $('add-files').onclick = $('empty-add').onclick = () => { if (engine && !locked()) $('file-input').click(); };
  $('file-input').onchange = () => void addFiles($('file-input').files);
  $('clear-files').onclick = async () => {
    if (locked()) return;
    const removed = state.files; state.files = []; state.sheet = 0; render();
    await Promise.all(removed.map(item => item.pdf.destroy())); status('队列已清空，原文件保留。');
  };
  $('start').onclick = () => void run();
  $('cancel-task').onclick = () => { if (state.task) state.task.cancelled = true; updateControls(); };
  $('toggle-list').onclick = () => { state.showList = !state.showList; render(); };
  $('sheet-prev').onclick = () => { if (state.sheet > 0) { state.sheet--; render(); } };
  $('sheet-next').onclick = () => { if (state.sheet < sheetCount() - 1) { state.sheet++; render(); } };
  document.querySelectorAll('#options input, #options select').forEach(control => control.addEventListener('change', () => { state.sheet = 0; render(); }));
  for (const id of ['name-template', 'folder-template']) $(id).addEventListener('input', () => { if (id === 'folder-template') syncFolderPreset(); render(); });
  $('folder-preset').addEventListener('change', () => { if ($('folder-preset').value !== 'custom') $('folder-template').value = $('folder-preset').value; render(); });
  $('exclude-duplicates').onchange = () => render();
  for (const kind of ['name', 'folder']) {
    $('save-' + kind + '-rule').onclick = () => saveRule(kind); $('load-' + kind + '-rule').onclick = () => loadRule(kind);
    for (const token of tokens) {
      const control = node('button', '', token); control.type = 'button';
      control.onclick = () => { const input = $(kind === 'name' ? 'name-template' : 'folder-template'); input.setRangeText(`{${token}}`, input.selectionStart, input.selectionEnd, 'end'); input.focus(); syncFolderPreset(); render(); };
      $(kind + '-tokens').append(control);
    }
  }
  $('preview-close').onclick = closePreview;
  $('preview').addEventListener('cancel', event => { event.preventDefault(); closePreview(); });
  $('preview-prev').onclick = () => { if (previewItem && previewPage > 1) { previewPage--; void drawPreview(); } };
  $('preview-next').onclick = () => { if (previewItem && previewPage < previewItem.pages) { previewPage++; void drawPreview(); } };
  $('editor-close').onclick = $('editor-cancel').onclick = closeEditor; $('edit-form').onsubmit = submitEditor;
  $('editor').addEventListener('cancel', event => { event.preventDefault(); closeEditor(); });
  document.addEventListener('dragenter', event => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); dropDepth++; if (!locked() && !$('preview').open && !$('editor').open) $('drop-overlay').hidden = false; } });
  document.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
  document.addEventListener('dragleave', () => { if (--dropDepth <= 0) { dropDepth = 0; $('drop-overlay').hidden = true; } });
  document.addEventListener('drop', event => { event.preventDefault(); dropDepth = 0; $('drop-overlay').hidden = true; void addFiles(event.dataTransfer?.files || []); });
  document.addEventListener('paste', event => { const files = event.clipboardData?.files; if (files?.length) { event.preventDefault(); void addFiles(files); } });
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || $('preview').open || $('editor').open) return;
    if (event.key.toLowerCase() === 'o') { event.preventDefault(); if (engine && !locked()) $('file-input').click(); }
    if (event.key === 'Enter') { event.preventDefault(); void run(); }
  });
  window.wtools?.onPluginEnter(entry => { if (modes[entry.code]) switchMode(entry.code); });
  loadRule('name', true); loadRule('folder', true); switchMode(state.mode);
  try { engine = await import('./engine.js'); status('准备就绪，选择或拖入 PDF 发票即可开始。'); render(); }
  catch (error) { status('本地模块加载失败，请重新安装完整插件包：' + error.message, true); updateControls(); }
}
void initialize();
