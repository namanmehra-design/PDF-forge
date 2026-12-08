# PDFForge

Free PDF, Word and HTML tools that run in your browser. Your files are processed on your own device and never uploaded. The exceptions are the AI tools (see below) and the library and font files the page downloads.

**Live site:** https://namanmehra-design.github.io/PDF-forge/

---

## Edit Document: the editing playground

Open a PDF, Word (`.docx`) or HTML file. It appears on screen as a full page, and your edits show up as you make them.

### Two editing modes

| Mode | Used for | How it works |
|---|---|---|
| **Exact layout** | PDF | Every page appears exactly as it is. Each line of existing text is an editable box in its real position. Click a line to retype or restyle it. Longer edits don't push later lines down; you resize or move the box instead. |
| **Document** | Word, HTML, and reflowed PDFs | A normal flowing editor on a paper-sized page, like a word processor. |

The **Reflow** button turns a simple PDF (a letter, an essay) into an editable flowing document. Complex layouts (columns, tables, graphics) will shift.

### Formatting (both modes)
- Font family: the standard PDF fonts (Helvetica, Times, Courier) and 22 open-license Google Fonts: Inter, Roboto, Open Sans, Lato, Montserrat, Source Sans 3, Nunito, Work Sans, Poppins, Oswald, Lora, Merriweather, Playfair Display, EB Garamond, PT Serif, Crimson Text, Libre Baskerville, Roboto Mono, Source Code Pro, JetBrains Mono, Lobster and Caveat. A font is embedded in your file only if you use it.
- Font size (6–96 pt), text color, highlight color
- **Bold**, *italic*, underline, ~~strikethrough~~
- Alignment: left, center, right, justify
- Undo / redo

### PDF mode (exact layout)
- Edit existing text in place, by word, by selection or by whole line
- **Add text** anywhere on a page (also used to fill blank lines like `________`, which are outlined as fill targets)
- **Delete** text lines
- Move a text box (drag handle) and resize its width (text wraps)
- **Fill forms**: text fields, checkboxes, radio buttons and dropdowns are filled right on the page
- **Flatten form** on export (makes the filled values permanent)
- Zoom (fit width, 50–300%), continuous scroll through all pages
- Export: **PDF** (untouched content stays as crisp vector graphics)

### Document mode (Word / HTML)
- Paragraph styles: Normal, Heading 1–3
- Bulleted and numbered lists
- Page setup: Letter / A4 / Legal, portrait / landscape, margins
- Export:
  - **PDF (best quality)**: opens the browser's print dialog; choose "Save as PDF". The text stays sharp and selectable.
  - **PDF (quick download)**: downloads straight away; the pages are images.
  - **Word (.docx)**: a native Word document
  - **HTML**: a standalone file

### Keyboard shortcuts
| Action | Mac | Windows / Linux |
|---|---|---|
| Bold / italic / underline | ⌘B / ⌘I / ⌘U | Ctrl+B / Ctrl+I / Ctrl+U |
| Strikethrough | ⌘⇧X | Ctrl+Shift+X |
| Undo / redo | ⌘Z / ⌘⇧Z | Ctrl+Z / Ctrl+Y |
| Delete selected PDF text box | Delete (press Esc first if you're typing in the box) | Delete |

---

## All tools

### Organize
| Tool | What it does |
|---|---|
| Merge PDF | Combine several PDFs into one (drag to reorder first) |
| Split PDF | Extract page ranges, split every page, or split every N pages |
| Remove Pages | Delete specific pages (e.g. `2, 4, 6-8`) |
| Extract Pages | Save selected pages as a new PDF |
| Organize PDF | Drag to reorder, rotate or delete pages using thumbnails |

### Optimize
| Tool | What it does |
|---|---|
| Compress PDF | Re-saves with compact object streams and strips metadata. Images aren't recompressed, so savings vary. |

### Edit
| Tool | What it does |
|---|---|
| **Edit Document** | The editing playground described above (PDF, Word, HTML) |
| Rotate PDF | Rotate all pages or specific pages by 90°, 180° or 270° |
| Add Page Numbers | Choose the position, starting number and format (`1`, `- 1 -`, `Page 1`, `1 of N`) |
| Add Watermark | A text watermark with size, opacity, angle and color |
| Crop PDF | Trim a margin from all pages or from specific pages |
| Flatten PDF | Make form fields permanent so they can't be edited |
| Headers & Footers | Left, center and right header and footer text, with `{page}` and `{total}` |
| Bates Numbering | Prefix, starting number, digit count and position |
| Stamps | APPROVED, DRAFT, CONFIDENTIAL, FINAL, VOID, COPY or FOR REVIEW |

### Security
| Tool | What it does |
|---|---|
| Sign PDF | Draw your signature and place it on the last page |
| Redact PDF | Permanently removes every match of a search term. Pages that contain a match are converted to images with the matches blacked out, so the text is really gone (not just covered). Other pages are left untouched. |
| Compare PDFs | Shows the page-by-page text differences between two PDFs |

### Convert to PDF / Word
| Tool | What it does |
|---|---|
| JPG to PDF | Turns images into PDF pages (fit to image, A4 or Letter, with margins) |
| Word to PDF | Converts a .docx with its formatting, through the best-quality print dialog or the quick download |
| **HTML to Word** | Upload or paste HTML and get a native .docx. Headings, fonts, sizes, colors, bold, italic, underline, strikethrough, highlight, alignment, lists, tables, links and images carry over. |
| HTML to PDF | Upload or paste HTML, then use the best-quality print dialog or the quick download |
| PowerPoint to PDF | Puts the slide text into a PDF (layout and images aren't kept) |
| Excel to PDF | Each sheet becomes a table in the PDF (first 8 columns and 5,000 rows) |

### Convert from PDF
| Tool | What it does |
|---|---|
| PDF to JPG | Each page becomes a JPG (low, medium or high quality), delivered as a ZIP |
| PDF to Word | Rebuilds the PDF's text (headings, paragraphs, bold/italic) as an editable .docx |
| PDF to PowerPoint | A real .pptx with one slide per page (each page is an image) |
| PDF to Excel | Extracts text laid out in rows to CSV |

### AI (Gemini through Firebase)
These tools send the PDF's text (or, for OCR of a scanned PDF, an image of its first page) to Google's Gemini model. They are the only tools where document content leaves your browser.
| Tool | What it does |
|---|---|
| AI Summarize | A summary of the document |
| Chat with PDF | Ask questions about the document |
| OCR | Extracts the text layer. If there is none (a scanned PDF), AI reads the **first page** from an image. |
| AI Translate | Translates into one of 11 languages |

---

## Codebase

A static site: plain HTML, CSS and JavaScript, with **no build step**. GitHub Pages serves the `main` branch directly.

```
index.html                 Page shell, CDN libraries, script load order
css/
  style.css                Site theme (dark glass UI), home grid, tool workspaces
  playground.css           Editing playground: top bar, toolbar, pages, responsive rules
js/
  app.js          PF         Tool registry (TOOLS), home grid/filters/search, routing, file list, shared helpers
  tools.js        PDFTools   Every tool's UI and logic (merge, split, redact, converters…)
  firebase.js     PFAuth     Sign-in, "My Files" dashboard (Firestore), Gemini AI tools
  lib/
    loader.js     PFLoad     Lazy-loads heavy libraries once, on first use
    fonts.js      PFFonts    Font catalogue; standard + Google font embedding into PDFs; font matching
    html-prep.js  PFHtml     Escaping, HTML sanitizing (DOMPurify), inlining computed styles
    html-to-docx.js PFDocx   Native HTML → .docx converter (docx library)
  playground/
    playground.js PFPlayground  Playground shell: file open, mode switch, toolbar, export menu, shortcuts
    pdf-mode.js   PFPdfMode     Exact-layout PDF editing, form filling, PDF export
    flow-mode.js  PFFlowMode    Flowing editor: Word/HTML import, PDF reflow, PDF/DOCX/HTML export
```

Each `js` file is a self-contained module (an IIFE) that exposes one global, shown in the second column.

### How the pieces connect
- **Opening a tool:** `PF.openTool(id)` → `PDFTools.buildUI(tool)` renders the tool's workspace. The Edit Document tool calls `PFPlayground.open(container)` instead.
- **Playground modes:** both modes implement the same interface, which `playground.js` drives: `mount`, `unmount`, `exec(command, value)`, `getState`, `formats`, `exportAs`, `setZoom`. The toolbar sends commands such as `bold`, `fontFamily` and `align`; the active mode applies them.
- **PDF editing:** pdf.js renders each page and supplies the text positions. On export, pdf-lib covers each edited original line with a patch in the page's background color and draws the new text with `PFFonts.embed`. Everything you didn't edit is left exactly as it was.
- **Word/HTML editing:** `.docx` → docx-preview → `PFHtml.prepare` (inlines computed styles so formatting survives without stylesheets) → editable page. Export uses `PFDocx.fromHTML` for Word, the browser's print engine for best-quality PDF, html2canvas for quick PDF.

### Libraries
| Library | Version | Used for | Loaded |
|---|---|---|---|
| pdf-lib | 1.17.1 | Creating and modifying PDFs | on page load |
| pdf.js | 3.11.174 | Rendering PDFs, reading text | on page load |
| JSZip | 3.10.1 | ZIP output, reading .docx/.pptx | on page load |
| SheetJS (xlsx) | 0.18.5 | Excel to PDF | on page load |
| @pdf-lib/fontkit | 1.1.1 | Embedding Google Fonts into PDFs | when needed |
| docx | 9.0.2 | Building Word documents | when needed |
| docx-preview | 0.3.2 | Rendering Word documents as HTML | when needed |
| DOMPurify | 3.1.6 | Sanitizing imported HTML | when needed |
| html2canvas | 1.4.1 | Quick PDF export | when needed |
| PptxGenJS | 3.12.0 | PDF to PowerPoint | when needed |
| Firebase | 10.7.1 / 12.3.0 | Sign-in, My Files, Gemini AI | on page load |

Fonts for PDF embedding come from the [Fontsource](https://fontsource.org) CDN (pinned versions); on-screen fonts come from Google Fonts.

### Running locally
Any static file server works; there is nothing to install or build:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

### Known limitations
- **Edited PDF text is covered, not deleted.** In exact-layout mode the original line is hidden under a background-colored patch, and your text is drawn on top. The old words can still be found by copying or searching the file's text. To truly remove sensitive text, use **Redact PDF**.
- Edits that make a line longer don't reflow the lines below it; widen or move the box instead.
- Reflow and PDF to Word work well on single-column, text-based PDFs. Multi-column layouts, tables and graphics aren't rebuilt.
- Scanned (image-only) PDFs have no text to edit; run OCR first.
- In Document mode the page-break guides are approximate; the exact page breaks are decided at export.
- HTML to Word can't reproduce CSS-only layouts (flexbox, grid) or content built by scripts; scripts are never run. Images on other websites are included only when those sites allow cross-origin downloads.
- A Word table whose columns are stored with placeholder widths may show uneven columns, because the preview library doesn't autofit them the way Word does.
