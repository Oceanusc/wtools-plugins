import DOMPurify from './vendor/purify.js';
import {defaultPrefs, layouts, themes} from './config.js';

export const PREFIX = 'mind-map:v1:';
export const MAX_FILE = 16 * 1024 * 1024;
export const clone = value => JSON.parse(JSON.stringify(value));
export const filename = value => (String(value).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').slice(0, 100) || '未命名导图');
export const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function plainText(value) {
  const el = document.createElement('div');
  el.innerHTML = DOMPurify.sanitize(String(value || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div)>/gi, '\n'), {FORBID_TAGS: ['img', 'svg', 'style']});
  return (el.textContent || '').trimEnd();
}
export function cleanHTML(value) {
  return DOMPurify.sanitize(String(value || ''), {
    USE_PROFILES: {html: true, mathMl: true},
    FORBID_TAGS: ['img', 'a', 'video', 'audio', 'style', 'iframe', 'form', 'input'],
    FORBID_ATTR: ['src', 'srcset', 'href', 'id']
  }).replace(/url\s*\([^)]*\)/gi, 'none');
}
export function replaceRichText(html, query, replacement) {
  const element = document.createElement('div'); element.innerHTML = cleanHTML(html);
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const nodes = []; let text = '', node;
  while ((node = walker.nextNode())) {const start=text.length; text+=node.nodeValue; nodes.push({node,start,end:text.length});}
  const matches = []; let offset=0,index;
  while ((index=text.indexOf(query,offset))!==-1) {matches.push(index);offset=index+query.length;}
  for (const start of matches.reverse()) {
    const end=start+query.length;
    const first=nodes.find(item=>item.start<=start&&item.end>start);
    const last=nodes.find(item=>item.start<end&&item.end>=end);
    if(!first||!last)continue;
    const range=document.createRange(); range.setStart(first.node,start-first.start); range.setEnd(last.node,end-last.start);
    range.deleteContents(); range.insertNode(document.createTextNode(replacement));
  }
  return {html:element.innerHTML,count:matches.length};
}
export function safeLink(value) {
  if (!value) return '';
  const url = new URL(String(value));
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('链接需要是不含账号密码的 HTTP(S) 地址');
  return url.href;
}
function safeConfig(value, depth = 0) {
  if (depth > 12) return undefined;
  if (Array.isArray(value)) return value.slice(0, 300).map(v => safeConfig(v, depth + 1));
  if (value && typeof value === 'object') {
    const next = {};
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) continue;
      next[key] = safeConfig(item, depth + 1);
    }
    return next;
  }
  if (typeof value === 'string' && (/url\s*\(|^\s*(?:https?:|javascript:|file:|blob:)/i.test(value))) return '';
  return ['string', 'number', 'boolean'].includes(typeof value) || value === null ? value : undefined;
}
export function normalizeDocument(input) {
  if (!input || typeof input !== 'object') throw new Error('导图格式无效');
  const source = input.root ? input : {root: input};
  const imageMap = source.root?.data?.imgMap || {};
  let count = 0;
  const uids = new Set();
  function node(raw, depth = 0) {
    if (!raw?.data || typeof raw.data !== 'object' || Array.isArray(raw.data) || depth > 80 || ++count > 5000) throw new Error('节点格式无效，或超过 5000 个节点 / 80 层限制');
    const data = safeConfig(raw.data);
    data.text = raw.data.richText ? cleanHTML(raw.data.text) : String(raw.data.text ?? '');
    if (data.text.length > 200000) throw new Error('单节点内容过长');
    data.richText = raw.data.richText === true;
    const uid = typeof raw.data.uid === 'string' && raw.data.uid.length < 160 ? raw.data.uid : crypto.randomUUID();
    data.uid = uids.has(uid) ? crypto.randomUUID() : uid;
    uids.add(data.uid);
    delete data.isActive;
    const image = imageMap[raw.data.image] || raw.data.image || '';
    data.image = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(image) ? image : '';
    delete data.imgMap;
    data.note = cleanHTML(raw.data.note);
    try { data.hyperlink = safeLink(raw.data.hyperlink); } catch { data.hyperlink = ''; }
    data.icon = Array.isArray(raw.data.icon) ? raw.data.icon.filter(v => typeof v === 'string' && /^[^\x00-\x1f<>]{1,120}$/u.test(v)).slice(0, 12) : [];
    data.tag = Array.isArray(raw.data.tag) ? raw.data.tag.slice(0, 20).map(v => typeof v === 'string' ? v : String(v?.text || '')).filter(Boolean) : [];
    if (raw.data.generalization) {
      data.generalization = [].concat(raw.data.generalization).slice(0, 50).map(g => {
        const next = safeConfig(g);
        next.text = g.richText ? cleanHTML(g.text) : String(g.text || '概要');
        return next;
      });
    }
    if (raw.children && !Array.isArray(raw.children)) throw new Error('子节点需要是数组');
    return {data, children: (raw.children || []).map(child => node(child, depth + 1))};
  }
  const root = node(source.root);
  root.smmVersion = '0.14.0-fix.3';
  return {
    root,
    layout: layouts.some(([id]) => id === source.layout) ? source.layout : 'mindMap',
    theme: {template: typeof source.theme?.template === 'string' ? source.theme.template : 'blue', config: safeConfig(source.theme?.config || {})},
    view: source.view ? safeConfig(source.view) : undefined
  };
}
export function createDocument(title, prefs) {
  const child = text => ({data: {text, uid: crypto.randomUUID()}, children: []});
  return {
    root: {data: {text: title, uid: crypto.randomUUID()}, children: [child('灵感与想法'), child('目标与计划'), child('开始行动')]},
    layout: prefs.layout, theme: {template: prefs.theme, config: {}}
  };
}
export function readPrefs(api) {
  const saved = api.dbStorage.getItem('mind-map:preferences') || {};
  const prefs = {...clone(defaultPrefs), ...saved, ai: {...defaultPrefs.ai, ...saved.ai}};
  if (!themes.some(t => t.id === prefs.theme)) prefs.theme = defaultPrefs.theme;
  if (!layouts.some(([id]) => id === prefs.layout)) prefs.layout = defaultPrefs.layout;
  if (!['system', 'light', 'dark'].includes(prefs.appearance)) prefs.appearance = 'system';
  if (!['move', 'zoom'].includes(prefs.wheel)) prefs.wheel = 'move';
  if (!prefs.ai.rememberKey) delete prefs.ai.key;
  return prefs;
}
export function writePrefs(api, prefs) {
  api.dbStorage.setItem('mind-map:preferences', clone(prefs));
}
export function readRecords(api) {
  const rows = api.db.allDocs(PREFIX);
  if (!Array.isArray(rows)) throw new Error('无法读取导图文档库');
  return rows.filter(r => r.schemaVersion === 1 && r.document).map(row => ({...row, document: normalizeDocument(row.document)}));
}
export function putRecord(api, row) {
  const result = api.db.put(row);
  if (!result?.ok) throw new Error(result?.message || '保存失败，请导出备份并检查本机存储空间');
  return {...row, _rev: result.rev};
}
export function removeRecord(api, row) {
  const result = api.db.remove(row);
  if (!result?.ok) throw new Error(result?.message || '删除失败');
}
export function makeRecord(title, document, folder = '') {
  const now = Date.now();
  return {_id: PREFIX + crypto.randomUUID(), schemaVersion: 1, title: title || '未命名导图', document, folder, createdAt: now, updatedAt: now, lastOpenedAt: now, watermark: ''};
}
export function download(blob, name) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export async function parseFile(file, MindMap) {
  if (file.size > MAX_FILE) throw new Error(`${file.name} 超过 16 MiB 限制`);
  let data;
  if (/\.xmind$/i.test(file.name)) data = await MindMap.xmind.parseXmindFile(file);
  else if (/\.(?:md|markdown)$/i.test(file.name)) data = MindMap.markdown.transformMarkdownTo(await file.text());
  else data = JSON.parse(await file.text());
  if (data?.document) data = data.document;
  return normalizeDocument(data);
}
export function getTheme(id) { return themes.find(t => t.id === id) || themes[0]; }
