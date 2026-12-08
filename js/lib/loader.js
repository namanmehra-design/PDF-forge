/* PDFForge lazy library loader. PFLoad.need('docx', ...) injects each CDN script once
   and exposes its export as PFLoad.lib.<name>. */
const PFLoad = (function() {
  const LIBS = {
    fontkit:     ['https://unpkg.com/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js', 'fontkit'],
    docx:        ['https://cdn.jsdelivr.net/npm/docx@9.0.2/build/index.umd.js', 'docx'],
    docxPreview: ['https://cdn.jsdelivr.net/npm/docx-preview@0.3.2/dist/docx-preview.min.js', 'docx'],
    dompurify:   ['https://cdn.jsdelivr.net/npm/dompurify@3.1.6/dist/purify.min.js', 'DOMPurify'],
    html2canvas: ['https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js', 'html2canvas'],
    pptxgenjs:   ['https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js', 'PptxGenJS']
  };
  // Globals some UMDs overwrite: docx and docx-preview both write window.docx;
  // the pptxgenjs bundle writes its own window.JSZip over the page's jszip.
  const SHARED = ['docx', 'JSZip'];
  const KEY = { dompurify: 'DOMPurify', pptxgenjs: 'PptxGenJS' };
  const lib = {};
  const pending = {};

  function loadOne(name) {
    const [src, global] = LIBS[name] || [];
    if (!src) return Promise.reject(new Error('Unknown library ' + name));
    return pending[name] ||= new Promise((resolve, reject) => {
      const saved = SHARED.map(k => [k, Object.prototype.hasOwnProperty.call(window, k), window[k]]);
      const restore = () => saved.forEach(([k, had, v]) => { if (had) window[k] = v; else delete window[k]; });
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => {
        lib[KEY[name] || name] = window[global];
        restore();
        resolve();
      };
      s.onerror = () => {
        restore();
        delete pending[name];
        s.remove();
        reject(new Error('Failed to load ' + name));
      };
      document.head.appendChild(s);
    });
  }

  return {
    lib,
    need: (...names) => Promise.all(names.map(loadOne)).then(() => {})
  };
})();
