/* PDFForge flowing document mode: a paged contenteditable editor for Word and HTML files (and
   reflowed PDFs), exporting PDF (print dialog or quick image pages), DOCX and standalone HTML. */
const PFFlowMode = (function() {
  const SIZES = { letter: [612, 792], a4: [595.28, 841.89], legal: [612, 1008] };
  const DEFAULT = { size: 'letter', orientation: 'portrait', marginsIn: { top: 1, right: 1, bottom: 1, left: 1 } };
  // The browser default that PFHtml.prepare treats as "unstyled", so editor, exports and DOCX agree.
  const BASE = "font:16px 'Times New Roman',Times,serif;color:#000;line-height:normal";
  const FORMATS = [
    { id: 'pdf-print', label: 'PDF (best quality, print dialog)' },
    { id: 'pdf-quick', label: 'PDF (quick download, image pages)' },
    { id: 'docx', label: 'Word (.docx)' },
    { id: 'html', label: 'HTML' }
  ];
  const SIMPLE = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough', delete: 'delete' };
  const UNDO_MAX = 100;
  const ALIGN = { left: 'justifyLeft', center: 'justifyCenter', right: 'justifyRight', justify: 'justifyFull' };

  // gen: bumped by every mount()/unmount(), so a superseded mount() stops after its await.
  // Undo model (C21): our own snapshot stacks; native undo is never used. cur = the current committed state.
  let host, ctx, sheet, flow, guides, setup, zoom, dirty = false, base, ro, printFrame, gen = 0;
  let undos = [], redos = [], cur, orig, typing, applying = false;

  // Page geometry in CSS px (96/in).
  function dims(p) {
    const [w, h] = SIZES[p.size] || SIZES.letter;
    const land = p.orientation === 'landscape';
    const m = Object.fromEntries(['top', 'right', 'bottom', 'left'].map(k => [k, (p.marginsIn?.[k] ?? 1) * 96]));
    const pw = (land ? h : w) * 4 / 3, ph = (land ? w : h) * 4 / 3;
    return { pw, ph, m, cw: pw - m.left - m.right, ch: ph - m.top - m.bottom };
  }

  // Scoped to the element it is appended to, so it goes away with the sheet / export paper.
  function flowStyle() {
    const s = document.createElement('style');
    // The site's reset (* { margin:0; padding:0 }) must not flatten the document's own block spacing.
    s.textContent = `.pf-flow{${BASE};display:flow-root;overflow-wrap:break-word}.pf-flow *{margin:revert;padding:revert;box-sizing:revert}`;
    return s;
  }

  const hex = rgb => {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(rgb);
    return m && m[4] !== '0' ? '#' + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('') : null;
  };

  // ===== Import =====
  function pageOf(s) {
    const w = parseFloat(s.width), h = parseFloat(s.minHeight);
    if (!w || !h) return null;
    const dist = k => Math.abs(SIZES[k][0] - Math.min(w, h)) + Math.abs(SIZES[k][1] - Math.max(w, h));
    const inch = v => Math.round((parseFloat(v) || 0) / 72 * 100) / 100;
    return {
      size: Object.keys(SIZES).reduce((a, k) => dist(k) < dist(a) ? k : a),
      orientation: w > h ? 'landscape' : 'portrait',
      marginsIn: { top: inch(s.paddingTop), right: inch(s.paddingRight), bottom: inch(s.paddingBottom), left: inch(s.paddingLeft) }
    };
  }

  // docx-preview draws list markers with CSS counters on <p class="docx-num-<id>-<level>">; turn those into real nested lists.
  function listify(root) {
    let stack = [];
    for (const p of root.querySelectorAll('p[class*="docx-num-"]')) {
      const [, cls, lvl] = /(?:^|\s)(docx-num-\S+-(\d+))(?:\s|$)/.exec(p.className) || [];
      if (!cls) continue;
      const level = +lvl, ordered = getComputedStyle(p, '::before').content.includes('counter(');
      if (!stack.length || p.previousElementSibling !== stack[0].list) stack = [];
      while (stack.length && (stack.at(-1).level > level || (stack.at(-1).level === level && stack.at(-1).ordered !== ordered))) stack.pop();
      if (!stack.length || stack.at(-1).level < level) {
        const list = document.createElement(ordered ? 'ol' : 'ul');
        if (stack.length) stack.at(-1).list.lastElementChild.appendChild(list); else p.before(list);
        stack.push({ list, level, ordered });
      }
      p.classList.remove(cls);
      const li = document.createElement('li');
      stack.at(-1).list.appendChild(li);
      li.appendChild(p);
    }
  }

  // After styles are inlined: list paragraphs become the <li> itself, Word headings become h1–h6.
  function tidy(html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    t.content.querySelectorAll('li > p:only-child').forEach(p => {
      const li = p.parentElement;
      li.style.cssText = p.style.cssText + li.style.cssText;
      li.append(...p.childNodes);
      p.remove();
    });
    t.content.querySelectorAll('p[class*="docx_heading"]').forEach(p => {
      const n = /docx_heading([1-6])\b/.exec(p.className);
      if (!n) return;
      const h = document.createElement('h' + n[1]);
      h.style.cssText = 'font-size:inherit;font-weight:inherit;margin:1em 0;' + p.style.cssText;
      h.append(...p.childNodes);
      p.replaceWith(h);
    });
    return t.innerHTML;
  }

  async function docxToHtml(bytes) {
    await PFLoad.need('docxPreview');
    const box = document.createElement('div'), css = document.createElement('div'), body = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden';
    box.append(css, body);
    document.body.appendChild(box);
    try {
      await PFLoad.lib.docxPreview.renderAsync(bytes, body, css, {
        inWrapper: false, breakPages: false, ignoreFonts: true, renderHeaders: false, renderFooters: false, useBase64URL: true
      });
      const sections = body.querySelectorAll('section.docx');
      const page = sections[0] && pageOf(sections[0].style);
      sections.forEach(s => {
        s.removeAttribute('style');
        s.querySelectorAll(':scope > article').forEach(a => a.replaceWith(...a.childNodes));
      });
      listify(body);
      const prep = await PFHtml.prepare(css.innerHTML + body.innerHTML);
      return { html: tidy(prep.html), page: page || structuredClone(DEFAULT) };
    } finally {
      box.remove();
    }
  }

  // ===== Reflow: PDF text → paragraphs and headings (single-column reading order) =====
  async function htmlFromPdf(bytes) {
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
    try { return await reflow(pdf); } finally { pdf.destroy(); }
  }

  async function reflow(pdf) {
    const fonts = Object.fromEntries(PFFonts.list().map(f => [f.id, f.css]));
    const lines = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      await page.getOperatorList(); // resolves the page fonts so their real names can be read
      const tc = await page.getTextContent();
      const pageLines = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim() && !it.width) continue;
        const [, , c, d, x, y] = it.transform, size = Math.hypot(c, d);
        const name = page.commonObjs.has(it.fontName) ? page.commonObjs.get(it.fontName).name : tc.styles[it.fontName]?.fontFamily;
        let line = pageLines.find(l => Math.abs(l.y - y) < Math.max(l.size, size) * 0.3);
        if (!line) pageLines.push(line = { page: n, y, size, items: [] });
        line.size = Math.max(line.size, size);
        line.items.push({ x, w: it.width, str: it.str, size, font: PFFonts.match(name) });
      }
      lines.push(...pageLines.sort((a, b) => b.y - a.y));
    }
    const chars = {};
    lines.forEach(l => l.items.forEach(i => { const k = Math.round(i.size); chars[k] = (chars[k] || 0) + i.str.length; }));
    const body = +Object.keys(chars).reduce((a, k) => chars[k] > chars[a] ? k : a, Object.keys(chars)[0] || 12);

    const lineHtml = l => {
      const items = l.items.sort((a, b) => a.x - b.x);
      const runs = [];
      items.forEach((it, i) => {
        const prev = items[i - 1];
        const space = prev && it.x - (prev.x + prev.w) > l.size * 0.15 && !/\s$/.test(prev.str) && !/^\s/.test(it.str) ? ' ' : '';
        const key = `${it.font.id}|${it.font.bold}|${it.font.italic}`, last = runs.at(-1);
        if (last && last.key === key) last.text += space + it.str;
        else { if (last) last.text += space; runs.push({ key, font: it.font, text: it.str }); }
      });
      return runs.map(({ font, text }) => {
        let h = PFHtml.escape(text);
        if (font.italic) h = `<i>${h}</i>`;
        if (font.bold) h = `<b>${h}</b>`;
        return `<span style="font-family:${PFHtml.escape(fonts[font.id] || fonts.helvetica)}">${h}</span>`;
      }).join('');
    };

    let html = '', para = null;
    const flush = () => {
      if (para) html += para.tag === 'p' ? `<p style="font-size:${para.size}pt">${para.html}</p>` : `<${para.tag}>${para.html}</${para.tag}>`;
      para = null;
    };
    lines.forEach((l, i) => {
      const r = l.size / body, prev = lines[i - 1];
      const tag = r >= 1.8 ? 'h1' : r >= 1.4 ? 'h2' : r >= 1.15 ? 'h3' : 'p';
      const gap = prev && prev.page === l.page ? prev.y - l.y : Infinity;
      if (!para || para.tag !== tag || Math.abs(para.size - l.size) > 1 || gap > l.size * 1.5) {
        flush();
        para = { tag, size: Math.round(l.size * 2) / 2, html: '' };
      } else para.html += ' ';
      para.html += lineHtml(l);
    });
    flush();
    return html;
  }

  // ===== Exports (shared by the mounted editor and the static helper) =====
  function standalone(html, page, title, head = '') {
    const d = dims(page), m = page.marginsIn || DEFAULT.marginsIn;
    return `<!doctype html><html><head><meta charset="utf-8"><title>${PFHtml.escape(title)}</title>${head}<style>` +
      `@page{size:${d.pw * 0.75}pt ${d.ph * 0.75}pt;margin:${m.top}in ${m.right}in ${m.bottom}in ${m.left}in}` +
      `body{${BASE};margin:0 auto;max-width:${d.cw}px}@media screen{body{padding:${m.top}in 0 ${m.bottom}in}}` +
      `</style></head><body>${html}</body></html>`;
  }

  function print(html, page, title) {
    if (printFrame) printFrame.remove();
    const f = printFrame = document.createElement('iframe');
    f.className = 'pf-print-frame';
    f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    const fonts = [...document.querySelectorAll('link[href^="https://fonts.googleapis.com/css2"]')].map(l => l.outerHTML).join('');
    f.srcdoc = standalone(html, page, title, fonts);
    return new Promise((resolve, reject) => {
      f.onload = async () => {
        try {
          const w = f.contentWindow;
          w.addEventListener('afterprint', () => f.remove());
          await w.document.fonts.ready;
          w.focus();
          w.print();
          resolve();
        } catch (e) { reject(e); }
      };
      document.body.appendChild(f);
    });
  }

  async function quickPdf(html, page) {
    await PFLoad.need('html2canvas');
    const d = dims(page), m = d.m;
    const paper = document.createElement('div'), clip = document.createElement('div'), content = document.createElement('div');
    paper.style.cssText = `position:fixed;left:${-d.pw - 100}px;top:0;width:${d.pw}px;height:${d.ph}px;padding:${m.top}px ${m.right}px ${m.bottom}px ${m.left}px;box-sizing:border-box;background:#fff`;
    clip.style.cssText = `height:${d.ch}px;overflow:hidden`;
    content.className = 'pf-flow';
    content.innerHTML = html;
    clip.appendChild(content);
    paper.append(flowStyle(), clip);
    document.body.appendChild(paper);
    try {
      await document.fonts.ready;
      const pdf = await PDFLib.PDFDocument.create();
      const pages = Math.max(1, Math.ceil(content.offsetHeight / d.ch));
      for (let i = 0; i < pages; i++) {
        content.style.marginTop = -i * d.ch + 'px';
        const canvas = await PFLoad.lib.html2canvas(paper, { scale: 2, backgroundColor: '#ffffff', logging: false });
        const img = await pdf.embedJpg(canvas.toDataURL('image/jpeg', 0.92));
        pdf.addPage([d.pw * 0.75, d.ph * 0.75]).drawImage(img, { x: 0, y: 0, width: d.pw * 0.75, height: d.ph * 0.75 });
      }
      return new Blob([await pdf.save()], { type: 'application/pdf' });
    } finally {
      paper.remove();
    }
  }

  async function render(html, id, page, name) {
    if (id === 'docx') return { blob: await PFDocx.fromHTML(html, { title: name, page }), name: name + '.docx' };
    if (id === 'html') return { blob: new Blob([standalone(html, page, name)], { type: 'text/html' }), name: name + '.html' };
    if (id === 'pdf-quick') return { blob: await quickPdf(html, page), name: name + '.pdf' };
    if (id === 'pdf-print') { await print(html, page, name); return null; }
    throw new Error('Unknown export format ' + id);
  }

  async function exportHtml(html, formatId, pageSetup) {
    const prep = await PFHtml.prepare(html);
    return render(prep.html, formatId, pageSetup || prep.page || DEFAULT, 'document');
  }

  // ===== Editor =====
  function layout() {
    if (!sheet) return;
    const d = dims(setup);
    const pad = parseFloat(getComputedStyle(host).paddingLeft) + parseFloat(getComputedStyle(host).paddingRight);
    const z = zoom === 'fit' ? Math.min(3, Math.max(0.5, (host.clientWidth - pad) / d.pw)) : zoom;
    sheet.style.cssText = `width:${d.pw}px;min-height:${d.ph}px;padding:${d.m.top}px ${d.m.right}px ${d.m.bottom}px ${d.m.left}px;box-sizing:border-box;zoom:${z}`;
    const n = pageCount();
    if (guides.childElementCount === n - 1 && guides.dataset.ch === String(d.ch)) return;
    guides.dataset.ch = d.ch;
    guides.replaceChildren(...Array.from({ length: n - 1 }, (_, i) => {
      const g = document.createElement('div');
      g.style.cssText = `position:absolute;left:0;right:0;top:${d.m.top + (i + 1) * d.ch}px;border-top:1px dashed rgba(59,130,246,0.55)`;
      const label = document.createElement('span');
      label.textContent = 'Page ' + (i + 2);
      label.title = `Approximate page break: page ${i + 2} starts about here. Exact breaks depend on the export.`;
      label.style.cssText = 'position:absolute;right:6px;top:2px;font:600 10px/1.4 system-ui,sans-serif;color:rgba(59,130,246,0.9);pointer-events:auto;cursor:help';
      g.appendChild(label);
      return g;
    }));
  }

  // Bounding rects include CSS zoom, so scale the content height by the rendered/unzoomed width ratio.
  function pageCount() {
    const r = flow.getBoundingClientRect(), d = dims(setup);
    return r.width ? Math.max(1, Math.ceil(r.height / (d.ch * r.width / d.cw) - 0.001)) : 1;
  }

  function currentPage() {
    const r = flow.getBoundingClientRect(), d = dims(setup);
    if (!r.width) return 1;
    const p = Math.floor((host.getBoundingClientRect().top - r.top) / (d.ch * r.width / d.cw)) + 1;
    return Math.min(pageCount(), Math.max(1, p));
  }

  // ===== Undo: snapshots of content + page setup + selection (as text offsets) =====
  function offsets() {
    const s = getSelection();
    if (!s.rangeCount || !flow.contains(s.anchorNode)) return null;
    const r = s.getRangeAt(0), at = (n, o) => { const x = document.createRange(); x.setStart(flow, 0); x.setEnd(n, o); return x.toString().length; };
    return [at(r.startContainer, r.startOffset), at(r.endContainer, r.endOffset)];
  }

  function locate(i) {
    const w = document.createTreeWalker(flow, NodeFilter.SHOW_TEXT);
    let last = null;
    while (w.nextNode()) {
      last = w.currentNode;
      if (i <= last.length) return [last, i];
      i -= last.length;
    }
    return last ? [last, last.length] : [flow, flow.childNodes.length];
  }

  const snapshot = () => ({ html: flow.innerHTML, setup: structuredClone(setup), sel: offsets() });

  // Record that the document changed from cur to its present content (kind groups consecutive typing into one step).
  function commit(kind) {
    const next = snapshot();
    if (next.html === cur.html && JSON.stringify(next.setup) === JSON.stringify(cur.setup)) return;
    if (!kind || kind !== typing) {
      undos.push(cur);
      if (undos.length > UNDO_MAX) undos.shift();
    }
    redos = [];
    cur = next;
    typing = kind;
    dirty = true;
    layout();
  }

  function restore(from, to) {
    if (!from.length) return;
    to.push(cur);
    cur = from.pop();
    typing = null;
    flow.innerHTML = cur.html;
    setup = structuredClone(cur.setup);
    if (cur.sel) {
      const r = document.createRange();
      r.setStart(...locate(cur.sel[0]));
      r.setEnd(...locate(cur.sel[1]));
      getSelection().removeAllRanges();
      getSelection().addRange(r);
    }
    dirty = cur !== orig; // back at the mounted snapshot = clean
    layout();
  }

  const onInput = e => {
    if (applying) return;
    commit(/^(insertText|deleteContent)/.test(e.inputType) ? e.inputType : null);
    ctx.notify();
  };
  // Native undo would replay over DOM we replaced, so route the browser's own undo/redo to our stacks.
  const onBeforeInput = e => {
    if (!/^history(Undo|Redo)$/.test(e.inputType)) return;
    e.preventDefault();
    exec(e.inputType === 'historyUndo' ? 'undo' : 'redo');
  };
  const onSel = () => {
    const s = getSelection();
    if (!s.rangeCount || !flow.contains(s.anchorNode)) return;
    const o = offsets();
    if (String(o) !== String(cur.sel)) { cur.sel = o; typing = null; } // caret moved: next typing is a new undo step
    ctx.notify();
  };
  const onScroll = () => ctx.notify();

  async function mount(container, c, source) {
    unmount();
    const my = gen;
    const doc = source.kind === 'docx' ? await docxToHtml(source.bytes) : await PFHtml.prepare(source.html);
    if (my !== gen) return;
    host = container; ctx = c; dirty = false;
    base = String(source.name || 'document').replace(/\.[^.]+$/, '') || 'document';
    setup = structuredClone(doc.page || DEFAULT);
    sheet = document.createElement('div');
    sheet.className = 'pf-sheet';
    flow = document.createElement('div');
    flow.className = 'pf-flow';
    flow.contentEditable = 'true';
    flow.setAttribute('role', 'textbox');
    flow.setAttribute('aria-multiline', 'true');
    flow.setAttribute('aria-label', 'Document');
    flow.innerHTML = doc.html;
    guides = document.createElement('div');
    guides.setAttribute('aria-hidden', 'true');
    guides.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    sheet.append(flowStyle(), flow, guides);
    host.replaceChildren(sheet);
    zoom = host.clientWidth < dims(setup).pw ? 'fit' : 1;
    undos = []; redos = []; typing = null;
    cur = orig = snapshot();
    flow.addEventListener('input', onInput);
    flow.addEventListener('beforeinput', onBeforeInput);
    document.addEventListener('selectionchange', onSel);
    host.addEventListener('scroll', onScroll, { passive: true });
    ro = new ResizeObserver(() => layout());
    ro.observe(flow);
    ro.observe(host);
    layout();
  }

  function unmount() {
    gen++;
    dirty = false;
    printFrame?.remove();
    printFrame = null;
    if (!flow) return;
    ro.disconnect();
    flow.removeEventListener('input', onInput);
    flow.removeEventListener('beforeinput', onBeforeInput);
    document.removeEventListener('selectionchange', onSel);
    host.removeEventListener('scroll', onScroll);
    host.replaceChildren();
    host = ctx = sheet = flow = guides = ro = cur = orig = null;
    undos = []; redos = [];
  }

  function selectionRange() {
    const s = getSelection();
    if (s.rangeCount && flow.contains(s.getRangeAt(0).commonAncestorContainer)) return s.getRangeAt(0);
    flow.focus();
    return s.rangeCount ? s.getRangeAt(0) : null;
  }

  const blockOf = n => (n.nodeType === 1 ? n : n.parentElement).closest('p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote,pre,div') || flow;

  // Font family / size in pt: wrap each selected text segment in its own span (innermost, so it wins).
  function wrap(prop, value) {
    let r = selectionRange();
    if (!r) return;
    if (r.collapsed) { const b = blockOf(r.startContainer); r = document.createRange(); r.selectNodeContents(flow.contains(b) ? b : flow); }
    const root = r.commonAncestorContainer, nodes = [];
    if (root.nodeType === 3) nodes.push(root);
    else for (const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); w.nextNode();) {
      const t = w.currentNode;
      if (r.intersectsNode(t) && (/\S/.test(t.data) || !/^(UL|OL|TABLE|THEAD|TBODY|TFOOT|TR)$/.test(t.parentNode.nodeName))) nodes.push(t);
    }
    const { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo } = r;
    const spans = nodes.map(t => {
      if (t === ec && eo < t.length) t.splitText(eo);
      if (t === sc && so > 0) t = t.splitText(so);
      if (!t.length) return null;
      const p = t.parentNode;
      if (p.nodeName === 'SPAN' && p.childNodes.length === 1) { p.style.setProperty(prop, value); return p; }
      const s = document.createElement('span');
      s.style.setProperty(prop, value);
      t.replaceWith(s);
      s.appendChild(t);
      return s;
    }).filter(Boolean);
    if (!spans.length) return;
    const nr = document.createRange();
    nr.setStartBefore(spans[0]);
    nr.setEndAfter(spans.at(-1));
    getSelection().removeAllRanges();
    getSelection().addRange(nr);
  }

  function run(name, value) {
    selectionRange();
    document.execCommand('styleWithCSS', false, true);
    document.execCommand(name, false, value);
  }

  function exec(cmd, value) {
    if (!flow) return;
    if (cmd === 'undo' || cmd === 'redo') {
      if (cmd === 'undo') restore(undos, redos); else restore(redos, undos);
      return ctx.notify();
    }
    cur.sel = offsets() || cur.sel; // undo returns the selection to where this command was applied
    applying = true;
    try { apply(cmd, value); } finally { applying = false; }
    commit(null);
    ctx.notify();
  }

  function apply(cmd, value) {
    if (SIMPLE[cmd]) run(SIMPLE[cmd]);
    else if (cmd === 'color') run('foreColor', value);
    else if (cmd === 'highlight') run('hiliteColor', value || 'transparent');
    else if (cmd === 'align') run(ALIGN[value] || ALIGN.left);
    else if (cmd === 'block') run('formatBlock', `<${/^h[1-3]$/.test(value) ? value : 'p'}>`);
    else if (cmd === 'list') run(value === 'ol' ? 'insertOrderedList' : 'insertUnorderedList');
    else if (cmd === 'fontSize' && +value > 0) wrap('font-size', +value + 'pt');
    else if (cmd === 'fontFamily') {
      const f = PFFonts.list().find(x => x.id === value);
      if (!f) return;
      const my = gen;
      PFFonts.ensureCss(f.id).catch(e => my === gen && ctx.toast(e.message));
      wrap('font-family', f.css);
    } else if (cmd === 'pageSetup') setup = { ...setup, ...value, marginsIn: { ...setup.marginsIn, ...value?.marginsIn } };
  }

  function getState() {
    const d = { pageSetup: structuredClone(setup || DEFAULT), dirty, page: flow ? currentPage() : 1, pages: flow ? pageCount() : 1, canUndo: !!flow && undos.length > 0, canRedo: !!flow && redos.length > 0 };
    if (!flow) return d;
    const s = getSelection();
    const n = s.rangeCount && flow.contains(s.focusNode) ? s.focusNode : flow.firstChild || flow;
    const el = n.nodeType === 1 ? n : n.parentElement;
    const cs = getComputedStyle(el);
    let underline = false, strike = false, highlight = null;
    for (let e = el, hl = true; e && e !== flow.parentElement; e = e.parentElement) {
      const c = getComputedStyle(e);
      underline ||= c.textDecorationLine.includes('underline');
      strike ||= c.textDecorationLine.includes('line-through');
      if (hl && (highlight = hex(c.backgroundColor))) hl = false;
      if (e.style.backgroundColor) hl = false;
    }
    const al = getComputedStyle(blockOf(el)).textAlign;
    const list = el.closest('ul,ol');
    return {
      ...d,
      bold: +cs.fontWeight >= 600,
      italic: cs.fontStyle !== 'normal',
      underline, strike, highlight,
      fontFamily: PFFonts.idFromCss(cs.fontFamily),
      fontSize: Math.round(parseFloat(cs.fontSize) * 1.5) / 2,
      color: hex(cs.color) || '#000000',
      align: /center/.test(al) ? 'center' : /right|end/.test(al) ? 'right' : al === 'justify' ? 'justify' : 'left',
      block: el.closest('h1,h2,h3')?.tagName.toLowerCase() || 'p',
      list: list && flow.contains(list) ? list.tagName.toLowerCase() : null
    };
  }

  return {
    mount, unmount, exec, getState,
    formats: () => FORMATS.map(f => ({ ...f })),
    exportAs: id => render(id === 'docx' ? flow.innerHTML : PFHtml.sanitize(flow.innerHTML), id, setup, base),
    setZoom(z) { zoom = z === 'fit' ? 'fit' : Math.min(3, Math.max(0.5, +z || 1)); layout(); },
    getZoom: () => zoom,
    htmlFromPdf, exportHtml, docxToHtml
  };
})();
