/* PDFForge exact-layout PDF mode: pages render as-is (pdf.js); every text line becomes an editable box,
   AcroForm fields get native inputs; export (pdf-lib) covers and redraws only what changed. */
const PFPdfMode = (function () {
  const LH = 1.2, ASC = 0.95; // box line height and first-baseline offset, in em (matches the CSS below)
  const DEF = { font: 'helvetica', bold: false, italic: false, underline: false, strike: false, color: '#000000', highlight: null, size: 12 };
  const KEYS = Object.keys(DEF);
  const SAFE = { bold: false, italic: false, underline: false, strike: false, fontFamily: DEF.font, fontSize: DEF.size, color: DEF.color, highlight: null, align: 'left', canUndo: false, canRedo: false, dirty: false };
  const TOGGLES = ['bold', 'italic', 'underline', 'strike'];
  const PROP = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strike', fontFamily: 'font', fontSize: 'size', color: 'color', highlight: 'highlight' };
  const CSS = `
.pf-pdf{width:max-content;min-width:100%}
.pf-page{position:relative;overflow:hidden;background:#fff;margin:0 auto 16px}
.pf-page>canvas{position:absolute;left:0;top:0;width:100%;height:100%}
.pf-layer{position:absolute;left:0;top:0;transform-origin:0 0}
.pf-box{position:absolute;z-index:2;line-height:${LH};min-height:${LH}em;cursor:text}
.pf-box:not([data-orig]){z-index:4}
.pf-clean,.pf-clean *{color:transparent!important}
.pf-clean{caret-color:#111}
:where(.pf-box:hover){outline:1px dashed rgba(59,130,246,.6)}
:where(.pf-box:focus,.pf-box.selected){outline:1.5px solid #3b82f6}
.pf-cover{position:absolute;z-index:1}
.pf-blank{position:absolute;z-index:3;cursor:text}
.pf-field{position:absolute;z-index:5;box-sizing:border-box;margin:0;padding:0 2px;border:1px solid rgba(59,130,246,.5);border-radius:2px;background:rgba(59,130,246,.08);color:#111;font-family:Helvetica,Arial,sans-serif}
.pf-grip,.pf-size{position:absolute;z-index:6;background:#3b82f6;border-radius:3px;touch-action:none}
.pf-grip{cursor:move}.pf-size{cursor:ew-resize}`;

  let ctx, host, root, styleEl, pdf, bytes, name, pages, fonts, models, pristine, els, covers, fields, values, initial;
  let hist, hi, lastTag, sel, tool, zoom, z, flatten, newId, curPage, io, ro, grip, sizer, measure, blankEls, gen = 0;

  const div = cls => Object.assign(document.createElement('div'), { className: cls });
  const clone = o => structuredClone(o);
  const same = (a, b) => KEYS.every(k => a[k] === b[k]);
  const styleOf = r => Object.fromEntries(KEYS.map(k => [k, r[k]]));
  const textOf = runs => runs.map(r => r.text).join('');
  const font = id => fonts[id] || fonts.helvetica;
  const hex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const rgb = h => { const c = parseInt(h.slice(1), 16); return PDFLib.rgb((c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255); };
  const px = v => v + 'px';

  // ===== Mount =====
  async function mount(container, c, source) {
    unmount();
    const my = ++gen;
    ctx = c; host = container; name = source.name;
    bytes = source.bytes.slice();
    fonts = Object.fromEntries(PFFonts.list().map(f => [f.id, f]));
    models = new Map(); pristine = new Map(); els = new Map(); covers = new Map(); blankEls = new Map();
    fields = []; values = {}; io = ro = pdf = null; sel = null; tool = 'select'; zoom = 'fit'; z = 0; flatten = false; newId = 0; curPage = 1; lastTag = null;
    styleEl = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: CSS }));
    root = host.appendChild(div('pf-pdf'));
    grip = div('pf-grip'); grip.title = 'Drag to move';
    sizer = div('pf-size'); sizer.title = 'Drag to resize';
    const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    if (my !== gen) return doc.destroy();
    pdf = doc;
    pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i);
      if (my !== gen) return;
      const vp = pg.getViewport({ scale: 1 });
      const el = div('pf-page');
      el.dataset.page = i;
      const canvas = el.appendChild(document.createElement('canvas'));
      const layer = el.appendChild(div('pf-layer'));
      Object.assign(layer.style, { width: px(vp.width), height: px(vp.height) });
      root.append(el);
      const [ax, ay] = vp.convertToPdfPoint(0, 0), [bx, by] = vp.convertToPdfPoint(1, 0);
      pages.push({ num: i, pg, vp, el, canvas, layer, angle: Math.atan2(by - ay, bx - ax) * 180 / Math.PI, k: 0, built: false, visible: false });
    }
    const form = await PDFLib.PDFDocument.load(bytes);
    if (my !== gen) return;
    readForm(form);
    initial = clone(values);
    hist = [snap()]; hi = 0;
    wire();
    layout();
    pages.forEach(p => io.observe(p.el));
  }

  function wire() {
    root.addEventListener('input', onInput);
    root.addEventListener('keydown', onKey);
    root.addEventListener('paste', onPaste);
    root.addEventListener('focusin', e => { const b = e.target.closest('.pf-box'); if (b) select(b.dataset.id); });
    root.addEventListener('click', onClick);
    root.addEventListener('focusout', onBlur);
    grip.addEventListener('pointerdown', e => drag(e, true));
    sizer.addEventListener('pointerdown', e => drag(e, false));
    host.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('selectionchange', onSel);
    io = new IntersectionObserver(es => es.forEach(e => {
      const p = pages[e.target.dataset.page - 1];
      p.visible = e.isIntersecting;
      if (p.visible) render(p);
    }), { root: host, rootMargin: '400px 0px' });
    ro = new ResizeObserver(() => { if (zoom === 'fit') layout(); });
    ro.observe(host);
  }

  function unmount() {
    gen++;
    hist = null;
    if (!root) return;
    io?.disconnect(); ro?.disconnect(); // absent when mount failed early
    host.removeEventListener('scroll', onScroll);
    document.removeEventListener('selectionchange', onSel);
    pdf?.destroy();
    root.remove(); styleEl.remove();
    root = pdf = pages = null;
  }

  // ===== Rendering & zoom =====
  function layout() {
    const cs = getComputedStyle(host);
    const avail = host.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    // Phones: fit-width would make text unreadably small, so never go below 100%; the page pans inside the host.
    const nz = zoom !== 'fit' ? zoom : avail > 0 ? Math.min(3, Math.max(host.clientWidth < 768 ? 1 : 0.5, avail / Math.max(...pages.map(p => p.vp.width)))) : 1;
    if (nz === z) return;
    const ratio = host.scrollTop / (host.scrollHeight || 1);
    z = nz;
    for (const p of pages) {
      Object.assign(p.el.style, { width: px(p.vp.width * z), height: px(p.vp.height * z) });
      p.layer.style.transform = `scale(${z})`;
      if (p.visible) render(p);
    }
    host.scrollTop = ratio * host.scrollHeight;
    placeHandles();
  }

  async function render(p) {
    const k = z * (window.devicePixelRatio || 1), my = gen;
    if (p.k === k) return;
    p.k = k;
    if (p.task) p.task.cancel();
    try {
      if (!p.text) p.text = await p.pg.getTextContent();
      if (my !== gen || p.k !== k) return;
      const vp = p.pg.getViewport({ scale: k });
      p.canvas.width = Math.floor(vp.width);
      p.canvas.height = Math.floor(vp.height);
      const task = p.task = p.pg.render({
        canvasContext: p.canvas.getContext('2d', { willReadFrequently: true }), viewport: vp,
        annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS // widgets are drawn by our inputs, not the canvas
      });
      await task.promise;
      if (my !== gen || p.task !== task) return;
      p.task = null;
      if (!p.built) build(p, k);
    } catch (err) {
      if (err?.name === 'RenderingCancelledException' || my !== gen) return;
      p.k = 0;
      ctx.toast(`Could not render page ${p.num}: ${err.message}`);
    }
  }

  function setZoom(v) {
    zoom = v === 'fit' ? 'fit' : Math.min(3, Math.max(0.5, Number(v) || 1));
    layout();
    ctx.notify();
  }

  function onScroll() {
    const top = host.getBoundingClientRect().top + host.clientHeight / 3;
    const n = pages.filter(p => p.el.getBoundingClientRect().top <= top).pop()?.num || 1;
    if (n !== curPage) { curPage = n; ctx.notify(); }
  }

  // ===== Text lines → boxes =====
  function linesOf(p) {
    const segs = [];
    for (const it of p.text.items) {
      if (!it.str || !it.str.trim()) continue;
      const t = pdfjsLib.Util.transform(p.vp.transform, it.transform);
      const size = Math.hypot(t[2], t[3]);
      if (t[0] <= 0 || Math.abs(t[1]) > 1e-3 * t[0] || !size) continue; // only left-to-right horizontal text on screen
      const st = p.text.styles[it.fontName] || {};
      segs.push({ str: it.str, x: t[4], base: t[5], w: it.width, size, font: it.fontName, asc: st.ascent || 0.8, desc: st.descent || -0.2 });
    }
    segs.sort((a, b) => a.base - b.base || a.x - b.x);
    const rows = [];
    for (const s of segs) {
      const r = rows[rows.length - 1];
      if (r && Math.abs(s.base - r[0].base) < 0.3 * Math.min(s.size, r[0].size)) r.push(s); else rows.push([s]);
    }
    const lines = [];
    for (const r of rows) {
      r.sort((a, b) => a.x - b.x);
      let l = null;
      for (const s of r) {
        const gap = l ? s.x - l.right : Infinity;
        if (gap > 1.5 * Math.max(s.size, l ? l.size : 0)) {
          l = { x: s.x, right: s.x, base: s.base, size: 0, top: Infinity, bottom: -Infinity, font: s.font, text: '' };
          lines.push(l);
        } else if (gap > 0.15 * s.size && !/\s$/.test(l.text) && !/^\s/.test(s.str)) l.text += ' ';
        l.text += s.str;
        l.right = Math.max(l.right, s.x + s.w);
        l.size = Math.max(l.size, s.size);
        l.top = Math.min(l.top, s.base - s.asc * s.size);
        l.bottom = Math.max(l.bottom, s.base - s.desc * s.size);
      }
    }
    return lines;
  }

  function build(p, k) {
    p.built = true;
    const g = p.canvas.getContext('2d', { willReadFrequently: true });
    linesOf(p).forEach((l, i) => {
      const cover = { x: l.x - 1, y: l.top - 1, w: l.right - l.x + 2, h: l.bottom - l.top + 2 };
      const { bg, fg } = sample(g, cover, k);
      const objs = p.pg.commonObjs;
      const f = PFFonts.match(objs.has(l.font) ? objs.get(l.font).name : p.text.styles[l.font]?.fontFamily);
      const size = Math.round(l.size * 2) / 2;
      const m = {
        id: `p${p.num}-${i}`, page: p.num, orig: true, x: l.x, y: l.base - ASC * size, w: null, minW: l.right - l.x, align: 'left',
        runs: [{ ...DEF, font: f.id, bold: f.bold, italic: f.italic, color: fg, size, text: l.text }], dirty: false, deleted: false, cover, bg
      };
      pristine.set(m.id, clone(m));
      models.set(m.id, m);
      paint(m);
      blanks(p, l, m);
    });
  }

  // Background = most common edge colour of the line bbox; text = average of the pixels furthest from it.
  function sample(g, b, k) {
    const x = Math.max(0, Math.floor(b.x * k)), y = Math.max(0, Math.floor(b.y * k));
    const w = Math.min(g.canvas.width - x, Math.ceil(b.w * k)), h = Math.min(g.canvas.height - y, Math.ceil(b.h * k));
    if (w < 3 || h < 3) return { bg: '#ffffff', fg: '#000000' };
    const d = g.getImageData(x, y, w, h).data;
    const counts = {};
    let bgKey = 0, best = 0;
    const edge = [];
    for (let cx = 0; cx < w; cx++) edge.push(cx, (h - 1) * w + cx);
    for (let cy = 1; cy < h - 1; cy++) edge.push(cy * w, cy * w + w - 1);
    for (const j of edge) {
      const key = d[j * 4] << 16 | d[j * 4 + 1] << 8 | d[j * 4 + 2];
      counts[key] = (counts[key] || 0) + 1;
      if (counts[key] > best) { best = counts[key]; bgKey = key; }
    }
    const bgc = [bgKey >> 16 & 255, bgKey >> 8 & 255, bgKey & 255];
    const dist = i => Math.abs(d[i] - bgc[0]) + Math.abs(d[i + 1] - bgc[1]) + Math.abs(d[i + 2] - bgc[2]);
    const ink = [];
    for (let i = 0; i < d.length; i += 4) if (dist(i) > 60) ink.push(i);
    ink.sort((a, b2) => dist(b2) - dist(a));
    const top = ink.slice(0, Math.max(1, Math.ceil(ink.length * 0.05)));
    const avg = c => top.reduce((s, i) => s + d[i + c], 0) / top.length;
    return { bg: hex(...bgc), fg: ink.length ? hex(avg(0), avg(1), avg(2)) : '#000000' };
  }

  // Runs of 4+ underscores become click targets that drop a new box onto the underline.
  function blanks(p, l, m) {
    const r = m.runs[0];
    measure ||= document.createElement('canvas').getContext('2d');
    measure.font = `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}${l.size}px ${font(r.font).css}`;
    const k = (l.right - l.x) / (measure.measureText(l.text).width || 1);
    const at = n => l.x + measure.measureText(l.text.slice(0, n)).width * k;
    for (const mt of l.text.matchAll(/_{4,}/g)) {
      const x0 = at(mt.index), x1 = at(mt.index + mt[0].length);
      const b = div('pf-blank');
      b.dataset.id = m.id;
      Object.assign(b.dataset, { x: x0, y: m.y, size: r.size });
      Object.assign(b.style, { left: px(x0), top: px(l.top), width: px(x1 - x0), height: px(l.bottom - l.top) });
      b.title = 'Click to fill in';
      p.layer.append(b);
      blankEls.set(m.id, [...(blankEls.get(m.id) || []), b]);
    }
  }

  // ===== Box DOM =====
  function runCss(el, r, box) {
    Object.assign(el.style, {
      fontFamily: font(r.font).css, fontWeight: r.bold ? '700' : '400', fontStyle: r.italic ? 'italic' : 'normal',
      color: r.color, fontSize: px(r.size)
    });
    if (!box) Object.assign(el.style, {
      textDecorationLine: [r.underline && 'underline', r.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
      backgroundColor: r.highlight || 'transparent'
    });
  }

  function frame(m) {
    const el = els.get(m.id);
    Object.assign(el.style, {
      left: px(m.x), top: px(m.y), width: m.w == null ? '' : px(m.w), minWidth: m.w == null ? px(m.minW) : '',
      whiteSpace: m.w == null ? 'pre' : 'pre-wrap', textAlign: m.align, display: m.deleted ? 'none' : ''
    });
    el.classList.toggle('pf-clean', m.orig && !m.dirty);
    if (!m.orig) return;
    blankEls.get(m.id)?.forEach(b => { b.style.pointerEvents = m.dirty ? 'none' : ''; }); // let Select edit a changed line
    let c = covers.get(m.id);
    if (!c) {
      c = div('pf-cover');
      Object.assign(c.style, { left: px(m.cover.x), top: px(m.cover.y), width: px(m.cover.w), height: px(m.cover.h), background: m.bg });
      pages[m.page - 1].layer.prepend(c);
      covers.set(m.id, c);
    }
    c.hidden = !(m.dirty || m.deleted);
  }

  function paint(m) {
    let el = els.get(m.id);
    if (!el) {
      el = div('pf-box');
      el.contentEditable = 'true';
      el.spellcheck = false;
      Object.assign(el.dataset, { page: m.page, id: m.id });
      if (m.orig) el.dataset.orig = '1';
      el.setAttribute('role', 'textbox');
      el.setAttribute('aria-label', m.orig ? `Text line ${+m.id.split('-')[1] + 1} on page ${m.page}` : `New text on page ${m.page}`);
      pages[m.page - 1].layer.append(el);
      els.set(m.id, el);
    }
    el.dataset.run = JSON.stringify(styleOf(m.runs[0]));
    runCss(el, m.runs[0], true);
    el.replaceChildren(...m.runs.filter(r => r.text).map(r => {
      const s = document.createElement('span');
      s.dataset.run = JSON.stringify(styleOf(r));
      runCss(s, r);
      r.text.split('\n').forEach((t, i) => { if (i) s.append(document.createElement('br')); if (t) s.append(t); });
      return s;
    }));
    if (textOf(m.runs).endsWith('\n')) el.append(document.createElement('br'));
    frame(m);
    const my = gen;
    PFFonts.ensureCss(...new Set(m.runs.map(r => r.font))).catch(() => { if (my === gen) ctx.toast('Font preview unavailable.'); });
  }

  function drop(id) {
    els.get(id).remove();
    els.delete(id);
    models.delete(id);
  }

  // DOM → runs. Text without a styled span takes the style of its nearest ancestor carrying data-run.
  function walk(node, st, push) {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) push(c.data.replace(/ /g, ' '), st);
      else if (c.nodeName === 'BR') push('\n', st);
      else if (c.nodeType === 1) {
        const s = c.dataset.run ? JSON.parse(c.dataset.run) : st;
        if (/^(DIV|P)$/.test(c.nodeName) && c.previousSibling) push('\n', s);
        walk(c, s, push);
      }
    }
  }

  function norm(runs) {
    const out = [];
    for (const r of runs) {
      const l = out[out.length - 1];
      if (l && same(l, r)) l.text += r.text;
      else if (r.text || !out.length) out.push({ ...r });
    }
    return out.length > 1 && !out[0].text ? out.slice(1) : out;
  }

  function readRuns(el) {
    const out = [];
    walk(el, JSON.parse(el.dataset.run), (text, st) => out.push({ ...st, text }));
    let n = el;
    while (n.lastChild) n = n.lastChild;
    if (n.nodeName === 'BR') out.pop(); // the trailing <br> only makes an empty last line visible
    return norm(out.length ? out : [{ ...JSON.parse(el.dataset.run), text: '' }]);
  }

  function offsetIn(el, node, off) {
    const r = document.createRange();
    r.setStart(el, 0);
    r.setEnd(node, off);
    let n = 0;
    walk(r.cloneContents(), {}, t => { n += t.length; });
    return n;
  }

  function offsets(el) {
    const s = getSelection();
    if (!el || !s.rangeCount || !el.contains(s.anchorNode)) return null;
    const r = s.getRangeAt(0);
    return [offsetIn(el, r.startContainer, r.startOffset), offsetIn(el, r.endContainer, r.endOffset)];
  }

  function pointAt(el, p) {
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_ALL);
    let n, acc = 0;
    while ((n = tw.nextNode())) {
      if (n.nodeType === 3) { if (p <= acc + n.length) return [n, p - acc]; acc += n.length; }
      else if (n.nodeName === 'BR') { if (p === acc) return [n.parentNode, [...n.parentNode.childNodes].indexOf(n)]; acc++; }
    }
    return [el, el.childNodes.length];
  }

  function setSel(el, a, b) {
    const r = document.createRange();
    r.setStart(...pointAt(el, a));
    r.setEnd(...pointAt(el, b));
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  function splitAt(runs, k) {
    let acc = 0;
    return runs.flatMap(r => {
      const a = acc;
      acc += r.text.length;
      return k > a && k < acc ? [{ ...r, text: r.text.slice(0, k - a) }, { ...r, text: r.text.slice(k - a) }] : [r];
    });
  }

  // ===== Events =====
  function onInput(e) {
    const t = e.target;
    if (t.classList.contains('pf-field')) return onField(t);
    const el = t.closest('.pf-box');
    if (!el) return;
    const m = models.get(el.dataset.id);
    const o = offsets(el);
    m.runs = readRuns(el);
    if (!m.dirty || [...el.childNodes].some(n => n.nodeType === 3)) {
      m.dirty = true;
      paint(m);
      if (o) setSel(el, o[0], o[1]);
    }
    placeHandles();
    commit('type:' + m.id);
  }

  function onKey(e) {
    if (!e.target.classList.contains('pf-box')) return;
    if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertLineBreak'); }
    else if (e.key === 'Escape') e.target.blur();
  }

  function onPaste(e) {
    if (!e.target.closest('.pf-box')) return;
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r\n?|\t/g, m => m === '\t' ? ' ' : '\n'));
  }

  function onClick(e) {
    const pageEl = e.target.closest('.pf-page');
    if (!pageEl || e.target.closest('.pf-field, .pf-grip, .pf-size')) return;
    const p = pages[pageEl.dataset.page - 1];
    const blank = e.target.closest('.pf-blank');
    if (blank) return addBox(p, +blank.dataset.x, +blank.dataset.y, +blank.dataset.size);
    if (tool === 'addText') {
      const r = pageEl.getBoundingClientRect();
      return addBox(p, (e.clientX - r.left) / z, (e.clientY - r.top) / z, 12);
    }
    if (!e.target.closest('.pf-box')) select(null);
  }

  function onSel() {
    const a = getSelection().anchorNode;
    if (a && root.contains(a)) ctx.notify();
  }

  function onField(el) {
    const n = el.dataset.field;
    if (el.type === 'radio' && !el.checked) return;
    values[n] = el.type === 'checkbox' ? el.checked : el.multiple ? [...el.selectedOptions].map(o => o.value) : el.value;
    syncFields(el);
    commit('field:' + n);
  }

  function syncFields(except) {
    root.querySelectorAll('.pf-field').forEach(el => {
      if (el === except) return;
      const v = values[el.dataset.field];
      if (el.type === 'checkbox') el.checked = !!v;
      else if (el.type === 'radio') el.checked = el.value === v;
      else if (el.multiple) [...el.options].forEach(o => { o.selected = v.includes(o.value); });
      else el.value = v;
    });
  }

  // ===== Selection, handles, editing commands =====
  function select(id) {
    if (id === sel) return;
    if (sel && els.has(sel)) els.get(sel).classList.remove('selected');
    sel = id;
    if (id) els.get(id).classList.add('selected');
    else if (root.contains(document.activeElement)) document.activeElement.blur();
    placeHandles();
    ctx.notify();
  }

  function placeHandles() {
    const m = sel && models.get(sel);
    if (!m || m.deleted) { grip.remove(); sizer.remove(); return; }
    const el = els.get(sel), s = 12 / z, gap = 3 / z;
    const layer = pages[m.page - 1].layer;
    if (grip.parentNode !== layer) layer.append(grip, sizer); // re-appending would drop pointer capture mid-drag
    Object.assign(grip.style, { left: px(m.x - s - gap), top: px(m.y), width: px(s), height: px(s) });
    Object.assign(sizer.style, { left: px(m.x + el.offsetWidth + gap), top: px(m.y), width: px(s / 2), height: px(el.offsetHeight) });
  }

  function drag(e, move) {
    e.preventDefault();
    const m = models.get(sel), el = els.get(sel), t = e.target;
    const sx = e.clientX, sy = e.clientY, ox = m.x, oy = m.y, ow = m.w, w0 = el.offsetWidth;
    t.setPointerCapture(e.pointerId);
    const onMove = ev => {
      const dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z;
      if (move) { m.x = ox + dx; m.y = oy + dy; } else m.w = Math.max(20, w0 + dx);
      m.dirty = true;
      frame(m);
      placeHandles();
    };
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture'];
    const onUp = () => {
      t.removeEventListener('pointermove', onMove);
      ends.forEach(n => t.removeEventListener(n, onUp));
      if (m.x !== ox || m.y !== oy || m.w !== ow) save(m);
    };
    t.addEventListener('pointermove', onMove);
    ends.forEach(n => t.addEventListener(n, onUp));
  }

  function addBox(p, x, y, size) {
    const m = { id: 'n' + (++newId), page: p.num, orig: false, x, y, w: null, minW: 30, align: 'left', runs: [{ ...DEF, size, text: '' }], dirty: true, deleted: false };
    models.set(m.id, m);
    paint(m);
    tool = 'select';
    els.get(m.id).focus();
    select(m.id);
  }

  // A new box joins the history once it has text; left empty, it disappears when it loses focus.
  const save = m => (m.orig || textOf(m.runs) ? commit() : ctx.notify());

  function onBlur(e) {
    const m = models.get(e.target.dataset.id);
    if (!m || m.orig || textOf(m.runs)) return;
    if (sel === m.id) select(null);
    drop(m.id);
  }

  function del() {
    const m = sel && models.get(sel);
    if (!m) return;
    select(null); // blurs the box: an empty new box is already gone
    if (!models.has(m.id)) return;
    if (m.orig) { m.deleted = true; frame(m); } else drop(m.id);
    commit();
  }

  // Run-level on a non-collapsed selection inside the box, otherwise the whole box.
  function format(prop, value) {
    const m = sel && models.get(sel);
    if (!m || m.deleted) return;
    const el = els.get(m.id);
    m.runs = readRuns(el);
    const o = offsets(el);
    const ranged = o && o[0] !== o[1];
    const runs = ranged ? splitAt(splitAt(m.runs, o[0]), o[1]) : m.runs.map(r => ({ ...r }));
    let acc = 0;
    const hit = runs.filter(r => { const a = acc; acc += r.text.length; return !ranged || (a >= o[0] && acc <= o[1]); });
    if (TOGGLES.includes(prop) && typeof value !== 'boolean') value = !hit.every(r => r[prop]);
    if (prop === 'size') value = Number(value);
    hit.forEach(r => { r[prop] = value; });
    m.runs = norm(runs);
    m.dirty = true;
    paint(m);
    if (o) { el.focus({ preventScroll: true }); setSel(el, o[0], o[1]); }
    placeHandles();
    save(m);
  }

  function exec(cmd, value) {
    if (!hist) return;
    if (cmd === 'undo' || cmd === 'redo') {
      const n = hi + (cmd === 'undo' ? -1 : 1);
      if (n < 0 || n >= hist.length) return;
      hi = n;
      lastTag = null;
      restore(hist[n]);
    } else if (cmd === 'addText' || cmd === 'select') tool = cmd;
    else if (cmd === 'flattenForm') flatten = !!value;
    else if (cmd === 'delete') return del();
    else if (cmd === 'align') {
      const m = sel && models.get(sel);
      if (!m) return;
      m.align = value;
      m.dirty = true;
      frame(m);
      return save(m);
    } else if (PROP[cmd]) return format(PROP[cmd], value);
    ctx.notify();
  }

  // ===== Undo / redo: snapshots hold only touched boxes; untouched originals are restored from pristine. =====
  function snap() {
    return { boxes: [...models.values()].filter(m => !m.orig || m.dirty || m.deleted).map(clone), values: clone(values) };
  }

  function commit(tag) {
    if (tag && tag === lastTag) hist[hi] = snap();
    else { hist = hist.slice(0, hi + 1); hist.push(snap()); hi = hist.length - 1; }
    lastTag = tag || null;
    ctx.notify();
  }

  function restore(s) {
    const keep = new Map(s.boxes.map(b => [b.id, b]));
    for (const [id, m] of [...models]) if (!keep.has(id)) { if (m.orig) { models.set(id, clone(pristine.get(id))); paint(models.get(id)); } else drop(id); }
    for (const b of s.boxes) { models.set(b.id, clone(b)); paint(models.get(b.id)); }
    values = clone(s.values);
    syncFields();
    const m = sel && models.get(sel);
    if (!m || m.deleted) select(null); else { els.get(sel).classList.add('selected'); placeHandles(); }
  }

  function getState() {
    if (!hist) return { ...SAFE, page: 1, pages: 0, tool: 'select', hasForm: false, flattenForm: false, selectedBox: false };
    const m = sel && models.get(sel);
    let r = DEF;
    if (m) {
      const o = offsets(els.get(m.id));
      const k = o ? (o[0] === o[1] ? o[0] - 1 : o[0]) : 0;
      let acc = 0;
      r = m.runs.find(x => (acc += x.text.length) > k) || m.runs[m.runs.length - 1];
    }
    return {
      bold: r.bold, italic: r.italic, underline: r.underline, strike: r.strike, fontFamily: r.font, fontSize: r.size,
      color: r.color, highlight: r.highlight, align: m ? m.align : 'left',
      canUndo: hi > 0, canRedo: hi < hist.length - 1, page: curPage, pages: pages ? pages.length : 0, tool,
      dirty: hi > 0, hasForm: fields.length > 0, flattenForm: flatten, selectedBox: !!m
    };
  }

  // ===== Forms =====
  function readForm(doc) {
    const docPages = doc.getPages(), refs = docPages.map(pg => pg.ref);
    for (const f of doc.getForm().getFields()) {
      const kind = f instanceof PDFLib.PDFTextField ? 'text' : f instanceof PDFLib.PDFCheckBox ? 'check' : f instanceof PDFLib.PDFRadioGroup ? 'radio'
        : f instanceof PDFLib.PDFDropdown ? 'dropdown' : f instanceof PDFLib.PDFOptionList ? 'list' : null;
      if (!kind) continue;
      const n = f.getName();
      fields.push({ name: n, kind });
      values[n] = kind === 'text' ? f.getText() || '' : kind === 'check' ? f.isChecked() : kind === 'radio' ? f.getSelected() || ''
        : kind === 'dropdown' ? f.getSelected()[0] || '' : f.getSelected();
      const opts = kind === 'text' || kind === 'check' ? [] : f.getOptions();
      f.acroField.getWidgets().forEach((w, i) => {
        let idx = refs.indexOf(w.P());
        if (idx < 0) idx = docPages.indexOf(doc.findPageForAnnotationRef(doc.context.getObjectRef(w.dict)));
        const p = pages[idx];
        if (!p) return;
        const r = w.getRectangle();
        const [x1, y1, x2, y2] = p.vp.convertToViewportRectangle([r.x, r.y, r.x + r.width, r.y + r.height]);
        const tag = kind === 'text' ? (f.isMultiline() ? 'textarea' : 'input') : kind === 'dropdown' || kind === 'list' ? 'select' : 'input';
        const el = document.createElement(tag);
        el.className = 'pf-field';
        el.dataset.field = n;
        el.setAttribute('aria-label', label(f, n));
        if (kind === 'check') el.type = 'checkbox';
        if (kind === 'radio') { el.type = 'radio'; el.name = 'pf-radio-' + n; el.value = opts[i]; }
        if (kind === 'dropdown') el.append(new Option('', ''));
        if (tag === 'select') el.append(...opts.map(o => new Option(o, o)));
        if (kind === 'list') { el.multiple = f.isMultiselect(); el.size = Math.max(2, opts.length); }
        const h = Math.abs(y2 - y1);
        Object.assign(el.style, { left: px(Math.min(x1, x2)), top: px(Math.min(y1, y2)), width: px(Math.abs(x2 - x1)), height: px(h), fontSize: px(Math.max(6, Math.min(14, h * 0.65))) });
        p.layer.append(el);
      });
    }
    syncFields();
  }

  // ===== Export =====
  // Field label: the TU (alternate) name, else the last name part humanised ('fullName' → 'Full name').
  function label(f, n) {
    const tu = f.acroField.dict.lookup(PDFLib.PDFName.of('TU'));
    if (tu instanceof PDFLib.PDFString || tu instanceof PDFLib.PDFHexString) return tu.decodeText();
    const s = n.split('.').pop().replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  async function exportAs(id) {
    if (id !== 'pdf') return null;
    const doc = await PDFLib.PDFDocument.load(bytes);
    if (fields.length) {
      const form = doc.getForm();
      for (const { name: n, kind } of fields) {
        const v = values[n];
        if (JSON.stringify(v) === JSON.stringify(initial[n])) continue;
        const f = form.getField(n);
        if (kind === 'text') f.setText(v);
        else if (kind === 'check') v ? f.check() : f.uncheck();
        else if (kind === 'list') v.length ? f.select(v) : f.clear();
        else v ? f.select(v) : f.clear();
      }
      if (flatten) form.flatten();
    }
    const docPages = doc.getPages();
    const all = [...models.values()];
    for (const m of all) if (m.orig && (m.dirty || m.deleted)) rect(docPages[m.page - 1], pages[m.page - 1], m.cover, m.bg);
    for (const m of all) if (m.dirty && !m.deleted) await drawBox(doc, docPages[m.page - 1], pages[m.page - 1], m);
    return { blob: new Blob([await doc.save()], { type: 'application/pdf' }), name: name.replace(/\.pdf$/i, '') + '.pdf' };
  }

  // Viewport-space (top-left origin, pt) → PDF user space via the pdf.js viewport, so /Rotate and the crop box hold.
  function rect(page, p, b, color) {
    const [x, y] = p.vp.convertToPdfPoint(b.x, b.y + b.h);
    page.drawRectangle({ x, y, width: b.w, height: b.h, rotate: PDFLib.degrees(p.angle), color: rgb(color) });
  }

  function line(page, p, x0, x1, y, size, color) {
    const [ax, ay] = p.vp.convertToPdfPoint(x0, y), [bx, by] = p.vp.convertToPdfPoint(x1, y);
    page.drawLine({ start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: Math.max(0.5, size * 0.06), color: rgb(color) });
  }

  async function drawBox(doc, page, p, m) {
    // Words and space runs become wrap units; a word whose letters need several runs or font subsets
    // (PFFonts.split) is one unit made of several parts, so it never wraps mid-word.
    const paras = [[]];
    for (const r of m.runs) {
      if (!r.text) continue;
      const id = PFFonts.canEncode(r.font, r.text) ? r.font : PFFonts.fallbackFor(r.font);
      for (const piece of PFFonts.split(id, r.text.replace(/[\t\r]/g, ' '))) {
        const pf = await PFFonts.embed(doc, id, { bold: r.bold, italic: r.italic, text: piece });
        for (const t of piece.split(/(\n| +)/)) {
          if (t === '\n') { paras.push([]); continue; }
          if (!t) continue;
          const para = paras[paras.length - 1], u = para[para.length - 1], sp = /^\s+$/.test(t), w = pf.widthOfTextAtSize(t, r.size);
          if (u && u.sp === sp) { u.parts.push({ r, pf, t, w }); u.w += w; } else para.push({ parts: [{ r, pf, t, w }], w, sp });
        }
      }
    }
    if (!paras.some(q => q.length)) return;
    const rows = [];
    for (const para of paras) {
      let row = [], wd = 0;
      for (const pc of para) {
        if (m.w != null && !pc.sp && wd + pc.w > m.w && row.some(q => !q.sp)) { rows.push({ pcs: row, end: false }); row = []; wd = 0; }
        if (pc.sp && !row.length && rows.length && !rows[rows.length - 1].end) continue;
        row.push(pc);
        wd += pc.w;
      }
      rows.push({ pcs: row, end: true });
    }
    rows.forEach(row => { while (row.pcs.length && row.pcs[row.pcs.length - 1].sp) row.pcs.pop(); row.w = row.pcs.reduce((s, pc) => s + pc.w, 0); });
    const boxW = m.w ?? Math.max(m.minW, ...rows.map(row => row.w));
    let top = m.y;
    for (const row of rows) {
      const size = Math.max(...row.pcs.flatMap(pc => pc.parts.map(pt => pt.r.size)), row.pcs.length ? 0 : m.runs[0].size);
      const base = top + ASC * size;
      const spaces = row.pcs.filter(pc => pc.sp).length;
      const extra = m.align === 'justify' && !row.end && spaces ? (boxW - row.w) / spaces : 0;
      let x = m.x + (m.align === 'center' ? (boxW - row.w) / 2 : m.align === 'right' ? boxW - row.w : 0);
      // Merge neighbouring parts of the same run and PDFFont into one string (keeps text extraction natural) unless justifying.
      const segs = [];
      for (const pc of row.pcs) pc.parts.forEach((pt, i) => {
        const w = pt.w + (pc.sp && i === pc.parts.length - 1 ? extra : 0), l = segs[segs.length - 1];
        if (l && l.r === pt.r && l.pf === pt.pf && !extra) { l.t += pt.t; l.w += w; } else segs.push({ r: pt.r, pf: pt.pf, t: pt.t, w, x });
        x += w;
      });
      for (const s of segs) if (s.r.highlight) rect(page, p, { x: s.x, y: base - 0.9 * s.r.size, w: s.w, h: 1.15 * s.r.size }, s.r.highlight);
      for (const s of segs) {
        const r = s.r;
        if (!/^\s+$/.test(s.t)) {
          const [tx, ty] = p.vp.convertToPdfPoint(s.x, base);
          page.drawText(s.t, { x: tx, y: ty, size: r.size, font: s.pf, color: rgb(r.color), rotate: PDFLib.degrees(p.angle) });
        }
        if (r.underline) line(page, p, s.x, s.x + s.w, base + 0.12 * r.size, r.size, r.color);
        if (r.strike) line(page, p, s.x, s.x + s.w, base - 0.3 * r.size, r.size, r.color);
      }
      top += LH * size;
    }
  }

  return {
    mount, unmount, exec, getState, exportAs, setZoom,
    formats: () => [{ id: 'pdf', label: 'PDF' }],
    getZoom: () => zoom
  };
})();
