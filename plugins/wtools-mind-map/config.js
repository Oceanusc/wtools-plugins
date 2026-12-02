export const layouts = [
  ['logicalStructure', '向右逻辑图'], ['logicalStructureLeft', '向左逻辑图'],
  ['mindMap', '思维导图'], ['organizationStructure', '组织结构图'],
  ['catalogOrganization', '目录组织图'], ['timeline', '横向时间轴'],
  ['verticalTimeline', '竖向时间轴'], ['fishbone', '鱼骨图'],
  ['rightFishbone', '向右鱼骨图'], ['timeline2', '交错时间轴']
];
const palettes = [
  ['blue', '晴空蓝', '#f7faff', '#4b83e8', '#e7f0ff', '#4672ad', '#263954'],
  ['mint', '薄荷绿', '#f5fbf8', '#54b68c', '#e8f7ef', '#60a68a', '#2b5142'],
  ['violet', '鸢尾紫', '#fbf9ff', '#8b72d5', '#f0eaff', '#9f8ac9', '#51436a'],
  ['sunset', '落日橙', '#fffaf2', '#dc924a', '#fff0d4', '#d8ac66', '#7b512d'],
  ['rose', '蔷薇粉', '#fff8fa', '#d67a96', '#ffeaf0', '#d5a0b0', '#764454'],
  ['ink', '水墨', '#ffffff', '#303b4d', '#f4f5f7', '#727d8e', '#303b4d'],
  ['ocean', '深海', '#17263b', '#508cda', '#243e5d', '#5481af', '#deebfb'],
  ['night', '夜航', '#20232e', '#8a81d4', '#353347', '#79749e', '#eceaf8'],
  ['forest', '暗夜森林', '#1e2e2b', '#58a990', '#2a433b', '#578778', '#e1f2ec'],
  ['paper', '手帐', '#fcf2df', '#d88b38', '#f8dc92', '#b1bc61', '#825727'],
  ['lemon', '柠檬', '#fffef5', '#e6c74d', '#fbf4ce', '#c4b764', '#62562d'],
  ['ice', '冰川', '#f5fbfd', '#4ba7b7', '#e3f3f7', '#80b6bf', '#325a66']
];
export const themes = palettes.map(([id, name, background, primary, fill, line, text]) => ({
  id, name, background, primary, fill, line, text,
  config: {
    backgroundColor: background, lineColor: line, lineWidth: 2, lineStyle: 'curve',
    fontFamily: 'Microsoft YaHei, sans-serif', color: text, paddingX: 18, paddingY: 10,
    root: {fillColor: primary, color: ['lemon'].includes(id) ? '#443b1e' : '#fff', fontSize: 25, fontWeight: 'bold', borderColor: primary, borderWidth: 0, borderRadius: 10},
    second: {fillColor: fill, color: text, fontSize: 18, borderColor: line, borderWidth: 1, borderRadius: 7},
    node: {fillColor: 'transparent', color: text, fontSize: 15, borderWidth: 0},
    generalization: {fillColor: fill, color: text, borderColor: line, borderRadius: 6},
    generalizationLineColor: line, associativeLineColor: line
  }
}));
export const defaultPrefs = {
  theme: 'blue', layout: 'mindMap', appearance: 'system', grid: false,
  minimap: false, scrollbars: true, autoSave: true, wheel: 'move',
  ai: {endpoint: 'https://api.openai.com/v1/chat/completions', model: '', rememberKey: false}
};
export const iconPaths = {
  plus: 'M12 5v14M5 12h14', file: 'M14 2H6a2 2 0 0 0-2 2v16h16V8zM14 2v6h6',
  folder: 'M3 7V4h6l2 3h10v13H3z', clock: 'M12 8v5h4M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  home: 'm3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9', settings: 'M9 3h6l1 4 4 1v8l-4 1-1 4H9l-1-4-4-1V8l4-1zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  undo: 'M9 5 3 11l6 6M3 11h11a7 7 0 0 1 7 7', redo: 'm15 5 6 6-6 6M21 11H10a7 7 0 0 0-7 7',
  child: 'M3 4h9v5H3zM7 9v9h6M13 15h8v6h-8z', sibling: 'M9 3h12v6H9zM9 15h12v6H9zM3 6v12M3 6h6M3 18h6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  image: 'M3 3h18v18H3zM3 16l6-6 5 5 3-3 4 4M16 7h.01',
  smile: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 9h.01M16 9h.01M8 14q4 5 8 0',
  link: 'm10 13 4-4M8 15l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 9l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0',
  note: 'M4 3h16v18H4zM8 7h8M8 11h8M8 15h5', tag: 'M3 3h8l10 10-8 8L3 11zM7 7h.01',
  summary: 'M4 3h7v7H4zM14 3h7v7h-7zM4 14h7v7H4zM14 14h7v7h-7z',
  relation: 'M4 5h12l4 4-4 4M20 19H8l-4-4 4-4', formula: 'M19 4H5l7 8-7 8h14',
  frame: 'M3 3h18v18H3zM7 7h10v10H7z', import: 'M14 3h7v18h-7M3 12h13M7 8l-4 4 4 4',
  export: 'M4 14v7h16v-7M12 16V3M7 8l5-5 5 5', save: 'M3 3h15l3 3v15H3zM7 3v6h10V3M7 21v-8h10v8',
  brush: 'm14 3 7 7-9 9-7-7zM5 12l-3 9 10-2', theme: 'M9 3 3 6l3 6 2-1v10h8V11l2 1 3-6-6-3q-3 4-6 0',
  structure: 'M8 2h8v6H8zM12 8v5M4 13h16M4 13v4M12 13v4M20 13v4M1 17h6v5H1zM9 17h6v5H9zM17 17h6v5h-6z',
  outline: 'M4 5h16M4 12h12M4 19h16', search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  close: 'm6 6 12 12M6 18 18 6', ai: 'm12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
  fit: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6', minus: 'M5 12h14',
  target: 'M12 2v4M12 18v4M2 12h4M18 12h4M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  map: 'm3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16',
  sun: 'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  play: 'M3 3h18v14H3zM9 7l6 3-6 3zM12 17v5M7 22l5-5 5 5',
  keyboard: 'M2 5h20v14H2zM5 9h1M9 9h1M13 9h1M17 9h1M5 13h1M9 13h1M13 13h5M6 16h12',
  copy: 'M8 8h13v13H8zM16 8V3H3v13h5', more: 'M5 12h.01M12 12h.01M19 12h.01', check: 'm5 12 4 4L19 6',
  chevron: 'm9 5 7 7-7 7', info: 'M12 11v6M12 7h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'
};
export function svgIcon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${iconPaths[name] || iconPaths.file}"/></svg>`;
}
