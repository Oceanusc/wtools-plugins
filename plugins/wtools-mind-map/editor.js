import MindMap from './vendor/mind-map.js';
import {themes, layouts, svgIcon} from './config.js';
import {clone, filename, plainText, replaceRichText, escapeHTML, safeLink, normalizeDocument, download} from './model.js';

for (const theme of themes) MindMap.defineTheme(theme.id, theme.config);
// Keep images portable in JSON rather than using an engine-private image map.
MindMap.pluginList = MindMap.pluginList.filter(plugin => plugin.instanceName !== 'nodeBase64ImageStorage');
const $ = id => document.getElementById(id);
const panelNames = {node:'节点样式', base:'基础样式', themes:'主题', layouts:'结构', outline:'大纲', icons:'图标与贴纸', shortcuts:'快捷键'};
const shapeOptions = [['roundedRectangle','圆角矩形'],['rectangle','矩形'],['ellipse','椭圆'],['diamond','菱形'],['parallelogram','平行四边形'],['octagonalRectangle','八角矩形'],['circle','圆形']];
const shortcuts = [['添加子节点','Tab'],['添加同级节点','Enter'],['编辑节点','F2 / 双击'],['删除节点','Delete'],['多选节点','Ctrl + 点击'],['框选节点','Ctrl + 拖动'],['撤销','Ctrl + Z'],['重做','Ctrl + Y'],['复制 / 剪切 / 粘贴节点','Ctrl + C / X / V'],['保存到文档库','Ctrl + S'],['搜索与替换','Ctrl + F'],['适应画布','Ctrl + 0'],['缩放','Ctrl + 滚轮'],['演示翻页','← / →'],['退出演示','Esc']];
export {MindMap};

export class Editor {
  constructor({prefs, changed, toast, ask}) {
    this.getPrefs = prefs; this.changed = changed; this.toast = toast; this.ask = ask;
    this.map = null; this.panel = ''; this.row = null; this.refreshTimer = null; this.miniTimer = null; this.loading = false;
    this.observer = new ResizeObserver(() => {
      if (!this.map || $('editor-view').hidden) return;
      this.map.resize(); this.resizeScrollbars();
    });
    this.observer.observe($('canvas'));
    document.querySelectorAll('[data-rich]').forEach(button => {
      button.addEventListener('pointerdown', e => e.preventDefault());
      button.onclick = () => {
        const key = button.dataset.rich;
        if (key === 'clear') this.map?.richText.removeFormat();
        else this.map?.richText.formatText({[key]:!this.richFormat?.[key]});
      };
    });
    $('rich-color').onchange = () => this.map?.richText.formatText({color:$('rich-color').value});
    $('rich-size').onchange = () => this.map?.richText.formatText({size:$('rich-size').value});
    $('node-image').addEventListener('change', () => this.addImage().catch(e => this.toast(e.message, true)));
    $('node-query').addEventListener('input', () => this.search());
    $('canvas').addEventListener('keydown', e => {
      if (e.key === 'Escape' && !this.map?.demonstrate?.isInDemonstrate) this.map?.painter?.endPainter();
    });
    for (const [id, direction] of [['horizontal-scroll','horizontal'], ['vertical-scroll','vertical']]) {
      const el = $(id);
      el.addEventListener('pointerdown', e => {
        if (!this.map) return;
        const track = el.getBoundingClientRect();
        const offset = direction === 'horizontal' ? e.clientX - track.left : e.clientY - track.top;
        const thumb = el.firstElementChild;
        this.map.scrollbar.updateMindMapView(direction, Math.max(0, offset - (direction === 'horizontal' ? thumb.offsetWidth : thumb.offsetHeight) / 2));
        this.scrollDrag = {direction, offset, initial: parseFloat(direction === 'horizontal' ? thumb.style.left : thumb.style.top) / 100 * (direction === 'horizontal' ? el.clientWidth : el.clientHeight), x:e.clientX, y:e.clientY};
        el.setPointerCapture(e.pointerId); e.preventDefault();
      });
      el.addEventListener('pointermove', e => {
        if (!this.scrollDrag || !this.map) return;
        const d = this.scrollDrag;
        this.map.scrollbar.updateMindMapView(d.direction, d.initial + (d.direction === 'horizontal' ? e.clientX - d.x : e.clientY - d.y));
      });
      el.addEventListener('pointerup', () => {this.scrollDrag = null;});
      el.addEventListener('pointercancel', () => {this.scrollDrag = null;});
    }
    $('minimap').addEventListener('pointerdown', e => {
      if (!this.map) return;
      this.map.miniMap.onViewBoxMousedown(e); e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault();
    });
    $('minimap').addEventListener('pointermove', e => this.map?.miniMap.onViewBoxMousemove(e));
    $('minimap').addEventListener('pointerup', () => this.map?.miniMap.onMouseup());
    $('minimap').addEventListener('pointercancel', () => this.map?.miniMap.onMouseup());
  }
  mount(row) {
    this.destroy(); this.loading = true; this.row = row;
    const doc = normalizeDocument(row.document), prefs = this.getPrefs();
    const themeId = themes.some(t => t.id === doc.theme.template) ? doc.theme.template : prefs.theme;
    this.map = new MindMap({
      el: $('canvas'), data: clone(doc.root), layout: doc.layout,
      theme: themeId, themeConfig: clone(doc.theme.config), viewData: doc.view || null,
      defaultInsertSecondLevelNodeText: '新想法', defaultInsertBelowSecondLevelNodeText: '分支主题',
      defaultGeneralizationText: '概要', mousewheelAction: prefs.wheel,
      enableShortcutOnlyWhenMouseInSvg: false,
      customCheckEnableShortcut: event => !document.querySelector('dialog[open]') && !$('editor-view').hidden && (event.target === $('canvas') || this.map?.keyCommand.defaultEnableCheck(event)),
      maxHistoryCount: 60, minZoomRatio: 20, maxZoomRatio: 400,
      katexFontPath: new URL('./vendor/', location.href).href,
      getKatexOutputType: () => 'html',
      customNoteContentShow: {show: (note, left, top) => this.showNote(note, left, top), hide: () => this.hideNote()},
      watermarkConfig: {text: row.watermark || '', belowNode: true, textStyle: {color:'#8b98ab', opacity:0.12, fontSize:16}},
      errorHandler: () => this.toast('导图处理失败，请导出 JSON 备份后重试', true)
    });
    const map = this.map;
    map.on('data_change', () => { if (map !== this.map) return; if (!this.loading && !map.demonstrate?.isInDemonstrate) this.changed(); this.scheduleRefresh(); });
    map.on('node_active', () => this.refreshPanel());
    map.on('node_tree_render_end', () => this.scheduleRefresh());
    map.on('back_forward', (index, length) => {
      document.querySelector('[data-command="undo"]').disabled = index <= 0;
      document.querySelector('[data-command="redo"]').disabled = index >= length - 1;
    });
    map.on('scale', scale => {$('zoom-label').textContent = `${Math.round(scale * 100)}%`;});
    map.on('view_data_change', () => this.scheduleMinimap());
    map.on('search_info_change', ({currentIndex,total}) => {$('search-count').textContent = `${total ? currentIndex + 1 : 0} / ${total}`;});
    map.on('scrollbar_change', info => this.renderScrollbars(info));
    map.on('rich_text_selection_change', (selected, rect, format) => {
      this.richFormat = format || {};
      const toolbar = $('rich-toolbar');
      toolbar.hidden = !selected;
      if (selected && rect) {
        toolbar.style.left = `${Math.max(8,Math.min(rect.left,window.innerWidth-300))}px`;
        toolbar.style.top = `${Math.max(8,rect.top-48)}px`;
        document.querySelectorAll('[data-rich]').forEach(b=>b.setAttribute('aria-pressed',String(!!format?.[b.dataset.rich])));
      }
    });
    this.applyPrefs();
    requestAnimationFrame(() => {
      if (map !== this.map) return;
      this.loading = false; map.resize();
      if (!doc.view) map.view.fit(undefined, false, 120);
      this.scheduleRefresh(); $('canvas').focus({preventScroll:true});
    });
    this.openPanel(this.panel || '', true);
  }
  destroy() {
    this.loading = true;
    clearTimeout(this.refreshTimer); clearTimeout(this.miniTimer); this.hideNote();
    if (this.map) { this.map.destroy(); this.map = null; }
    $('canvas').replaceChildren(); $('search-bar').hidden = true; $('node-query').value = ''; $('rich-toolbar').hidden = true;
    $('minimap-content').replaceChildren(); this.scrollDrag = null;
  }
  flush() {
    if (!this.map) return;
    this.map.renderer.textEdit.hideEditTextBox();
    this.map.command.originAddHistory();
  }
  snapshot() { this.flush(); return this.map ? this.map.getData(true) : null; }
  applyPrefs() {
    if (!this.map) return;
    const prefs = this.getPrefs();
    $('canvas').classList.toggle('grid', prefs.grid);
    this.map.updateConfig({mousewheelAction:prefs.wheel});
    $('minimap').hidden = !prefs.minimap;
    document.querySelector('[data-command="minimap"]').setAttribute('aria-pressed', String(prefs.minimap));
    $('horizontal-scroll').hidden = !prefs.scrollbars; $('vertical-scroll').hidden = !prefs.scrollbars;
    this.resizeScrollbars(); this.scheduleMinimap();
  }
  resizeScrollbars() {
    if (!this.map) return;
    this.map.scrollbar.setScrollBarWrapSize($('horizontal-scroll').clientWidth, $('vertical-scroll').clientHeight);
    if (this.map.renderer.root) this.map.scrollbar.updateScrollbar();
  }
  renderScrollbars(info) {
    if (!this.getPrefs().scrollbars) return;
    const h = $('horizontal-scroll').firstElementChild, v = $('vertical-scroll').firstElementChild;
    h.style.width = `${info.horizontal.width}%`; h.style.left = `${info.horizontal.left}%`;
    v.style.height = `${info.vertical.height}%`; v.style.top = `${info.vertical.top}%`;
  }
  scheduleRefresh() {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      if (!this.map) return;
      let count = 0, length = 0;
      const walk = node => { count++; length += (node.data.richText ? plainText(node.data.text) : String(node.data.text || '')).length; (node.children || []).forEach(walk); };
      const root = this.map.getData(); if (root) walk(root);
      $('node-stats').textContent = `节点 ${count} · 字数 ${length}`;
      if (this.panel === 'outline') this.refreshPanel();
      this.scheduleMinimap();
    }, 180);
  }
  scheduleMinimap() {
    clearTimeout(this.miniTimer);
    if (!$('minimap').hidden) this.miniTimer = setTimeout(() => this.renderMinimap(), 160);
  }
  renderMinimap() {
    if (!this.map?.renderer.root || $('minimap').hidden) return;
    const info = this.map.miniMap.calculationMiniMap(176, 110);
    // This SVG is generated by the engine from already sanitized node data.
    $('minimap-content').innerHTML = info.svgHTML;
    const box = $('minimap-viewport');
    for (const [key,value] of Object.entries(info.viewBoxStyle)) box.style[key] = `${Number(value) + 7}px`;
  }
  node() {
    const node = this.map?.renderer.activeNodeList[0];
    if (!node) throw new Error('请先选择一个节点');
    return node;
  }
  focusNode(uid, callback = () => {}) {
    this.map.renderer.goTargetNode(uid, callback);
  }
  async command(name) {
    if (!this.map) return;
    const map = this.map;
    const exec = (...args) => map.execCommand(...args);
    if (name === 'panel-close') return this.openPanel('');
    if (name === 'undo') return exec('BACK');
    if (name === 'redo') return exec('FORWARD');
    if (name === 'zoom-in') return map.view.enlarge();
    if (name === 'zoom-out') return map.view.narrow();
    if (name === 'zoom-reset') return map.view.setScale(1);
    if (name === 'fit') return map.view.fit(undefined, false, 110);
    if (name === 'center') return map.renderer.setRootNodeCenter();
    if (name === 'presentation') { this.flush(); this.hideNote(); return map.demonstrate.enter(); }
    if (name === 'search') { $('search-bar').hidden = !$('search-bar').hidden; if (!$('search-bar').hidden) $('node-query').focus(); else map.search.endSearch(); return; }
    if (name === 'search-close') { $('search-bar').hidden = true; map.search.endSearch(); return; }
    if (name === 'search-next') return this.search();
    if (name === 'replace' || name === 'replace-all') return this.replace(name === 'replace-all');
    const node = this.node();
    if (name === 'sibling') {if (node.isRoot) throw new Error('中心主题没有同级节点，请添加子节点'); return exec('INSERT_NODE');}
    if (name === 'child') return exec('INSERT_CHILD_NODE');
    if (name === 'delete') {if (node.isRoot) throw new Error('中心主题不能删除'); return exec('REMOVE_NODE');}
    if (name === 'painter') { map.painter.startPainter(); this.toast('点击目标节点应用样式，点击空白处结束'); return; }
    if (name === 'image') {this.imageNode = node; $('node-image').click(); return;}
    if (name === 'relation') {map.associativeLine.createLineFromActiveNode(); this.toast('点击另一个节点创建关联线，选中线后按 Delete 删除'); return;}
    if (name === 'frame') {map.outerFrame.addOuterFrame(map.renderer.activeNodeList); return;}
    if (name === 'summary') {if (node.isRoot) throw new Error('请选择分支节点添加概要'); return exec('ADD_GENERALIZATION');}
    const prompts = {
      link: ['添加超链接', '链接地址', node.getData('hyperlink') || '', '输入 HTTP(S) 链接；留空可移除。'],
      note: ['节点备注', '备注内容', plainText(node.getData('note')), '留空可移除备注。'],
      tag: ['节点标签', '标签，使用逗号分隔', (node.getData('tag') || []).join(', '), '每个节点最多显示 5 个标签。'],
      formula: ['添加数学公式', 'LaTeX 公式', '', '例如：E=mc^2 或 \\frac{a}{b}。'],
      text: ['编辑普通文本', '节点内容', node.getData('richText') ? plainText(node.getData('text')) : node.getData('text'), '保存后以普通文本显示；双击节点可使用富文本编辑。']
    };
    if (!prompts[name]) return;
    const value = await this.ask(...prompts[name]);
    if (value === null || this.map !== map) return;
    if (name === 'link') exec('SET_NODE_HYPERLINK', node, safeLink(value.trim()));
    if (name === 'note') exec('SET_NODE_NOTE', node, escapeHTML(value).replace(/\n/g, '<br>'));
    if (name === 'tag') exec('SET_NODE_TAG', node, value.split(/[,，]/).map(v => v.trim()).filter(Boolean).slice(0, 20));
    if (name === 'formula' && value.trim()) exec('INSERT_FORMULA', value.trim(), [node]);
    if (name === 'text') exec('SET_NODE_TEXT', node, value, false);
  }
  search() {
    const query = $('node-query').value;
    if (!query) {this.map?.search.endSearch(); $('search-count').textContent = '0 / 0'; return;}
    this.map?.search.search(query);
  }
  replace(all) {
    // Replace literal strings; the upstream replacement uses an unescaped RegExp.
    const query = $('node-query').value, replacement = $('replace-text').value;
    if (!query) return;
    const map = this.map;
    this.flush();
    const root = clone(map.getData());
    const targetUid = map.search.matchNodeList[map.search.currentIndex]?.getData?.('uid') || map.search.matchNodeList[map.search.currentIndex]?.data?.uid;
    let count = 0;
    const walk = node => {
      if (all || node.data.uid === targetUid) {
        if (node.data.richText) {
          const result=replaceRichText(node.data.text,query,replacement);node.data.text=result.html;count+=result.count;
        } else if (String(node.data.text).includes(query)) {const parts=String(node.data.text).split(query);node.data.text=parts.join(replacement);count+=parts.length-1;}
      }
      (node.children || []).forEach(walk);
    };
    walk(root);
    if (!count) return this.toast('没有可替换的匹配内容');
    map.updateData(root); this.changed(); this.search(); this.toast(`已替换 ${count} 处文本`);
  }
  async addImage() {
    const file = $('node-image').files[0], node = this.imageNode, map = this.map;
    $('node-image').value = '';
    if (!file || !node || !map) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type) || file.size > 4 * 1024 * 1024) throw new Error('请选择 4 MiB 以内的 PNG、JPEG、GIF 或 WebP 图片');
    const data = await new Promise((resolve,reject) => {const r=new FileReader(); r.onload=()=>resolve(r.result); r.onerror=()=>reject(new Error('无法读取图片')); r.readAsDataURL(file);});
    const img = new Image(); img.src = data; await img.decode();
    if (map !== this.map) return;
    const ratio = Math.min(1, 220 / img.naturalWidth, 150 / img.naturalHeight);
    map.execCommand('SET_NODE_IMAGE', node, {url:data, title:file.name, width:Math.round(img.naturalWidth*ratio), height:Math.round(img.naturalHeight*ratio)});
  }
  openPanel(name, force = false) {
    this.panel = !force && this.panel === name ? '' : name;
    $('editor-panel').hidden = !this.panel;
    document.querySelectorAll('#panel-nav [data-panel]').forEach(b => {b.classList.toggle('active',b.dataset.panel === this.panel); b.setAttribute('aria-pressed',String(b.dataset.panel === this.panel));});
    if (this.panel) {$('panel-title').textContent = panelNames[this.panel]; this.refreshPanel(true);}
    requestAnimationFrame(() => this.map?.resize());
  }
  refreshPanel(force = false) {
    if (!this.panel || !this.map) return;
    const content = $('panel-content');
    if (!force && content.contains(document.activeElement)) return;
    content.replaceChildren();
    if (this.panel === 'themes') return this.renderThemes(content);
    if (this.panel === 'layouts') return this.renderLayouts(content);
    if (this.panel === 'shortcuts') {content.innerHTML = `<table class="keyboard-table">${shortcuts.map(([label,key])=>`<tr><td>${label}</td><td><kbd>${key}</kbd></td></tr>`).join('')}</table>`; return;}
    if (this.panel === 'outline') return this.renderOutline(content);
    if (this.panel === 'icons') return this.renderIcons(content);
    if (this.panel === 'node') return this.renderNodeStyles(content);
    if (this.panel === 'base') return this.renderBaseStyles(content);
  }
  renderThemes(content) {
    const grid = document.createElement('div'); grid.className = 'theme-grid';
    for (const t of themes) {
      const button = document.createElement('button'); button.className = 'theme-card'; button.classList.toggle('active', this.map.getTheme() === t.id);
      button.innerHTML = `<svg viewBox="0 0 160 70" style="background:${t.background}" aria-hidden="true"><path d="M44 35h35m0 0V19h22m-22 16v17h22" stroke="${t.line}" fill="none" stroke-width="1.5"/><rect x="8" y="24" width="45" height="22" rx="4" fill="${t.primary}"/><rect x="101" y="10" width="48" height="18" rx="3" fill="${t.fill}" stroke="${t.line}"/><rect x="101" y="43" width="48" height="18" rx="3" fill="${t.fill}" stroke="${t.line}"/></svg><span>${t.name}</span>`;
      button.onclick = () => {this.map.setTheme(t.id); this.map.setThemeConfig({}); this.changed(); this.refreshPanel(true);};
      grid.append(button);
    }
    content.append(grid);
  }
  renderLayouts(content) {
    const list = document.createElement('div'); list.className = 'layout-list';
    for (const [id,name] of layouts) {
      const b = document.createElement('button'); b.innerHTML = svgIcon('structure'); b.append(document.createTextNode(name)); b.classList.toggle('active',this.map.getLayout() === id);
      b.onclick = () => {this.map.setLayout(id); this.changed(); this.refreshPanel(true); requestAnimationFrame(()=>this.map?.view.fit(undefined,false,110));}; list.append(b);
    }
    content.append(list);
  }
  renderOutline(content) {
    const controls = document.createElement('div'); controls.className = 'outline-controls';
    for (const [label,command] of [['展开全部','EXPAND_ALL'],['收起全部','UNEXPAND_ALL']]) {const b = document.createElement('button');b.textContent=label;b.onclick=()=>this.map.execCommand(command);controls.append(b);}
    content.append(controls);
    const walk = (node, depth) => {
      const row = document.createElement('div'); row.className = 'outline-row'; row.style.paddingLeft = `${Math.min(depth,8)*13}px`;
      row.classList.toggle('active',this.map.renderer.activeNodeList.some(n=>n.uid === node.data.uid));
      const input = document.createElement('input'); input.value = node.data.richText ? plainText(node.data.text) : node.data.text; input.setAttribute('aria-label',`第 ${depth+1} 层节点内容`);
      input.onfocus = () => this.map.renderer.goTargetNode(node.data.uid);
      const commit = () => {
        if(input.value === (node.data.richText ? plainText(node.data.text) : node.data.text))return;
        const root=this.map.getData();
        const update=raw=>{if(raw.data.uid===node.data.uid){raw.data.text=input.value;raw.data.richText=false;return true;}return (raw.children||[]).some(update);};
        if(update(root))this.map.updateData(root);
      };
      input.onchange = commit;
      input.onkeydown = e => {if(e.key==='Enter'){e.preventDefault();commit();input.blur();this.focusNode(node.data.uid,()=>this.map.execCommand(node===root?'INSERT_CHILD_NODE':'INSERT_NODE'));}if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();commit();input.blur();this.focusNode(node.data.uid,()=>this.map.execCommand('INSERT_CHILD_NODE'));}};
      row.append(input);
      const add = document.createElement('button'); add.innerHTML = svgIcon('plus'); add.title='添加子节点'; add.setAttribute('aria-label','添加子节点'); add.onclick=()=>this.focusNode(node.data.uid,()=>this.map.execCommand('INSERT_CHILD_NODE')); row.append(add); content.append(row);
      (node.children || []).forEach(n=>walk(n,depth+1));
    };
    const root = this.map.getData(); if(root)walk(root,0);
    const hint = document.createElement('p'); hint.className='muted';hint.textContent='直接编辑大纲文本；Enter 添加同级，Tab 添加子节点。修改大纲文本会转换为普通文本。';content.append(hint);
  }
  field(content, label, type, value, change, options = []) {
    const wrapper = document.createElement('label'); wrapper.textContent = label;
    const input = document.createElement(type === 'select' ? 'select' : 'input');
    if(type === 'select')for(const [id,name] of options){const option=document.createElement('option');option.value=id;option.textContent=name;input.append(option);}else input.type=type;
    if(type === 'number'){input.min=1;input.max=120;}
    input.value=String(value ?? '');input.onchange=()=>{try{change(type==='number'?Number(input.value):input.value);}catch(e){this.toast(e.message,true);}};wrapper.append(input);content.append(wrapper);return input;
  }
  renderNodeStyles(content) {
    const node = this.map.renderer.activeNodeList[0];
    if (!node) {const p=document.createElement('p');p.className='muted';p.textContent='选择节点后，在这里调整文字、填充、边框和形状。';content.append(p);return;}
    const apply = (key,value) => {for(const n of this.map.renderer.activeNodeList)this.map.execCommand('SET_NODE_STYLE',n,key,value);};
    this.field(content,'字体','select',node.getStyle('fontFamily'),v=>apply('fontFamily',v),[['Microsoft YaHei, sans-serif','微软雅黑'],['宋体, SimSun, Songti SC','宋体'],['楷体, 楷体_GB2312, SimKai, STKaiti','楷体'],['arial, helvetica, sans-serif','Arial']]);
    this.field(content,'字号','number',node.getStyle('fontSize'),v=>apply('fontSize',Math.min(120,Math.max(8,v))));
    this.field(content,'文字颜色','color',this.colorValue(node.getStyle('color'),'#303b4d'),v=>apply('color',v));
    this.field(content,'节点填充','color',this.colorValue(node.getStyle('fillColor'),'#ffffff'),v=>apply('fillColor',v));
    this.field(content,'边框颜色','color',this.colorValue(node.getStyle('borderColor'),'#6f91bc'),v=>apply('borderColor',v));
    this.field(content,'边框宽度','select',node.getStyle('borderWidth'),v=>apply('borderWidth',Number(v)),[['0','无边框'],['1','1 px'],['2','2 px'],['3','3 px']]);
    this.field(content,'节点形状','select',node.getStyle('shape') || 'roundedRectangle',v=>apply('shape',v),shapeOptions);
    this.field(content,'文字粗细','select',node.getStyle('fontWeight') || 'normal',v=>apply('fontWeight',v),[['normal','常规'],['bold','加粗']]);
    this.field(content,'文字样式','select',node.getStyle('fontStyle') || 'normal',v=>apply('fontStyle',v),[['normal','常规'],['italic','斜体']]);
    const actions = [['编辑普通文本',()=>this.command('text')],['移除图片',()=>this.map.execCommand('SET_NODE_IMAGE',node,null)],['移除标签与图标',()=>{this.map.execCommand('SET_NODE_TAG',node,[]);this.map.execCommand('SET_NODE_ICON',node,[]);}]];
    for(const [text,fn] of actions){const b=document.createElement('button');b.textContent=text;b.className='full';b.onclick=()=>Promise.resolve(fn()).catch(e=>this.toast(e.message,true));content.append(b);}
  }
  colorValue(value, fallback) {return /^#[0-9a-f]{6}$/i.test(value)?value:fallback;}
  renderBaseStyles(content) {
    const config = this.map.getThemeConfig();
    const apply = (key,value) => {this.map.setThemeConfig({...this.map.getCustomThemeConfig(),[key]:value});this.changed();};
    this.field(content,'画布背景','color',this.colorValue(config.backgroundColor,'#ffffff'),v=>apply('backgroundColor',v));
    this.field(content,'连线颜色','color',this.colorValue(config.lineColor,'#6f91bc'),v=>apply('lineColor',v));
    this.field(content,'连线宽度','number',config.lineWidth || 2,v=>apply('lineWidth',Math.max(1,Math.min(12,v))));
    this.field(content,'连线样式','select',config.lineStyle || 'curve',v=>apply('lineStyle',v),[['curve','曲线'],['straight','直线'],['direct','直连']]);
    this.field(content,'水平内边距','number',config.paddingX || 15,v=>apply('paddingX',Math.max(2,Math.min(100,v))));
    this.field(content,'垂直内边距','number',config.paddingY || 8,v=>apply('paddingY',Math.max(2,Math.min(100,v))));
    this.field(content,'节点间距','number',config.node?.marginY || 20,v=>{this.map.setThemeConfig({...this.map.getCustomThemeConfig(),node:{...this.map.getCustomThemeConfig().node,marginY:Math.max(8,Math.min(120,v))}});this.changed();});
    const watermark = this.field(content,'水印文字（留空移除）','text',this.row.watermark || '',v=>{this.row.watermark=v.slice(0,100);this.map.watermark.updateWatermark({...this.map.opt.watermarkConfig,text:this.row.watermark});this.changed();});watermark.maxLength=100;
    const b=document.createElement('button');b.className='full';b.textContent='恢复当前主题默认样式';b.onclick=()=>{this.map.setThemeConfig({});this.changed();this.refreshPanel(true);};content.append(b);
  }
  renderIcons(content) {
    const intro=document.createElement('p');intro.className='muted';intro.textContent='先选择节点，再点击图标。图标可叠加，贴纸以节点图片插入。';content.append(intro);
    for(const group of MindMap.iconList){
      const heading=document.createElement('h4');heading.textContent=group.name;content.append(heading);
      const grid=document.createElement('div');grid.className='icon-group';
      for(const icon of group.list){const b=document.createElement('button');b.innerHTML=icon.icon;b.title=icon.name;b.setAttribute('aria-label',`${group.name} ${icon.name}`);b.onclick=()=>{try{const n=this.node(),key=`${group.type}_${icon.name}`,icons=n.getData('icon') || [];this.map.execCommand('SET_NODE_ICON',n,icons.includes(key)?icons.filter(v=>v!==key):[...icons,key]);}catch(e){this.toast(e.message,true);}};grid.append(b);}
      content.append(grid);
    }
    const heading=document.createElement('h4');heading.textContent='灵感贴纸';content.append(heading);
    const grid=document.createElement('div');grid.className='sticker-grid';
    const stickers=[['idea','#f3bd4e','M24 40h16M26 47h12M24 34c0-5-7-7-7-16a15 15 0 0 1 30 0c0 9-7 11-7 16'],['star','#e49a66','m32 7 7 15 17 2-12 12 3 17-15-8-15 8 3-17L8 24l17-2z'],['heart','#df819b','M32 52 11 31C-2 12 20 3 32 17 44 3 66 12 53 31z'],['goal','#76bca3','M50 32a18 18 0 1 1-36 0 18 18 0 0 1 36 0M42 32a10 10 0 1 1-20 0 10 10 0 0 1 20 0M32 32 53 11M46 11h7v7']];
    for(const [name,color,path] of stickers){const b=document.createElement('button');b.title=name;b.setAttribute('aria-label',`插入 ${name} 贴纸`);const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="18" fill="${color}" fill-opacity=".14"/><path d="${path}" fill="${name==='heart'||name==='star'?color:'none'}" stroke="${color}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;const img=document.createElement('img');img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);img.alt='';b.append(img);b.onclick=async()=>{try{const n=this.node(),map=this.map;const image=new Image();image.src=img.src;await image.decode();const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;canvas.getContext('2d').drawImage(image,0,0,128,128);if(map===this.map)map.execCommand('SET_NODE_IMAGE',n,{url:canvas.toDataURL('image/png'),title:name,width:64,height:64});}catch(e){this.toast(e.message,true);}};grid.append(b);}
    content.append(grid);
  }
  showNote(note, left, top) {
    this.hideNote();const el=document.createElement('div');el.className='note-popover';el.textContent=plainText(note);Object.assign(el.style,{position:'fixed',left:`${Math.min(Number(left)||0,window.innerWidth-300)}px`,top:`${Math.min(Number(top)||0,window.innerHeight-160)}px`,maxWidth:'280px',maxHeight:'150px',overflow:'auto',padding:'14px',background:'var(--surface)',color:'var(--text)',border:'1px solid var(--border)',borderRadius:'8px',fontSize:'12px',lineHeight:'1.8',whiteSpace:'pre-wrap',zIndex:100});document.body.append(el);this.noteEl=el;
  }
  hideNote() {this.noteEl?.remove();this.noteEl=null;}
  async export(type, title) {
    this.flush();
    if (type==='json'||type==='smm') {
      const data=this.snapshot();data.watermark=this.row.watermark || '';
      download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),`${filename(title)}.${type}`);return;
    }
    await this.prepareFormulaExport();
    // Use doExport directly so errors are returned instead of swallowed by MindMap.export.
    const data=await this.map.doExport.export(type,false,filename(title));
    if(!data)throw new Error('导出失败，请缩小导图或先保存 JSON 备份');
    const a=document.createElement('a');a.href=data;a.download=`${filename(title)}.${type}`;a.click();
  }
  async prepareFormulaExport() {
    const formula = this.map.formula;
    if (!formula || !this.map.el.querySelector('.ql-formula')) return;
    const css = formula.getStyleText();
    if (!css.includes('url(')) return;
    // Embed WOFF2 fonts so exported SVG/PNG/PDF formulas remain self-contained.
    let embedded = css.replace(/,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\('[^']+'\)/g, '');
    const urls = [...new Set([...embedded.matchAll(/url\(([^)]+\.woff2)\)/g)].map(m=>m[1]))];
    for (const url of urls) {
      const response = await fetch(url);
      if (!response.ok) throw new Error('无法读取导出公式所需的本地字体');
      const blob = await response.blob();
      const data = await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('无法嵌入公式字体'));reader.readAsDataURL(blob);});
      embedded = embedded.split(url).join(data);
    }
    formula.getStyleText = () => embedded;
  }
}
