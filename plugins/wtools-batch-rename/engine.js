(function expose(factory) {
  if (typeof module === 'object') module.exports = factory();
  else self.renameRules = factory();
})(function createRules() {
  const forbidden = /[<>:"/\\|?*\u0000-\u001f]/u;
  const reserved = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)$/i;

  function invalidName(name) {
    if (typeof name !== 'string' || !name || name === '.' || name === '..') return '名称不能为空';
    if (forbidden.test(name)) return '包含 Windows 文件名禁用字符';
    if (/[. ]$/u.test(name)) return '名称不能以空格或句点结尾';
    if (reserved.test(name.split('.')[0].trimEnd())) return '使用了 Windows 保留名称';
    if (name.length > 255) return '名称超过 255 个 UTF-16 字符单元';
    return '';
  }

  function splitName(name, directory) {
    const dot = directory ? -1 : name.lastIndexOf('.');
    return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  }

  function formatSequence(value, type, width) {
    if (!Number.isSafeInteger(value)) throw new Error('序号超出安全整数范围');
    if (type === 'decimal') {
      return (value < 0 ? '-' : '') + String(Math.abs(value)).padStart(width, '0');
    }
    if (value < 1) throw new Error('字母序号必须大于 0');
    let result = '';
    const base = type === 'upper' ? 65 : 97;
    while (value > 0) {
      value -= 1;
      result = String.fromCharCode(base + value % 26) + result;
      value = Math.floor(value / 26);
    }
    return result;
  }

  function integer(value, label) {
    if (value === '' || !Number.isSafeInteger(Number(value))) throw new Error(label + '须为整数');
    return Number(value);
  }

  function localDate(value) {
    if (!Number.isFinite(value)) return '';
    const date = new Date(value);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map(part => String(part).padStart(2, '0')).join('-');
  }

  function generate(mode, rows, options) {
    if (mode === 'replace') {
      const rules = options.rules.flatMap((rule, index) => {
        if (!rule.find) return [];
        try {
          const pattern = rule.regex ? rule.find : rule.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return [{
            expression: new RegExp(pattern, 'gu' + (rule.ignoreCase ? 'i' : '')),
            replacement: rule.regex ? rule.replacement : () => rule.replacement
          }];
        } catch (error) {
          throw new Error(`第 ${index + 1} 条正则表达式无效：${error.message}`);
        }
      });
      return rows.map(row => {
        const [stem, extension] = splitName(row.name, row.directory || options.includeExtension);
        return rules.reduce((name, rule) => name.replace(rule.expression, rule.replacement), stem) + extension;
      });
    }
    if (mode === 'insert') {
      const position = options.position === 'index' ? integer(options.index, '插入位置') : 0;
      if (position < 0) throw new Error('插入位置不能小于 0');
      return rows.map((row, index) => {
        const [stem, extension] = splitName(row.name, row.directory);
        const fields = {
          name: stem, ext: extension.slice(1), index: index + 1,
          date: localDate(row.modifiedAt), created: localDate(row.createdAt)
        };
        const value = options.text.replace(/\{(name|ext|index|date|created)\}/g, (_, key) => fields[key]);
        const characters = [...stem];
        const offset = options.position === 'end' ? characters.length : position;
        return characters.slice(0, offset).join('') + value + characters.slice(offset).join('') + extension;
      });
    }
    if (mode === 'number') {
      const start = integer(options.start, '起始序号');
      const step = integer(options.step, '步长');
      const width = options.type === 'decimal' ? integer(options.width, '补零位数') : 0;
      if (!step || width < 0 || width > 32) throw new Error('步长不能为 0，补零位数须在 0 至 32 之间');
      return rows.map((row, index) => {
        const [, extension] = splitName(row.name, row.directory);
        return options.prefix + formatSequence(start + index * step, options.type, width) + options.suffix + extension;
      });
    }
    return rows.map(row => row.name);
  }

  function parseSuggestions(content, rows) {
    if (typeof content !== 'string') throw new Error('模型未返回名称');
    let values;
    try {
      values = JSON.parse(content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
    } catch {
      throw new Error('模型返回的名称格式无效，请重新生成');
    }
    if (!Array.isArray(values) || values.length !== rows.length) throw new Error('模型返回的文件数量不匹配');
    const suggestions = new Map();
    for (const value of values) {
      if (!value || !Number.isInteger(value.id) || value.id < 1 || value.id > rows.length ||
          suggestions.has(value.id) || typeof value.stem !== 'string') {
        throw new Error('模型返回的文件编号或名称无效');
      }
      const row = rows[value.id - 1];
      suggestions.set(value.id, value.stem + splitName(row.name, row.directory)[1]);
    }
    return rows.map((_, index) => suggestions.get(index + 1));
  }

  return { invalidName, splitName, generate, parseSuggestions };
});
