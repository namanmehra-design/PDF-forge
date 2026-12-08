/* PDFForge HTML preparation: escaping, sanitizing, and inlining computed styles so
   documents render the same without their stylesheets. */
const PFHtml = (function() {
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

  const PURIFY = {
    FORCE_BODY: true, // keeps <style>/<title> from a full document's <head>
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|blob):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i
  };
  // Imported HTML may not pull in remote stylesheets, fonts or other resources. Links (<a href>) and
  // <img> sources stay, since images are part of the document. data:, blob: and relative URLs are kept.
  const REMOTE = /^\s*(?:https?:)?\/\//i;
  const RESOURCE_ATTRS = ['src', 'srcset', 'poster', 'background', 'data', 'href', 'xlink:href'];
  const cleanCss = css => css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(?!['"]?\s*(?:data|blob):)[^)]*\)/gi, 'none')
    .replace(/(['"])\s*(?:https?:)?\/\/[^'"]*\1/gi, '""');
  function stripRemote(node) {
    const isLink = /^(a|area)$/i.test(node.nodeName), isImg = /^img$/i.test(node.nodeName);
    for (const a of RESOURCE_ATTRS) {
      if ((a.endsWith('href') && isLink) || (isImg && (a === 'src' || a === 'srcset')) || !node.hasAttribute?.(a)) continue;
      const v = node.getAttribute(a);
      if (a === 'srcset' ? v.split(',').some(c => REMOTE.test(c)) : REMOTE.test(v)) node.removeAttribute(a);
    }
    if (node.hasAttribute?.('style')) node.setAttribute('style', cleanCss(node.getAttribute('style')));
    if (/^style$/i.test(node.nodeName)) node.textContent = cleanCss(node.textContent);
  }
  function sanitize(html) {
    const P = PFLoad.lib.DOMPurify;
    P.addHook('afterSanitizeAttributes', stripRemote);
    try { return P.sanitize(String(html ?? ''), PURIFY); } finally { P.removeHook('afterSanitizeAttributes'); }
  }

  // Renders body HTML into a hidden sandboxed iframe (no allow-scripts) and resolves with the iframe.
  function render(bodyHtml, width = 624) {
    return new Promise(resolve => {
      const f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-same-origin');
      f.setAttribute('aria-hidden', 'true');
      f.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:10px;border:0;visibility:hidden`;
      f.onload = () => resolve(f);
      f.srcdoc = '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">' + bodyHtml + '</body></html>';
      document.body.appendChild(f);
    });
  }

  const INHERITED = ['font-family', 'font-size', 'font-weight', 'font-style', 'color', 'text-align', 'line-height', 'list-style-type'];
  const OWN = ['text-decoration-line', 'background-color', 'vertical-align'];
  const BOX = ['top', 'right', 'bottom', 'left'].flatMap(s => ['margin-' + s, 'padding-' + s]);
  const BORDER = ['top', 'right', 'bottom', 'left'].flatMap(s => ['width', 'style', 'color'].map(p => `border-${s}-${p}`));
  // Tables and cells keep their width only: a fixed height would stop them growing as the user types.
  const SIZE_PROPS = { IMG: ['width', 'height'], TABLE: ['width'], TD: ['width'], TH: ['width'] };

  const PAGES = { letter: [612, 792], a4: [595.28, 841.89], legal: [612, 1008] };
  const UNIT = { in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pt: 1, px: 0.75, pc: 12 };
  const toPt = s => { const m = /^(-?[\d.]+)(in|cm|mm|pt|px|pc)$/.exec(String(s).trim()); return m ? m[1] * UNIT[m[2]] : NaN; };

  function pageFrom(doc) {
    for (const sheet of doc.styleSheets) {
      for (const rule of sheet.cssRules) {
        const size = rule.type === CSSRule.PAGE_RULE && rule.style.getPropertyValue('size').toLowerCase();
        if (!size) continue;
        const words = size.split(/\s+/);
        const dims = words.map(toPt).filter(n => !isNaN(n));
        const [w, h] = dims.length ? [dims[0], dims[1] || dims[0]] : [0, 0];
        const name = words.find(k => PAGES[k]) || Object.keys(PAGES).reduce((a, b) => {
          const d = k => Math.abs(PAGES[k][0] - Math.min(w, h)) + Math.abs(PAGES[k][1] - Math.max(w, h));
          return d(b) < d(a) ? b : a;
        });
        const margin = side => { const pt = toPt(rule.style.getPropertyValue('margin-' + side)); return isNaN(pt) ? 1 : Math.round(pt / 72 * 100) / 100; };
        return {
          size: name,
          orientation: words.includes('landscape') || w > h ? 'landscape' : 'portrait',
          marginsIn: { top: margin('top'), right: margin('right'), bottom: margin('bottom'), left: margin('left') }
        };
      }
    }
  }

  async function prepare(html) {
    await PFLoad.need('dompurify');
    const [frame, refFrame] = await Promise.all([render(sanitize(html)), render('')]);
    try {
      const doc = frame.contentDocument, win = frame.contentWindow;
      const ref = refFrame.contentDocument, refWin = refFrame.contentWindow;
      const defaults = {};
      const defaultFor = tag => defaults[tag] ||= refWin.getComputedStyle(ref.body.appendChild(ref.createElement(tag)));
      const refBody = refWin.getComputedStyle(ref.body);
      const title = doc.querySelector('title')?.textContent.trim() || '';
      const page = pageFrom(doc);
      // Read every computed value first, then write: writing as we go would reflow the layout
      // (e.g. table columns) before later elements are measured.
      const writes = [];
      for (const el of doc.body.querySelectorAll('*')) {
        if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || /^(STYLE|LINK|TITLE|META)$/.test(el.tagName)) continue;
        const cs = win.getComputedStyle(el);
        const parent = el.parentElement === doc.body ? refBody : win.getComputedStyle(el.parentElement);
        const def = defaultFor(el.tagName.toLowerCase());
        const read = (props, base) => props.forEach(p => {
          const v = cs.getPropertyValue(p);
          if (v !== base.getPropertyValue(p)) writes.push([el, p, v]);
        });
        read(INHERITED, parent);
        read(OWN, def);
        if (cs.display !== 'inline') read(BOX, def);
        if (el.tagName === 'TD' || el.tagName === 'TH') read(BORDER, def);
        if (SIZE_PROPS[el.tagName]) read(SIZE_PROPS[el.tagName], def);
      }
      for (const [el, p, v] of writes) el.style.setProperty(p, v);
      doc.body.querySelectorAll('style, link, title, meta').forEach(el => el.remove());
      return page ? { title, html: doc.body.innerHTML, page } : { title, html: doc.body.innerHTML };
    } finally {
      frame.remove();
      refFrame.remove();
    }
  }

  return { escape, sanitize, prepare, render };
})();
