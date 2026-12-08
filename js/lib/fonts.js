/* PDFForge fonts: the standard PDF fonts plus curated Google Fonts (screen via Google Fonts CSS2,
   PDF embedding via pinned Fontsource TTF subsets). */
const PFFonts = (function() {
  const ALL = ['400-normal', '400-italic', '700-normal', '700-italic'];
  const UPRIGHT = ['400-normal', '700-normal'];
  const STD = {
    helvetica: ['Helvetica', 'Helvetica, Arial, sans-serif', 'sans', ['Helvetica', 'HelveticaOblique', 'HelveticaBold', 'HelveticaBoldOblique']],
    times:     ['Times', "'Times New Roman', Times, serif", 'serif', ['TimesRoman', 'TimesRomanItalic', 'TimesRomanBold', 'TimesRomanBoldItalic']],
    courier:   ['Courier', "'Courier New', Courier, monospace", 'mono', ['Courier', 'CourierOblique', 'CourierBold', 'CourierBoldOblique']]
  };
  // [id, family, category, Fontsource version, subsets (l=latin x=latin-ext c=cyrillic g=greek v=vietnamese), styles]
  // Versions and styles verified against api.fontsource.org and the jsDelivr TTF URLs (HTTP 200).
  const GOOGLE = [
    ['inter', 'Inter', 'sans', '5.3.0', 'lxcgv'],
    ['roboto', 'Roboto', 'sans', '5.3.0', 'lxcgv'],
    ['open-sans', 'Open Sans', 'sans', '5.3.0', 'lxcgv'],
    ['lato', 'Lato', 'sans', '5.3.0', 'lx'],
    ['montserrat', 'Montserrat', 'sans', '5.3.0', 'lxcv'],
    ['source-sans-3', 'Source Sans 3', 'sans', '5.3.1', 'lxcgv'],
    ['nunito', 'Nunito', 'sans', '5.3.0', 'lxcv'],
    ['work-sans', 'Work Sans', 'sans', '5.3.0', 'lxv'],
    ['poppins', 'Poppins', 'sans', '5.3.0', 'lx'],
    ['oswald', 'Oswald', 'sans', '5.3.0', 'lxcv', UPRIGHT],
    ['lora', 'Lora', 'serif', '5.3.0', 'lxcv'],
    ['merriweather', 'Merriweather', 'serif', '5.3.0', 'lxcv'],
    ['playfair-display', 'Playfair Display', 'serif', '5.3.0', 'lxcv'],
    ['eb-garamond', 'EB Garamond', 'serif', '5.3.0', 'lxcgv'],
    ['pt-serif', 'PT Serif', 'serif', '5.3.0', 'lxc'],
    ['crimson-text', 'Crimson Text', 'serif', '5.3.0', 'lxv'],
    ['libre-baskerville', 'Libre Baskerville', 'serif', '5.3.0', 'lx'],
    ['roboto-mono', 'Roboto Mono', 'mono', '5.3.0', 'lxcgv'],
    ['source-code-pro', 'Source Code Pro', 'mono', '5.3.1', 'lxcgv'],
    ['jetbrains-mono', 'JetBrains Mono', 'mono', '5.3.0', 'lxcgv'],
    ['lobster', 'Lobster', 'display', '5.3.0', 'lxcv', ['400-normal']],
    ['caveat', 'Caveat', 'display', '5.3.0', 'lxc', UPRIGHT]
  ];
  const GENERIC = { sans: 'sans-serif', serif: 'serif', mono: 'monospace', display: 'cursive' };
  // Fontsource subset coverage (unicodeRange from api.fontsource.org), in the order tried.
  const SUBSETS = [
    ['l', 'latin', '0000-00FF,0131,0152-0153,02BB-02BC,02C6,02DA,02DC,0304,0308,0329,2000-206F,20AC,2122,2191,2193,2212,2215,FEFF,FFFD'],
    ['x', 'latin-ext', '0100-02BA,02BD-02C5,02C7-02CC,02CE-02D7,02DD-02FF,0304,0308,0329,1D00-1DBF,1E00-1E9F,1EF2-1EFF,2020,20A0-20AB,20AD-20C0,2113,2C60-2C7F,A720-A7FF'],
    ['c', 'cyrillic', '0301,0400-045F,0490-0491,04B0-04B1,2116'],
    ['g', 'greek', '0370-0377,037A-037F,0384-038A,038C,038E-03A1,03A3-03FF'],
    ['v', 'vietnamese', '0102-0103,0110-0111,0128-0129,0168-0169,01A0-01A1,01AF-01B0,0300-0301,0303-0304,0308-0309,0323,0329,1EA0-1EF9,20AB']
  ].map(([k, name, r]) => ({ k, name, ranges: r.split(',').map(x => x.split('-').map(h => parseInt(h, 16))) }));
  const FALLBACK = { sans: 'roboto', serif: 'pt-serif', mono: 'roboto-mono', display: 'roboto' };

  const LIST = [
    ...Object.entries(STD).map(([id, [label, css, category]]) => ({ id, label, kind: 'standard', css, category, styles: ALL })),
    ...GOOGLE.map(([id, label, category, , , styles = ALL]) => ({ id, label, kind: 'google', css: `'${label}', ${GENERIC[category]}`, category, styles }))
  ];
  const BY_ID = Object.fromEntries(LIST.map(f => [f.id, f]));
  const META = Object.fromEntries(GOOGLE.map(([id, , , version, subs]) => [id, { version, subs }]));
  const compact = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const BY_LENGTH = LIST.filter(f => f.kind === 'google').sort((a, b) => b.label.length - a.label.length);
  const ALIASES = [
    [/calibri|carlito/, 'lato'], [/georgia/, 'merriweather'], [/garamond/, 'eb-garamond'],
    [/courier|mono|consol|menlo|monaco/, 'courier'], [/sans|arial|helvetica|verdana|tahoma|segoe/, 'helvetica'],
    [/times|roman|serif|cambria|minion|palatino|book/, 'times']
  ];

  function familyId(name) {
    const c = compact(name);
    const g = BY_LENGTH.find(f => c.includes(compact(f.label)));
    if (g) return g.id;
    const a = ALIASES.find(([re]) => re.test(c));
    return a ? a[1] : null;
  }

  function match(pdfFontName) {
    const base = String(pdfFontName || '').replace(/^[A-Z]{6}\+/, '');
    return {
      id: familyId(base) || 'helvetica',
      bold: /bold|black|heavy|demi/i.test(base),
      italic: /italic|oblique|-(bold)?it$/i.test(base)
    };
  }

  function idFromCss(css) {
    const fams = String(css || '').split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '').toLowerCase());
    const exact = LIST.find(f => f.id === fams[0] || f.label.toLowerCase() === fams[0]);
    if (exact) return exact.id;
    return familyId(fams[0]) || (fams.includes('monospace') ? 'courier' : fams.includes('serif') ? 'times' : 'helvetica');
  }

  const cssLoaded = new Set();
  function ensureCss(...ids) {
    const fonts = ids.map(id => BY_ID[id]).filter(f => f && f.kind === 'google' && !cssLoaded.has(f.id));
    if (!fonts.length) return Promise.resolve();
    fonts.forEach(f => cssLoaded.add(f.id));
    const family = f => {
      const ital = f.styles.some(s => s.endsWith('italic'));
      const tuples = f.styles.map(s => { const [w, st] = s.split('-'); return ital ? `${st === 'italic' ? 1 : 0},${w}` : w; }).sort();
      const axes = ital ? `:ital,wght@${tuples.join(';')}` : tuples.length > 1 ? `:wght@${tuples.join(';')}` : '';
      return 'family=' + f.label.replace(/ /g, '+') + axes;
    };
    return new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?' + fonts.map(family).join('&') + '&display=swap';
      link.onload = resolve;
      link.onerror = () => { fonts.forEach(f => cssLoaded.delete(f.id)); link.remove(); reject(new Error('Failed to load fonts')); };
      document.head.appendChild(link);
    }).then(() => Promise.all(fonts.map(f => document.fonts.load(`16px "${f.label}"`)))).then(() => {});
  }

  let winAnsi;
  function canEncode(id, text) {
    const f = BY_ID[id];
    if (!f || f.kind === 'google') return true;
    winAnsi ||= PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts.Helvetica);
    try { winAnsi.encodeText(String(text).replace(/[\r\n\t]/g, '')); return true; } catch (e) { return false; }
  }

  function fallbackFor(id) {
    const f = BY_ID[id] || BY_ID.helvetica;
    return f.kind === 'google' ? f.id : FALLBACK[f.category];
  }

  const has = (s, ch) => { const cp = ch.codePointAt(0); return s.ranges.some(([lo, hi = lo]) => cp >= lo && cp <= hi); };
  const subsetsOf = id => SUBSETS.filter(s => META[id].subs.includes(s.k));
  // A piece drawn with subset s may hold ch when s has it, ch is whitespace (every subset file
  // has the space glyphs), or no subset of the font has ch at all.
  const fits = (subs, s, ch) => /\s/.test(ch) || has(s, ch) || !subs.some(o => has(o, ch));

  // True when the font has a glyph for every non-whitespace character of text (standard: WinAnsi;
  // google: the union of its Fontsource subsets), so callers can fall back or warn.
  function covers(id, text) {
    const f = BY_ID[id];
    if (!f || f.kind === 'standard') return canEncode(id, text);
    const subs = subsetsOf(id);
    return Array.from(String(text)).every(ch => /\s/.test(ch) || subs.some(s => has(s, ch)));
  }

  // Greedy split into the longest pieces that each fit one subset, trying subsets in SUBSETS order.
  function split(id, text) {
    if (!META[id] || !text) return [text];
    const subs = subsetsOf(id), chars = Array.from(text), pieces = [];
    for (let i = 0; i < chars.length;) {
      const end = Math.max(...subs.map(s => { let j = i; while (j < chars.length && fits(subs, s, chars[j])) j++; return j; }));
      pieces.push(chars.slice(i, end).join(''));
      i = end;
    }
    return pieces;
  }

  // The first subset that fits all of text (always true for a split() piece); for unsplit mixed
  // text, the subset covering the most distinct characters.
  function subsetFor(id, text) {
    const subs = subsetsOf(id), chars = [...new Set(String(text || ''))];
    const whole = subs.find(s => chars.every(ch => fits(subs, s, ch)));
    const n = s => chars.filter(ch => has(s, ch)).length;
    return (whole || subs.reduce((best, s) => (n(s) > n(best) ? s : best))).name;
  }

  function nearestStyle(styles, bold, italic) {
    const w = bold ? '700' : '400', ow = bold ? '400' : '700';
    const st = italic ? 'italic' : 'normal', ost = italic ? 'normal' : 'italic';
    return [`${w}-${st}`, `${ow}-${st}`, `${w}-${ost}`, '400-normal'].find(s => styles.includes(s));
  }

  const fontkitDocs = new WeakSet();
  const embedded = new WeakMap();
  const bytes = {};
  async function embed(pdfDoc, id, { bold = false, italic = false, text = '' } = {}) {
    const f = BY_ID[id] || BY_ID.helvetica;
    const subset = f.kind === 'google' ? subsetFor(f.id, text) : '';
    const key = [f.id, !!bold, !!italic, subset].join('|');
    if (!embedded.has(pdfDoc)) embedded.set(pdfDoc, {});
    const cache = embedded.get(pdfDoc);
    if (!cache[key]) cache[key] = (async () => {
      if (f.kind === 'standard') return pdfDoc.embedFont(PDFLib.StandardFonts[STD[f.id][3][(bold ? 2 : 0) + (italic ? 1 : 0)]]);
      await PFLoad.need('fontkit');
      if (!fontkitDocs.has(pdfDoc)) { pdfDoc.registerFontkit(PFLoad.lib.fontkit); fontkitDocs.add(pdfDoc); }
      const url = `https://cdn.jsdelivr.net/fontsource/fonts/${f.id}@${META[f.id].version}/${subset}-${nearestStyle(f.styles, bold, italic)}.ttf`;
      bytes[url] ||= fetch(url).then(r => { if (!r.ok) throw new Error('Failed to load font ' + f.label); return r.arrayBuffer(); })
        .catch(e => { delete bytes[url]; throw e; });
      return pdfDoc.embedFont(await bytes[url], { subset: true });
    })().catch(e => { delete cache[key]; throw e; });
    return cache[key];
  }

  return { list: () => LIST.slice(), ensureCss, embed, split, canEncode, covers, fallbackFor, match, idFromCss };
})();
