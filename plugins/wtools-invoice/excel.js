import { fields, warnings, pause } from './invoice.js';

// A small, offline OOXML writer. Invoice identifiers are always inline strings.
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
function escape(value) {
  return String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}
function cell(column, row, value, numeric = false, style = 0) {
  const ref = String.fromCharCode(65 + column) + row;
  if (value === null || value === undefined) return `<c r="${ref}" s="${style}"/>`;
  return numeric ? `<c r="${ref}" s="${style}"><v>${Number(value)}</v></c>` : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
}
function relationships(items) {
  return XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
}
export async function exportExcel(items, repeated, context) {
  const columns = ['文件名', ...Object.values(fields), '重复状态', '核对提示'];
  const rows = [`<row r="1">${columns.map((title, i) => cell(i, 1, title, false, 1)).join('')}</row>`];
  const keys = Object.keys(fields);
  for (let i = 0; i < items.length; i++) {
    context.check();
    const item = items[i], values = [item.name, ...keys.map(key => item.info[key]), repeated.has(item.id) ? '重复' : item.info.number ? '唯一' : '号码缺失，无法查重', warnings(item).join('；')];
    rows.push(`<row r="${i + 2}">${values.map((value, col) => {
      const monetary = col >= 6 && col <= 8;
      return cell(col, i + 2, monetary && value !== null ? value / 100 : value, monetary, monetary ? 2 : 0);
    }).join('')}</row>`);
    context.progress(i + 1, items.length); await pause();
  }
  const totals = ['导出合计（含所列重复票）', '', '', '', '', '', ...['amount', 'tax', 'total'].map(key => items.reduce((sum, item) => sum + (item.info[key] ?? 0), 0) / 100), '', '未识别金额不计入合计，请核对后使用'];
  rows.push(`<row r="${items.length + 2}">${totals.map((value, col) => cell(col, items.length + 2, value, col >= 6 && col <= 8, col >= 6 && col <= 8 ? 2 : 1)).join('')}</row>`);
  const zip = new window.JSZip();
  zip.file('[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
  zip.file('_rels/.rels', relationships([['rId1', 'officeDocument', 'xl/workbook.xml']]));
  zip.file('xl/workbook.xml', XML + `<workbook xmlns="${S}" xmlns:r="${R}"><bookViews><workbookView/></bookViews><sheets><sheet name="发票信息" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', relationships([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'styles', 'styles.xml']]));
  zip.file('xl/styles.xml', XML + `<styleSheet xmlns="${S}"><fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="11"/><name val="Microsoft YaHei"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  zip.file('xl/worksheets/sheet1.xml', XML + `<worksheet xmlns="${S}"><dimension ref="A1:K${items.length + 2}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="22"/><cols><col min="1" max="1" width="32" customWidth="1"/><col min="2" max="3" width="24" customWidth="1"/><col min="4" max="4" width="15" customWidth="1"/><col min="5" max="6" width="35" customWidth="1"/><col min="7" max="9" width="16" customWidth="1"/><col min="10" max="11" width="30" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData><autoFilter ref="A1:K${items.length + 1}"/></worksheet>`);
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', compression: 'DEFLATE' }, () => context.check());
  context.check(); return blob;
}
