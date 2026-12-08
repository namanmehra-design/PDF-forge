// ============================================================
// PDFForge — Edit Playground shell: top bar, formatting toolbar,
// mode hosting (PFPdfMode / PFFlowMode), exports, keyboard.
// ============================================================

const PFPlayground = (function () {
  const ACCEPT = '.pdf,.docx,.html,.htm';
  const SIZES = [6, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72, 96];
  const HIGHLIGHTS = ['#fff176', '#a5d6a7', '#80deea', '#f48fb1', '#ffcc80', '#ce93d8'];
  const ZOOMS = [50, 75, 100, 125, 150, 200, 300];
  const CATS = { sans: 'Sans serif', serif: 'Serif', mono: 'Monospace', display: 'Display' };
  const K = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl+';

  let root = null, canvas = null, mode = null, src = null, base = '', st = {}, saved = null, guarded = false, loadSeq = 0;

  const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    undo: ic('<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
    redo: ic('<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'),
    left: ic('<path d="M4 6h16M4 12h10M4 18h14"/>'),
    center: ic('<path d="M4 6h16M7 12h10M5 18h14"/>'),
    right: ic('<path d="M4 6h16M10 12h10M6 18h14"/>'),
    justify: ic('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    marker: ic('<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>'),
    select: ic('<path d="m5 4 6.5 16 2.3-6.7L20.5 11Z"/>'),
    addText: ic('<path d="M4 7V5h11v2M9.5 5v14M7 19h5"/><path d="M19 13v7M15.5 16.5h7"/>'),
    trash: ic('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
    layers: ic('<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/>'),
    ul: ic('<path d="M10 6h10M10 12h10M10 18h10"/><circle cx="5" cy="6" r="1.2"/><circle cx="5" cy="12" r="1.2"/><circle cx="5" cy="18" r="1.2"/>'),
    ol: ic('<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 4.5h1.5V9M4 9h3M4 15h3l-3 4h3"/>'),
    page: ic('<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M8.5 7h7M8.5 11h7M8.5 15h4"/>'),
    chev: ic('<path d="m7 10 5 5 5-5"/>'),
    file: ic('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>'),
    open: ic('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>'),
    download: ic('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
    reflow: ic('<path d="M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M15 16l-2 2 2 2M4 18h5"/>'),
    warn: ic('<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>'),
    upload: ic('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/>')
  };

  function btn(cmd, label, inner, o = {}) {
    return `<button type="button" class="pfp-btn${o.cls ? ' ' + o.cls : ''}" data-cmd="${cmd}"` +
      (o.value !== undefined ? ` data-value="${o.value}"` : '') +
      (o.toggle ? ' aria-pressed="false"' : '') +
      (o.pop ? ` data-pop="${o.pop}" aria-haspopup="${o.haspopup || 'dialog'}" aria-expanded="false"` : '') +
      (o.hidden ? ' hidden' : '') +
      ` aria-label="${label}" title="${label}${o.key ? ' (' + K + o.key + ')' : ''}">${inner}</button>`;
  }

  function fontPicker(fonts) {
    const esc = PFHtml.escape;
    const groups = Object.keys(CATS).map(c => {
      const opts = fonts.filter(f => f.category === c).map(f =>
        `<button type="button" role="option" aria-selected="false" class="pfp-opt" data-cmd="fontFamily" data-value="${esc(f.id)}" data-font-id="${esc(f.id)}" style="font-family:${esc(f.css)}">${esc(f.label)}</button>`).join('');
      return opts && `<div role="group" aria-label="${CATS[c]}"><div class="pfp-cat" aria-hidden="true">${CATS[c]}</div>${opts}</div>`;
    }).join('');
    return `<div class="pfp-pop pfp-fonts" data-popover="font" role="listbox" aria-label="Font" hidden>${groups}</div>`;
  }

  function markup(fonts) {
    const sep = '<span class="pfp-sep" aria-hidden="true"></span>';
    const sel = (k, opts) => `<select data-ps="${k}" aria-label="${k === 'size' ? 'Paper size' : 'Orientation'}">${opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
    const margin = k => `<label class="pfp-num"><span>${k[0].toUpperCase() + k.slice(1)}</span><input type="number" data-ps="${k}" min="0" max="3" step="0.25" aria-label="${k} margin in inches"></label>`;
    return `
<div id="pfPlayground" class="pfp">
  <div class="pfp-top">
    <div class="pfp-doc">
      <span class="pfp-fileic">${I.file}</span>
      <span class="pfp-name"></span>
      <span id="pfModeBadge" class="pfp-badge"></span>
    </div>
    <div class="pfp-reflow" data-only="pdf">
      <button type="button" class="pfp-chip" data-action="reflow" title="Convert this PDF into a flowing document">${I.reflow}<span>Reflow</span></button>
      <span class="pfp-warn" title="Reflow turns this PDF into a flowing document you can retype freely.">${I.warn}<span>Complex layouts will shift.</span></span>
    </div>
    <div class="pfp-actions">
      <button type="button" class="pfp-chip" data-action="open" aria-label="Open another file" title="Open another file">${I.open}<span>Open</span></button>
      <button type="button" class="pfp-chip pfp-primary" data-action="export" data-pop="export" aria-haspopup="menu" aria-expanded="false" aria-label="Export" title="Export">${I.download}<span>Export</span>${I.chev}</button>
    </div>
  </div>
  <div class="pfp-bar" role="toolbar" aria-label="Formatting">
    <div class="pfp-grp">${btn('undo', 'Undo', I.undo, { key: 'Z' })}${btn('redo', 'Redo', I.redo, { key: '⇧Z' })}</div>${sep}
    <div class="pfp-grp" data-only="flow">
      <select class="pfp-field-c pfp-block" data-cmd="block" aria-label="Paragraph style" title="Paragraph style">
        <option value="p">Normal</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option>
      </select>
    </div><span class="pfp-sep" data-only="flow" aria-hidden="true"></span>
    <div class="pfp-grp">
      ${btn('fontFamily', 'Font', '<span class="pfp-fontlabel">Font</span>' + I.chev, { pop: 'font', haspopup: 'listbox', cls: 'pfp-font' })}
      <input class="pfp-field-c pfp-size" data-cmd="fontSize" list="pfSizes" inputmode="decimal" autocomplete="off" aria-label="Font size (pt)" title="Font size (6–96 pt)">
      <datalist id="pfSizes">${SIZES.map(s => `<option value="${s}">`).join('')}</datalist>
    </div>${sep}
    <div class="pfp-grp">
      ${btn('bold', 'Bold', '<b class="pfp-g">B</b>', { toggle: true, key: 'B' })}
      ${btn('italic', 'Italic', '<i class="pfp-g">I</i>', { toggle: true, key: 'I' })}
      ${btn('underline', 'Underline', '<u class="pfp-g">U</u>', { toggle: true, key: 'U' })}
      ${btn('strike', 'Strikethrough', '<s class="pfp-g">S</s>', { toggle: true, key: '⇧X' })}
    </div>${sep}
    <div class="pfp-grp">
      <label class="pfp-btn pfp-swatch-btn" title="Text color"><span class="pfp-g pfp-a">A</span><span class="pfp-bar-sw pfp-color-sw"></span>
        <input type="color" data-cmd="color" aria-label="Text color"></label>
      ${btn('highlight', 'Highlight', I.marker + '<span class="pfp-bar-sw pfp-hl-sw"></span>', { pop: 'hl', cls: 'pfp-swatch-btn' })}
    </div>${sep}
    <div class="pfp-grp">${['left', 'center', 'right', 'justify'].map(a => btn('align', 'Align ' + a, I[a], { value: a, toggle: true })).join('')}</div>
    <span class="pfp-sep" data-only="pdf" aria-hidden="true"></span>
    <div class="pfp-grp" data-only="pdf">
      ${btn('select', 'Select and edit text', I.select, { toggle: true })}
      ${btn('addText', 'Add text (click a page to place)', I.addText, { toggle: true })}
      ${btn('delete', 'Delete selected text box', I.trash)}
      ${btn('flattenForm', 'Flatten form fields on export', I.layers + '<span class="pfp-lbl">Flatten</span>', { toggle: true, hidden: true, cls: 'pfp-wide' })}
    </div>
    <span class="pfp-sep" data-only="flow" aria-hidden="true"></span>
    <div class="pfp-grp" data-only="flow">
      ${btn('list', 'Bulleted list', I.ul, { value: 'ul', toggle: true })}
      ${btn('list', 'Numbered list', I.ol, { value: 'ol', toggle: true })}
      ${btn('pageSetup', 'Page setup', I.page, { pop: 'page' })}
    </div>
  </div>
  <div class="pfp-stage">
    <div class="pfp-canvas"></div>
    <label class="pfp-empty">
      <input type="file" id="pfFileIn" accept="${ACCEPT}" aria-label="Open a document to edit">
      <span class="pfp-empty-ic">${I.upload}</span>
      <strong>Drop a document or tap to choose a file</strong>
      <span>PDF opens in exact layout; Word and HTML open as a flowing document.</span>
      <span class="pfp-types"><em>PDF</em><em>DOCX</em><em>HTML</em></span>
      <span class="pfp-private">Edited privately in your browser. Nothing is uploaded.</span>
    </label>
    <div class="pfp-status">
      <select data-action="zoom" aria-label="Zoom" title="Zoom">
        <option value="fit">Fit width</option>${ZOOMS.map(z => `<option value="${z}">${z}%</option>`).join('')}
      </select>
      <span id="pfPageInd" aria-live="polite" title="Page">1 / 1</span>
    </div>
    <div class="pfp-busy" role="status" aria-live="polite" hidden><span class="pfp-spin"></span><span class="pfp-busy-msg"></span></div>
  </div>
  <div class="pfp-pop pfp-menu" data-popover="export" role="menu" aria-label="Export formats" hidden></div>
  ${fontPicker(fonts)}
  <div class="pfp-pop pfp-hl" data-popover="hl" role="group" aria-label="Highlight color" hidden>
    ${HIGHLIGHTS.map(c => `<button type="button" class="pfp-sw" data-cmd="highlight" data-value="${c}" style="background:${c}" aria-label="Highlight ${c}" title="${c}"></button>`).join('')}
    <button type="button" class="pfp-sw pfp-sw-none" data-cmd="highlight" data-value="" aria-label="No highlight" title="No highlight"></button>
  </div>
  <div class="pfp-pop pfp-page" data-popover="page" role="dialog" aria-label="Page setup" hidden>
    <div class="pfp-pop-h">Page setup</div>
    <div class="pfp-row">${sel('size', [['letter', 'Letter'], ['a4', 'A4'], ['legal', 'Legal']])}${sel('orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']])}</div>
    <div class="pfp-pop-h">Margins (in)</div>
    <div class="pfp-margins">${['top', 'right', 'bottom', 'left'].map(margin).join('')}</div>
  </div>
</div>`;
  }

  // ===== Lifecycle =====
  // loadSeq is the load token: close(), unmountMode() and each new load bump it, so code resuming
  // after an await with an older token belongs to a superseded load and must not touch the UI.
  async function open(container, { file } = {}) {
    close();
    const fonts = typeof PFFonts !== 'undefined' ? PFFonts.list() : [];
    container.innerHTML = markup(fonts);
    root = container.querySelector('#pfPlayground');
    canvas = root.querySelector('.pfp-canvas');
    const r = root;
    const google = fonts.filter(f => f.kind === 'google').map(f => f.id);
    if (google.length) PFFonts.ensureCss(...google).catch(() => { if (root === r) PF.toast('Font previews unavailable offline.'); });
    wire();
    if (file) await load(file);
  }

  function close() {
    unmountMode();
    if (!root) return;
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('selectionchange', onSel);
    document.removeEventListener('pointerdown', onOutside);
    window.removeEventListener('resize', closePops);
    root.parentNode?.replaceChildren();
    root = canvas = src = null;
  }

  // Mode state that never throws (the mode may still be mounting).
  function state() {
    try { return (mode && mode.getState()) || {}; } catch { return {}; }
  }

  function isDirty() {
    return !!state().dirty;
  }

  function wire() {
    const bar = root.querySelector('.pfp-bar');
    const fileIn = root.querySelector('#pfFileIn');
    fileIn.addEventListener('change', () => { const f = fileIn.files[0]; fileIn.value = ''; if (f) load(f); });
    root.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); root.classList.add('over'); });
    root.addEventListener('dragleave', e => { if (!root.contains(e.relatedTarget)) root.classList.remove('over'); });
    root.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation(); root.classList.remove('over');
      const f = e.dataTransfer.files[0];
      if (f && (!isDirty() || confirm('Discard unsaved edits?'))) load(f);
    });
    // Keep the editor selection when pressing toolbar controls (text fields and selects still need focus).
    root.addEventListener('mousedown', e => {
      if (e.target.closest('.pfp-bar, .pfp-pop') && !e.target.closest('input, select')) e.preventDefault();
    });
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    // Picking a size from the datalist commits right away (typed sizes commit on Enter/blur).
    root.addEventListener('input', e => { if (e.target.dataset.cmd === 'fontSize' && e.inputType === 'insertReplacementText') onChange(e); });
    bar.addEventListener('scroll', closePops, { passive: true });
    document.addEventListener('keydown', onKey);
    document.addEventListener('selectionchange', onSel);
    document.addEventListener('pointerdown', onOutside);
    window.addEventListener('resize', closePops);
  }

  // ===== Loading & mode hosting =====
  async function load(file) {
    const ext = (file.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase();
    if (!/^(pdf|docx|html?)$/.test(ext || '')) return PF.toast('Open a PDF, Word (.docx) or HTML file.');
    const M = ext === 'pdf' ? (typeof PFPdfMode !== 'undefined' ? PFPdfMode : null) : (typeof PFFlowMode !== 'undefined' ? PFFlowMode : null);
    if (!M) return PF.toast('The editor could not load. Refresh and try again.');
    const kind = ext.startsWith('htm') ? 'html' : ext;
    const t = ++loadSeq;
    const source = kind === 'html' ? { kind, html: await file.text(), name: file.name } : { kind, bytes: new Uint8Array(await file.arrayBuffer()), name: file.name };
    if (t !== loadSeq) return;
    base = file.name.replace(/\.[^.]+$/, '');
    src = source;
    await mount(M, source);
  }

  async function mount(M, source) {
    unmountMode();
    const t = loadSeq;
    setBusy(true, 'Opening ' + source.name + '…');
    const isPdf = source.kind === 'pdf';
    root.dataset.kind = isPdf ? 'pdf' : 'flow';
    root.querySelector('.pfp-name').textContent = source.name;
    root.querySelector('#pfModeBadge').textContent = isPdf ? 'Exact layout' : 'Document';
    mode = M;
    // Each mount gets its own ctx, which goes silent once that mount is superseded or closed.
    const c = { notify: () => t === loadSeq && refresh(), toast: m => t === loadSeq && PF.toast(m), setBusy: (on, msg) => t === loadSeq && setBusy(on, msg) };
    try {
      await M.mount(canvas, c, source);
    } catch (err) {
      if (t !== loadSeq) return;
      unmountMode();
      setBusy(false);
      return PF.toast('Could not open ' + source.name + ': ' + err.message);
    }
    if (t !== loadSeq) return;
    setBusy(false);
    root.classList.add('has-doc');
    root.querySelector('[data-popover="export"]').innerHTML = M.formats().map(f =>
      `<button type="button" role="menuitem" class="pfp-mi" data-format="${PFHtml.escape(f.id)}">${PFHtml.escape(f.label || f.id.toUpperCase())}</button>`).join('');
    refresh();
  }

  function unmountMode() {
    loadSeq++;
    closePops();
    const m = mode;
    mode = null; st = {}; saved = null;
    if (m) m.unmount();
    canvas?.replaceChildren();
    root?.classList.remove('has-doc');
    guard();
  }

  async function reflow() {
    if (isDirty() && !confirm('Reflow discards edits made in exact layout. Continue?')) return;
    const t = loadSeq, s = src;
    setBusy(true, 'Reflowing ' + s.name + '…');
    let html;
    try {
      html = await PFFlowMode.htmlFromPdf(s.bytes);
    } catch (err) {
      if (t === loadSeq) { setBusy(false); PF.toast('Reflow failed: ' + err.message); }
      return;
    }
    if (t === loadSeq) await mount(PFFlowMode, { kind: 'html', html, name: s.name });
  }

  async function exportAs(id) {
    closePops();
    const t = loadSeq;
    setBusy(true, 'Exporting…');
    try {
      const r = await mode.exportAs(id);
      if (r && t === loadSeq) download(r.blob, `${base}-edited.${r.name.split('.').pop()}`);
    } catch (err) {
      if (t === loadSeq) PF.toast('Export failed: ' + err.message);
    } finally {
      if (t === loadSeq) setBusy(false);
    }
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  function setBusy(on, msg = 'Working…') {
    const b = root && root.querySelector('.pfp-busy');
    if (!b) return;
    b.hidden = !on;
    b.querySelector('.pfp-busy-msg').textContent = msg;
  }

  // ===== Commands =====
  function onSel() {
    const s = getSelection();
    if (s.rangeCount && canvas && canvas.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange();
  }

  function run(cmd, value) {
    if (!mode) return;
    const s = getSelection();
    if (saved && saved.startContainer.isConnected && !(s.rangeCount && canvas.contains(s.anchorNode))) {
      const n = saved.startContainer;
      const ed = (n.nodeType === 1 ? n : n.parentElement).closest('[contenteditable="true"]');
      if (ed) ed.focus({ preventScroll: true });
      s.removeAllRanges();
      s.addRange(saved);
    }
    mode.exec(cmd, value);
    refresh();
  }

  function onClick(e) {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.pop) return togglePop(t.dataset.pop, t);
    if (t.dataset.format) return exportAs(t.dataset.format);
    if (t.dataset.action === 'reflow') return reflow();
    if (t.dataset.action === 'open') {
      if (!isDirty() || confirm('Discard unsaved edits?')) root.querySelector('#pfFileIn').click();
      return;
    }
    const cmd = t.dataset.cmd;
    if (!cmd) return;
    const v = t.dataset.value;
    run(cmd, cmd === 'flattenForm' ? !st.flattenForm : cmd === 'highlight' ? v || null : v);
    if (t.closest('[data-popover="font"], [data-popover="hl"]')) closePops();
  }

  function onChange(e) {
    const t = e.target;
    if (t.dataset.action === 'zoom' && mode) {
      mode.setZoom(t.value === 'fit' ? 'fit' : Number(t.value) / 100);
      return refresh();
    }
    if (t.dataset.ps) {
      const ps = k => root.querySelector(`[data-ps="${k}"]`).value;
      const m = k => Math.max(0, Number(ps(k)) || 0);
      return run('pageSetup', { size: ps('size'), orientation: ps('orientation'), marginsIn: { top: m('top'), right: m('right'), bottom: m('bottom'), left: m('left') } });
    }
    if (t.dataset.cmd === 'fontSize') {
      const n = Math.round(parseFloat(t.value) * 2) / 2;
      if (n === st.fontSize) return;
      if (n >= 6 && n <= 96) run('fontSize', n); else refresh();
      return;
    }
    if (t.dataset.cmd === 'color' || t.dataset.cmd === 'block') run(t.dataset.cmd, t.value);
  }

  function onKey(e) {
    if (e.key === 'Escape') closePops();
    if (!mode || !(root.contains(e.target) || e.target === document.body)) return;
    if (e.target.matches('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    let cmd = null;
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      cmd = e.shiftKey ? { x: 'strike', z: 'redo' }[k] : { b: 'bold', i: 'italic', u: 'underline', z: 'undo', y: 'redo' }[k];
    } else if ((k === 'delete' || k === 'backspace') && !e.target.isContentEditable && state().selectedBox) {
      cmd = 'delete';
    }
    if (cmd) { e.preventDefault(); run(cmd); }
  }

  // ===== Popovers =====
  function togglePop(name, trigger) {
    const pop = root.querySelector(`[data-popover="${name}"]`);
    const show = pop.hidden;
    closePops();
    if (!show) return;
    pop.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    const r = trigger.getBoundingClientRect();
    pop.style.top = r.bottom + 6 + 'px';
    const x = name === 'export' ? r.right - pop.offsetWidth : r.left;
    pop.style.left = Math.max(8, Math.min(x, innerWidth - pop.offsetWidth - 8)) + 'px';
    if (name === 'font') pop.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  function closePops() {
    if (!root) return;
    root.querySelectorAll('.pfp-pop').forEach(p => { p.hidden = true; });
    root.querySelectorAll('[aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
  }

  function onOutside(e) {
    if (!e.target.closest('.pfp-pop, [data-pop]')) closePops();
  }

  // ===== Reflect mode state =====
  function refresh() {
    if (!mode) return;
    st = state();
    root.dataset.tool = st.tool || '';
    const q = s => root.querySelector(s);
    root.querySelectorAll('.pfp-bar [aria-pressed]').forEach(b => {
      const c = b.dataset.cmd;
      const on = 'value' in b.dataset ? st[c] === b.dataset.value : c === 'select' || c === 'addText' ? st.tool === c : !!st[c];
      b.setAttribute('aria-pressed', String(on));
    });
    q('[data-cmd="undo"]').disabled = !st.canUndo;
    q('[data-cmd="redo"]').disabled = !st.canRedo;
    q('[data-cmd="delete"]').disabled = !st.selectedBox;
    q('[data-cmd="flattenForm"]').hidden = !st.hasForm;
    q('[data-cmd="block"]').value = st.block || 'p';
    const size = q('[data-cmd="fontSize"]');
    if (document.activeElement !== size) size.value = st.fontSize || '';
    const font = typeof PFFonts !== 'undefined' && PFFonts.list().find(f => f.id === st.fontFamily);
    const fl = q('.pfp-fontlabel');
    fl.textContent = font ? font.label : 'Font';
    fl.style.fontFamily = font ? font.css : '';
    root.querySelectorAll('[data-font-id]').forEach(o => o.setAttribute('aria-selected', String(o.dataset.fontId === st.fontFamily)));
    if (/^#[0-9a-f]{6}$/i.test(st.color || '')) q('[data-cmd="color"]').value = st.color;
    root.style.setProperty('--pfp-color', st.color || '#111111');
    root.style.setProperty('--pfp-hl', st.highlight || 'transparent');
    q('#pfPageInd').textContent = `${st.page || 1} / ${st.pages || 1}`;
    const z = mode.getZoom();
    const zs = q('[data-action="zoom"]');
    zs.value = z === 'fit' ? 'fit' : String(Math.round(z * 100));
    if (!zs.value) zs.value = 'fit';
    if (st.pageSetup) {
      const p = st.pageSetup;
      [['size', p.size], ['orientation', p.orientation], ...Object.entries(p.marginsIn || {})].forEach(([k, v]) => {
        const el = q(`[data-ps="${k}"]`);
        if (el && document.activeElement !== el) el.value = v;
      });
    }
    guard();
  }

  function onUnload(e) { e.preventDefault(); e.returnValue = ''; }

  function guard() {
    const d = isDirty();
    if (d === guarded) return;
    guarded = d;
    if (d) window.addEventListener('beforeunload', onUnload);
    else window.removeEventListener('beforeunload', onUnload);
  }

  return { open, close, isDirty, get mode() { return mode; } };
})();
