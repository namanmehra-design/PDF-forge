/* PDFForge HTML → native .docx (docx library), built from the browser's computed styles. */
const PFDocx = (function() {
  const PAGE_TW = { letter: [12240, 15840], a4: [11906, 16838], legal: [12240, 20160] };
  const GENERIC = { serif: 'Times New Roman', 'sans-serif': 'Arial', monospace: 'Courier New' };
  const BULLETS = { disc: '•', circle: '◦', square: '▪', none: '' };
  const NUMBERS = { decimal: 'DECIMAL', 'decimal-leading-zero': 'DECIMAL_ZERO', 'lower-alpha': 'LOWER_LETTER', 'lower-latin': 'LOWER_LETTER',
    'upper-alpha': 'UPPER_LETTER', 'upper-latin': 'UPPER_LETTER', 'lower-roman': 'LOWER_ROMAN', 'upper-roman': 'UPPER_ROMAN' };
  const BORDERS = { solid: 'SINGLE', inset: 'SINGLE', outset: 'SINGLE', groove: 'SINGLE', ridge: 'SINGLE', dashed: 'DASHED', dotted: 'DOTTED', double: 'DOUBLE' };

  const tw = px => Math.round(px * 15); // 1 CSS px = 0.75pt = 15 twips
  const num = s => parseFloat(s) || 0;
  function hex(color) {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(color);
    if (!m || m[4] === '0') return null;
    return [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  const family = ff => { const f = ff.split(',')[0].trim().replace(/^['"]|['"]$/g, ''); return GENERIC[f] || f; };

  async function loadImages(body) {
    const map = new Map();
    await Promise.all([...body.querySelectorAll('img')].map(async img => {
      try {
        const src = img.currentSrc || img.src;
        if (!/^(data|blob):/.test(src) && new URL(src).origin !== location.origin) return;
        const data = new Uint8Array(await (await fetch(src)).arrayBuffer());
        const type = data[0] === 0x89 && data[1] === 0x50 ? 'png' : data[0] === 0xFF && data[1] === 0xD8 ? 'jpg' : data[0] === 0x47 && data[1] === 0x49 ? 'gif' : null;
        if (type) map.set(img, { type, data });
      } catch (e) { /* unreadable image: its alt text is kept instead */ }
    }));
    return map;
  }

  function converter(D, win, images) {
    const lists = [];
    let breakNext = false, lastAfter = 0;
    const NONE = { style: D.BorderStyle.NONE, size: 0, color: 'auto' };
    const TABLE_BORDERS = Object.fromEntries(['top', 'bottom', 'left', 'right', 'insideHorizontal', 'insideVertical'].map(k => [k, NONE]));
    const style = el => win.getComputedStyle(el);
    const isBlock = cs => !cs.display.startsWith('inline') && cs.display !== 'contents';

    function inherit(cs, c) {
      const d = cs.textDecorationLine, bg = hex(cs.backgroundColor);
      const sup = c.sup || cs.verticalAlign === 'super', sub = c.sub || cs.verticalAlign === 'sub';
      // Word shrinks sup/sub runs itself, so they keep the size of the text they sit in.
      return { ...c, underline: c.underline || d.includes('underline'), strike: c.strike || d.includes('line-through'),
        sup, sub, size: sup || sub ? c.size : num(cs.fontSize), shade: bg || c.shade };
    }

    function runOptions(cs, c) {
      const o = { font: family(cs.fontFamily), size: Math.round((c.sup || c.sub ? c.size : num(cs.fontSize)) * 1.5) };
      const color = hex(cs.color);
      if (color) o.color = color;
      if (+cs.fontWeight >= 600) o.bold = true;
      if (cs.fontStyle !== 'normal') o.italics = true;
      if (c.underline) o.underline = {};
      if (c.strike) o.strike = true;
      if (c.sup) o.superScript = true; else if (c.sub) o.subScript = true;
      if (c.shade) o.shading = { type: D.ShadingType.CLEAR, color: 'auto', fill: c.shade };
      return o;
    }

    function blockPara(el, cs, c, box) {
      const h = /^H([1-6])$/.exec(el.tagName), al = cs.textAlign;
      return {
        heading: h ? D.HeadingLevel['HEADING_' + h[1]] : undefined,
        alignment: al.includes('center') ? D.AlignmentType.CENTER : /right|end/.test(al) ? D.AlignmentType.RIGHT : al === 'justify' ? D.AlignmentType.JUSTIFIED : undefined,
        line: cs.lineHeight === 'normal' ? 0 : num(cs.lineHeight),
        before: box ? num(cs.marginTop) : 0, after: box ? num(cs.marginBottom) : 0,
        left: c.indentL, right: c.indentR, item: c.item
      };
    }

    // The first paragraph produced inside a list item takes its number; later ones only keep the indent.
    function paragraph(p, children) {
      const numbering = p.item && p.item.numbering;
      if (numbering) p.item.numbering = undefined;
      const o = { children, heading: p.heading, alignment: p.alignment, numbering,
        spacing: { before: tw(Math.max(0, p.before - lastAfter)), after: tw(p.after) } };
      if (p.line) Object.assign(o.spacing, { line: tw(p.line), lineRule: D.LineRuleType.AT_LEAST });
      if (p.left || p.right || numbering) o.indent = { left: tw(p.left), right: tw(p.right), hanging: numbering ? 360 : undefined };
      if (p.rule) o.thematicBreak = true;
      if (breakNext) { o.pageBreakBefore = true; breakNext = false; }
      lastAfter = p.after;
      return new D.Paragraph(o);
    }

    function listConfig(el, cs, c) {
      const depth = c.list ? c.list.depth + 1 : 0, type = cs.listStyleType;
      const ordered = NUMBERS[type] || (!(type in BULLETS) && el.tagName === 'OL');
      const ref = 'pf-list-' + lists.length;
      lists.push({ reference: ref, levels: Array.from({ length: depth + 1 }, (_, level) => ({
        level, start: el.start || 1, alignment: D.AlignmentType.LEFT,
        format: ordered ? D.LevelFormat[NUMBERS[type] || 'DECIMAL'] : D.LevelFormat.BULLET,
        text: ordered ? `%${level + 1}.` : BULLETS[type] ?? '•'
      })) });
      return { ref, depth };
    }

    function border(cs, side) {
      const st = BORDERS[cs[`border${side}Style`]], w = num(cs[`border${side}Width`]);
      return st && w ? { style: D.BorderStyle[st], size: Math.max(2, Math.round(w * 6)), color: hex(cs[`border${side}Color`]) || 'auto' } : NONE;
    }

    // Converts the children of a block-level root into Paragraphs and Tables.
    function convert(root, c) {
      const out = [];
      let runs = [], fresh = true;
      const flush = p => {
        if (!runs.length) return;
        out.push(paragraph(p, runs));
        runs = []; fresh = true;
      };

      function text(str, cs, c) {
        const o = runOptions(cs, c);
        if (/^(pre|break-spaces)/.test(cs.whiteSpace)) {
          str.split('\n').forEach((line, i) => runs.push(new D.TextRun({ ...o, text: line, break: i ? 1 : undefined })));
          fresh = false;
          return;
        }
        let t = str.replace(/[ \t\n\r\f]+/g, ' ');
        if (fresh) t = t.replace(/^ /, '');
        if (!t) return;
        runs.push(new D.TextRun({ ...o, text: t }));
        fresh = t.endsWith(' ');
      }

      function table(el, c) {
        if (el.caption) element(el.caption, c);
        if (!el.rows.length) return;
        const rows = [...el.rows].map(tr => new D.TableRow({
          tableHeader: tr.parentElement.tagName === 'THEAD' || [...tr.cells].every(td => td.tagName === 'TH'),
          children: [...tr.cells].map(td => {
            const cs = style(td), bg = hex(cs.backgroundColor);
            return new D.TableCell({
              children: convert(td, { ...inherit(cs, c), shade: c.shade, indentL: 0, indentR: 0, list: undefined, item: undefined }),
              columnSpan: td.colSpan > 1 ? td.colSpan : undefined,
              rowSpan: td.rowSpan > 1 ? td.rowSpan : undefined,
              width: { size: tw(td.getBoundingClientRect().width), type: D.WidthType.DXA },
              borders: { top: border(cs, 'Top'), right: border(cs, 'Right'), bottom: border(cs, 'Bottom'), left: border(cs, 'Left') },
              margins: { top: tw(num(cs.paddingTop)), right: tw(num(cs.paddingRight)), bottom: tw(num(cs.paddingBottom)), left: tw(num(cs.paddingLeft)) },
              shading: bg ? { type: D.ShadingType.CLEAR, color: 'auto', fill: bg } : undefined,
              verticalAlign: cs.verticalAlign === 'top' ? D.VerticalAlign.TOP : cs.verticalAlign === 'bottom' ? D.VerticalAlign.BOTTOM : D.VerticalAlign.CENTER
            });
          })
        }));
        const columnWidths = [...el.rows[0].cells].flatMap(td => Array(td.colSpan).fill(tw(td.getBoundingClientRect().width / td.colSpan)));
        if (breakNext) { out.push(new D.Paragraph({ children: [new D.PageBreak()] })); breakNext = false; }
        out.push(new D.Table({ rows, columnWidths, width: { size: tw(el.getBoundingClientRect().width), type: D.WidthType.DXA }, borders: TABLE_BORDERS }));
        lastAfter = 0;
      }

      function walk(node, c, p) {
        for (const n of node.childNodes) {
          if (n.nodeType === Node.TEXT_NODE) text(n.data, style(node), c);
          else if (n.nodeType === Node.ELEMENT_NODE) element(n, c, p);
        }
      }

      function element(el, c, p) {
        const cs = style(el);
        if (cs.display === 'none') return;
        const cc = inherit(cs, c), tag = el.tagName;
        if (tag === 'BR') { runs.push(new D.TextRun({ ...runOptions(cs, cc), break: 1 })); fresh = true; return; }
        if (tag === 'IMG') {
          const img = images.get(el), r = el.getBoundingClientRect();
          if (img) runs.push(new D.ImageRun({ ...img, transformation: { width: Math.round(r.width), height: Math.round(r.height) } }));
          else if (el.alt) text(el.alt, cs, cc);
          fresh = false;
          return;
        }
        if (tag === 'A' && /^(https?|mailto):/i.test(el.href)) {
          const outer = runs;
          runs = [];
          walk(el, cc, p);
          if (runs.length) outer.push(new D.ExternalHyperlink({ link: el.href, children: runs }));
          runs = outer;
          return;
        }
        if (!isBlock(cs)) return walk(el, cc, p);
        flush(p);
        if (cs.breakBefore === 'page') breakNext = true;
        if (tag === 'TABLE') table(el, cc);
        else if (tag === 'HR') out.push(paragraph({ ...blockPara(el, cs, c, true), rule: true }, []));
        else {
          cc.indentL = c.indentL + num(cs.marginLeft) + num(cs.paddingLeft);
          cc.indentR = c.indentR + num(cs.marginRight) + num(cs.paddingRight);
          if (tag === 'UL' || tag === 'OL') cc.list = listConfig(el, cs, c);
          if (tag === 'LI' && cc.list) cc.item = { numbering: { reference: cc.list.ref, level: cc.list.depth } };
          const bp = blockPara(el, cs, cc, true), before = out.length;
          walk(el, cc, bp);
          flush(bp);
          if (out.length === before) out.push(paragraph(bp, []));
        }
        if (cs.breakAfter === 'page') breakNext = true;
      }

      const rootP = blockPara(root, style(root), c, false);
      walk(root, c, rootP);
      flush(rootP);
      return out;
    }

    return { lists, convert };
  }

  async function fromHTML(html, { title, page } = {}) {
    await PFLoad.need('docx', 'dompurify');
    const D = PFLoad.lib.docx;
    const prep = await PFHtml.prepare(html);
    const pg = { size: 'letter', orientation: 'portrait', ...prep.page, ...page };
    const m = { top: 1, right: 1, bottom: 1, left: 1, ...pg.marginsIn };
    const [w, h] = PAGE_TW[pg.size] || PAGE_TW.letter;
    const landscape = pg.orientation === 'landscape';
    const frame = await PFHtml.render(prep.html, Math.round(((landscape ? h : w) / 1440 - m.left - m.right) * 96));
    try {
      const body = frame.contentDocument.body;
      const { lists, convert } = converter(D, frame.contentWindow, await loadImages(body));
      const children = convert(body, { indentL: 0, indentR: 0, size: num(frame.contentWindow.getComputedStyle(body).fontSize) });
      const doc = new D.Document({
        title: title || prep.title || undefined,
        numbering: { config: lists },
        sections: [{
          properties: { page: {
            size: { width: w, height: h, orientation: landscape ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT },
            margin: { top: Math.round(m.top * 1440), right: Math.round(m.right * 1440), bottom: Math.round(m.bottom * 1440), left: Math.round(m.left * 1440) }
          } },
          children: children.length ? children : [new D.Paragraph({})]
        }]
      });
      return await D.Packer.toBlob(doc);
    } finally {
      frame.remove();
    }
  }

  return { fromHTML };
})();
