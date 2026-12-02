// Conservative extraction from the first page of one invoice PDF.
export const fields = {
  code: '发票代码', number: '发票号码', date: '开票日期', buyer: '购买方', seller: '销售方',
  amount: '金额', tax: '税额', total: '价税合计',
};
export const pause = () => new Promise(resolve => setTimeout(resolve, 0));
export const money = value => value === null || value === undefined ? '—' : `¥${(value / 100).toFixed(2)}`;
export function cents(value) {
  const normalized = String(value).replace(/[,，￥¥\s]/g, '').replace(/−/g, '-');
  const match = /^([+-]?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) return null;
  return (Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0'))) * (match[1] === '-' ? -1 : 1);
}
export function validDate(value) {
  const match = /^(\d{4})[-年/.]?(\d{1,2})[-月/.]?(\d{1,2})日?$/.exec(value);
  if (!match) return '';
  const [, y, m, d] = match, date = new Date(Date.UTC(+y, +m - 1, +d));
  return date.getUTCFullYear() === +y && date.getUTCMonth() === +m - 1 && date.getUTCDate() === +d
    ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : '';
}
export function textLines(content, viewport, transform) {
  const rows = [];
  for (const cell of content.items) {
    if (!cell.str?.trim()) continue;
    const position = transform(viewport.transform, cell.transform), x = position[4], y = position[5];
    const height = Math.max(1, Math.hypot(position[2], position[3]));
    let row = rows.find(row => Math.abs(row.y - y) <= Math.max(2, Math.min(row.height, height) * .4));
    if (!row) { row = { y, height, cells: [] }; rows.push(row); }
    row.cells.push({ x, text: cell.str.normalize('NFKC') });
  }
  return rows.sort((a, b) => a.y - b.y).map(row => row.cells.sort((a, b) => a.x - b.x).map(cell => cell.text).join(' ').replace(/[\u200b-\u200f\ufeff]/g, ''));
}
const MONEY_PATTERN = '[+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?';
export function parseInvoice(lines) {
  const compact = lines.map(line => line.replace(/\s/g, ''));
  const text = compact.join('\n');
  const info = { code: '', number: '', date: '', buyer: '', seller: '', amount: null, tax: null, total: null };
  info.code = /发票代码[:：]?(\d{12}|\d{10})(?!\d)/.exec(text)?.[1] || '';
  info.number = /发票号码[:：]?(\d{20}|\d{8})(?!\d)/.exec(text)?.[1] || '';
  const rawDate = /开票日期[:：]?(\d{4}(?:年|[-/.])\d{1,2}(?:月|[-/.])\d{1,2}日?)/.exec(text)?.[1];
  if (rawDate) info.date = validDate(rawDate);
  // Both traditional vertical layouts and left/right digital invoice name rows.
  const names = [];
  for (const line of compact) {
    const matches = [...line.matchAll(/(?:名称|名\s*称)[:：]([^:：]+?)(?=(?:名称|纳税人识别号|统一社会信用代码|购买方|销售方|地址|电话|开户行|账号)[:：]?|$)/g)];
    for (const match of matches) {
      const name = match[1].replace(/(?:购买方|销售方)(?:信息)?$/, '').trim();
      if (name && !/[￥¥]/.test(name)) names.push(name);
    }
  }
  info.buyer = /(?:购买方名称|购方名称)[:：]([^\n]+?)(?=销售方|销方|纳税人|统一社会|$|\n)/.exec(text)?.[1] || names[0] || '';
  info.seller = /(?:销售方名称|销方名称)[:：]([^\n]+?)(?=购买方|购方|纳税人|统一社会|$|\n)/.exec(text)?.[1] || (names.length > 1 ? names[names.length - 1] : '');
  function labeled(labels) {
    const expression = new RegExp(`(?:${labels})[:：]?[￥¥]?(${MONEY_PATTERN})(?![\\d.])`);
    return cents(expression.exec(text)?.[1] ?? '');
  }
  info.amount = labeled('不含税金额|金额合计|合计金额');
  info.tax = labeled('税额合计|合计税额');
  info.total = labeled('价税合计(?:\\(小写\\))?|小写(?:\\))?');
  // The totals row is separate from the grand total; rates and item rows are ignored.
  for (const line of compact) {
    if (!/^合计[:：￥¥+\-\d]/.test(line)) continue;
    const values = [...line.matchAll(/[￥¥]([+-]?[\d,]+\.\d{1,2})(?!\d)/g)].map(match => cents(match[1]));
    if (values.length === 2) {
      info.amount ??= values[0]; info.tax ??= values[1];
    } else if (values.length === 1 && /免税|不征税|\*{3}/.test(line)) {
      info.amount ??= values[0]; info.tax ??= 0;
    }
  }
  // Derive only when two identified monetary fields are present.
  if (info.total !== null && info.amount !== null && info.tax === null) info.tax = info.total - info.amount;
  if (info.total !== null && info.tax !== null && info.amount === null) info.amount = info.total - info.tax;
  if (info.amount !== null && info.tax !== null && info.total === null) info.total = info.amount + info.tax;
  return info;
}
export function warnings(item) {
  const result = [];
  if (!item.hasText && !item.corrected) result.push('无可提取文字，请手动填写');
  if (!item.info.number || !item.info.date || item.info.total === null || item.info.amount === null || item.info.tax === null) result.push('信息不完整，请核对');
  if (item.info.amount !== null && item.info.tax !== null && item.info.total !== null && item.info.amount + item.info.tax !== item.info.total) result.push('金额与税额之和不等于价税合计');
  return result;
}
export function duplicates(items) {
  const seen = new Set(), repeated = new Set();
  for (const item of items) {
    if (!item.info.number) continue;
    const key = `${item.info.code}:${item.info.number}`;
    if (seen.has(key)) repeated.add(item.id); else seen.add(key);
  }
  return repeated;
}
export function safeSegment(value, fallback = '未识别') {
  let name = String(value).normalize('NFKC').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_').replace(/[. ]+$/g, '').trim().slice(0, 100).replace(/[. ]+$/g, '');
  if (!name || /^\.+$/.test(name)) name = fallback;
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name)) name = '_' + name;
  return name;
}
export const tokens = ['购买方', '销售方', '开票方', '开票日期', '年份', '年月', '金额', '税额', '价税合计', '发票代码', '发票号码', '原文件名', '序号'];
export function expand(template, item, index) {
  if (!template.trim()) throw new Error('模板不能为空。');
  const info = item.info, date = info.date.replace(/-/g, '');
  const values = {
    '购买方': info.buyer, '销售方': info.seller, '开票方': info.seller, '开票日期': date,
    '年份': date.slice(0, 4), '年月': date ? `${date.slice(0, 4)}-${date.slice(4, 6)}` : '',
    '金额': info.amount === null ? '' : (info.amount / 100).toFixed(2),
    '税额': info.tax === null ? '' : (info.tax / 100).toFixed(2),
    '价税合计': info.total === null ? '' : (info.total / 100).toFixed(2),
    '发票代码': info.code, '发票号码': info.number, '原文件名': item.name.replace(/\.pdf$/i, ''), '序号': String(index + 1).padStart(3, '0'),
  };
  const result = template.replace(/\{([^{}]+)\}/g, (_, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`未知字段：{${key}}`);
    return safeSegment(values[key]);
  });
  if (/[{}]/.test(result)) throw new Error('模板中的大括号不完整。');
  return result;
}
export function planPaths(items, mode, nameTemplate, folderTemplate, archiveRename) {
  const used = new Set();
  return items.map((item, index) => {
    let folders = [];
    if (mode === 'archive') {
      const segments = folderTemplate.trim().split('/');
      if (segments.length > 4 || segments.some(part => !part.trim() || /^\.{1,2}$/.test(part.trim()))) throw new Error('文件夹模板需为 1–4 层，不能包含空目录、. 或 ..。');
      folders = segments.map(part => safeSegment(expand(part, item, index)));
    }
    const name = mode === 'rename' || archiveRename ? safeSegment(expand(nameTemplate.replace(/\.pdf$/i, ''), item, index)) + '.pdf' : safeSegment(item.name.replace(/\.pdf$/i, '')) + '.pdf';
    const prefix = folders.length ? folders.join('/') + '/' : '';
    let path = prefix + name, suffix = 2;
    while (used.has(path.toLocaleLowerCase())) path = prefix + name.replace(/\.pdf$/i, ` (${suffix++}).pdf`);
    used.add(path.toLocaleLowerCase());
    return { item, path };
  });
}
