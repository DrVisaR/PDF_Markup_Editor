'use strict';
/* PDF Markup & Measure — single-file viewer with markup and scaled measurement tools.
   Rendering: pdf.js 3.11 (embedded). Saving: pdf-lib 1.17 (embedded), markups written as
   standard PDF annotations with appearance streams, plus a private copy of each markup so
   this tool can reopen them as editable objects. */

const { PDFDocument, PDFName, PDFString, PDFHexString, PDFDict, PDFArray, PDFRef, PDFStream, StandardFonts } = PDFLib;
{ // run pdf.js in a real worker built from the embedded source (a workerPort works from file:// too)
  const url = URL.createObjectURL(new Blob([document.getElementById('pdfjs-worker').textContent], { type: 'text/javascript' }));
  pdfjsLib.GlobalWorkerOptions.workerSrc = url;
  try { pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(url); } catch (e) { console.warn('Worker unavailable, rendering on main thread', e); }
}

const $ = s => document.querySelector(s);
const DPR = () => window.devicePixelRatio || 1;
const MARGIN = 28;
const KEY = 'PDFMKP';            // private key holding each markup's JSON inside its annotation
const SCALE_KEY = 'PDFMKScales'; // catalog key holding page scales (v1 files)
const PAGE_SCALE_KEY = 'PDFMKScale';
const IMG_KEY = 'PDFMKImgData'; // private stream holding an image markup's original file // per-page scale, survives page extraction/merging
const LS = {
  get(k, d) { try { const v = localStorage.getItem('pmk_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pmk_' + k, JSON.stringify(v)); } catch (e) { } }
};

/* ---------------- icons ---------------- */
const IC = {
  open: 'M3 6.5h6l2 2h10v10.5H3z',
  save: 'M5 3h11l3 3v15H5z M8 3v5h8V3 M8 21v-7h8v7',
  undo: 'M9 14L4 9l5-5 M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5 M20 9H10a6 6 0 000 12h3',
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M4.9 19.1L7 17 M17 7l2.1-2.1',
  select: 'M6 3l12 9-5.5 1.2L15 19l-2.2 1-2.6-5.7L6 18z',
  pan: 'M12 3v18 M3 12h18 M12 3l-3 3 M12 3l3 3 M12 21l-3-3 M12 21l3-3 M3 12l3-3 M3 12l3 3 M21 12l-3-3 M21 12l-3 3',
  text: 'M5 6V4h14v2 M12 4v16 M9 20h6',
  callout: 'M10 3h11v9H10z M13 6.5h5 M13 9h4 M10 12l-6 8 M4 20l.6-4 M4 20l3.6-1.6',
  arrow: 'M5 19L19 5 M19 5h-8 M19 5v8',
  line: 'M5 19L19 5',
  rect: 'M4 6h16v12H4z',
  ellipse: 'M12 6c4.4 0 8 2.7 8 6s-3.6 6-8 6-8-2.7-8-6 3.6-6 8-6z',
  cloud: 'M6 18a3 3 0 01-.6-5.9A3.6 3.6 0 0111 9a4 4 0 017.4 1.6A3.6 3.6 0 0118 18z',
  highlight: 'M3 21h9 M14.5 3.5l6 6-8 8H8.5v-4z M11 7l6 6',
  pen: 'M3 19c2.5-.5 3.5-5 6.5-7s4.5 1 6.5-1.5S18 5 21 4',
  image: 'M3 5h18v14H3z M3 16l5-5 4 4 3-3 6 6 M15.5 9.5a1.5 1.5 0 100-.01',
  keep: 'M9 4h6l-1 6 3 3H7l3-3z M12 13v7',
  newdoc: 'M6 3h9l4 4v14H6z M15 3v4h4 M12.5 11v6 M9.5 14h6',
  calibrate: 'M3 15L15 3l6 6L9 21z M7 11l2 2 M10 8l2 2 M13 5l2 2',
  length: 'M3 12h18 M3 8v8 M21 8v8 M7 10l-2 2 2 2 M17 10l2 2-2 2',
  polylength: 'M3 18l5-9 5 6 8-10 M3 18h0 M8 9h0 M13 15h0 M21 5h0',
  area: 'M4 18l3-12 10 2 3 10z M8 15l3-3 M11 16l5-5 M7 11l2-2',
  perimeter: 'M4 18l3-12 10 2 3 10z',
  count: 'M6 6.5a2 2 0 104 0 2 2 0 10-4 0z M14 6.5a2 2 0 104 0 2 2 0 10-4 0z M6 16.5a2 2 0 104 0 2 2 0 10-4 0z M14 16.5a2 2 0 104 0 2 2 0 10-4 0z',
  angle: 'M4 20h17 M4 20L16 5 M10 20a7 7 0 00-2.2-5'
};
const svg = (p, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ${extra}><path d="${p}"/></svg>`;

/* ---------------- tools ---------------- */
const TOOLS = [
  { g: 'Navigate', id: 'select', label: 'Select', key: 'v' },
  { id: 'pan', label: 'Pan', key: 'h' },
  { g: 'Markup', id: 'text', label: 'Text', key: 't' },
  { id: 'callout', label: 'Callout', key: 'q' },
  { id: 'arrow', label: 'Arrow', key: 'a' },
  { id: 'line', label: 'Line', key: 'l' },
  { id: 'rect', label: 'Rectangle', key: 'r' },
  { id: 'ellipse', label: 'Ellipse', key: 'e' },
  { id: 'cloud', label: 'Cloud', key: 'c' },
  { id: 'highlight', label: 'Highlight', key: 'i' },
  { id: 'pen', label: 'Pen', key: 'p' },
  { id: 'image', label: 'Image', key: 'j' },
  { g: 'Measure', id: 'calibrate', label: 'Calibrate', key: 'k' },
  { id: 'length', label: 'Length', key: 'm' },
  { id: 'polylength', label: 'Polylength', key: 'n' },
  { id: 'area', label: 'Area', key: 'g' },
  { id: 'perimeter', label: 'Perimeter', key: 'u' },
  { id: 'count', label: 'Count', key: 'o' },
  { id: 'angle', label: 'Angle', key: 'y' }
];
const TYPE_LABEL = Object.fromEntries(TOOLS.map(t => [t.id, t.label]));
const TWO_PT = new Set(['line', 'arrow', 'rect', 'ellipse', 'cloud', 'highlight', 'length', 'calibrate', 'text', 'callout']);
const MULTI = new Set(['polylength', 'area', 'perimeter']);
const BOXY = new Set(['text', 'rect', 'ellipse', 'cloud', 'highlight', 'image']);
const MEASURES = new Set(['length', 'polylength', 'area', 'perimeter', 'count', 'angle']);
const HINTS = {
  select: 'Click a markup to select · drag to move · drag handles to reshape · double-click text to edit · drag empty space to pan',
  pan: 'Drag to pan · Ctrl + wheel to zoom',
  text: 'Click (or drag a width) to place a text box, then type · click existing text to edit it · Esc finishes',
  callout: 'Press on the item to point at, drag to where the text should go, release, then type · click existing text to edit it · Esc finishes',
  pen: 'Drag to draw freehand',
  calibrate: 'Click both ends of a dimension you know (zoom in for accuracy). Shift snaps to 45°',
  count: 'Click each item to count · Enter or Esc finishes this count · Backspace removes the last one',
  angle: 'Click the first point, then the vertex, then the second point',
  multi: 'Click to add points · double-click or Enter to finish · Backspace removes last point · Esc cancels · Shift snaps to 45°',
  two: 'Click two points or drag · Shift snaps to 45° (squares for boxes) · Esc cancels'
};
const DEFAULT_STYLES = {
  text: { color: '#d32f2f', fill: null, fillOpacity: 1, width: 0, opacity: 1, fontSize: 12, dash: false },
  callout: { color: '#d32f2f', fill: '#ffffff', fillOpacity: 1, width: 1, opacity: 1, fontSize: 12, dash: false },
  arrow: { color: '#d32f2f', fill: null, fillOpacity: 1, width: 1.5, opacity: 1, fontSize: 12, dash: false },
  line: { color: '#d32f2f', fill: null, fillOpacity: 1, width: 1.5, opacity: 1, fontSize: 12, dash: false },
  rect: { color: '#d32f2f', fill: null, fillOpacity: 0.25, width: 1.5, opacity: 1, fontSize: 12, dash: false },
  ellipse: { color: '#d32f2f', fill: null, fillOpacity: 0.25, width: 1.5, opacity: 1, fontSize: 12, dash: false },
  cloud: { color: '#d32f2f', fill: null, fillOpacity: 0.25, width: 1.5, opacity: 1, fontSize: 12, dash: false },
  highlight: { color: '#f5c400', fill: '#ffe600', fillOpacity: 0.45, width: 0, opacity: 1, fontSize: 12, dash: false },
  pen: { color: '#d32f2f', fill: null, fillOpacity: 1, width: 1.5, opacity: 1, fontSize: 12, dash: false },
  image: { color: '#8a94a6', fill: null, fillOpacity: 1, width: 0.75, opacity: 1, fontSize: 12, dash: false },
  length: { color: '#1565c0', fill: null, fillOpacity: 1, width: 1, opacity: 1, fontSize: 10, dash: false },
  polylength: { color: '#1565c0', fill: null, fillOpacity: 1, width: 1, opacity: 1, fontSize: 10, dash: false },
  area: { color: '#2e7d32', fill: '#43a047', fillOpacity: 0.22, width: 1, opacity: 1, fontSize: 10, dash: false },
  perimeter: { color: '#6a1b9a', fill: null, fillOpacity: 0.2, width: 1, opacity: 1, fontSize: 10, dash: false },
  count: { color: '#e65100', fill: '#ff9800', fillOpacity: 0.35, width: 1, opacity: 1, fontSize: 9, dash: false },
  angle: { color: '#00838f', fill: null, fillOpacity: 1, width: 1, opacity: 1, fontSize: 10, dash: false },
  calibrate: { color: '#ff1744', fill: null, fillOpacity: 1, width: 1, opacity: 1, fontSize: 10, dash: false }
};
const SWATCHES = ['#d32f2f', '#e65100', '#f5c400', '#2e7d32', '#1565c0', '#6a1b9a', '#00838f', '#000000', '#757575', '#ffffff'];

/* ---------------- state ---------------- */
const S = {
  pdf: null, numPages: 0, pageNum: 1, page: null, P: null, zoom: 1,
  fileName: '', fileHandle: null, baseBytes: null, canSave: false, saveError: '',
  markups: [], scales: {}, tool: 'select', sel: null, draft: null, drag: null, editingId: null, editingNew: false, editSnap: null, keepTool: LS.get('keepTool', true),
  styles: Object.assign(JSON.parse(JSON.stringify(DEFAULT_STYLES)), LS.get('styles', {})),
  undo: [], redo: [], dirty: false, author: LS.get('author', ''), clip: null,
  px: 0, py: 0, ox: 0, oy: 0, baseScale: 0, hiresGen: 0, pageGen: 0, space: false, cursorS: null,
  pageRot: {}, images: {}, imgCache: {}
};
// make sure older saved styles get any new keys
for (const k in DEFAULT_STYLES) S.styles[k] = Object.assign({}, DEFAULT_STYLES[k], S.styles[k] || {});

const viewer = $('#viewer'), scroller = $('#scroller'), sizer = $('#sizer'), baseC = $('#base'), overlay = $('#overlay');
let hiresC = $('#hires');
const octx = overlay.getContext('2d');
const editor = $('#editor');

/* ---------------- text metrics (Helvetica AFM via pdf-lib) ---------------- */
let measureFont = null, charSet = null;
const fontReady = (async () => {
  const d = await PDFDocument.create();
  measureFont = await d.embedFont(StandardFonts.Helvetica);
  charSet = new Set(measureFont.getCharacterSet());
})();
const SUBS = { '′': "'", '″': '"', '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '−': '-', ' ': ' ', '\t': ' ' };
function sanitize(str) {
  let out = '';
  for (const ch of String(str)) {
    const c = SUBS[ch] ?? ch;
    if (c === '\n' || !charSet || charSet.has(c.codePointAt(0))) out += c; else out += '?';
  }
  return out;
}
function textWidth(str, size) {
  if (measureFont) { try { return measureFont.widthOfTextAtSize(sanitize(str), size); } catch (e) { } }
  return String(str).length * size * 0.52;
}
function wrapText(text, maxW, size) {
  const out = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      if (w === '') continue;
      const test = line + w;
      if (textWidth(test.trimEnd(), size) <= maxW || line.trim() === '') {
        if (textWidth(test.trimEnd(), size) > maxW && line.trim() === '' && !/^\s+$/.test(w)) {
          // a single word wider than the box: hard-break it
          let chunk = '';
          for (const ch of test.trimStart()) {
            if (textWidth(chunk + ch, size) > maxW && chunk) { out.push(chunk); chunk = ch; } else chunk += ch;
          }
          line = chunk;
        } else line = test;
      } else { out.push(line.trimEnd()); line = /^\s+$/.test(w) ? '' : w; }
    }
    out.push(line.trimEnd());
  }
  return out;
}

/* ---------------- math helpers ---------------- */
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => 'pmk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
function frameVecs(rot) {
  const a = (rot || 0) * Math.PI / 180;
  const c = Math.round(Math.cos(a) * 1e9) / 1e9, s = Math.round(Math.sin(a) * 1e9) / 1e9;
  return { r: [c, s], u: [-s, c] };
}
function boxFrame(p1, p2, rot) {
  const { r, u } = frameVecs(rot);
  const r1 = dot(p1, r), r2 = dot(p2, r), u1 = dot(p1, u), u2 = dot(p2, u);
  const rmin = Math.min(r1, r2), rmax = Math.max(r1, r2), umin = Math.min(u1, u2), umax = Math.max(u1, u2);
  return { o: add(mul(r, rmin), mul(u, umin)), W: rmax - rmin, H: umax - umin, r, u };
}
const fromFrame = (f, x, y) => [f.o[0] + f.r[0] * x + f.u[0] * y, f.o[1] + f.r[1] * x + f.u[1] * y];
function polyArea(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
function centroid(pts) {
  const A = polyArea(pts);
  if (Math.abs(A) < 1e-6) { let x = 0, y = 0; pts.forEach(p => { x += p[0]; y += p[1]; }); return [x / pts.length, y / pts.length]; }
  let cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; const f = p[0] * q[1] - q[0] * p[1]; cx += (p[0] + q[0]) * f; cy += (p[1] + q[1]) * f; }
  return [cx / (6 * A), cy / (6 * A)];
}
function pathLen(pts, closed) { let L = 0; for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]); if (closed && pts.length > 2) L += dist(pts[pts.length - 1], pts[0]); return L; }
function hexRgb(h) { h = (h || '#000000').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }

/* ---------------- scale & units ---------------- */
const PT_M = 0.0254 / 72; // metres per PDF point on paper
const UNITS = {
  'ft-in': { label: 'Feet-inches (12\'-6 1/2")', prec: [1, 2, 4, 8, 16, 32], def: 8, precLabel: d => d === 1 ? '1"' : '1/' + d + '"' },
  ft: { label: 'Decimal feet', prec: [0, 1, 2, 3], def: 2, precLabel: d => d ? '0.' + '0'.repeat(d) : '0' },
  in: { label: 'Inches', prec: [0, 1, 2, 3], def: 2, precLabel: d => d ? '0.' + '0'.repeat(d) : '0' },
  m: { label: 'Metres', prec: [0, 1, 2, 3], def: 3, precLabel: d => d ? '0.' + '0'.repeat(d) : '0' },
  mm: { label: 'Millimetres', prec: [0, 1, 2], def: 0, precLabel: d => d ? '0.' + '0'.repeat(d) : '0' }
};
const PRESETS = [
  ['Architectural', [['1/32" = 1\'-0"', 384], ['1/16" = 1\'-0"', 192], ['3/32" = 1\'-0"', 128], ['1/8" = 1\'-0"', 96], ['3/16" = 1\'-0"', 64], ['1/4" = 1\'-0"', 48], ['3/8" = 1\'-0"', 32], ['1/2" = 1\'-0"', 24], ['3/4" = 1\'-0"', 16], ['1" = 1\'-0"', 12], ['1 1/2" = 1\'-0"', 8], ['3" = 1\'-0"', 4]]],
  ['Engineering', [['1" = 10\'', 120], ['1" = 20\'', 240], ['1" = 30\'', 360], ['1" = 40\'', 480], ['1" = 50\'', 600], ['1" = 60\'', 720], ['1" = 100\'', 1200], ['1" = 200\'', 2400]]],
  ['Metric', [['1:1', 1, 'm'], ['1:5', 5, 'm'], ['1:10', 10, 'm'], ['1:20', 20, 'm'], ['1:25', 25, 'm'], ['1:50', 50, 'm'], ['1:100', 100, 'm'], ['1:200', 200, 'm'], ['1:250', 250, 'm'], ['1:500', 500, 'm'], ['1:1000', 1000, 'm']]]
];
const NO_SCALE = { mpp: PT_M, label: 'not set', unit: 'in', prec: 2, none: true };
const scaleOf = page => S.scales[page] || NO_SCALE;
function fmtNum(n, d) { return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); }
function fmtLen(meters, sc) {
  const u = sc.unit, p = sc.prec;
  if (u === 'ft-in') {
    const den = p || 8; const neg = meters < 0;
    let tin = Math.round(Math.abs(meters) / 0.0254 * den) / den;
    let ft = Math.floor(tin / 12 + 1e-9); let inch = tin - ft * 12;
    let whole = Math.floor(inch + 1e-9); let num = Math.round((inch - whole) * den);
    if (num === den) { whole++; num = 0; } if (whole === 12) { ft++; whole = 0; }
    let fr = ''; if (num) { let n = num, d = den; while (n % 2 === 0 && d % 2 === 0) { n /= 2; d /= 2; } fr = ' ' + n + '/' + d; }
    return (neg ? '-' : '') + ft.toLocaleString('en-US') + "'-" + whole + fr + '"';
  }
  if (u === 'ft') return fmtNum(meters / 0.3048, p) + "'";
  if (u === 'in') return fmtNum(meters / 0.0254, p) + '"';
  if (u === 'mm') return fmtNum(meters * 1000, p) + ' mm';
  return fmtNum(meters, p) + ' m';
}
function areaUnit(sc) { return (sc.unit === 'ft-in' || sc.unit === 'ft') ? ['sq ft', 1 / (0.3048 * 0.3048), 2] : sc.unit === 'in' ? ['sq in', 1 / (0.0254 * 0.0254), 2] : ['m²', 1, 3]; }
function fmtArea(m2, sc) { const [u, f, d] = areaUnit(sc); return fmtNum(m2 * f, d) + ' ' + u; }
function lenNumeric(meters, sc) { // numeric value + unit for CSV
  if (sc.unit === 'ft-in' || sc.unit === 'ft') return [meters / 0.3048, 'ft'];
  if (sc.unit === 'in') return [meters / 0.0254, 'in'];
  if (sc.unit === 'mm') return [meters * 1000, 'mm'];
  return [meters, 'm'];
}
function measure(m) { // {kind, value (SI), text}
  const sc = scaleOf(m.page), k = sc.mpp, pts = m.pts, tag = sc.none ? ' (unscaled)' : '';
  switch (m.type) {
    case 'length': { const v = dist(pts[0], pts[1] || pts[0]) * k; return { kind: 'len', value: v, text: fmtLen(v, sc) + tag }; }
    case 'polylength': { const v = pathLen(pts) * k; return { kind: 'len', value: v, text: fmtLen(v, sc) + tag }; }
    case 'perimeter': { const v = pathLen(pts, true) * k; return { kind: 'len', value: v, text: fmtLen(v, sc) + tag }; }
    case 'area': { const v = Math.abs(polyArea(pts)) * k * k; return { kind: 'area', value: v, text: fmtArea(v, sc) + tag }; }
    case 'count': return { kind: 'count', value: pts.length, text: String(pts.length) };
    case 'angle': {
      if (pts.length < 3) return { kind: 'angle', value: 0, text: '' };
      const a = sub(pts[0], pts[1]), b = sub(pts[2], pts[1]);
      let ang = Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b))) * 180 / Math.PI;
      return { kind: 'angle', value: ang, text: ang.toFixed(1) + '°' };
    }
  }
  return null;
}
function parseLength(str, unit) { // -> metres or NaN
  let s = String(str).trim().replace(/[′‘’]/g, "'").replace(/[″“”]/g, '"').replace(/''/g, '"');
  if (!s) return NaN;
  const mixed = t => { // "6", "6.5", "6 1/2", "1/2"
    t = t.trim(); if (!t) return 0;
    let m = t.match(/^(\d*\.?\d+)?\s*(?:(\d+)\s*\/\s*(\d+))?$/); if (!m || (!m[1] && !m[2]) || (m[3] && +m[3] === 0)) return NaN;
    return (m[1] ? +m[1] : 0) + (m[2] ? +m[2] / +m[3] : 0);
  };
  if (/['"]/.test(s)) {
    let ft = 0, rest = s; const fm = s.match(/^(\d+(?:\.\d+)?)\s*'/);
    if (fm) { ft = +fm[1]; rest = s.slice(fm[0].length); }
    rest = rest.replace(/^[\s-]+/, '').replace(/"\s*$/, '');
    const inch = mixed(rest); if (isNaN(inch)) return NaN;
    return (ft * 12 + inch) * 0.0254;
  }
  let m = s.match(/^(\d*\.?\d+(?:\s+\d+\s*\/\s*\d+)?|\d+\s*\/\s*\d+)\s*(mm|m|ft|in)?$/i);
  if (!m) return NaN;
  const v = mixed(m[1]); const u = (m[2] || unit).toLowerCase();
  return v * ({ mm: 0.001, m: 1, ft: 0.3048, in: 0.0254 }[u] || 0.3048);
}
function describeRatio(mpp, unitHint) {
  const ratio = mpp / PT_M;
  if (unitHint === 'm' || unitHint === 'mm') return '1:' + (Math.round(ratio * 10) / 10).toLocaleString('en-US');
  return '1" = ' + (Math.round(ratio / 12 * 100) / 100).toLocaleString('en-US') + "'";
}

/* ---------------- geometry (PDF user space) ---------------- */
const K = 0.5522847498;
function polySegs(pts, closed) { const s = pts.map((p, i) => [i ? 'L' : 'M', p[0], p[1]]); if (closed) s.push(['Z']); return s; }
function rectCorners(a, b) { return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]; }
function ellipseSegs(a, b) {
  const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2;
  const ox = rx * K, oy = ry * K;
  return [['M', cx + rx, cy], ['C', cx + rx, cy + oy, cx + ox, cy + ry, cx, cy + ry], ['C', cx - ox, cy + ry, cx - rx, cy + oy, cx - rx, cy],
  ['C', cx - rx, cy - oy, cx - ox, cy - ry, cx, cy - ry], ['C', cx + ox, cy - ry, cx + rx, cy - oy, cx + rx, cy], ['Z']];
}
function circleSegs(c, r) { return ellipseSegs([c[0] - r, c[1] - r], [c[0] + r, c[1] + r]); }
function cloudSegs(poly, w) {
  const ccw = polyArea(poly) > 0, segs = [];
  const chord = Math.max(9, 7 + 3 * w);
  poly.forEach((A, i) => {
    const B = poly[(i + 1) % poly.length], L = dist(A, B); if (L < 1e-6) return;
    const n = Math.max(1, Math.round(L / chord)), u = mul(sub(B, A), 1 / L);
    const nrm = ccw ? [u[1], -u[0]] : [-u[1], u[0]]; // outward
    for (let k = 0; k < n; k++) {
      const a = add(A, mul(sub(B, A), k / n)), b = add(A, mul(sub(B, A), (k + 1) / n));
      const r = dist(a, b) / 2, M = mid(a, b), P = add(M, mul(nrm, r));
      if (!segs.length) segs.push(['M', a[0], a[1]]);
      const c1 = add(a, mul(nrm, r * K)), c2 = sub(P, mul(u, r * K)), c3 = add(P, mul(u, r * K)), c4 = add(b, mul(nrm, r * K));
      segs.push(['C', c1[0], c1[1], c2[0], c2[1], P[0], P[1]], ['C', c3[0], c3[1], c4[0], c4[1], b[0], b[1]]);
    }
  });
  segs.push(['Z']); return segs;
}
function arrowSegs(from, tip, w) {
  const L = dist(from, tip); if (L < 1e-6) return [];
  const d = mul(sub(tip, from), 1 / L), n = [-d[1], d[0]], as = 6 + 3 * w;
  const h1 = add(sub(tip, mul(d, as)), mul(n, as * 0.42)), h2 = sub(sub(tip, mul(d, as)), mul(n, as * 0.42));
  return [['M', h1[0], h1[1]], ['L', tip[0], tip[1]], ['L', h2[0], h2[1]]];
}
const textPad = s => Math.max(2, s * 0.3);
function boxItem(m, a, b, rot) {
  const f = boxFrame(a, b, rot), size = m.style.fontSize, pad = textPad(size);
  const lines = wrapText(m.text || '', Math.max(1, f.W - 2 * pad), size);
  return { t: 'box', f, size, pad, lines };
}
function boxAttach(f, tip) {
  const cands = [fromFrame(f, 0, f.H / 2), fromFrame(f, f.W, f.H / 2), fromFrame(f, f.W / 2, 0), fromFrame(f, f.W / 2, f.H)];
  let best = cands[0], bd = Infinity; for (const c of cands) { const d = dist(c, tip); if (d < bd) { bd = d; best = c; } }
  return best;
}
function geom(m, rot) {
  const st = m.style, w = st.width, pts = m.pts, items = [], { u } = frameVecs(rot);
  const P = (segs, o = {}) => { if (segs.length) items.push(Object.assign({ t: 'path', segs, stroke: true }, o)); };
  const label = (p, text, o = {}) => { if (text) items.push(Object.assign({ t: 'label', p, text, size: st.fontSize, bg: true }, o)); };
  const meas = MEASURES.has(m.type) ? measure(m) : null;
  switch (m.type) {
    case 'line': case 'calibrate': P(polySegs(pts)); break;
    case 'arrow': P(polySegs(pts)); P(arrowSegs(pts[0], pts[1], w), { nodash: true }); break;
    case 'rect': case 'highlight': P(polySegs(rectCorners(pts[0], pts[1]), true), { fill: !!st.fill, stroke: w > 0 }); break;
    case 'ellipse': P(ellipseSegs(pts[0], pts[1]), { fill: !!st.fill }); break;
    case 'cloud': P(cloudSegs(rectCorners(pts[0], pts[1]), w), { fill: !!st.fill }); break;
    case 'pen': P(polySegs(pts)); break;
    case 'image': items.push({ t: 'img', f: boxFrame(pts[0], pts[1], rot) }); break;
    case 'text': items.push(boxItem(m, pts[0], pts[1], rot)); break;
    case 'callout': {
      if (pts.length < 3) { P(polySegs(pts)); break; }
      const b = boxItem(m, pts[1], pts[2], rot), at = boxAttach(b.f, pts[0]);
      P(polySegs([at, pts[0]])); P(arrowSegs(at, pts[0], w), { nodash: true }); items.push(b); break;
    }
    case 'length': {
      const [a, b] = pts; P(polySegs([a, b]));
      const L = dist(a, b);
      if (L > 1e-6) {
        const d = mul(sub(b, a), 1 / L), n = [-d[1], d[0]], t = 3 + 1.5 * w;
        P([['M', ...add(a, mul(n, t))], ['L', ...sub(a, mul(n, t))], ['M', ...add(b, mul(n, t))], ['L', ...sub(b, mul(n, t))]], { nodash: true });
      }
      label(add(mid(a, b), mul(u, st.fontSize * 0.95 + w)), meas.text); break;
    }
    case 'polylength': {
      P(polySegs(pts)); let bi = 0, bl = -1;
      for (let i = 1; i < pts.length; i++) { const l = dist(pts[i - 1], pts[i]); if (l > bl) { bl = l; bi = i; } }
      if (pts.length > 1) label(add(mid(pts[bi - 1], pts[bi]), mul(u, st.fontSize * 0.95 + w)), meas.text); break;
    }
    case 'area': P(polySegs(pts, true), { fill: !!st.fill }); if (pts.length > 2) label(centroid(pts), meas.text); break;
    case 'perimeter': P(polySegs(pts, true), { fill: !!st.fill }); if (pts.length > 2) label(centroid(pts), meas.text); break;
    case 'count': {
      const r = Math.max(3, st.fontSize * 0.75);
      pts.forEach((p, i) => { P(circleSegs(p, r), { fill: true, fillColor: st.fill || st.color }); label(p, String(i + 1), { bg: false, size: st.fontSize * 0.85 }); });
      break;
    }
    case 'angle': {
      P(polySegs(pts));
      if (pts.length === 3) {
        const v = pts[1], a = sub(pts[0], v), b = sub(pts[2], v);
        const la = Math.hypot(...a), lb = Math.hypot(...b);
        if (la > 1e-6 && lb > 1e-6) {
          const r = Math.min(24, 0.4 * Math.min(la, lb));
          const a0 = Math.atan2(a[1], a[0]); let da = Math.atan2(b[1], b[0]) - a0;
          while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
          const arc = []; for (let i = 0; i <= 16; i++) { const t = a0 + da * i / 16; arc.push([v[0] + r * Math.cos(t), v[1] + r * Math.sin(t)]); }
          P(polySegs(arc), { nodash: true });
          const bis = a0 + da / 2;
          label([v[0] + (r + st.fontSize * 1.6) * Math.cos(bis), v[1] + (r + st.fontSize * 1.6) * Math.sin(bis)], meas.text);
        }
      }
      break;
    }
  }
  return items;
}
function labelBox(it) { // in label frame units: x from -w/2, y up
  const w = textWidth(it.text, it.size), pad = it.bg ? it.size * 0.25 : 0;
  return { x: -w / 2 - pad, y: -it.size * 0.58 - pad, w: w + 2 * pad, h: it.size * 1.1 + 2 * pad, tw: w };
}
function fitTextBox(m, rot) {
  const i = m.type === 'callout' ? 1 : 0; if (!m.pts[i + 1]) return;
  const f = boxFrame(m.pts[i], m.pts[i + 1], rot), size = m.style.fontSize, pad = textPad(size);
  const W = Math.max(f.W, size * 2 + 2 * pad);
  const lines = wrapText(m.text || '', W - 2 * pad, size);
  const H = 2 * pad + Math.max(1, lines.length) * size * 1.2;
  m.pts[i] = fromFrame(f, 0, f.H); m.pts[i + 1] = fromFrame(f, W, f.H - H);
}

/* ---------------- screen transforms ---------------- */
function invAffine(t) { const [a, b, c, d, e, f] = t, det = a * d - b * c; return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]; }
function pdf2s(p) { const t = S.P.t; return [(t[0] * p[0] + t[2] * p[1] + t[4]) * S.zoom + S.ox, (t[1] * p[0] + t[3] * p[1] + t[5]) * S.zoom + S.oy]; }
function s2pdf(sx, sy) { const t = S.P.ti, x = (sx - S.ox) / S.zoom, y = (sy - S.oy) / S.zoom; return [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]]; }
function updateOrigin() { S.ox = S.px - scroller.scrollLeft; S.oy = S.py - scroller.scrollTop; }

/* ---------------- canvas drawing ---------------- */
function canvasPath(ctx, segs) {
  ctx.beginPath();
  for (const s of segs) {
    if (s[0] === 'M') { const p = pdf2s([s[1], s[2]]); ctx.moveTo(p[0], p[1]); }
    else if (s[0] === 'L') { const p = pdf2s([s[1], s[2]]); ctx.lineTo(p[0], p[1]); }
    else if (s[0] === 'C') { const a = pdf2s([s[1], s[2]]), b = pdf2s([s[3], s[4]]), c = pdf2s([s[5], s[6]]); ctx.bezierCurveTo(a[0], a[1], b[0], b[1], c[0], c[1]); }
    else ctx.closePath();
  }
}
function drawItems(ctx, m, items, opt = {}) {
  const st = m.style, z = S.zoom;
  for (const it of items) {
    ctx.save();
    if (it.t === 'path') {
      canvasPath(ctx, it.segs);
      if (it.fill && (it.fillColor || st.fill)) {
        ctx.globalAlpha = (it.fillAlpha ?? st.fillOpacity) * st.opacity; ctx.fillStyle = it.fillColor || st.fill;
        if (m.type === 'highlight') ctx.globalCompositeOperation = 'multiply';
        ctx.fill(); ctx.globalCompositeOperation = 'source-over';
      }
      if (it.stroke && st.width > 0) {
        ctx.globalAlpha = st.opacity; ctx.strokeStyle = st.color; ctx.lineWidth = Math.max(0.8, st.width * z);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (st.dash && !it.nodash) ctx.setLineDash([Math.max(3, 3 * st.width * z), Math.max(2, 2 * st.width * z)]);
        ctx.stroke();
      }
    } else if (it.t === 'label') {
      const c = pdf2s(it.p), b = labelBox(it);
      ctx.globalAlpha = st.opacity;
      if (it.bg) { ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(c[0] + b.x * z, c[1] - (b.y + b.h) * z, b.w * z, b.h * z); }
      ctx.fillStyle = st.color; ctx.font = `${it.size * z}px Helvetica, Arial, sans-serif`; ctx.textBaseline = 'alphabetic';
      ctx.fillText(it.text, c[0] - b.tw / 2 * z, c[1] + it.size * 0.35 * z);
    } else if (it.t === 'img') {
      const bl = pdf2s(it.f.o), x = bl[0], y = bl[1] - it.f.H * z, W = it.f.W * z, H = it.f.H * z, im = imgElement(m.imgId);
      ctx.globalAlpha = st.opacity;
      if (im) ctx.drawImage(im, x, y, W, H);
      else { ctx.fillStyle = 'rgba(120,130,145,.25)'; ctx.fillRect(x, y, W, H); ctx.fillStyle = '#555'; ctx.font = '12px sans-serif'; ctx.fillText(S.images[m.imgId] ? 'Loading image…' : 'Image missing', x + 6, y + 16); }
      if (st.width > 0) {
        ctx.strokeStyle = st.color; ctx.lineWidth = Math.max(0.8, st.width * z);
        if (st.dash) ctx.setLineDash([Math.max(3, 3 * st.width * z), Math.max(2, 2 * st.width * z)]);
        ctx.strokeRect(x, y, W, H);
      }
    } else if (it.t === 'box') {
      const bl = pdf2s(it.f.o), x = bl[0], y = bl[1] - it.f.H * z, W = it.f.W * z, H = it.f.H * z;
      if (st.fill) { ctx.globalAlpha = st.fillOpacity * st.opacity; ctx.fillStyle = st.fill; ctx.fillRect(x, y, W, H); }
      ctx.globalAlpha = st.opacity;
      if (st.width > 0) {
        ctx.strokeStyle = st.color; ctx.lineWidth = Math.max(0.8, st.width * z);
        if (st.dash) ctx.setLineDash([Math.max(3, 3 * st.width * z), Math.max(2, 2 * st.width * z)]);
        ctx.strokeRect(x, y, W, H);
      }
      if (!opt.noText) {
        ctx.fillStyle = st.color; ctx.font = `${it.size * z}px Helvetica, Arial, sans-serif`; ctx.textBaseline = 'alphabetic';
        it.lines.forEach((ln, i) => ctx.fillText(ln, x + it.pad * z, y + (it.pad + it.size * (1.2 * i + 0.92)) * z));
      } else if (st.width <= 0) { ctx.setLineDash([4, 3]); ctx.strokeStyle = '#1f6feb'; ctx.lineWidth = 1; ctx.strokeRect(x, y, W, H); }
    }
    ctx.restore();
  }
}
let drawQueued = false;
function requestDraw() { if (!drawQueued) { drawQueued = true; requestAnimationFrame(() => { drawQueued = false; draw(); }); } }
function draw() {
  const d = DPR();
  octx.setTransform(d, 0, 0, d, 0, 0);
  octx.clearRect(0, 0, overlay.width / d, overlay.height / d);
  if (!S.P) return;
  updateOrigin();
  for (const m of S.markups) if (m.page === S.pageNum) drawItems(octx, m, geom(m, S.P.rot), { noText: m.id === S.editingId });
  if (S.draft) drawDraft();
  const sel = selected(); if (sel && sel.page === S.pageNum) drawSelection(sel);
  if (S.editingId) positionEditor();
}
function drawDraft() {
  const D = S.draft; let pts = D.pts.slice();
  if ((MULTI.has(D.type) || D.type === 'angle') && D.cur) pts.push(D.cur);
  if (D.type === 'callout' && pts.length === 2) pts = [pts[0], pts[1]];
  const m = { type: D.type, page: S.pageNum, pts, style: S.styles[D.type], text: '' };
  if (D.type === 'text') {
    octx.save(); octx.setLineDash([4, 3]); octx.strokeStyle = '#1f6feb';
    const a = pdf2s(pts[0]), b = pdf2s(pts[1]);
    octx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.max(16, Math.abs(a[1] - b[1]))); octx.restore();
    return;
  }
  if (D.type === 'callout') {
    const tip = pts[0], cur = pts[2], s = pdf2s(cur), ts = pdf2s(tip);
    drawItems(octx, Object.assign({}, m, { type: 'arrow', pts: [cur, tip] }), geom(Object.assign({}, m, { type: 'arrow', pts: [cur, tip] }), S.P.rot));
    octx.save(); octx.setLineDash([4, 3]); octx.strokeStyle = '#1f6feb';
    const bw = calloutW(), bh = S.styles.callout.fontSize * 1.8 * S.zoom;
    octx.strokeRect(s[0] < ts[0] ? s[0] - bw : s[0], s[1] - bh / 2, bw, bh); octx.restore();
    return;
  }
  if (pts.length < 2 && D.type !== 'count') {
    const p = pdf2s(pts[0]); octx.fillStyle = m.style.color; octx.beginPath(); octx.arc(p[0], p[1], 3, 0, 7); octx.fill(); return;
  }
  drawItems(octx, m, geom(m, S.P.rot));
  if (D.type === 'calibrate') for (const p of pts) { const s = pdf2s(p); octx.strokeStyle = '#ff1744'; octx.beginPath(); octx.moveTo(s[0] - 6, s[1]); octx.lineTo(s[0] + 6, s[1]); octx.moveTo(s[0], s[1] - 6); octx.lineTo(s[0], s[1] + 6); octx.stroke(); }
  if (MEASURES.has(D.type)) { const ms = measure(m); $('#stLive').textContent = ms && ms.text ? TYPE_LABEL[D.type] + ': ' + ms.text : ''; }
  else if (D.type === 'calibrate') $('#stLive').textContent = '';
}
function handlesOf(m) {
  if (BOXY.has(m.type)) { const r = screenRect(m.pts[0], m.pts[1]); return r.corners.map((c, i) => ({ s: c, kind: 'corner', i })); }
  if (m.type === 'callout') { const r = screenRect(m.pts[1], m.pts[2]); return [{ s: pdf2s(m.pts[0]), kind: 'pt', i: 0 }, ...r.corners.map((c, i) => ({ s: c, kind: 'corner', i }))]; }
  if (m.type === 'pen') return [];
  return m.pts.map((p, i) => ({ s: pdf2s(p), kind: 'pt', i }));
}
function screenRect(a, b) {
  const p = pdf2s(a), q = pdf2s(b), x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
  return { x0, x1, y0, y1, corners: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] };
}
function screenBounds(m) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const addp = s => { x0 = Math.min(x0, s[0]); y0 = Math.min(y0, s[1]); x1 = Math.max(x1, s[0]); y1 = Math.max(y1, s[1]); };
  for (const it of geom(m, S.P.rot)) {
    if (it.t === 'path') for (const s of it.segs) for (let k = 1; k + 1 < s.length; k += 2) addp(pdf2s([s[k], s[k + 1]]));
    else if (it.t === 'box' || it.t === 'img') { addp(pdf2s(it.f.o)); addp(pdf2s(fromFrame(it.f, it.f.W, it.f.H))); }
    else if (it.t === 'label') { const c = pdf2s(it.p), b = labelBox(it), z = S.zoom; addp([c[0] + b.x * z, c[1] - (b.y + b.h) * z]); addp([c[0] + (b.x + b.w) * z, c[1] - b.y * z]); }
  }
  return { x0, y0, x1, y1 };
}
function drawSelection(m) {
  const b = screenBounds(m);
  octx.save(); octx.strokeStyle = '#1f6feb'; octx.lineWidth = 1; octx.setLineDash([4, 3]);
  octx.strokeRect(b.x0 - 4, b.y0 - 4, b.x1 - b.x0 + 8, b.y1 - b.y0 + 8); octx.setLineDash([]);
  for (const h of handlesOf(m)) { octx.fillStyle = '#fff'; octx.strokeStyle = '#1f6feb'; octx.fillRect(h.s[0] - 4, h.s[1] - 4, 8, 8); octx.strokeRect(h.s[0] - 4, h.s[1] - 4, 8, 8); }
  octx.restore();
}

/* ---------------- hit testing ---------------- */
function flatten(segs) {
  const polys = []; let cur = null, last = null;
  for (const s of segs) {
    if (s[0] === 'M') { cur = [pdf2s([s[1], s[2]])]; polys.push(cur); last = [s[1], s[2]]; }
    else if (s[0] === 'L') { cur.push(pdf2s([s[1], s[2]])); last = [s[1], s[2]]; }
    else if (s[0] === 'C') {
      const p0 = last, p1 = [s[1], s[2]], p2 = [s[3], s[4]], p3 = [s[5], s[6]];
      for (let i = 1; i <= 8; i++) {
        const t = i / 8, a = (1 - t) ** 3, b = 3 * (1 - t) ** 2 * t, c = 3 * (1 - t) * t * t, d = t ** 3;
        cur.push(pdf2s([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]));
      }
      last = p3;
    } else if (cur && cur.length) { cur.push(cur[0]); cur.closed = true; }
  }
  return polys;
}
function segDist(p, a, b) { const ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1), 0, 1); return dist(p, add(a, mul(ab, t))); }
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function hitMarkup(m, s) {
  const tol = Math.max(5, m.style.width * S.zoom / 2 + 3);
  for (const it of geom(m, S.P.rot)) {
    if (it.t === 'path') {
      for (const poly of flatten(it.segs)) {
        for (let i = 1; i < poly.length; i++) if (segDist(s, poly[i - 1], poly[i]) <= tol) return true;
        if (poly.closed && (it.fill || m.type === 'highlight' || m.type === 'area') && inPoly(s, poly)) return true;
      }
    } else if (it.t === 'box' || it.t === 'img') {
      const r = screenRect(it.f.o, fromFrame(it.f, it.f.W, it.f.H));
      if (s[0] >= r.x0 - 3 && s[0] <= r.x1 + 3 && s[1] >= r.y0 - 3 && s[1] <= r.y1 + 3) return true;
    } else if (it.t === 'label') {
      const c = pdf2s(it.p), b = labelBox(it), z = S.zoom;
      if (s[0] >= c[0] + b.x * z && s[0] <= c[0] + (b.x + b.w) * z && s[1] >= c[1] - (b.y + b.h) * z && s[1] <= c[1] - b.y * z) return true;
    }
  }
  return false;
}
function hitTest(s) { for (let i = S.markups.length - 1; i >= 0; i--) { const m = S.markups[i]; if (m.page === S.pageNum && hitMarkup(m, s)) return m; } return null; }
const selected = () => S.sel ? S.markups.find(m => m.id === S.sel) || null : null;

/* ---------------- undo / dirty ---------------- */
function snapshot() { return JSON.stringify({ m: S.markups, s: S.scales }); }
function pushUndo() { S.undo.push(snapshot()); if (S.undo.length > 300) S.undo.shift(); S.redo = []; setDirty(); }
function restore(snap) { const o = JSON.parse(snap); S.markups = o.m; S.scales = o.s; if (!selected()) S.sel = null; setDirty(); refreshAll(); }
// History entries are JSON strings (markup/scale snapshots) or {kind:'doc'} objects holding the whole
// document (with markups) from before a page operation such as insert, delete or merge.
async function stepHistory(from, to) {
  if (S.editingId) commitEdit(); finishDraft('auto');
  if (!from.length || S.histBusy) return;
  const e = from[from.length - 1];
  if (typeof e === 'object' && e.kind === 'doc') {
    S.histBusy = true; busy('Restoring pages…');
    try {
      const cur = { kind: 'doc', bytes: await buildPdfBytes(), page: S.pageNum, n: S.numPages };
      from.pop(); const u = S.undo, r = S.redo;
      await loadBytes(e.bytes, S.fileName, S.fileHandle, { quiet: true, page: Math.min(e.page, e.n || e.page) });
      S.undo = u; S.redo = r; to.push(cur); setDirty(); refreshAll();
      toast('Page change undone/redone');
    } catch (err) { console.error(err); toast('Could not restore: ' + err.message); }
    busy(false); S.histBusy = false; return;
  }
  to.push(snapshot()); restore(from.pop());
}
function doUndo() { stepHistory(S.undo, S.redo); }
function doRedo() { stepHistory(S.redo, S.undo); }
function setDirty(v = true) {
  S.dirty = v; $('#btnUndo').disabled = !S.undo.length; $('#btnRedo').disabled = !S.redo.length;
  document.title = (S.dirty ? '• ' : '') + (S.fileName || 'PDF Markup & Measure');
}
function refreshAll() { requestDraw(); renderProps(); renderList(); updateScaleBtn(); updateThumbBadges(); }

/* ---------------- file open ---------------- */
async function openFile(file, handle) {
  if (S.dirty && !confirm('You have unsaved markups. Open another file and discard them?')) return;
  busy('Opening ' + file.name + '…');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await loadBytes(bytes, file.name, handle || null);
  } catch (e) { if (e && e.cancelled) toast('Open cancelled'); else { console.error(e); toast('Could not open this PDF: ' + (e.message || e)); } }
  busy(false);
}
async function loadBytes(bytes, name, handle, opts = {}) {
  await fontReady;
  let base = bytes, markups = [], scales = {}, canSave = true, saveError = '', pageRot = {};
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    let changed = false;
    doc.getPages().forEach((page, i) => {
      pageRot[i + 1] = ((page.getRotation().angle % 360) + 360) % 360;
      const ps = page.node.get(PDFName.of(PAGE_SCALE_KEY));
      if (ps) { try { scales[i + 1] = JSON.parse(ps.decodeText()); } catch (e) { } page.node.delete(PDFName.of(PAGE_SCALE_KEY)); changed = true; }
      const annots = page.node.Annots(); if (!annots) return;
      const remove = [];
      for (let j = 0; j < annots.size(); j++) {
        const a = annots.lookup(j); if (!(a instanceof PDFDict)) continue;
        const v = a.get(PDFName.of(KEY));
        if (v) {
          try {
            const m = JSON.parse(v.decodeText()); m.page = i + 1; markups.push(m); remove.push(j);
            if (m.type === 'image' && m.imgId && !S.images[m.imgId]) {
              const ds = a.lookup(PDFName.of(IMG_KEY));
              if (ds instanceof PDFLib.PDFRawStream) { const mt = ds.dict.get(PDFName.of('Mime')); const mime = mt ? mt.decodeText() : 'image/png'; S.images[m.imgId] = { dataUrl: bytesToDataUrl(ds.contents, mime), mime }; }
            }
          } catch (e) { }
        }
      }
      for (let k = remove.length - 1; k >= 0; k--) annots.remove(remove[k]);
      if (remove.length) changed = true;
      const vp = page.node.get(PDFName.of('VP'));
      if (vp) { const arr = page.node.lookup(PDFName.of('VP')); if (arr instanceof PDFArray && arr.size() === 1) { const d0 = arr.lookup(0); if (d0 instanceof PDFDict && d0.get(PDFName.of('PDFMK'))) { page.node.delete(PDFName.of('VP')); changed = true; } } }
    });
    const sv = doc.catalog.get(PDFName.of(SCALE_KEY));
    if (sv) { try { const old = JSON.parse(sv.decodeText()); for (const k in old) if (!scales[k]) scales[k] = old[k]; } catch (e) { } doc.catalog.delete(PDFName.of(SCALE_KEY)); changed = true; }
    if (changed) { pruneUnreachable(doc); base = await doc.save(); }
  } catch (e) {
    canSave = false; saveError = /encrypt/i.test(e.message || '') ? 'This PDF is encrypted, so markups can\'t be saved into it.' : 'This PDF could not be prepared for saving (' + (e.message || e) + ').';
  }
  const task = pdfjsLib.getDocument({ data: base.slice(), isEvalSupported: false });
  task.onPassword = async (update, reason) => {
    const wasBusy = $('#busy').classList.contains('show'); busy(false);
    const pw = await askPassword(name, reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD);
    if (pw == null) { task.destroy(); return; }
    if (wasBusy) busy('Opening ' + name + '…'); update(pw);
  };
  let pdf;
  try { pdf = await task.promise; }
  catch (e) { if (task.destroyed || /destroy|abort/i.test(e && e.message || '')) { const err = new Error('cancelled'); err.cancelled = true; throw err; } throw e; }
  if (S.pdf) { try { S.pdf.destroy(); } catch (e) { } }
  Object.assign(S, { pdf, numPages: pdf.numPages, fileName: name, fileHandle: handle, baseBytes: base, canSave, saveError,
    markups, scales, sel: null, draft: null, undo: [], redo: [], pageRot, editingId: null });
  for (const m of S.markups) { if (!m.id) m.id = uid(); m.style = Object.assign({}, DEFAULT_STYLES[m.type] || DEFAULT_STYLES.line, m.style || {}); }
  setDirty(false);
  $('#drop').style.display = 'none';
  $('#fileName').textContent = name; $('#fileName').title = name;
  $('#btnSave').disabled = false; $('#btnSaveAs').disabled = false;
  if (!opts.quiet) S.fitMode = 'page';
  try { const v = (await pdf.getPage(1)).getViewport({ scale: 1 }); S.P0 = [v.width, v.height]; } catch (e) { S.P0 = null; }
  buildThumbs();
  await gotoPage(opts.page || 1);
  renderList();
  if (opts.quiet) return;
  if (!canSave) toast(saveError + ' You can still view and measure.', 6000);
  else if (markups.length) toast(`Loaded ${markups.length} editable markup${markups.length > 1 ? 's' : ''} from this file.`);
}

// pdf-lib writes every object it holds, referenced or not. After removing our annotations, drop the
// orphaned annotation dicts, appearance streams and fonts so files don't grow on every save/reopen.
function pruneUnreachable(doc) {
  const ctx = doc.context, seen = new Set(), stack = [];
  const T = ctx.trailerInfo; [T.Root, T.Info, T.Encrypt].forEach(o => o && stack.push(o));
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof PDFRef) { if (seen.has(o.tag)) continue; seen.add(o.tag); const v = ctx.lookup(o); if (v) stack.push(v); }
    else if (o instanceof PDFDict) { for (const [, v] of o.entries()) stack.push(v); }
    else if (o instanceof PDFArray) { for (let i = 0; i < o.size(); i++) stack.push(o.get(i)); }
    else if (o instanceof PDFStream) stack.push(o.dict);
  }
  let n = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) { ctx.delete(ref); n++; }
  return n;
}

/* ---------------- page display ---------------- */
async function gotoPage(n, fit) {
  if (!S.pdf) return;
  n = clamp(n | 0, 1, S.numPages); S.target = n;
  finishDraft('auto'); if (S.editingId) commitEdit();
  const gen = ++S.pageGen;
  const page = await S.pdf.getPage(n);
  if (gen !== S.pageGen) return;
  const vp = page.getViewport({ scale: 1 });
  S.page = page; S.pageNum = n;
  S.P = { t: vp.transform, ti: invAffine(vp.transform), w: vp.width, h: vp.height, rot: page.rotate || 0 };
  S.pageRot[n] = page.rotate || 0;
  if (S.sel && selected()?.page !== n) S.sel = null;
  $('#stCursor').textContent = `Sheet ${(vp.width / 72).toFixed(1)} × ${(vp.height / 72).toFixed(1)} in`;
  document.querySelectorAll('.thumb').forEach(t => t.classList.toggle('on', +t.dataset.n === n));
  if (!S.keepPageSel) S.pageSel = new Set([n]); S.keepPageSel = false; updatePageSel();
  S.thumbNavAt = Date.now(); keepActiveThumbVisible();
  if (fit !== 'keep' && S.fitMode) S.zoom = fitZoom(S.fitMode === 'width');
  hiresC.style.display = 'none';
  layout();
  if (fit !== 'keep') { scroller.scrollTop = 0; scroller.scrollLeft = Math.max(0, (sizer.offsetWidth - scroller.clientWidth) / 2); updateOrigin(); }
  updateViewbar();
  await renderBase(page, gen);
  scheduleHires(0);
  refreshAll();
}
const navBase = () => S.target || S.pageNum; // page being shown or about to be shown (rapid key presses)
function fitZoom(widthOnly) {
  const vw = scroller.clientWidth - 2 * MARGIN, vh = scroller.clientHeight - 2 * MARGIN;
  const zw = vw / S.P.w, zh = vh / S.P.h;
  return clamp(widthOnly ? zw : Math.min(zw, zh), 0.05, 64);
}
function layout() {
  if (!S.P) return;
  const vw = scroller.clientWidth, vh = scroller.clientHeight, pw = S.P.w * S.zoom, ph = S.P.h * S.zoom;
  const W = Math.max(vw, pw + 2 * MARGIN), H = Math.max(vh, ph + 2 * MARGIN);
  sizer.style.width = W + 'px'; sizer.style.height = H + 'px';
  S.px = Math.round((W - pw) / 2); S.py = Math.round((H - ph) / 2);
  Object.assign(baseC.style, { display: 'block', left: S.px + 'px', top: S.py + 'px', width: pw + 'px', height: ph + 'px' });
  updateOrigin(); updateViewbar();
}
let baseTask = null;
async function renderBase(page, gen) {
  if (baseTask) { try { baseTask.cancel(); } catch (e) { } }
  const vp1 = page.getViewport({ scale: 1 });
  const s = Math.min(2.5, Math.sqrt(7e6 / (vp1.width * vp1.height)));
  const vp = page.getViewport({ scale: s });
  const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  baseTask = page.render({ canvasContext: c.getContext('2d'), viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE });
  try { await baseTask.promise; } catch (e) { return; }
  if (gen !== S.pageGen) return;
  baseC.width = c.width; baseC.height = c.height; baseC.getContext('2d').drawImage(c, 0, 0);
  S.baseScale = s;
}
let hiresTimer = null, hiresTask = null;
function scheduleHires(delay = 140) { clearTimeout(hiresTimer); hiresTimer = setTimeout(renderHires, delay); }
async function renderHires() {
  if (!S.page) return;
  const gen = ++S.hiresGen, page = S.page, pageGen = S.pageGen;
  if (hiresTask) { try { hiresTask.cancel(); } catch (e) { } hiresTask = null; }
  const z = S.zoom, d = DPR(), pw = S.P.w * z, ph = S.P.h * z;
  if (S.baseScale >= z * d * 0.98) { hiresC.style.display = 'none'; return; }
  const sl = scroller.scrollLeft, stp = scroller.scrollTop, vw = scroller.clientWidth, vh = scroller.clientHeight;
  const l = Math.max(0, sl - S.px), t = Math.max(0, stp - S.py), r = Math.min(pw, sl + vw - S.px), b = Math.min(ph, stp + vh - S.py);
  if (r <= l || b <= t) return;
  const L = Math.floor(l), T = Math.floor(t), cw = Math.ceil((r - L) * d), ch = Math.ceil((b - T) * d);
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const vp = page.getViewport({ scale: z * d, offsetX: -L * d, offsetY: -T * d });
  hiresTask = page.render({ canvasContext: c.getContext('2d'), viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE });
  try { await hiresTask.promise; } catch (e) { return; }
  if (gen !== S.hiresGen || pageGen !== S.pageGen || z !== S.zoom) return;
  c.id = 'hires'; c.className = 'pagecanvas';
  Object.assign(c.style, { left: (S.px + L) + 'px', top: (S.py + T) + 'px', width: (cw / d) + 'px', height: (ch / d) + 'px' });
  hiresC.replaceWith(c); hiresC = c;
}
function setZoom(z, ax, ay, keepFit, anchorPdf) {
  if (!S.P) return;
  if (!keepFit) S.fitMode = null;
  z = clamp(z, 0.05, 64);
  if (ax == null) { ax = scroller.clientWidth / 2; ay = scroller.clientHeight / 2; }
  const anchor = anchorPdf || s2pdf(ax, ay);
  S.zoom = z; hiresC.style.display = 'none'; layout();
  const t = S.P.t, vx = t[0] * anchor[0] + t[2] * anchor[1] + t[4], vy = t[1] * anchor[0] + t[3] * anchor[1] + t[5];
  scroller.scrollLeft = S.px + vx * z - ax; scroller.scrollTop = S.py + vy * z - ay;
  updateOrigin(); requestDraw(); scheduleHires(); updateViewbar();
}
/* Zoom is shown like Acrobat/Bluebeam: 100% = real paper size on a 96 dpi screen (1 pt = 4/3 px). */
const ZOOM_PCT = 75; // display % per unit of internal zoom (1 internal = 72 px per inch)
function fitTo(mode) { // 'width' | 'page'
  if (!S.P) return;
  setZoom(fitZoom(mode === 'width'), null, null, true); S.fitMode = mode;
  if (mode === 'width') scroller.scrollTop = 0;
  updateOrigin(); requestDraw(); updateViewbar();
}
function zoomBy(f) { if (S.P) setZoom(nextZoomStep(S.zoom * ZOOM_PCT, f) / ZOOM_PCT); }
const ZOOM_STEPS = [5, 10, 15, 25, 33, 50, 67, 75, 100, 125, 150, 200, 300, 400, 600, 800, 1200, 1600, 2400, 3200, 4800];
function nextZoomStep(pct, dir) {
  if (dir > 0) return ZOOM_STEPS.find(z => z > pct + 0.5) || ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find(z => z < pct - 0.5) || ZOOM_STEPS[0];
}
const icon = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${p}"/></svg>`;
function updateViewbar() {
  const has = !!S.P, n = S.pageNum, N = S.numPages;
  if (document.activeElement !== $('#pageInput')) $('#pageInput').value = has ? n : '';
  $('#pageCount').textContent = 'of ' + (has ? N : '–');
  $('#btnFirst').disabled = $('#btnPrev').disabled = !has || n <= 1;
  $('#btnNext').disabled = $('#btnLast').disabled = !has || n >= N;
  ['#pageInput', '#zoomInput', '#btnZoomIn', '#btnZoomOut', '#btnZoomMenu', '#btnFitW', '#btnFitP', '#btnActual'].forEach(q => $(q).disabled = !has);
  if (document.activeElement !== $('#zoomInput')) $('#zoomInput').value = has ? Math.round(S.zoom * ZOOM_PCT) + '%' : '';
  $('#btnFitW').classList.toggle('on', has && S.fitMode === 'width');
  $('#btnFitP').classList.toggle('on', has && S.fitMode === 'page');
  $('#btnActual').classList.toggle('on', has && !S.fitMode && Math.abs(S.zoom * ZOOM_PCT - 100) < 0.5);
}
function zoomMenu() {
  const r = $('.zoombox').getBoundingClientRect();
  const items = [['Fit width', () => fitTo('width')], ['Fit page', () => fitTo('page')], ['Actual size (100%)', () => setZoom(100 / ZOOM_PCT)], '-',
    ...[25, 50, 75, 100, 125, 150, 200, 300, 400, 800, 1600].map(z => [z + '%', () => setZoom(z / ZOOM_PCT)])];
  showMenu(r.left, r.top - 4, items);
  const m = $('#menu'), h = m.getBoundingClientRect().height; m.style.top = Math.max(8, r.top - h - 4) + 'px';
}

/* ---------------- thumbnails ---------------- */
let thumbObs = null;
function buildThumbs() {
  const box = $('#thumbList'); box.innerHTML = '';
  if (thumbObs) thumbObs.disconnect();
  thumbObs = new IntersectionObserver(ents => ents.forEach(e => { if (e.isIntersecting && !e.target.dataset.done) { e.target.dataset.done = 1; renderThumb(e.target); } }), { root: box, rootMargin: '200px' });
  // placeholders take the first page's shape so the list doesn't jump as thumbnails render
  const tw = S.P0 ? Math.round(Math.min(110, 140 * S.P0[0] / S.P0[1])) : 110, th = S.P0 ? Math.round(Math.min(140, 110 * S.P0[1] / S.P0[0])) : 80;
  for (let i = 1; i <= S.numPages; i++) {
    const d = document.createElement('div'); d.className = 'thumb'; d.dataset.n = i;
    d.innerHTML = `<canvas width="${tw}" height="${th}" style="width:${tw}px;height:${th}px"></canvas><span>${i}</span><span class="badge"></span>`;
    d.onclick = e => thumbClick(i, e);
    d.oncontextmenu = e => { e.preventDefault(); thumbMenu(i, e.clientX, e.clientY); };
    d.title = 'Click to view · Ctrl/Shift+click to select several · drag to reorder · right-click for page options';
    wireThumbDrag(d, i);
    box.appendChild(d); thumbObs.observe(d);
  }
  updateThumbBadges(); updatePageSel();
}
async function renderThumb(el) {
  try {
    const page = await S.pdf.getPage(+el.dataset.n), vp1 = page.getViewport({ scale: 1 });
    const s = Math.min(110 / vp1.width, 140 / vp1.height), vp = page.getViewport({ scale: s * DPR() });
    const c = el.querySelector('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = vp.width / DPR() + 'px'; c.style.height = vp.height / DPR() + 'px';
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    keepActiveThumbVisible();
  } catch (e) { }
}
// Keep the current page's thumbnail in view right after navigating, but never fight the user:
// any scroll, wheel or press in the list that we didn't cause stops the auto-scroll until the next page change.
let thumbUserScroll = 0, thumbProgScroll = false;
['wheel', 'pointerdown', 'dragstart'].forEach(ev => $('#thumbList').addEventListener(ev, () => { thumbUserScroll = Date.now(); }, { passive: true }));
$('#thumbList').addEventListener('scroll', () => { if (thumbProgScroll) thumbProgScroll = false; else thumbUserScroll = Date.now(); }, { passive: true });
function keepActiveThumbVisible() {
  if (thumbUserScroll > (S.thumbNavAt || 0)) return;
  const t = document.querySelector('.thumb.on'); if (!t) return;
  const b = $('#thumbList').getBoundingClientRect(), r = t.getBoundingClientRect();
  if (r.top < b.top || r.bottom > b.bottom) { const st = $('#thumbList').scrollTop; t.scrollIntoView({ block: 'nearest' }); if ($('#thumbList').scrollTop !== st) thumbProgScroll = true; }
}
function updateThumbBadges() {
  const cnt = {}; for (const m of S.markups) cnt[m.page] = (cnt[m.page] || 0) + 1;
  document.querySelectorAll('.thumb').forEach(t => { const n = +t.dataset.n; t.querySelector('.badge').textContent = (cnt[n] ? cnt[n] + ' markup' + (cnt[n] > 1 ? 's' : '') : '') + (S.scales[n] ? (cnt[n] ? ' · ' : '') + 'scaled' : ''); });
}

/* ---------------- tool & draft handling ---------------- */
function setTool(id) {
  if (id === 'image') { if (S.pdf) pickAndPlaceImage(); else toast('Open or create a PDF first, then add images to it'); return; }
  const edited = S.editingId;
  if (edited) commitEdit();
  finishDraft('auto');
  S.tool = id;
  document.querySelectorAll('.tool[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === id));
  if (id !== 'select') S.sel = null;
  else if (edited && S.markups.some(m => m.id === edited)) S.sel = edited; // typing, then Select: keep that text selected
  $('#stHint').textContent = HINTS[id] || (MULTI.has(id) ? HINTS.multi : HINTS.two);
  $('#stLive').textContent = '';
  updateCursor(); renderProps(); highlightRow(); requestDraw();
}
function setKeepTool(on) {
  S.keepTool = !!on; LS.set('keepTool', S.keepTool);
  const b = $('#btnKeep'); b.classList.toggle('kept', S.keepTool); b.setAttribute('aria-pressed', S.keepTool);
  b.title = S.keepTool ? 'Keep tool is ON: a tool stays selected after each markup. Click to turn off.' : 'Keep tool is OFF: each tool works once, then Select comes back. Click to turn on.';
}
function updateCursor() {
  scroller.style.cursor = (S.tool === 'pan' || S.space) ? 'grab' : S.tool === 'select' ? 'default' : 'crosshair';
}
function constrain(p, from, shiftKey, boxy) {
  if (!shiftKey || !from) return p;
  const a = pdf2s(from), b = pdf2s(p); let dx = b[0] - a[0], dy = b[1] - a[1];
  if (boxy) { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m; }
  else { const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), L = Math.hypot(dx, dy); dx = L * Math.cos(ang); dy = L * Math.sin(ang); }
  return s2pdf(a[0] + dx, a[1] + dy);
}
/* Page limits. These work in "view" units: page points as shown on screen (after page rotation),
   with 0,0 at the top left and S.P.w x S.P.h at the bottom right. */
const applyT = (t, p) => [t[0] * p[0] + t[2] * p[1] + t[4], t[1] * p[0] + t[3] * p[1] + t[5]];
const toView = p => applyT(S.P.t, p), fromView = v => applyT(S.P.ti, v);
const onPage = v => v[0] >= -0.01 && v[1] >= -0.01 && v[0] <= S.P.w + 0.01 && v[1] <= S.P.h + 0.01;
function clampPage(p) { const v = toView(p); return onPage(v) ? p : fromView([clamp(v[0], 0, S.P.w), clamp(v[1], 0, S.P.h)]); }
function clampFrom(from, p) { // pull p back along the line from->p until it is on the page (keeps angle or proportions)
  const a = toView(from), b = toView(p); if (onPage(b)) return p; if (!onPage(a)) return clampPage(p);
  let k = 1; [S.P.w, S.P.h].forEach((max, i) => { const d = b[i] - a[i]; if (b[i] < 0) k = Math.min(k, -a[i] / d); else if (b[i] > max) k = Math.min(k, (max - a[i]) / d); });
  k = clamp(k, 0, 1); return fromView([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
}
function pagePoint(p, from, shiftKey, boxy) { p = clampPage(p); return shiftKey && from ? clampFrom(from, constrain(p, from, true, boxy)) : p; }
function viewBounds(m) { updateOrigin(); const b = screenBounds(m), z = S.zoom; return { x0: (b.x0 - S.ox) / z, y0: (b.y0 - S.oy) / z, x1: (b.x1 - S.ox) / z, y1: (b.y1 - S.oy) / z }; }
function limitMove(b, d) { // d: wanted move in page units; b: bounds before the move
  const o = toView([0, 0]), v = sub(toView(d), o);
  const lim = (lo, hi, max, x) => { let a = -lo, c = max - hi; if (a > c) [a, c] = [c, a]; return clamp(x, Math.min(a, 0), Math.max(c, 0)); };
  return sub(fromView(add(o, [lim(b.x0, b.x1, S.P.w, v[0]), lim(b.y0, b.y1, S.P.h, v[1])])), [0, 0]);
}
function keepOnPage(m) { // shift a markup so all of it is on the page; for a callout only the text box shifts
  if (!S.P || m.page !== S.pageNum) return false;
  const co = m.type === 'callout' && m.pts.length === 3; let b;
  if (co) { const a = toView(m.pts[1]), c = toView(m.pts[2]); b = { x0: Math.min(a[0], c[0]), x1: Math.max(a[0], c[0]), y0: Math.min(a[1], c[1]), y1: Math.max(a[1], c[1]) }; }
  else b = viewBounds(m);
  const ax = (lo, hi, max) => hi - lo >= max || lo < 0 ? -lo : hi > max ? max - hi : 0;
  const dx = ax(b.x0, b.x1, S.P.w), dy = ax(b.y0, b.y1, S.P.h), tip = co ? clampPage(m.pts[0]) : null;
  const moved = Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01 || (co && tip !== m.pts[0]);
  if (!moved) return false;
  const sh = q => { const v = toView(q); return fromView([v[0] + dx, v[1] + dy]); };
  m.pts = co ? [tip, sh(m.pts[1]), sh(m.pts[2])] : m.pts.map(sh);
  return true;
}
function isOffPage(m) { const b = viewBounds(m), c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; return !onPage(c); }
function newMarkup(type, pts, extra = {}) {
  const now = new Date().toISOString();
  return Object.assign({ id: uid(), type, page: S.pageNum, pts, style: Object.assign({}, S.styles[type]), text: '', subject: TYPE_LABEL[type], comment: '', author: S.author || 'User', created: now, modified: now }, extra);
}
function commitMarkup(m) { pushUndo(); S.markups.push(m); refreshAll(); return m; }
function placed(m, mode) { // a markup was just drawn: stay in the tool, or go back to Select with it selected
  commitMarkup(m);
  if (!S.keepTool && mode !== 'auto') { setTool('select'); S.sel = m.id; refreshAll(); }
}
const calloutW = () => S.styles.callout.fontSize * 15 * S.zoom; // default callout box width, in screen px
function finishDraft(mode = 'commit') {
  const D = S.draft; if (!D) return; S.draft = null; $('#stLive').textContent = '';
  if (mode === 'cancel' && D.type !== 'count') { requestDraw(); return; }
  if (D.type === 'count') { if (D.pts.length) placed(newMarkup('count', D.pts), mode); requestDraw(); return; }
  if (MULTI.has(D.type)) {
    const need = D.type === 'polylength' ? 2 : 3;
    if (D.pts.length >= need) placed(newMarkup(D.type, D.pts), mode);
    requestDraw(); return;
  }
  if (mode === 'auto') { requestDraw(); return; }
  if (D.type === 'angle') { if (D.pts.length === 3) placed(newMarkup('angle', D.pts), mode); requestDraw(); return; }
  if (D.type === 'pen') { if (D.pts.length > 1) placed(newMarkup('pen', D.pts), mode); requestDraw(); return; }
  const [a, b] = D.pts, sd = dist(pdf2s(a), pdf2s(b));
  if (D.type === 'calibrate') { if (sd > 3) openCalibrate(dist(a, b)); requestDraw(); return; }
  if (D.type === 'text') {
    let p2 = b;
    if (sd < 8) { const { r, u } = frameVecs(S.P.rot), fs = S.styles.text.fontSize, room = S.P.w - toView(a)[0];
      const W = room >= fs * 7 ? Math.min(fs * 18, room) : fs * 18; // near the right edge use the space that is left
      p2 = add(add(a, mul(r, W)), mul(u, -fs * 2)); }
    const m = newMarkup('text', [a, p2]); fitTextBox(m, S.P.rot); keepOnPage(m); commitMarkup(m);
    if (!S.keepTool) setTool('select');
    startEdit(m, true); return;
  }
  if (D.type === 'callout') {
    const tip = D.pts[0], s = pdf2s(D.pts[2] || D.pts[1]), ts = pdf2s(tip);
    if (dist(s, ts) < 8) { s[0] += 60; s[1] -= 50; }
    const bw = calloutW(), x0 = s[0] < ts[0] ? s[0] - bw : s[0];
    const m = newMarkup('callout', [tip, s2pdf(x0, s[1] - 6), s2pdf(x0 + bw, s[1] + 6)]);
    fitTextBox(m, S.P.rot); keepOnPage(m); commitMarkup(m);
    if (!S.keepTool) setTool('select');
    startEdit(m, true); return;
  }
  if (sd < 3) { requestDraw(); return; }
  placed(newMarkup(D.type, [a, b]), mode);
}

/* ---------------- pointer events ---------------- */
function evS(e) { const r = scroller.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
function onScrollbar(e) { const r = scroller.getBoundingClientRect(); return e.clientX - r.left > scroller.clientWidth || e.clientY - r.top > scroller.clientHeight; }
scroller.addEventListener('pointerdown', e => {
  if (!S.P || onScrollbar(e)) return;
  if (S.editingId && e.button !== 1) { commitEdit(); return; } // a click away only finishes the text; it never starts a new markup
  const s = evS(e); let p = s2pdf(...s);
  if (e.button === 1 || S.space || S.tool === 'pan') { e.preventDefault(); startPan(e); return; }
  if (e.button !== 0) return;
  scroller.setPointerCapture(e.pointerId);
  const T = S.tool;
  if (T === 'select') {
    const sel = selected();
    if (sel && sel.page === S.pageNum) {
      for (const h of handlesOf(sel)) if (Math.abs(h.s[0] - s[0]) <= 6 && Math.abs(h.s[1] - s[1]) <= 6) {
        S.drag = { kind: 'handle', h, m: sel, orig: JSON.parse(JSON.stringify(sel.pts)), start: s, moved: false }; return;
      }
    }
    const hit = hitTest(s);
    if (hit) { S.sel = hit.id; S.drag = { kind: 'move', m: hit, orig: JSON.parse(JSON.stringify(hit.pts)), start: s, startP: p, b: viewBounds(hit), moved: false }; renderProps(); highlightRow(); requestDraw(); }
    else { S.sel = null; renderProps(); highlightRow(); requestDraw(); startPan(e); }
    return;
  }
  if (T === 'count' && !onPage(toView(p))) return; // nothing to count beside the page
  p = clampPage(p);
  const D = S.draft;
  if (T === 'pen') { S.draft = { type: 'pen', pts: [p] }; return; }
  if (T === 'count') { if (!D) S.draft = { type: 'count', pts: [] }; S.draft.pts.push(p); $('#stLive').textContent = 'Count: ' + S.draft.pts.length; requestDraw(); return; }
  if (MULTI.has(T) || T === 'angle') {
    if (!D) S.draft = { type: T, pts: [p], cur: p };
    else { const q = pagePoint(p, D.pts[D.pts.length - 1], e.shiftKey); if (dist(pdf2s(q), pdf2s(D.pts[D.pts.length - 1])) > 2) D.pts.push(q); }
    if (T === 'angle' && S.draft.pts.length === 3) finishDraft();
    requestDraw(); return;
  }
  if (TWO_PT.has(T)) {
    if (D && D.click) { // second click of click-click mode
      if (T === 'callout') D.pts[2] = p; else D.pts[1] = pagePoint(p, D.pts[0], e.shiftKey, BOXY.has(T));
      finishDraft(); return;
    }
    S.draft = { type: T, pts: T === 'callout' ? [p, p, p] : [p, p], start: s, moved: false, click: false };
    requestDraw();
  }
});
function startPan(e) { S.drag = { kind: 'pan', x: e.clientX, y: e.clientY, sl: scroller.scrollLeft, st: scroller.scrollTop }; scroller.setPointerCapture(e.pointerId); scroller.style.cursor = 'grabbing'; }
scroller.addEventListener('pointermove', e => {
  if (!S.P) return;
  const s = evS(e), p = s2pdf(...s); S.cursorS = s;
  updateCursorReadout(p);
  const G = S.drag;
  if (G) {
    if (G.kind === 'pan') { scroller.scrollLeft = G.sl - (e.clientX - G.x); scroller.scrollTop = G.st - (e.clientY - G.y); return; }
    if (!G.moved && dist(s, G.start) < 3) return;
    if (!G.moved) { pushUndo(); G.moved = true; }
    const m = G.m;
    if (G.kind === 'move') {
      const d = limitMove(G.b, sub(p, G.startP)); m.pts = G.orig.map(q => add(q, d));
    } else if (G.kind === 'handle') {
      const h = G.h;
      if (h.kind === 'pt') { const prev = h.i > 0 ? m.pts[h.i - 1] : (m.pts.length > 1 ? m.pts[1] : null); m.pts[h.i] = pagePoint(p, prev, e.shiftKey); }
      else {
        const i0 = m.type === 'callout' ? 1 : 0, r = screenRect(G.orig[i0], G.orig[i0 + 1]), opp = r.corners[(h.i + 2) % 4];
        let t = s;
        if (m.type === 'image' && !e.shiftKey) { // keep the picture's proportions; Shift resizes freely
          const ar = (r.x1 - r.x0) / Math.max(1e-6, r.y1 - r.y0); let dx = s[0] - opp[0], dy = s[1] - opp[1];
          if (Math.abs(dx) / ar > Math.abs(dy)) dy = Math.sign(dy || 1) * Math.abs(dx) / ar; else dx = Math.sign(dx || 1) * Math.abs(dy) * ar;
          t = [opp[0] + dx, opp[1] + dy];
        }
        const fixed = s2pdf(opp[0], opp[1]), to = s2pdf(t[0], t[1]);
        m.pts[i0] = fixed; m.pts[i0 + 1] = m.type === 'image' && !e.shiftKey ? clampFrom(fixed, to) : clampPage(to);
        if (m.type === 'text' || m.type === 'callout') { fitTextBox(m, S.P.rot); keepOnPage(m); }
      }
    }
    m.modified = new Date().toISOString();
    requestDraw(); return;
  }
  const D = S.draft;
  if (!D) { if (S.tool === 'select') scroller.style.cursor = hitTest(s) ? 'move' : 'default'; return; }
  if (D.type === 'pen') { const q = clampPage(p); if (dist(pdf2s(D.pts[D.pts.length - 1]), pdf2s(q)) > 1.5) D.pts.push(q); requestDraw(); return; }
  if (MULTI.has(D.type) || D.type === 'angle') { D.cur = pagePoint(p, D.pts[D.pts.length - 1], e.shiftKey); requestDraw(); return; }
  if (D.type === 'count') return;
  if (TWO_PT.has(D.type)) {
    if (!D.click && !D.moved && dist(s, D.start) > 4) D.moved = true;
    if (D.type === 'callout') D.pts[2] = clampPage(p);
    else D.pts[1] = pagePoint(p, D.pts[0], e.shiftKey, BOXY.has(D.type) && D.type !== 'text');
    if (D.type === 'calibrate' || D.type === 'length') { const sc = scaleOf(S.pageNum); $('#stLive').textContent = D.type === 'calibrate' ? 'Paper length: ' + (dist(D.pts[0], D.pts[1]) / 72).toFixed(3) + ' in' : ''; }
    requestDraw();
  }
});
scroller.addEventListener('pointerup', e => {
  const G = S.drag;
  if (G) {
    S.drag = null; updateCursor();
    if (G.kind !== 'pan' && G.moved) { setDirty(); renderProps(); renderList(); }
    return;
  }
  const D = S.draft; if (!D) return;
  if (D.type === 'pen') { finishDraft(); return; }
  if (TWO_PT.has(D.type) && !D.click) {
    if (!D.moved && (D.type === 'text' || D.type === 'callout')) { // a plain click on existing text edits it
      const t = textAt(D.start); if (t) { S.draft = null; startEdit(t); return; }
    }
    if (D.moved) finishDraft();
    else if (D.type === 'text') finishDraft();
    else D.click = true; // click-click mode: wait for second click
  }
});
// the text box opens during the press; stop the browser from then taking the keyboard focus away from it
scroller.addEventListener('mousedown', e => { if (S.editingId) e.preventDefault(); });
scroller.addEventListener('dblclick', e => {
  if (!S.P) return;
  const D = S.draft;
  if (D && MULTI.has(D.type)) {
    // the second click of a double-click already added a point; drop near-duplicates
    while (D.pts.length > 1 && dist(pdf2s(D.pts[D.pts.length - 1]), pdf2s(D.pts[D.pts.length - 2])) < 4) D.pts.pop();
    finishDraft(); return;
  }
  if (S.tool === 'select') { const m = hitTest(evS(e)); if (m && (m.type === 'text' || m.type === 'callout')) { S.sel = m.id; startEdit(m); } }
});
let wheelAnchor = null;
scroller.addEventListener('wheel', e => {
  if (!S.P) return;
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault(); const s = evS(e), now = Date.now();
    // during one continuous zoom gesture keep the same anchor point, so whole-pixel scroll rounding can't make it drift
    if (!wheelAnchor || now - wheelAnchor.t > 350 || Math.abs(s[0] - wheelAnchor.s[0]) > 2 || Math.abs(s[1] - wheelAnchor.s[1]) > 2) wheelAnchor = { p: s2pdf(s[0], s[1]), s };
    wheelAnchor.t = now;
    setZoom(S.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), s[0], s[1], false, wheelAnchor.p);
  }
}, { passive: false });
scroller.addEventListener('scroll', () => { updateOrigin(); requestDraw(); scheduleHires(); });
scroller.addEventListener('contextmenu', e => { if (S.draft) { e.preventDefault(); finishDraft(MULTI.has(S.draft.type) || S.draft.type === 'count' ? 'commit' : 'cancel'); } });
function updateCursorReadout() { }

/* ---------------- text editing ---------------- */
function editBoxFrame(m) { const i = m.type === 'callout' ? 1 : 0; return boxFrame(m.pts[i], m.pts[i + 1], S.P.rot); }
function textAt(s) { // topmost text box or callout box under a screen point
  for (let i = S.markups.length - 1; i >= 0; i--) {
    const m = S.markups[i]; if (m.page !== S.pageNum || (m.type !== 'text' && m.type !== 'callout')) continue;
    const k = m.type === 'callout' ? 1 : 0, r = screenRect(m.pts[k], m.pts[k + 1]);
    if (s[0] >= r.x0 - 2 && s[0] <= r.x1 + 2 && s[1] >= r.y0 - 2 && s[1] <= r.y1 + 2) return m;
  }
  return null;
}
/* While text is being edited its markup is the selected one, so the Properties panel shows its font,
   colour and border and changes them live. Typing and style changes in one session are one undo step. */
function startEdit(m, isNew) {
  if (m.page !== S.pageNum) return;
  if (S.editingId) commitEdit();
  S.editSnap = isNew ? null : snapshot();
  S.sel = m.id; S.editingId = m.id; S.editingNew = !!isNew; S.editOrig = m.text || '';
  editor.value = m.text || ''; editor.style.display = 'block';
  positionEditor(); requestDraw();
  renderProps(); highlightRow();
  focusEditor(); if (!isNew) editor.select();
}
function focusEditor() { if (S.editingId) editor.focus({ preventScroll: true }); }
function positionEditor() {
  const m = S.markups.find(x => x.id === S.editingId); if (!m) return;
  const f = editBoxFrame(m), z = S.zoom, bl = pdf2s(f.o), pad = textPad(m.style.fontSize) * z;
  Object.assign(editor.style, {
    left: bl[0] + 'px', top: (bl[1] - f.H * z) + 'px', width: Math.max(40, f.W * z) + 'px',
    minHeight: f.H * z + 'px', height: 'auto', fontSize: m.style.fontSize * z + 'px', padding: pad + 'px', color: m.style.color
  });
  editor.style.height = Math.max(f.H * z, editor.scrollHeight) + 'px';
}
editor.addEventListener('input', () => {
  const m = S.markups.find(x => x.id === S.editingId); if (!m) return;
  m.text = editor.value; fitTextBox(m, S.P.rot); keepOnPage(m); setDirty(); requestDraw();
  const pt = $('#props textarea[data-k=text]'); if (pt) pt.value = m.text;
});
editor.addEventListener('keydown', e => {
  if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); commitEdit(); }
  else if (e.key === 'Tab') { e.preventDefault(); const f = $('#props input[data-k=fontSize]'); if (f) { f.focus(); f.select(); } }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.shiftKey ? saveAs() : save(); }
  e.stopPropagation();
});
// Editing ends on purpose only: Esc, Ctrl+Enter, a click away, another tool, page or command. Using the
// Properties panel, the zoom controls or another window does not end it. (#scroller, #tools and #viewbar
// finish the edit themselves when they need to.)
document.addEventListener('pointerdown', e => {
  if (S.editingId && !e.target.closest('#editor, #props, #scroller, #tools, #viewbar, #menu')) commitEdit();
}, true);
function commitEdit() {
  const id = S.editingId; if (!id) return;
  S.editingId = null; if (document.activeElement === editor) editor.blur(); editor.style.display = 'none';
  const m = S.markups.find(x => x.id === id); if (!m) return;
  const txt = editor.value;
  const snap = S.editSnap; S.editSnap = null;
  const pushSnap = () => { S.undo.push(snap); if (S.undo.length > 300) S.undo.shift(); S.redo = []; };
  if (S.tool !== 'select') S.sel = null; // the tool stays active, so the panel goes back to its defaults
  if (!txt.trim() && m.type === 'text') { // empty text box: remove it
    if (S.editingNew) S.undo.pop(); else pushSnap();
    S.markups = S.markups.filter(x => x !== m); S.sel = null; setDirty(S.undo.length > 0 || S.dirty); refreshAll(); return;
  }
  m.text = txt;
  const changed = S.editingNew || (snap && JSON.stringify(JSON.parse(snap).m.find(x => x.id === id)) !== JSON.stringify(m));
  if (changed) { if (!S.editingNew) pushSnap(); m.modified = new Date().toISOString(); fitTextBox(m, S.P.rot); keepOnPage(m); setDirty(); }
  refreshAll();
}

/* ---------------- keyboard ---------------- */
document.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  if ($('#busy').classList.contains('show')) { e.preventDefault(); return; } // ignore keys while a save or page operation runs
  if (e.key === 'Escape' && $('#modalWrap').classList.contains('show')) { e.preventDefault(); closeModal(); return; }
  if (tag === 'input' && e.target.type === 'file') e.target.blur(); // hidden file pickers can keep focus after a dialog closes
  else if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const inProps = S.editingId && e.target.closest('#props');
    if (inProps && (e.key === 'Escape' || (e.key === 'Enter' && tag === 'input'))) { e.preventDefault(); e.target.blur(); focusEditor(); } // back to typing
    else if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (S.editingId && !$('#modalWrap').classList.contains('show')) { // the keyboard belongs to the open text box
    if (e.key === 'Escape') { e.preventDefault(); commitEdit(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.shiftKey ? saveAs() : save(); }
    else focusEditor(); // the character itself then goes into the text
    return;
  }
  if ($('#modalWrap').classList.contains('show')) { if (e.key === 'Escape') closeModal(); return; }
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (ctrl && k === 'o') { e.preventDefault(); openDialog(); return; }
  if (ctrl && k === 's') { e.preventDefault(); if (S.pdf) (e.shiftKey ? saveAs() : save()); return; }
  if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
  if (ctrl && k === 'y') { e.preventDefault(); doRedo(); return; }
  if (ctrl && (k === '=' || k === '+')) { e.preventDefault(); zoomBy(1); return; }
  if (ctrl && k === '-') { e.preventDefault(); zoomBy(-1); return; }
  if (ctrl && k === '0') { e.preventDefault(); fitTo('page'); return; }
  if (ctrl && k === '1') { e.preventDefault(); if (S.P) setZoom(100 / ZOOM_PCT); return; }
  if (ctrl && k === '2') { e.preventDefault(); fitTo('width'); return; }
  if (ctrl && k === 'g') { e.preventDefault(); if (S.P) { $('#pageInput').focus(); $('#pageInput').select(); } return; }
  if (ctrl && k === 'n') { e.preventDefault(); openNewDocDialog(); return; }
  if (ctrl && e.shiftKey && k === 'v') { e.preventDefault(); S.pasteAsPage = Date.now(); pasteClipboardAsPage(); return; } // browsers treat Ctrl+Shift+V as plain-text paste, so read the picture directly
  if (ctrl && k === 'd') { e.preventDefault(); const m0 = selected(); if (m0) { const m = JSON.parse(JSON.stringify(m0)); m.id = uid(); const off = 14 / S.zoom; m.pts = m.pts.map(q => [q[0] + off, q[1] - off]); keepOnPage(m); commitMarkup(m); S.sel = m.id; refreshAll(); } return; }
  if (ctrl) return;
  if (e.key === ' ') { if (!S.space) { S.space = true; updateCursor(); } e.preventDefault(); return; }
  if (e.key === 'Escape') { if (S.draft) { finishDraft('cancel'); } else if (S.sel) { S.sel = null; refreshAll(); } else if (S.tool !== 'select') setTool('select'); return; }
  if (e.key === 'Enter') { e.preventDefault(); if (S.draft) finishDraft(); else { const m = selected(); if (m && (m.type === 'text' || m.type === 'callout')) startEdit(m); } return; }
  if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    if (S.draft && (MULTI.has(S.draft.type) || S.draft.type === 'count' || S.draft.type === 'angle')) { S.draft.pts.pop(); if (!S.draft.pts.length) S.draft = null; requestDraw(); return; }
    deleteSelected(); return;
  }
  if (e.key === 'PageDown') { e.preventDefault(); gotoPage(navBase() + 1); return; }
  if (e.key === 'PageUp') { e.preventDefault(); gotoPage(navBase() - 1); return; }
  if (e.key === 'Home') { gotoPage(1); return; }
  if (e.key === 'End') { gotoPage(S.numPages); return; }
  if (e.key === '?') { showHelp(); return; }
  if (S.sel && e.key.startsWith('Arrow')) {
    e.preventDefault(); const m = selected(); const step = (e.shiftKey ? 10 : 1) / S.zoom;
    const ds = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    const a = s2pdf(0, 0), b = s2pdf(ds[0] * S.zoom, ds[1] * S.zoom), d = limitMove(viewBounds(m), sub(b, a));
    if (Math.hypot(d[0], d[1]) < 1e-6) return; // already at the edge of the page
    pushUndo(); m.pts = m.pts.map(q => add(q, d)); refreshAll(); return;
  }
  if (k === 'w' && S.P) { fitTo('width'); return; }
  if (k === 'f' && S.P) { fitTo('page'); return; }
  const t = TOOLS.find(t => t.key === k); if (t) setTool(t.id);
});
document.addEventListener('keyup', e => { if (e.key === ' ') { S.space = false; updateCursor(); } });
// keys released while the window is in the background never send keyup; don't leave Space-pan stuck on
window.addEventListener('blur', () => { if (S.space) { S.space = false; updateCursor(); } });
scroller.addEventListener('pointercancel', () => { if (S.drag) { const G = S.drag; S.drag = null; updateCursor(); if (G.kind !== 'pan' && G.moved) { setDirty(); refreshAll(); } } });
function deleteSelected() {
  const id = S.sel; if (S.editingId) commitEdit();
  const m = S.markups.find(x => x.id === id); if (!m) return; pushUndo(); S.markups = S.markups.filter(x => x !== m); S.sel = null; refreshAll(); }

/* ---------------- properties panel ---------------- */
let propUndoPushed = false;
function renderProps() {
  const box = $('#props'), m = selected();
  const type = m ? m.type : S.tool;
  if (!m && (type === 'select' || type === 'pan')) {
    const sc = S.P ? scaleOf(S.pageNum) : null;
    box.innerHTML = `<h3>Properties</h3><div class="target">Nothing selected</div>
      <div class="hint">Pick a tool above to draw, or click a markup to edit it.</div>
      ${sc ? `<div class="valuebox"><small>Page ${S.pageNum} scale</small>${sc.none ? 'Not set' : esc(sc.label)}</div><button class="btn" id="pScale">Set scale…</button>` : ''}
      <div class="hint">Tip: Calibrate (K) from a known dimension is the most reliable way to set scale, especially for half-size or re-plotted sheets.</div>`;
    const b = $('#pScale'); if (b) b.onclick = openScaleDialog;
    return;
  }
  if (type === 'calibrate') { box.innerHTML = `<h3>Calibrate</h3><div class="target">Set scale from a known length</div><div class="hint">${HINTS.calibrate}. You'll then type the real length, e.g. <b>24'-6"</b>, <b>7.5 m</b> or <b>3600 mm</b>.</div>`; return; }
  const st = m ? m.style : S.styles[type];
  const has = {
    color: type !== 'highlight', fill: ['rect', 'ellipse', 'cloud', 'text', 'callout', 'area', 'perimeter', 'highlight', 'count'].includes(type),
    width: type !== 'highlight', dash: !['pen', 'count', 'highlight'].includes(type),
    font: ['text', 'callout', ...MEASURES].includes(type)
  };
  const meas = m && MEASURES.has(type) ? measure(m) : null;
  let h = `<h3>${m ? 'Selected' : 'Tool defaults'}</h3><div class="target">${TYPE_LABEL[type] || type}</div>`;
  if (meas) h += `<div class="valuebox"><small>${TYPE_LABEL[type]}</small>${esc(meas.text)}</div>`;
  if (has.color) h += `<div class="prow"><label>${type === 'text' ? 'Text / border' : 'Color'}</label><input type="color" data-k="color" value="${st.color}"></div><div class="swatches">${SWATCHES.map(c => `<span class="sw" data-c="${c}" style="background:${c}"></span>`).join('')}</div>`;
  if (has.fill) h += `<div class="prow"><label><input type="checkbox" data-k="hasFill" ${st.fill ? 'checked' : ''}> Fill</label><input type="color" data-k="fill" value="${st.fill || '#ffffff'}" ${st.fill ? '' : 'disabled'}></div>
    <div class="prow"><label>Fill opacity</label><input type="range" min="0.05" max="1" step="0.05" data-k="fillOpacity" value="${st.fillOpacity}"></div>`;
  if (has.width) h += `<div class="prow"><label>${type === 'text' ? 'Border (pt)' : 'Line width (pt)'}</label><input type="number" min="0" max="20" step="0.25" data-k="width" value="${st.width}"></div>`;
  if (has.dash) h += `<div class="prow"><label><input type="checkbox" data-k="dash" ${st.dash ? 'checked' : ''}> Dashed</label></div>`;
  h += `<div class="prow"><label>Opacity</label><input type="range" min="0.1" max="1" step="0.05" data-k="opacity" value="${st.opacity}"></div>`;
  if (has.font) h += `<div class="prow"><label>Font size (pt)</label><input type="number" min="4" max="96" step="1" data-k="fontSize" value="${st.fontSize}"></div>`;
  if (m) {
    h += `<div class="pcol"><label>Subject</label><input type="text" data-k="subject" value="${esc(m.subject || '')}"></div>`;
    if (m.type !== 'text' && m.type !== 'callout') h += `<div class="pcol"><label>Comment</label><textarea data-k="comment">${esc(m.comment || '')}</textarea></div>`;
    else h += `<div class="pcol"><label>Text</label><textarea data-k="text">${esc(m.text || '')}</textarea></div>`;
    h += `<div class="hint">Page ${m.page} · ${esc(m.author || '')}<br>${new Date(m.modified || m.created).toLocaleString()}</div>
      <div style="display:flex;gap:6px;margin-top:10px"><button class="btn" id="pDefault" title="Use this style for new ${TYPE_LABEL[type]} markups">Set as default</button><button class="btn" id="pDelete" style="color:var(--danger)">Delete</button></div>`;
  } else h += `<div class="hint">${HINTS[type] || (MULTI.has(type) ? HINTS.multi : HINTS.two)}</div>`;
  box.innerHTML = h;
  box.querySelectorAll('[data-k]').forEach(inp => {
    inp.addEventListener('focus', () => { propUndoPushed = false; });
    const ev = inp.type === 'checkbox' || inp.type === 'color' ? 'input' : 'input';
    inp.addEventListener(ev, () => applyProp(inp.dataset.k, inp.type === 'checkbox' ? inp.checked : inp.value));
    inp.addEventListener('change', () => { propUndoPushed = false; if (inp.type === 'checkbox') renderProps(); renderList(); if (/checkbox|color|range/.test(inp.type)) focusEditor(); });
  });
  box.querySelectorAll('.sw').forEach(sw => sw.onclick = () => { propUndoPushed = false; applyProp('color', sw.dataset.c); propUndoPushed = false; renderProps(); focusEditor(); });
  const pd = $('#pDelete'); if (pd) pd.onclick = deleteSelected;
  const pf = $('#pDefault'); if (pf) pf.onclick = () => { S.styles[m.type] = Object.assign({}, m.style); LS.set('styles', S.styles); toast('New ' + TYPE_LABEL[m.type] + ' markups will use this style.'); focusEditor(); };
}
function applyProp(k, v) {
  const m = selected();
  const editing = m && S.editingId === m.id; // an open text box records its own single undo step
  if (m && !editing && !propUndoPushed) { pushUndo(); propUndoPushed = true; }
  const st = m ? m.style : S.styles[S.tool];
  if (!st && !m) return;
  if (k === 'subject' || k === 'comment') { m[k] = v; m.modified = new Date().toISOString(); scheduleList(); return; }
  if (k === 'text') { m.text = v; if (editing) editor.value = v; setDirty(); fitTextBox(m, S.P.rot); keepOnPage(m); m.modified = new Date().toISOString(); requestDraw(); scheduleList(); return; }
  if (k === 'hasFill') { if (!v) { if (st.fill) st._lastFill = st.fill; st.fill = null; } else st.fill = st._lastFill || (m ? DEFAULT_STYLES[m.type].fill : DEFAULT_STYLES[S.tool].fill) || '#ffffff'; }
  else if (k === 'fill') { st.fill = v; st._lastFill = v; }
  else if (k === 'color') { st.color = v; const ci = $('#props input[data-k=color]'); if (ci) ci.value = v; }
  else if (k === 'dash') st.dash = !!v;
  else {
    const n = parseFloat(v); if (!isFinite(n)) return;
    const lim = { width: [0, 50], fontSize: [2, 300], opacity: [0.05, 1], fillOpacity: [0, 1] }[k] || [-1e9, 1e9];
    st[k] = clamp(n, lim[0], lim[1]);
  }
  if (m) { m.modified = new Date().toISOString(); if ((k === 'fontSize') && (m.type === 'text' || m.type === 'callout')) { fitTextBox(m, S.P.rot); keepOnPage(m); } setDirty(); }
  else LS.set('styles', S.styles);
  requestDraw(); scheduleList();
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------------- markups list ---------------- */
let listTimer = null;
function scheduleList() { clearTimeout(listTimer); listTimer = setTimeout(renderList, 150); }
function filteredMarkups() {
  const f = $('#listFilter').value, t = $('#listType').value;
  return S.markups.filter(m => (f === 'all' || m.page === S.pageNum) && (!t || m.type === t));
}
function renderList() {
  const types = [...new Set(S.markups.map(m => m.type))];
  const sel = $('#listType'), cur = sel.value;
  sel.innerHTML = '<option value="">All types</option>' + types.map(t => `<option value="${t}">${TYPE_LABEL[t]}</option>`).join('');
  sel.value = types.includes(cur) ? cur : '';
  const rows = filteredMarkups().slice().sort((a, b) => a.page - b.page);
  if (!S.markups.length) { $('#listBody').innerHTML = `<div style="padding:14px;color:var(--muted)">No markups yet.</div>`; $('#totals').innerHTML = ''; return; }
  let h = '<table><thead><tr><th>Page</th><th>Type</th><th>Subject</th><th>Measurement</th><th>Text / comment</th><th>Author</th><th>Modified</th></tr></thead><tbody>';
  for (const m of rows) {
    const ms = MEASURES.has(m.type) ? measure(m) : null;
    h += `<tr data-id="${m.id}" class="${m.id === S.sel ? 'on' : ''}"><td>${m.page}</td><td><span class="dot" style="background:${m.style.color}"></span>${TYPE_LABEL[m.type]}</td><td>${esc(m.subject || '')}</td><td class="num">${ms ? esc(ms.text) : ''}</td><td class="wrap">${esc((m.type === 'text' || m.type === 'callout' ? m.text : m.comment) || '')}</td><td>${esc(m.author || '')}</td><td>${new Date(m.modified || m.created).toLocaleDateString()}</td></tr>`;
  }
  h += '</tbody></table>';
  $('#listBody').innerHTML = h;
  $('#listBody').querySelectorAll('tbody tr').forEach(tr => tr.onclick = async () => {
    const m = S.markups.find(x => x.id === tr.dataset.id); if (!m) return;
    if (m.page !== S.pageNum) await gotoPage(m.page);
    setTool('select'); S.sel = m.id;
    if (m.page === S.pageNum && isOffPage(m)) { pushUndo(); keepOnPage(m); toast('This markup was off the page, so it was moved back. Ctrl+Z to undo.', 5000); }
    scrollToMarkup(m); refreshAll();
  });
  // totals per type (summed in real units, so mixed-scale pages add correctly)
  const tot = {};
  for (const m of rows) { const ms = MEASURES.has(m.type) ? measure(m) : null; if (!ms) continue; (tot[m.type] = tot[m.type] || { n: 0, v: 0, unscaled: false }); tot[m.type].n++; tot[m.type].v += ms.value; if (scaleOf(m.page).none) tot[m.type].unscaled = true; }
  const fsc = S.scales[S.pageNum] || Object.values(S.scales)[0] || NO_SCALE;
  const parts = Object.entries(tot).map(([t, o]) => {
    let v = t === 'area' ? fmtArea(o.v, fsc) : t === 'count' ? o.v : t === 'angle' ? null : fmtLen(o.v, fsc);
    return v == null ? null : `${TYPE_LABEL[t]} (${o.n}): <b>${esc(v)}</b>${o.unscaled ? ' ⚠ includes unscaled pages' : ''}`;
  }).filter(Boolean);
  $('#totals').innerHTML = parts.length ? 'Totals — ' + parts.join(' &nbsp;·&nbsp; ') : `${rows.length} markup${rows.length === 1 ? '' : 's'}`;
}
function highlightRow() {
  const lb = $('#listBody'); lb.querySelectorAll('tbody tr').forEach(tr => tr.classList.toggle('on', tr.dataset.id === S.sel));
  const on = lb.querySelector('tr.on'); if (!on) return; // scroll only the list itself, never the window
  const head = lb.querySelector('thead'), hh = head ? head.offsetHeight : 0, top = on.offsetTop, bot = top + on.offsetHeight;
  if (top - hh < lb.scrollTop) lb.scrollTop = top - hh; else if (bot > lb.scrollTop + lb.clientHeight) lb.scrollTop = bot - lb.clientHeight;
}
// the app fills the window; if anything ever scrolls the page body, put it back so clicks land where drawn
document.body.addEventListener('scroll', () => { if (document.body.scrollTop || document.body.scrollLeft) { document.body.scrollTop = 0; document.body.scrollLeft = 0; } });
window.addEventListener('scroll', () => { if (window.scrollY || window.scrollX) window.scrollTo(0, 0); });
function scrollToMarkup(m) {
  updateOrigin(); const b = screenBounds(m), vw = scroller.clientWidth, vh = scroller.clientHeight;
  if (b.x0 < 0 || b.x1 > vw || b.y0 < 0 || b.y1 > vh) { scroller.scrollLeft += (b.x0 + b.x1) / 2 - vw / 2; scroller.scrollTop += (b.y0 + b.y1) / 2 - vh / 2; updateOrigin(); }
}
function exportCsv() {
  const rows = [['Page', 'Type', 'Subject', 'Measurement', 'Value', 'Unit', 'Scale', 'Text/Comment', 'Author', 'Created', 'Modified']];
  for (const m of filteredMarkups().slice().sort((a, b) => a.page - b.page)) {
    const ms = MEASURES.has(m.type) ? measure(m) : null, sc = scaleOf(m.page);
    let val = '', unit = '';
    if (ms) {
      if (ms.kind === 'len') [val, unit] = lenNumeric(ms.value, sc);
      else if (ms.kind === 'area') { const [u, f] = areaUnit(sc); val = ms.value * f; unit = u; }
      else if (ms.kind === 'count') { val = ms.value; unit = 'ea'; }
      else if (ms.kind === 'angle') { val = ms.value; unit = 'deg'; }
      if (typeof val === 'number') val = Math.round(val * 10000) / 10000;
    }
    rows.push([m.page, TYPE_LABEL[m.type], m.subject || '', ms ? ms.text : '', val, unit, sc.none ? 'not set' : sc.label, (m.type === 'text' || m.type === 'callout' ? m.text : m.comment) || '', m.author || '', m.created || '', m.modified || '']);
  }
  const csv = '﻿' + rows.map(r => r.map(c => { c = String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(',')).join('\r\n');
  download(new Blob([csv], { type: 'text/csv' }), (S.fileName || 'markups').replace(/\.pdf$/i, '') + '_markups.csv');
}

/* ---------------- scale dialogs ---------------- */
function updateScaleBtn() {
  const b = $('#scaleBtn'); if (!S.P) { b.textContent = 'Scale: not set'; return; }
  const sc = scaleOf(S.pageNum); b.classList.toggle('none', !!sc.none);
  b.textContent = 'Scale: ' + (sc.none ? 'not set' : sc.label);
}
function unitOptions(sel) { return Object.entries(UNITS).map(([k, u]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${u.label}</option>`).join(''); }
function precOptions(unit, sel) { const u = UNITS[unit]; return u.prec.map(p => `<option value="${p}" ${p === sel ? 'selected' : ''}>${u.precLabel(p)}</option>`).join(''); }
function openScaleDialog() {
  if (!S.P) return;
  const cur = S.scales[S.pageNum];
  let presetHtml = '<option value="">— choose —</option>';
  PRESETS.forEach(([g, list]) => { presetHtml += `<optgroup label="${g}">` + list.map(([lab, r, u]) => `<option value="${r}|${u || 'ft-in'}|${esc(lab)}" ${cur && cur.label === lab ? 'selected' : ''}>${esc(lab)}</option>`).join('') + '</optgroup>'; });
  const unit = cur ? cur.unit : 'ft-in';
  modal(`<h2>Scale — page ${S.pageNum}</h2>
    <div class="row"><label>Preset scale</label><select id="mPreset">${presetHtml}</select></div>
    <div class="note">Presets assume the PDF is at its original plotted sheet size. For half-size or re-scaled sets, use <b>Calibrate</b> instead.</div>
    <div class="row"><label>Display units</label><select id="mUnit">${unitOptions(unit)}</select></div>
    <div class="row"><label>Precision</label><select id="mPrec">${precOptions(unit, cur ? cur.prec : UNITS[unit].def)}</select></div>
    <div class="row"><label></label><label style="width:auto"><input type="checkbox" id="mAll"> Apply to all ${S.numPages} pages</label></div>
    <div class="err" id="mErr"></div>
    <div class="actions">${cur ? '<button class="btn" id="mClear">Remove scale</button>' : ''}<button class="btn" id="mCal">Calibrate instead…</button><div class="grow"></div><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Apply</button></div>`);
  $('#mPreset').onchange = () => { const v = $('#mPreset').value; if (!v) return; const u = v.split('|')[1]; $('#mUnit').value = u; $('#mPrec').innerHTML = precOptions(u, UNITS[u].def); };
  $('#mUnit').onchange = () => { const u = $('#mUnit').value; $('#mPrec').innerHTML = precOptions(u, UNITS[u].def); };
  $('#mCancel').onclick = closeModal;
  $('#mCal').onclick = () => { closeModal(); setTool('calibrate'); };
  if ($('#mClear')) $('#mClear').onclick = () => { pushUndo(); if ($('#mAll').checked) S.scales = {}; else delete S.scales[S.pageNum]; closeModal(); refreshAll(); };
  $('#mOk').onclick = () => {
    const v = $('#mPreset').value, unit = $('#mUnit').value, prec = +$('#mPrec').value;
    let sc;
    if (v) { const [r, , lab] = v.split('|'); sc = { mpp: +r * PT_M, label: lab, unit, prec }; }
    else if (cur) sc = Object.assign({}, cur, { unit, prec });
    else { $('#mErr').textContent = 'Choose a preset scale, or use Calibrate.'; return; }
    applyScale(sc, $('#mAll').checked); closeModal();
  };
}
function applyScale(sc, all) {
  pushUndo();
  if (all) for (let i = 1; i <= S.numPages; i++) S.scales[i] = Object.assign({}, sc); else S.scales[S.pageNum] = sc;
  refreshAll(); toast('Scale set: ' + sc.label + (all ? ' (all pages)' : ' (page ' + S.pageNum + ')'));
}
function openCalibrate(ptLen) {
  const cur = S.scales[S.pageNum], unit = cur ? cur.unit : 'ft-in';
  modal(`<h2>Calibrate page ${S.pageNum}</h2>
    <div class="note">The line you drew is ${(ptLen / 72).toFixed(3)}" on paper. What is its real length?</div>
    <div class="row"><label>Real length</label><input type="text" id="cLen" placeholder="e.g. 24'-6&quot;  or  7.5 m  or  3600 mm"><select id="cU" style="flex:none;width:80px"><option value="ft">ft</option><option value="in">in</option><option value="m">m</option><option value="mm">mm</option></select></div>
    <div class="note">Feet-inches like <b>12'-6 1/2"</b> work directly. A plain number uses the unit on the right.</div>
    <div class="row"><label>Display units</label><select id="mUnit">${unitOptions(unit)}</select></div>
    <div class="row"><label>Precision</label><select id="mPrec">${precOptions(unit, cur ? cur.prec : UNITS[unit].def)}</select></div>
    <div class="row"><label></label><label style="width:auto"><input type="checkbox" id="mAll"> Apply to all ${S.numPages} pages</label></div>
    <div class="err" id="mErr"></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Set scale</button></div>`);
  $('#cU').value = (unit === 'm' || unit === 'mm') ? unit : 'ft';
  $('#mUnit').onchange = () => { const u = $('#mUnit').value; $('#mPrec').innerHTML = precOptions(u, UNITS[u].def); };
  $('#mCancel').onclick = () => { closeModal(); };
  const ok = () => {
    const meters = parseLength($('#cLen').value, $('#cU').value);
    if (!(meters > 0)) { $('#mErr').textContent = 'Enter a length such as 24\'-6", 25.5, 7.5 m or 3600 mm.'; return; }
    const unit = $('#mUnit').value, mpp = meters / ptLen;
    applyScale({ mpp, unit, prec: +$('#mPrec').value, label: 'Calibrated ' + describeRatio(mpp, unit) }, $('#mAll').checked);
    closeModal(); setTool('length');
  };
  $('#mOk').onclick = ok; $('#cLen').onkeydown = e => { if (e.key === 'Enter') ok(); };
  setTimeout(() => $('#cLen').focus(), 30);
}

/* ---------------- modal / toast / busy ---------------- */
let modalOnClose = null;
function modal(html, onClose) { $('#modal').className = ''; $('#modal').innerHTML = html; $('#modalWrap').classList.add('show'); modalOnClose = onClose || null; }
function closeModal() { $('#modalWrap').classList.remove('show'); requestDraw(); const f = modalOnClose; modalOnClose = null; if (f) f(); }
function askPassword(name, wrong) {
  return new Promise(res => {
    let done = false; const finish = v => { if (done) return; done = true; modalOnClose = null; closeModal(); res(v); };
    modal(`<h2>Password required</h2><div class="note">${esc(name)} is password-protected. Enter its password to open it.</div>
      <div class="row"><label>Password</label><input type="password" id="pwIn" autocomplete="off"></div>
      <div class="err">${wrong ? 'That password is not correct. Try again.' : ''}</div>
      <div class="note">Protected PDFs can be viewed, measured and marked up, but not saved, because the PDF library used for saving cannot write encrypted files.</div>
      <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Open</button></div>`, () => finish(null));
    $('#mCancel').onclick = () => finish(null); $('#mOk').onclick = () => finish($('#pwIn').value);
    $('#pwIn').onkeydown = e => { if (e.key === 'Enter') finish($('#pwIn').value); };
    setTimeout(() => $('#pwIn').focus(), 30);
  });
}
$('#modalWrap').addEventListener('pointerdown', e => { if (e.target.id === 'modalWrap') closeModal(); });
let toastT = null;
function toast(msg, ms = 2800) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', ms); }
function busy(msg) { $('#busy').classList.toggle('show', !!msg); if (msg) $('#busyText').textContent = msg; }
function showHelp() {
  const keys = TOOLS.map(t => `<tr><td><kbd>${t.key.toUpperCase()}</kbd></td><td>${t.label}</td></tr>`).join('');
  modal(`<h2>Keyboard shortcuts</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
    <table>${keys}</table>
    <table>
      <tr><td><kbd>Ctrl</kbd>+<kbd>O</kbd></td><td>Open</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>Save</td></tr>
      <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Y</kbd></td><td>Undo / redo</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>C</kbd> / <kbd>V</kbd></td><td>Copy / paste markup, or paste a screenshot</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd></td><td>Paste screenshot as a new page</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>N</kbd></td><td>New blank PDF (desktop app)</td></tr>
      <tr><td><kbd>Ctrl</kbd>+<kbd>D</kbd></td><td>Duplicate</td></tr><tr><td><kbd>Del</kbd></td><td>Delete selected</td></tr>
      <tr><td><kbd>Shift</kbd></td><td>Snap to 45° / square</td></tr><tr><td><kbd>Enter</kbd></td><td>Finish polyline, area, count</td></tr>
      <tr><td><kbd>Esc</kbd></td><td>Cancel / deselect</td></tr><tr><td><kbd>Space</kbd>+drag</td><td>Pan (any tool)</td></tr>
      <tr><td>Middle drag</td><td>Pan</td></tr><tr><td><kbd>Ctrl</kbd>+wheel</td><td>Zoom at cursor</td></tr>
      <tr><td><kbd>Ctrl</kbd>+<kbd>2</kbd> / <kbd>0</kbd></td><td>Fit width / fit page</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>1</kbd></td><td>Actual size (100%)</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>G</kbd></td><td>Go to page</td></tr><tr><td><kbd>PgUp</kbd> <kbd>PgDn</kbd> <kbd>Home</kbd> <kbd>End</kbd></td><td>Previous / next / first / last page</td></tr>
      <tr><td>Arrows</td><td>Nudge selected (Shift = ×10)</td></tr>
    </table></div><div class="actions"><button class="btn primary" id="mOk">Close</button></div>`);
  $('#mOk').onclick = closeModal;
}
function showSettings() {
  modal(`<h2>Settings</h2>
    <div class="row"><label>Your name</label><input type="text" id="sAuthor" value="${esc(S.author)}" placeholder="Shown as author on new markups"></div>
    <div class="row"><label>Theme</label><select id="sTheme"><option value="">Match system</option><option value="light">Light</option><option value="dark">Dark</option></select></div>
    <div class="row"><label>Tool styles</label><button class="btn" id="sReset">Reset all tool styles</button></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Save</button></div>`);
  $('#sTheme').value = LS.get('theme', '');
  $('#mCancel').onclick = closeModal;
  $('#sReset').onclick = () => { S.styles = JSON.parse(JSON.stringify(DEFAULT_STYLES)); LS.set('styles', S.styles); renderProps(); toast('Tool styles reset'); };
  $('#mOk').onclick = () => { S.author = $('#sAuthor').value.trim(); LS.set('author', S.author); const th = $('#sTheme').value; LS.set('theme', th); applyTheme(); closeModal(); };
}
function applyTheme() { const th = LS.get('theme', ''); if (th) document.documentElement.dataset.theme = th; else delete document.documentElement.dataset.theme; }

/* ---------------- saving: PDF annotations with appearance streams ---------------- */
const fmt = n => { const v = Math.round(n * 1000) / 1000; return (Object.is(v, -0) ? 0 : v).toString(); };
const rgbOp = (hex, op) => hexRgb(hex).map(fmt).join(' ') + ' ' + op;
function buildAppearance(doc, m, rot, font, imgs = {}) {
  const st = m.style, items = geom(m, rot), ops = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const bb = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  const gsDefs = {}; let gsN = 0, xobj = null;
  const gs = (CA, ca, bm) => { const k = fmt(CA) + '_' + fmt(ca) + '_' + (bm || ''); if (!gsDefs[k]) gsDefs[k] = { name: 'G' + (gsN++), CA, ca, bm }; return gsDefs[k].name; };
  const pathOps = segs => segs.map(s => { if (s[0] === 'Z') return 'h'; for (let k = 1; k + 1 < s.length; k += 2) bb(s[k], s[k + 1]); return s.slice(1).map(fmt).join(' ') + ' ' + { M: 'm', L: 'l', C: 'c' }[s[0]]; }).join(' ');
  const enc = t => font.encodeText(sanitize(t)).toString();
  const frameCm = (o, r, u) => `${fmt(r[0])} ${fmt(r[1])} ${fmt(u[0])} ${fmt(u[1])} ${fmt(o[0])} ${fmt(o[1])} cm`;
  const dashOp = `[${fmt(Math.max(3, 3 * st.width))} ${fmt(Math.max(2, 2 * st.width))}] 0 d`;
  const { r: R, u: U } = frameVecs(rot);
  for (const it of items) {
    if (it.t === 'path') {
      const p = pathOps(it.segs);
      if (it.fill && (it.fillColor || st.fill)) ops.push(`q /${gs(1, (it.fillAlpha ?? st.fillOpacity) * st.opacity, m.type === 'highlight' ? 'Multiply' : null)} gs ${rgbOp(it.fillColor || st.fill, 'rg')} ${p} f Q`);
      if (it.stroke && st.width > 0) ops.push(`q /${gs(st.opacity, st.opacity)} gs ${rgbOp(st.color, 'RG')} ${fmt(st.width)} w 1 J 1 j ${st.dash && !it.nodash ? dashOp : ''} ${p} S Q`);
    } else if (it.t === 'label') {
      const b = labelBox(it);
      [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].forEach(([x, y]) => bb(it.p[0] + R[0] * x + U[0] * y, it.p[1] + R[1] * x + U[1] * y));
      let o = `q ${frameCm(it.p, R, U)} `;
      if (it.bg) o += `q /${gs(1, 0.85 * st.opacity)} gs 1 1 1 rg ${fmt(b.x)} ${fmt(b.y)} ${fmt(b.w)} ${fmt(b.h)} re f Q `;
      o += `/${gs(st.opacity, st.opacity)} gs ${rgbOp(st.color, 'rg')} BT /Helv ${fmt(it.size)} Tf ${fmt(-b.tw / 2)} ${fmt(-it.size * 0.35)} Td ${enc(it.text)} Tj ET Q`;
      ops.push(o);
    } else if (it.t === 'img') {
      const f = it.f, im = imgs[m.imgId];
      [[0, 0], [f.W, 0], [f.W, f.H], [0, f.H]].forEach(([x, y]) => { const q = fromFrame(f, x, y); bb(q[0], q[1]); });
      if (im) { xobj = { Im0: im.ref }; ops.push(`q /${gs(st.opacity, st.opacity)} gs ${fmt(f.r[0] * f.W)} ${fmt(f.r[1] * f.W)} ${fmt(f.u[0] * f.H)} ${fmt(f.u[1] * f.H)} ${fmt(f.o[0])} ${fmt(f.o[1])} cm /Im0 Do Q`); }
      if (st.width > 0) ops.push(`q ${frameCm(f.o, f.r, f.u)} /${gs(st.opacity, st.opacity)} gs ${rgbOp(st.color, 'RG')} ${fmt(st.width)} w ${st.dash ? dashOp : ''} 0 0 ${fmt(f.W)} ${fmt(f.H)} re S Q`);
    } else if (it.t === 'box') {
      const f = it.f;
      [[0, 0], [f.W, 0], [f.W, f.H], [0, f.H]].forEach(([x, y]) => { const q = fromFrame(f, x, y); bb(q[0], q[1]); });
      let o = `q ${frameCm(f.o, f.r, f.u)} `;
      if (st.fill) o += `q /${gs(1, st.fillOpacity * st.opacity)} gs ${rgbOp(st.fill, 'rg')} 0 0 ${fmt(f.W)} ${fmt(f.H)} re f Q `;
      if (st.width > 0) o += `q /${gs(st.opacity, st.opacity)} gs ${rgbOp(st.color, 'RG')} ${fmt(st.width)} w ${st.dash ? dashOp : ''} 0 0 ${fmt(f.W)} ${fmt(f.H)} re S Q `;
      o += `/${gs(st.opacity, st.opacity)} gs ${rgbOp(st.color, 'rg')} BT /Helv ${fmt(it.size)} Tf `;
      it.lines.forEach((ln, i) => { if (ln) o += `1 0 0 1 ${fmt(it.pad)} ${fmt(f.H - it.pad - it.size * (1.2 * i + 0.92))} Tm ${enc(ln)} Tj `; });
      o += 'ET Q';
      ops.push(o);
    }
  }
  const pad = st.width / 2 + 2 + (m.type === 'arrow' || m.type === 'callout' ? 0 : 0);
  if (!isFinite(x0)) { const p = m.pts[0] || [0, 0]; x0 = x1 = p[0]; y0 = y1 = p[1]; }
  const rect = [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
  const ctx = doc.context;
  const ext = {}; for (const g of Object.values(gsDefs)) ext[g.name] = Object.assign({ Type: 'ExtGState', CA: g.CA, ca: g.ca }, g.bm ? { BM: g.bm } : {});
  const stream = ctx.flateStream(ops.join('\n'), { Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: rect, Matrix: [1, 0, 0, 1, 0, 0], Resources: Object.assign({ Font: { Helv: font.ref }, ExtGState: ext }, xobj ? { XObject: xobj } : {}) });
  return { ref: ctx.register(stream), rect };
}
function buildAnnot(doc, m, rot, font, imgs = {}) {
  const ctx = doc.context, st = m.style, { ref, rect } = buildAppearance(doc, m, rot, font, imgs);
  const ms = MEASURES.has(m.type) ? measure(m) : null;
  const contents = m.type === 'text' || m.type === 'callout' ? (m.text || '') : [ms && ms.text, m.comment].filter(Boolean).join('\n');
  const flat = a => a.flatMap(p => [p[0], p[1]]);
  const d = {
    Type: 'Annot', Rect: rect, F: 4, NM: PDFString.of(m.id), T: PDFHexString.fromText(m.author || ''), Subj: PDFHexString.fromText(m.subject || TYPE_LABEL[m.type]),
    Contents: PDFHexString.fromText(contents), M: PDFString.fromDate(new Date(m.modified || Date.now())), CreationDate: PDFString.fromDate(new Date(m.created || Date.now())),
    C: hexRgb(m.type === 'highlight' ? st.fill : st.color), CA: st.opacity,
    BS: Object.assign({ Type: 'Border', W: st.width, S: st.dash ? 'D' : 'S' }, st.dash ? { D: [3, 2] } : {}),
    AP: { N: ref }
  };
  d[KEY] = PDFHexString.fromText(JSON.stringify(Object.assign({}, m, { page: undefined })));
  const fillArr = st.fill ? hexRgb(st.fill) : undefined;
  switch (m.type) {
    case 'text': Object.assign(d, { Subtype: 'FreeText', DA: PDFString.of(`${rgbOp(st.color, 'rg')} /Helv ${fmt(st.fontSize)} Tf`), C: fillArr }); break;
    case 'callout': {
      const f = boxFrame(m.pts[1], m.pts[2], rot), at = boxAttach(f, m.pts[0]);
      const bx0 = Math.min(m.pts[1][0], m.pts[2][0]), bx1 = Math.max(m.pts[1][0], m.pts[2][0]), by0 = Math.min(m.pts[1][1], m.pts[2][1]), by1 = Math.max(m.pts[1][1], m.pts[2][1]);
      Object.assign(d, { Subtype: 'FreeText', IT: 'FreeTextCallout', DA: PDFString.of(`${rgbOp(st.color, 'rg')} /Helv ${fmt(st.fontSize)} Tf`), CL: [m.pts[0][0], m.pts[0][1], at[0], at[1]], LE: 'OpenArrow', C: fillArr,
        RD: [Math.max(0, bx0 - rect[0]), Math.max(0, by0 - rect[1]), Math.max(0, rect[2] - bx1), Math.max(0, rect[3] - by1)] });
      break;
    }
    case 'line': case 'arrow': case 'length':
      Object.assign(d, { Subtype: 'Line', L: flat(m.pts.slice(0, 2)), LE: [m.type === 'arrow' ? 'None' : 'None', m.type === 'arrow' ? 'OpenArrow' : 'None'] });
      if (m.type === 'length') Object.assign(d, { IT: 'LineDimension' });
      break;
    case 'rect': case 'highlight': Object.assign(d, { Subtype: 'Square', IC: fillArr }); break;
    case 'ellipse': Object.assign(d, { Subtype: 'Circle', IC: fillArr }); break;
    case 'cloud': Object.assign(d, { Subtype: 'Polygon', Vertices: flat(rectCorners(m.pts[0], m.pts[1])), BE: { S: 'C', I: 1 }, IC: fillArr }); break;
    case 'pen': Object.assign(d, { Subtype: 'Ink', InkList: [flat(m.pts)] }); break;
    case 'polylength': Object.assign(d, { Subtype: 'PolyLine', Vertices: flat(m.pts), IT: 'PolyLineDimension' }); break;
    case 'angle': Object.assign(d, { Subtype: 'PolyLine', Vertices: flat(m.pts) }); break;
    case 'area': case 'perimeter': Object.assign(d, { Subtype: 'Polygon', Vertices: flat(m.pts), IT: 'PolygonDimension', IC: m.type === 'area' ? fillArr : undefined }); break;
    case 'count': Object.assign(d, { Subtype: 'Stamp', Name: 'Count' }); break;
    case 'image': Object.assign(d, { Subtype: 'Stamp', Name: 'Image' }); if (imgs[m.imgId]) d[IMG_KEY] = imgs[m.imgId].dataRef; break;
    default: d.Subtype = 'Square';
  }
  const annot = ctx.obj(d);
  // obj() turns JS strings into names; these entries must be PDF strings, so they're pre-built above.
  return ctx.register(annot);
}
// Append to /Annots directly. pdf-lib's page.node.addAnnot() "normalizes" the page, which wraps its content
// in another q/Q pair on every save; after enough save cycles that nesting would exceed viewers' limits.
function addAnnotRef(doc, page, ref) {
  let arr = page.node.lookup(PDFName.of('Annots'));
  if (!(arr instanceof PDFArray)) { arr = doc.context.obj([]); page.node.set(PDFName.of('Annots'), arr); }
  arr.push(ref);
}
async function buildPdfBytes(opts = {}) {
  if (opts.markups === false) return S.baseBytes.slice();
  const doc = await PDFDocument.load(S.baseBytes, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages(), ctx = doc.context;
  // each pasted/inserted picture is embedded once, however many markups use it; the original file
  // bytes go in a private stream so this tool can reopen the picture at full quality
  const imgs = {};
  for (const id of new Set(S.markups.filter(m => m.type === 'image' && pages[m.page - 1]).map(m => m.imgId))) {
    const im = S.images[id]; if (!im) continue;
    const bytes = dataUrlBytes(im.dataUrl);
    const emb = im.mime === 'image/jpeg' ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    imgs[id] = { ref: emb.ref, dataRef: ctx.register(ctx.stream(bytes, { Type: 'PMKImage', Mime: PDFString.of(im.mime) })) };
  }
  for (const m of S.markups) {
    const page = pages[m.page - 1]; if (!page) continue;
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    addAnnotRef(doc, page, buildAnnot(doc, m, rot, font, imgs));
  }
  // scale calibration: our private copy, plus a standard measure viewport (PDF 2.0 /VP) other viewers can read
  if (Object.keys(S.scales).length) {
    for (const [n, sc] of Object.entries(S.scales)) {
      const page = pages[n - 1]; if (!page) continue;
      page.node.set(PDFName.of(PAGE_SCALE_KEY), PDFHexString.fromText(JSON.stringify(sc)));
      if (page.node.get(PDFName.of('VP'))) continue;
      const metric = sc.unit === 'm' || sc.unit === 'mm', U = metric ? 'm' : 'ft', C = metric ? sc.mpp : sc.mpp / 0.3048;
      const box = page.getCropBox();
      const nf = (u, c) => ({ Type: 'NumberFormat', U: PDFString.of(u), C: c, D: 100 });
      page.node.set(PDFName.of('VP'), ctx.obj([{ Type: 'Viewport', PDFMK: true, BBox: [box.x, box.y, box.x + box.width, box.y + box.height], Name: PDFString.of('Scale'),
        Measure: { Type: 'Measure', Subtype: 'RL', R: PDFString.of(sc.label), X: [nf(U, C)], D: [nf(U, 1)], A: [nf(metric ? 'sq m' : 'sq ft', 1)] } }]));
    }
  }
  pruneUnreachable(doc); // leftovers from earlier object/xref streams
  return await doc.save();
}
async function save() {
  if (!S.pdf) return;
  if (S.editingId) commitEdit(); finishDraft('auto');
  if (!S.canSave) { toast(S.saveError, 5000); return; }
  if (!S.fileHandle || !S.fileHandle.createWritable) return saveAs();
  busy('Saving…');
  try {
    const bytes = await buildPdfBytes();
    if (S.fileHandle.requestPermission && (await S.fileHandle.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('Permission to write the file was not granted');
    const w = await S.fileHandle.createWritable(); await w.write(bytes); await w.close();
    setDirty(false); toast('Saved ' + S.fileName);
  } catch (e) { console.error(e); toast('Save failed: ' + (e.message || e) + '. Try Save As.', 5000); }
  busy(false);
}
async function saveAs() {
  if (!S.pdf) return;
  if (S.editingId) commitEdit(); finishDraft('auto');
  if (!S.canSave) { toast(S.saveError, 5000); return; }
  let handle = null;
  if (window.showSaveFilePicker) {
    try { handle = await window.showSaveFilePicker({ suggestedName: S.fileName || 'markup.pdf', types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] }); }
    catch (e) { if (e.name === 'AbortError') return; handle = null; }
  }
  busy('Saving…');
  try {
    const bytes = await buildPdfBytes();
    if (handle) { const w = await handle.createWritable(); await w.write(bytes); await w.close(); S.fileHandle = handle; S.fileName = handle.name; $('#fileName').textContent = handle.name; }
    else download(new Blob([bytes], { type: 'application/pdf' }), S.fileName || 'markup.pdf');
    setDirty(false); toast('Saved ' + (handle ? handle.name : 'to your Downloads folder'));
  } catch (e) { console.error(e); toast('Save failed: ' + (e.message || e), 5000); }
  busy(false);
}
async function pickSaveHandle(name) { // ask for the destination first, while the click still counts as a user gesture
  if (!window.showSaveFilePicker) return null;
  try { return await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] }); }
  catch (e) { return e.name === 'AbortError' ? 'abort' : null; }
}
async function writeOut(handle, bytes, name) {
  if (handle) { const w = await handle.createWritable(); await w.write(bytes); await w.close(); return handle.name; }
  download(new Blob([bytes], { type: 'application/pdf' }), name); return null;
}
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }

/* ---------------- open dialog / drag & drop ---------------- */
async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const hs = await window.showOpenFilePicker({ multiple: true, types: OPEN_TYPES });
      const files = await Promise.all(hs.map(h => h.getFile()));
      await routeFiles(files, hs.length === 1 && isPdf(files[0]) ? hs[0] : null); return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  $('#fileInput').click();
}
$('#fileInput').onchange = e => { const f = [...e.target.files]; if (f.length) routeFiles(f, null); e.target.value = ''; };
viewer.addEventListener('dragover', e => { e.preventDefault(); if (![...(e.dataTransfer.types || [])].includes('text/x-pmk-pages')) viewer.classList.add('dragover'); });
viewer.addEventListener('dragleave', () => viewer.classList.remove('dragover'));
viewer.addEventListener('drop', async e => {
  e.preventDefault(); viewer.classList.remove('dragover');
  if ([...(e.dataTransfer.types || [])].includes('text/x-pmk-pages')) return;
  const files = [...(e.dataTransfer.files || [])].filter(f => isPdf(f) || isImage(f));
  if (!files.length) { toast('Drop a PDF or an image file'); return; }
  // pictures dropped on an open document are placed on the page where they land
  if (S.pdf && files.every(isImage)) { const r = scroller.getBoundingClientRect(); const at = s2pdf(e.clientX - r.left, e.clientY - r.top); for (const [k, f] of files.entries()) await placeImageFile(f, at, k); return; }
  let handle = null;
  if (files.length === 1 && isPdf(files[0])) {
    const item = [...(e.dataTransfer.items || [])].find(i => i.kind === 'file');
    if (item && item.getAsFileSystemHandle) { try { handle = await item.getAsFileSystemHandle(); } catch (err) { } }
    if (handle && handle.getFile) files[0] = await handle.getFile(); else handle = null;
  }
  routeFiles(files, handle);
});

/* ---------------- page operations: insert, blank, merge, extract, delete ---------------- */
const PAPER = [
  ['same', 'Same size as current page'], ['612x792', 'Letter 8.5 × 11 in'], ['612x1008', 'Legal 8.5 × 14 in'], ['792x1224', 'Tabloid 11 × 17 in'],
  ['1584x2448', 'ANSI D 22 × 34 in'], ['1296x1728', 'ARCH C 18 × 24 in'], ['1728x2592', 'ARCH D 24 × 36 in'], ['2160x3024', 'ARCH E1 30 × 42 in'],
  ['595.28x841.89', 'A4'], ['841.89x1190.55', 'A3'], ['1190.55x1683.78', 'A2'], ['1683.78x2383.94', 'A1']
];
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const stem = name => (name || 'document.pdf').replace(/\.pdf$/i, '');

/* "1-3, 5, 8-" -> [1,2,3,5,8,...,n] ; blank or "all" -> every page. Returns null when invalid. */
function parseRange(str, n) {
  str = String(str || '').trim().toLowerCase().replace(/\s*-\s*/g, '-');
  if (!str || str === 'all') return Array.from({ length: n }, (_, i) => i + 1);
  const out = [];
  for (const part of str.split(/[,;\s]+/).filter(Boolean)) {
    let m;
    if ((m = part.match(/^(\d+)$/))) { const v = +m[1]; if (v < 1 || v > n) return null; out.push(v); }
    else if ((m = part.match(/^(\d*)-(\d*)$/)) && (m[1] || m[2])) {
      const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : n;
      if (a < 1 || b > n || a > b) return null;
      for (let v = a; v <= b; v++) out.push(v);
    } else return null;
  }
  return out.length ? out : null;
}
function rangeText(list) { // [1,2,3,5] -> "1-3,5"
  const parts = []; let i = 0;
  while (i < list.length) { let j = i; while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++; parts.push(j > i ? list[i] + '-' + list[j] : String(list[i])); i = j + 1; }
  return parts.join('_');
}
function positionSelect(def = 'after', id = 'pPos') {
  const n = S.pageNum;
  // a number means "after page N" (0 = at the beginning)
  const extra = typeof def === 'number' && def !== n && def > 0 && def < S.numPages ? `<option value="idx:${def}">After page ${def}</option>` : '';
  if (typeof def === 'number') def = def === 0 ? 'start' : def === S.numPages ? 'end' : def === n ? 'after' : 'idx:' + def;
  return `<select id="${id}"><option value="start">At the beginning</option><option value="before">Before page ${n}</option>
    <option value="after">After page ${n}</option>${extra}<option value="end">At the end (after page ${S.numPages})</option></select>`.replace(`value="${def}"`, `value="${def}" selected`);
}
const positionIndex = v => typeof v === 'number' ? v : /^idx:\d+$/.test(v) ? +v.slice(4) : v === 'start' ? 0 : v === 'before' ? S.pageNum - 1 : v === 'after' ? S.pageNum : S.numPages; // 0-based insert index
function pdfError(e, name) {
  const msg = e && e.message || String(e);
  if (/encrypt/i.test(msg)) return (name ? name + ' is' : 'This PDF is') + ' encrypted or password-protected, so its pages can\'t be copied.';
  return (name ? name + ': ' : '') + msg;
}

/* Run a page edit on the current document (markups included), then reload it. Undoable. */
async function docEdit(label, fn) {
  if (!S.pdf) return false;
  if (S.editingId) commitEdit(); finishDraft('auto');
  if (!S.canSave) { toast(S.saveError.replace('markups can\'t be saved into it', 'its pages can\'t be changed'), 5000); return false; }
  busy(label + '…');
  try {
    const before = await buildPdfBytes();
    const doc = await PDFDocument.load(before, { updateMetadata: false });
    const res = (await fn(doc)) || {};
    const out = await doc.save();
    const entry = { kind: 'doc', bytes: before, page: S.pageNum, n: S.numPages };
    const u = S.undo;
    await loadBytes(out, S.fileName, S.fileHandle, { quiet: true, page: clamp(res.page || S.pageNum, 1, doc.getPageCount()) });
    if (res.after) res.after();
    if (res.select) { S.pageSel = new Set(res.select); updatePageSel(); }
    u.push(entry);
    // keep at most 6 whole-document snapshots in history to bound memory on big drawing sets
    let docs = 0; for (let i = u.length - 1; i >= 0; i--) if (typeof u[i] === 'object' && ++docs > 6) { u.splice(0, i + 1); break; }
    S.undo = u; S.redo = []; setDirty(true); refreshAll();
    busy(false); if (res.msg) toast(res.msg + ' · Ctrl+Z to undo');
    return true;
  } catch (e) { console.error(e); busy(false); toast(label + ' failed: ' + pdfError(e), 6000); return false; }
}

/* ---- blank pages ---- */
function insertBlankPages(count, sizeKey, orient, pos, pattern = 'blank') {
  return docEdit('Inserting blank pages', doc => {
    let w, h;
    if (sizeKey === 'same') { w = S.P.w; h = S.P.h; }
    else { [w, h] = sizeKey.split('x').map(Number); if ((orient === 'landscape') !== (w > h)) [w, h] = [h, w]; }
    const at = positionIndex(pos);
    for (let i = 0; i < count; i++) drawPattern(doc, doc.insertPage(at + i, [w, h]), pattern);
    return { page: at + 1, msg: `Inserted ${plural(count, 'blank page')}` };
  });
}
function openBlankDialog() {
  if (!S.pdf) return;
  modal(`<h2>Insert blank pages</h2>
    <div class="row"><label>How many</label><input type="number" id="bCount" min="1" max="200" value="1"></div>
    <div class="row"><label>Page size</label><select id="bSize">${PAPER.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="row"><label>Orientation</label><select id="bOrient"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></div>
    <div class="row"><label>Background</label>${patternSelect()}</div>
    <div class="row"><label>Insert</label>${positionSelect('after')}</div>
    <div class="err" id="mErr"></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Insert</button></div>`);
  const sync = () => { $('#bOrient').disabled = $('#bSize').value === 'same'; };
  $('#bSize').onchange = sync; sync();
  $('#bOrient').value = S.P && S.P.w > S.P.h ? 'landscape' : 'portrait';
  $('#mCancel').onclick = closeModal;
  $('#mOk').onclick = async () => {
    const n = parseInt($('#bCount').value, 10);
    if (!(n >= 1 && n <= 200)) { $('#mErr').textContent = 'Enter a number from 1 to 200.'; return; }
    const args = [n, $('#bSize').value, $('#bOrient').value, $('#pPos').value, $('#bPattern').value];
    closeModal(); await insertBlankPages(...args);
  };
}

/* ---- picking PDF files ---- */
async function pickPdfFiles(multiple) {
  if (window.showOpenFilePicker) {
    try {
      const hs = await window.showOpenFilePicker({ multiple, types: OPEN_TYPES });
      return await Promise.all(hs.map(h => h.getFile()));
    } catch (e) { if (e.name === 'AbortError') return []; }
  }
  return new Promise(res => {
    const inp = $('#pickInput'); inp.multiple = !!multiple; inp.value = '';
    inp.onchange = () => res([...inp.files]);
    inp.click();
  });
}
async function readPdfInfo(file) { // -> {name, bytes, pages} ; throws a friendly error. Images become a one-page PDF.
  if (isImage(file)) { const bytes = await imagesToPdf([file]); return { name: file.name, bytes, pages: 1, image: true }; }
  const bytes = new Uint8Array(await file.arrayBuffer());
  try { const d = await PDFDocument.load(bytes, { updateMetadata: false }); return { name: file.name, bytes, pages: d.getPageCount() }; }
  catch (e) { throw new Error(pdfError(e, file.name)); }
}

/* ---- insert pages from another PDF ---- */
function insertFromPdf(info, list, pos) {
  return docEdit('Inserting pages', async doc => {
    const src = await PDFDocument.load(info.bytes, { updateMetadata: false });
    const copied = await doc.copyPages(src, list.map(n => n - 1));
    const at = positionIndex(pos);
    copied.forEach((p, i) => doc.insertPage(at + i, p));
    return { page: at + 1, msg: `Inserted ${plural(copied.length, 'page')} from ${info.name}` };
  });
}
async function openInsertDialog(pos = 'after', preset) {
  if (!S.pdf) return;
  let info = preset || null;
  modal(`<h2>Insert pages from a PDF or image</h2>
    <div class="row"><label>Source file</label><span id="iName" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)">None chosen</span><button class="btn" id="iPick">Choose file…</button></div>
    <div class="row"><label>Pages to insert</label><input type="text" id="iRange" placeholder="All pages, or e.g. 1-3, 7"></div>
    <div class="row"><label>Insert</label>${positionSelect(pos)}</div>
    <div class="note">Markups already in that PDF come along, and ones made with this tool stay editable.</div>
    <div class="err" id="mErr"></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk" disabled>Insert</button></div>`);
  const show = () => { $('#iName').textContent = info ? `${info.name} (${plural(info.pages, 'page')})` : 'None chosen'; $('#iName').style.color = info ? 'var(--text)' : ''; $('#mOk').disabled = !info; };
  show();
  $('#iPick').onclick = async () => {
    const [f] = await pickPdfFiles(false); if (!f) return;
    $('#mErr').textContent = '';
    try { info = await readPdfInfo(f); } catch (e) { info = null; $('#mErr').textContent = e.message; }
    show();
  };
  $('#mCancel').onclick = closeModal;
  $('#mOk').onclick = async () => {
    const list = parseRange($('#iRange').value, info.pages);
    if (!list) { $('#mErr').textContent = `Enter pages between 1 and ${info.pages}, e.g. 1-3, 7 (or leave blank for all).`; return; }
    const pos = $('#pPos').value; closeModal(); await insertFromPdf(info, list, pos);
  };
  if (!preset) $('#iPick').click();
}

/* ---- delete pages ---- */
function deletePages(list) {
  const uniq = [...new Set(list)].sort((a, b) => a - b);
  if (uniq.length >= S.numPages) { toast('A PDF needs at least one page, so you can\'t delete them all.'); return Promise.resolve(false); }
  return docEdit('Deleting pages', doc => {
    for (let i = uniq.length - 1; i >= 0; i--) doc.removePage(uniq[i] - 1);
    return { page: Math.min(uniq[0], doc.getPageCount()), msg: `Deleted ${plural(uniq.length, 'page')} (${rangeText(uniq)})` };
  });
}
function openDeleteDialog(def) {
  if (!S.pdf) return;
  modal(`<h2>Delete pages</h2>
    <div class="row"><label>Pages</label><input type="text" id="dRange" value="${def || S.pageNum}" placeholder="e.g. 2, 5-7"></div>
    <div class="note">Markups on deleted pages are removed with them. You can undo this with Ctrl+Z.</div>
    <div class="err" id="mErr"></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk" style="background:var(--danger);border-color:var(--danger)">Delete</button></div>`);
  $('#mCancel').onclick = closeModal;
  $('#mOk').onclick = async () => {
    const list = parseRange($('#dRange').value, S.numPages);
    if (!list || !$('#dRange').value.trim()) { $('#mErr').textContent = `Enter pages between 1 and ${S.numPages}, e.g. 2, 5-7.`; return; }
    closeModal(); await deletePages(list);
  };
  setTimeout(() => $('#dRange').select(), 30);
}

/* ---- extract pages to new PDF(s) ---- */
async function extractPages(list, { split, markups, removeAfter }) {
  if (S.editingId) commitEdit(); finishDraft('auto');
  if (!S.canSave) { toast(S.saveError.replace('markups can\'t be saved into it', 'its pages can\'t be extracted'), 5000); return; }
  const base = stem(S.fileName);
  // ask for the destination first (browsers only allow file pickers straight after a click)
  let handle = null, dir = null;
  if (!split) { handle = await pickSaveHandle(`${base}_p${rangeText(list)}.pdf`); if (handle === 'abort') return; }
  else if (window.showDirectoryPicker) {
    try { dir = await window.showDirectoryPicker({ mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return; dir = null; }
  }
  busy('Extracting pages…');
  try {
    const src = await PDFDocument.load(await buildPdfBytes({ markups }), { updateMetadata: false });
    const make = async idxs => { const out = await PDFDocument.create(); (await out.copyPages(src, idxs)).forEach(p => out.addPage(p)); return out.save(); };
    let msg;
    if (!split) {
      const name = await writeOut(handle, await make(list.map(n => n - 1)), `${base}_p${rangeText(list)}.pdf`);
      msg = `Saved ${plural(list.length, 'page')} to ${name || 'your Downloads folder'}`;
    } else {
      for (const n of list) {
        const bytes = await make([n - 1]), name = `${base}_p${n}.pdf`;
        if (dir) { const fh = await dir.getFileHandle(name, { create: true }); await writeOut(fh, bytes, name); }
        else { download(new Blob([bytes], { type: 'application/pdf' }), name); await new Promise(r => setTimeout(r, 350)); }
      }
      msg = `Saved ${plural(list.length, 'file')} (one per page) to ${dir ? dir.name : 'your Downloads folder'}`;
    }
    busy(false); toast(msg, 4000);
    if (removeAfter) await deletePages(list);
  } catch (e) { console.error(e); busy(false); toast('Extract failed: ' + pdfError(e), 6000); }
}
function openExtractDialog(def) {
  if (!S.pdf) return;
  modal(`<h2>Extract pages to a new PDF</h2>
    <div class="row"><label>Pages</label><input type="text" id="xRange" value="${def || S.pageNum}" placeholder="e.g. 1-3, 7 (blank = all)"></div>
    <div class="row"><label>Save as</label><div class="radio">
      <label><input type="radio" name="xMode" value="one" checked> One PDF with all these pages</label>
      <label><input type="radio" name="xMode" value="split"> A separate PDF for each page</label></div></div>
    <div class="row"><label>Options</label><div class="radio">
      <label><input type="checkbox" id="xMarkups" checked> Include markups and scale</label>
      <label><input type="checkbox" id="xRemove"> Delete these pages from this document afterwards</label></div></div>
    <div class="note" id="xNote">Pages keep their original order unless you type them in a different order (e.g. 5, 1-3).</div>
    <div class="err" id="mErr"></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Extract…</button></div>`);
  const sync = () => { const sp = document.querySelector('input[name=xMode]:checked').value === 'split';
    $('#xNote').textContent = sp ? (window.showDirectoryPicker ? 'You\'ll pick a folder; files are named ' : 'Files go to your Downloads folder, named ') + stem(S.fileName) + '_p1.pdf, _p2.pdf… (files with the same name are replaced).' : 'Pages keep the order you type them in, e.g. 5, 1-3 puts page 5 first.'; };
  document.querySelectorAll('input[name=xMode]').forEach(r => r.onchange = sync); sync();
  $('#mCancel').onclick = closeModal;
  $('#mOk').onclick = async () => {
    const list = parseRange($('#xRange').value, S.numPages);
    if (!list) { $('#mErr').textContent = `Enter pages between 1 and ${S.numPages}, e.g. 1-3, 7.`; return; }
    const opts = { split: document.querySelector('input[name=xMode]:checked').value === 'split', markups: $('#xMarkups').checked, removeAfter: $('#xRemove').checked };
    if (opts.removeAfter && new Set(list).size >= S.numPages) { $('#mErr').textContent = 'Can\'t delete every page afterwards; untick that option or extract fewer pages.'; return; }
    closeModal(); await extractPages(list, opts);
  };
  setTimeout(() => $('#xRange').select(), 30);
}

/* ---- merge PDFs ---- */
let MG = null;
async function openMergeDialog(files) {
  if (S.editingId) commitEdit(); finishDraft('auto');
  MG = { rows: [] };
  if (S.pdf) MG.rows.push({ current: true, name: S.fileName + ' (open document)', pages: S.numPages, range: '' });
  modal(`<h2>Merge PDFs</h2>
    <div class="note">Files are combined top to bottom. Use the arrows to reorder, and a page range to take only some pages (blank = all).</div>
    <div id="mgRows"></div>
    <div style="margin-top:10px"><button class="btn" id="mgAdd">Add PDFs…</button></div>
    <div class="row" style="margin-top:14px"><label>Result</label><div class="radio">
      <label><input type="radio" name="mgOut" value="open" checked> Open the merged PDF here to keep working on it</label>
      <label><input type="radio" name="mgOut" value="save"> Save it straight to a new file</label></div></div>
    <div class="err" id="mErr"></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Merge</button></div>`);
  $('#modal').classList.add('wide');
  $('#mCancel').onclick = closeModal;
  $('#mgAdd').onclick = async () => addMergeFiles(await pickPdfFiles(true));
  $('#mOk').onclick = runMerge;
  renderMergeRows();
  if (files && files.length) await addMergeFiles(files);
  else if (!S.pdf) $('#mgAdd').click();
}
async function addMergeFiles(files) {
  for (const f of files) {
    try { const info = await readPdfInfo(f); MG.rows.push(Object.assign(info, { range: '' })); $('#mErr').textContent = ''; }
    catch (e) { $('#mErr').textContent = e.message; }
  }
  renderMergeRows();
}
function renderMergeRows() {
  const box = $('#mgRows'); if (!box) return;
  if (!MG.rows.length) { box.innerHTML = '<div class="note" style="padding:10px 0">No files yet. Click Add PDFs… or drop several PDFs on the window.</div>'; return; }
  box.innerHTML = MG.rows.map((r, i) => `<div class="mrow" data-i="${i}">
      <span class="nm" title="${esc(r.name)}">${i + 1}. ${esc(r.name)}</span><span style="color:var(--muted);font-size:12px">${plural(r.pages, 'page')}</span>
      <input type="text" data-k="range" value="${esc(r.range)}" placeholder="All pages">
      <span style="display:flex;gap:3px"><button class="btn" data-a="up" title="Move up" ${i ? '' : 'disabled'}>&uarr;</button><button class="btn" data-a="down" title="Move down" ${i < MG.rows.length - 1 ? '' : 'disabled'}>&darr;</button><button class="btn" data-a="del" title="Remove from list">&times;</button></span></div>`).join('');
  box.querySelectorAll('.mrow').forEach(row => {
    const i = +row.dataset.i;
    row.querySelector('input').oninput = e => { MG.rows[i].range = e.target.value; };
    row.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
      const a = b.dataset.a, R = MG.rows;
      if (a === 'up') [R[i - 1], R[i]] = [R[i], R[i - 1]]; else if (a === 'down') [R[i + 1], R[i]] = [R[i], R[i + 1]]; else R.splice(i, 1);
      renderMergeRows();
    });
  });
}
async function runMerge() {
  const rows = MG.rows;
  if (rows.length < 2 && !(rows.length === 1 && !rows[0].current)) { $('#mErr').textContent = 'Add at least one more PDF to merge.'; return; }
  for (const r of rows) { r.list = parseRange(r.range, r.pages); if (!r.list) { $('#mErr').textContent = `Check the page range for ${r.name} (1-${r.pages}).`; return; } }
  const toFile = document.querySelector('input[name=mgOut]:checked').value === 'save';
  const withCurrent = rows.some(r => r.current);
  if (!toFile && !withCurrent && S.dirty && !confirm('The open document has unsaved markups. Replace it with the merged PDF anyway?')) return;
  let handle = null;
  if (toFile) { handle = await pickSaveHandle('Merged.pdf'); if (handle === 'abort') return; }
  closeModal(); busy('Merging…');
  try {
    const before = withCurrent ? await buildPdfBytes() : null;
    const out = await PDFDocument.create();
    for (const r of rows) {
      let src;
      try { src = await PDFDocument.load(r.current ? before : r.bytes, { updateMetadata: false }); } catch (e) { throw new Error(pdfError(e, r.name)); }
      (await out.copyPages(src, r.list.map(n => n - 1))).forEach(p => out.addPage(p));
    }
    const bytes = await out.save(), total = rows.reduce((a, r) => a + r.list.length, 0);
    if (toFile) {
      const name = await writeOut(handle, bytes, 'Merged.pdf');
      busy(false); toast(`Merged ${plural(total, 'page')} into ${name || 'Merged.pdf in your Downloads folder'}`, 4000); return;
    }
    if (withCurrent) { // keep working on the same file; undoable
      const u = S.undo, entry = { kind: 'doc', bytes: before, page: S.pageNum, n: S.numPages };
      await loadBytes(bytes, S.fileName, S.fileHandle, { quiet: true, page: S.pageNum });
      u.push(entry); S.undo = u; S.redo = [];
    } else await loadBytes(bytes, 'Merged.pdf', null, { quiet: true });
    setDirty(true); refreshAll(); busy(false);
    toast(`Merged ${plural(total, 'page')}${withCurrent ? ' · Save writes it to ' + S.fileName + ', Save As makes a new file' : ' · use Save to write it to a file'}`, 5000);
  } catch (e) { console.error(e); busy(false); toast('Merge failed: ' + pdfError(e), 6000); }
}

/* ---- menus ---- */
function showMenu(x, y, items) {
  const m = $('#menu');
  m.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button data-i="${i}" ${it[2] === false ? 'disabled' : ''}>${it[0]}</button>`).join('');
  m.style.display = 'block';
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  m.querySelectorAll('button').forEach(b => b.onclick = () => { hideMenu(); items[+b.dataset.i][1](); });
}
function hideMenu() { $('#menu').style.display = 'none'; }
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu') && !e.target.closest('#btnPages') && !e.target.closest('#btnZoomMenu')) hideMenu(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideMenu(); }, true);
function pagesMenu(x, y) {
  const has = !!S.pdf;
  showMenu(x, y, [
    ['Insert blank pages…', openBlankDialog, has],
    ['Insert pages from a PDF or image…', () => openInsertDialog('after'), has],
    ['Merge PDFs and images…', () => openMergeDialog([])],
    ['New blank PDF…', () => openNewDocDialog()],
    ['Paste screenshot as a new page', () => { S.pasteAsPage = Date.now(); pasteClipboardAsPage(); }],
    '-',
    ['Rotate pages…', openRotateDialog, has],
    ['Move pages…', openMoveDialog, has],
    '-',
    ['Extract pages to a new PDF…', () => openExtractDialog(has ? rangeList(selectedPages()) : ''), has],
    ['Delete pages…', () => openDeleteDialog(has ? rangeList(selectedPages()) : ''), has]
  ]);
}
async function thumbMenu(n, x, y) {
  if (!S.pageSel || !S.pageSel.has(n)) { await gotoPage(n); }
  const sel = selectedPages(), many = sel.length > 1, lab = many ? `${sel.length} pages (${rangeList(sel)})` : `page ${n}`;
  showMenu(x, y, [
    [`Insert blank page before ${sel[0]}`, () => insertBlankPages(1, 'same', '', sel[0] - 1)],
    [`Insert blank page after ${sel[sel.length - 1]}`, () => insertBlankPages(1, 'same', '', sel[sel.length - 1])],
    [`Insert pages from a PDF after ${sel[sel.length - 1]}…`, () => openInsertDialog(sel[sel.length - 1])],
    '-',
    [`Rotate ${lab} clockwise`, () => rotatePages(sel, 90)],
    [`Rotate ${lab} counter-clockwise`, () => rotatePages(sel, -90)],
    [`Move ${lab} up`, () => movePages(sel, sel[0] - 2), sel[0] > 1],
    [`Move ${lab} down`, () => movePages(sel, sel[sel.length - 1] + 1), sel[sel.length - 1] < S.numPages],
    [`Move ${lab} to…`, () => openMoveDialog()],
    '-',
    [`Extract ${lab}…`, () => openExtractDialog(rangeList(sel))],
    [`Delete ${lab}`, () => deletePages(sel), sel.length < S.numPages]
  ]);
}

/* ---------------- page selection, rotate, reorder ---------------- */
const rangeList = list => rangeText(list).replace(/_/g, ', ');
function selectedPages() {
  const s = S.pageSel && S.pageSel.size ? [...S.pageSel] : [S.pageNum];
  return s.filter(n => n >= 1 && n <= S.numPages).sort((a, b) => a - b);
}
function updatePageSel() {
  const sel = new Set(selectedPages());
  document.querySelectorAll('.thumb').forEach(t => t.classList.toggle('sel', sel.size > 1 && sel.has(+t.dataset.n)));
  const info = $('#thumbSelInfo'); if (!info) return;
  const list = [...sel];
  info.textContent = !S.pdf ? '' : list.length > 1 ? `${list.length} pages selected (${rangeList(list)})` : `Page ${list[0] || 1} of ${S.numPages}`;
  info.title = info.textContent;
  const has = !!S.pdf;
  const dis = { tbUp: !has || list[0] <= 1, tbDown: !has || list[list.length - 1] >= S.numPages, tbDel: !has || list.length >= S.numPages };
  document.querySelectorAll('#thumbBar button').forEach(b => { b.disabled = !has || !!dis[b.id]; });
}
let selAnchor = 1;
function thumbClick(n, e) {
  if (!S.pdf) return;
  if (e.shiftKey) {
    const a = Math.min(selAnchor, n), b = Math.max(selAnchor, n);
    S.pageSel = new Set(Array.from({ length: b - a + 1 }, (_, i) => a + i));
  } else if (e.ctrlKey || e.metaKey) {
    if (!S.pageSel) S.pageSel = new Set([S.pageNum]);
    if (S.pageSel.has(n) && S.pageSel.size > 1) S.pageSel.delete(n); else S.pageSel.add(n);
    selAnchor = n;
  } else { S.pageSel = new Set([n]); selAnchor = n; }
  S.keepPageSel = true;
  updatePageSel();
  if (n !== S.pageNum) gotoPage(n); else S.keepPageSel = false;
}
function rotatePages(list, delta) {
  list = [...new Set(list)].sort((a, b) => a - b);
  const oldRot = {}; list.forEach(n => { oldRot[n] = S.pageRot[n] || 0; });
  return docEdit('Rotating pages', doc => {
    const pages = doc.getPages();
    for (const n of list) { const p = pages[n - 1]; p.setRotation(PDFLib.degrees((((p.getRotation().angle + delta) % 360) + 360) % 360)); }
    return {
      page: S.pageNum, select: list, msg: `Rotated ${plural(list.length, 'page')} ${delta > 0 ? 'clockwise' : delta < 0 ? 'counter-clockwise' : ''}`.trim(),
      after: () => { // keep text boxes reading upright in the new orientation, centred where they were
        for (const m of S.markups) {
          if (!(m.page in oldRot) || (m.type !== 'text' && m.type !== 'callout')) continue;
          const i0 = m.type === 'callout' ? 1 : 0, f = boxFrame(m.pts[i0], m.pts[i0 + 1], oldRot[m.page]);
          const c = fromFrame(f, f.W / 2, f.H / 2), nr = S.pageRot[m.page] || 0, { r, u } = frameVecs(nr);
          m.pts[i0] = add(sub(c, mul(r, f.W / 2)), mul(u, f.H / 2)); m.pts[i0 + 1] = sub(add(c, mul(r, f.W / 2)), mul(u, f.H / 2));
          fitTextBox(m, nr);
        }
      }
    };
  });
}
/* Move pages so they sit before original page index `dest` (0-based; 0 = start, numPages = end). */
function movePages(list, dest) {
  list = [...new Set(list)].sort((a, b) => a - b);
  dest = clamp(dest, 0, S.numPages);
  const remaining = []; for (let i = 1; i <= S.numPages; i++) if (!list.includes(i)) remaining.push(i);
  const at = remaining.filter(n => n <= dest).length; // insertion slot among the pages that stay
  const order = [...remaining.slice(0, at), ...list, ...remaining.slice(at)];
  if (order.every((n, i) => n === i + 1)) return Promise.resolve(false); // nothing changes
  return docEdit('Moving pages', doc => {
    const pages = doc.getPages(), moving = list.map(n => pages[n - 1]);
    for (let i = list.length - 1; i >= 0; i--) doc.removePage(list[i] - 1);
    moving.forEach((p, i) => doc.insertPage(at + i, p));
    const sel = list.map((_, i) => at + i + 1);
    return { page: sel[0], select: sel, msg: `Moved ${plural(list.length, 'page')} to position ${at + 1}` };
  });
}
function openRotateDialog() {
  if (!S.pdf) return;
  modal(`<h2>Rotate pages</h2>
    <div class="row"><label>Pages</label><input type="text" id="rRange" value="${rangeList(selectedPages())}" placeholder="e.g. 1-3, 7 (blank = all)"></div>
    <div class="row"><label>Direction</label><select id="rDir"><option value="90">90° clockwise</option><option value="-90">90° counter-clockwise</option><option value="180">180°</option></select></div>
    <div class="note">Markups and measurements turn with the page. Text boxes stay upright.</div>
    <div class="err" id="mErr"></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Rotate</button></div>`);
  $('#mCancel').onclick = closeModal;
  $('#mOk').onclick = async () => {
    const list = parseRange($('#rRange').value, S.numPages);
    if (!list) { $('#mErr').textContent = `Enter pages between 1 and ${S.numPages}, e.g. 1-3, 7.`; return; }
    const d = +$('#rDir').value; closeModal(); await rotatePages(list, d);
  };
  setTimeout(() => $('#rRange').select(), 30);
}
function openMoveDialog() {
  if (!S.pdf) return;
  const sel = selectedPages();
  modal(`<h2>Move pages</h2>
    <div class="row"><label>Pages to move</label><input type="text" id="vRange" value="${rangeList(sel)}" placeholder="e.g. 4, 6-8"></div>
    <div class="row"><label>Move to</label><select id="vWhere"><option value="start">The beginning</option><option value="before">Before page…</option><option value="after" selected>After page…</option><option value="end">The end</option></select>
      <input type="number" id="vPage" min="1" max="${S.numPages}" value="${Math.min(S.numPages, sel[sel.length - 1] + 1)}" style="width:80px"></div>
    <div class="note">Pages keep their current order relative to each other. Markups and scales move with them.</div>
    <div class="err" id="mErr"></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Move</button></div>`);
  const sync = () => { $('#vPage').style.visibility = /before|after/.test($('#vWhere').value) ? 'visible' : 'hidden'; };
  $('#vWhere').onchange = sync; sync();
  $('#mCancel').onclick = closeModal;
  $('#mOk').onclick = async () => {
    const list = parseRange($('#vRange').value, S.numPages);
    if (!list || !$('#vRange').value.trim()) { $('#mErr').textContent = `Enter pages between 1 and ${S.numPages}.`; return; }
    if (new Set(list).size >= S.numPages) { $('#mErr').textContent = 'Choose fewer pages than the whole document.'; return; }
    const w = $('#vWhere').value, n = parseInt($('#vPage').value, 10);
    if (/before|after/.test(w) && !(n >= 1 && n <= S.numPages)) { $('#mErr').textContent = `Enter a target page from 1 to ${S.numPages}.`; return; }
    if (/before|after/.test(w) && list.includes(n)) { $('#mErr').textContent = `Page ${n} is one of the pages being moved; pick a page outside them.`; return; }
    const dest = w === 'start' ? 0 : w === 'end' ? S.numPages : w === 'before' ? n - 1 : n;
    closeModal();
    if (!(await movePages(list, dest))) toast('Those pages are already there');
  };
}

/* thumbnail drag: reorder pages, or drop PDF files from the computer to insert them there */
let dragPages = null;
function wireThumbDrag(d, n) {
  d.draggable = true;
  d.addEventListener('dragstart', e => {
    if (!S.pageSel || !S.pageSel.has(n)) { S.pageSel = new Set([n]); updatePageSel(); }
    dragPages = selectedPages();
    e.dataTransfer.setData('text/x-pmk-pages', dragPages.join(','));
    e.dataTransfer.effectAllowed = 'move';
    document.querySelectorAll('.thumb').forEach(t => t.classList.toggle('dragging', dragPages.includes(+t.dataset.n)));
  });
  d.addEventListener('dragend', () => { dragPages = null; clearDropMarks(); document.querySelectorAll('.thumb.dragging').forEach(t => t.classList.remove('dragging')); });
}
function clearDropMarks() { document.querySelectorAll('.thumb.dropBefore,.thumb.dropAfter').forEach(t => t.classList.remove('dropBefore', 'dropAfter')); $('#thumbList').classList.remove('filedrop'); }
function dropSlot(e) { // -> 0-based index to insert before, plus the thumb to mark
  const thumbs = [...document.querySelectorAll('.thumb')];
  for (const t of thumbs) { const r = t.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) return { idx: +t.dataset.n - 1, t, before: true }; }
  const last = thumbs[thumbs.length - 1]; return { idx: S.numPages, t: last, before: false };
}
const tl = $('#thumbList');
tl.addEventListener('dragover', e => {
  if (!S.pdf) return;
  const types = [...(e.dataTransfer.types || [])], internal = types.includes('text/x-pmk-pages'), files = types.includes('Files');
  if (!internal && !files) return;
  e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = internal ? 'move' : 'copy';
  clearDropMarks(); const s = dropSlot(e); if (s.t) s.t.classList.add(s.before ? 'dropBefore' : 'dropAfter');
  if (files) tl.classList.add('filedrop');
});
tl.addEventListener('dragleave', e => { if (!tl.contains(e.relatedTarget)) clearDropMarks(); });
tl.addEventListener('drop', async e => {
  if (!S.pdf) return;
  e.preventDefault(); e.stopPropagation();
  const slot = dropSlot(e); clearDropMarks();
  const raw = e.dataTransfer.getData('text/x-pmk-pages');
  if (raw) { const list = raw.split(',').map(Number); dragPages = null; if (!(await movePages(list, slot.idx))) requestDraw(); return; }
  const pdfs = [...(e.dataTransfer.files || [])].filter(f => isPdf(f) || isImage(f));
  if (!pdfs.length) { toast('Drop PDF or image files here to insert them as pages'); return; }
  let at = slot.idx;
  for (const f of pdfs) {
    let info; try { info = await readPdfInfo(f); } catch (err) { toast(err.message, 6000); continue; }
    const all = Array.from({ length: info.pages }, (_, i) => i + 1);
    if (await insertFromPdf(info, all, at)) at += info.pages;
  }
});

/* page toolbar above the thumbnails */
(function buildThumbBar() {
  const I = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${p}"/></svg>`;
  const items = [
    ['tbBlank', 'Insert a blank page after the selected page', 'M6 3h9l4 4v14H6z M15 3v4h4 M12.5 11v6 M9.5 14h6', () => { const s = selectedPages(); insertBlankPages(1, 'same', '', s[s.length - 1]); }],
    ['tbInsert', 'Insert pages from another PDF…', 'M4 4h8v16H4z M14 12h7 M18 9l3 3-3 3', () => { const s = selectedPages(); openInsertDialog(s[s.length - 1]); }],
    ['tbExtract', 'Extract selected pages to a new PDF…', 'M10 4h10v16H10z M3 12h10 M6 9l-3 3 3 3', () => openExtractDialog(rangeList(selectedPages()))],
    ['tbDel', 'Delete selected pages', 'M5 7h14 M10 7V4h4v3 M7 7l1 13h8l1-13 M10 11v6 M14 11v6', () => { const s = selectedPages(); if (s.length > 1 && !confirm(`Delete ${s.length} pages (${rangeList(s)})? You can undo with Ctrl+Z.`)) return; deletePages(s); }],
    ['tbRotL', 'Rotate selected pages counter-clockwise', 'M4 8V3 M4 8h5 M4.5 8A8 8 0 1 1 5 16', () => rotatePages(selectedPages(), -90)],
    ['tbRotR', 'Rotate selected pages clockwise', 'M20 8V3 M20 8h-5 M19.5 8A8 8 0 1 0 19 16', () => rotatePages(selectedPages(), 90)],
    ['tbUp', 'Move selected pages up one place', 'M12 19V5 M6 11l6-6 6 6', () => { const s = selectedPages(); movePages(s, s[0] - 2); }],
    ['tbDown', 'Move selected pages down one place', 'M12 5v14 M6 13l6 6 6-6', () => { const s = selectedPages(); movePages(s, s[s.length - 1] + 1); }]
  ];
  const bar = $('#thumbBar');
  bar.innerHTML = items.map(([id, title, path]) => `<button id="${id}" title="${title}" disabled>${I(path)}</button>`).join('');
  items.forEach(([id, , , fn]) => { $('#' + id).onclick = () => { if (S.pdf) fn(); }; });
})();


/* ---------------- images: open screenshots, paste, place on pages ---------------- */
const IMG_RE = /\.(png|jpe?g|jfif|gif|bmp|webp|avif)$/i;
const isImage = f => !!f && ((/^image\//.test(f.type || '') && !/svg|tiff/.test(f.type)) || IMG_RE.test(f.name || ''));
const isPdf = f => !!f && (/\.pdf$/i.test(f.name || '') || f.type === 'application/pdf');
const mimeFromName = n => /\.pdf$/i.test(n) ? 'application/pdf' : /\.jpe?g$|\.jfif$/i.test(n) ? 'image/jpeg' : /\.(png|gif|bmp|webp|avif)$/i.test(n) ? 'image/' + n.split('.').pop().toLowerCase() : '';
const OPEN_TYPES = [{ description: 'PDF or image', accept: { 'application/pdf': ['.pdf'], 'image/*': ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp'] } }];
const baseName = n => (n || 'Image').replace(/\.[^.\\/]+$/, '');
const SCREEN_DPI = 96; // an image pixel is 1/96 in, the same as on screen at 100%

function bytesToDataUrl(bytes, mime) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return `data:${mime};base64,` + btoa(s); }
function dataUrlBytes(u) { const b = atob(u.slice(u.indexOf(',') + 1)), out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; }
/* Decode any browser-readable picture. PNGs keep their exact bytes; everything else is redrawn
   (this also applies a phone photo's rotation flag) as PNG, or JPEG for photos. */
async function readImage(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { throw new Error(`${file.name || 'The image'} could not be read as a picture (supported: PNG, JPG, GIF, BMP, WebP).`); }
  const w = bmp.width, h = bmp.height;
  let bytes, mime;
  if (file.type === 'image/png' || /\.png$/i.test(file.name || '')) { bytes = new Uint8Array(await file.arrayBuffer()); mime = 'image/png'; }
  else {
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0);
    const photo = /jpe?g|jfif/i.test(file.type + (file.name || ''));
    mime = photo ? 'image/jpeg' : 'image/png';
    bytes = new Uint8Array(await (await new Promise(r => c.toBlob(r, mime, 0.92))).arrayBuffer());
  }
  bmp.close && bmp.close();
  return { bytes, mime, w, h };
}
async function imagesToPdf(files) { // one page per picture, page size = picture at 96 dpi
  const doc = await PDFDocument.create();
  for (const f of files) {
    const im = await readImage(f);
    const emb = im.mime === 'image/jpeg' ? await doc.embedJpg(im.bytes) : await doc.embedPng(im.bytes);
    const W = im.w * 72 / SCREEN_DPI, H = im.h * 72 / SCREEN_DPI;
    doc.addPage([W, H]).drawImage(emb, { x: 0, y: 0, width: W, height: H });
  }
  doc.setTitle(files.length === 1 ? baseName(files[0].name) : 'Images');
  return doc.save();
}
async function openImages(files, name) {
  if (S.dirty && !confirm('You have unsaved changes. Open the picture as a new document and discard them?')) return;
  busy('Opening ' + (files.length === 1 ? files[0].name || 'image' : files.length + ' images') + '…');
  try {
    const bytes = await imagesToPdf(files);
    await loadBytes(bytes, name || (files.length === 1 ? baseName(files[0].name || 'Screenshot') + '.pdf' : 'Images.pdf'), null);
    setDirty(true); // a new document that has not been saved yet
    toast(files.length === 1 ? 'Image opened as a PDF page. Save to keep it as a PDF.' : `${files.length} images opened, one per page. Save to keep them as a PDF.`, 4500);
  } catch (e) { console.error(e); toast(e.message || String(e), 6000); }
  busy(false);
}
/* One entry point for files from Open, drag-and-drop and the desktop app. */
async function routeFiles(files, handle) {
  files = files.filter(f => isPdf(f) || isImage(f));
  if (!files.length) { toast('Choose a PDF or an image file (PNG, JPG, GIF, BMP, WebP)'); return; }
  if (files.length === 1 && isPdf(files[0])) return openFile(files[0], handle);
  if (files.every(isImage)) return openImages(files);
  openMergeDialog(files); // several PDFs, or PDFs mixed with pictures
}
function imgElement(id) {
  const c = S.imgCache[id]; if (c) return c.complete && c.naturalWidth ? c : null;
  const d = S.images[id]; if (!d) return null;
  const im = new Image(); im.onload = () => requestDraw(); im.src = d.dataUrl; S.imgCache[id] = im; return null;
}
/* Put a picture on the current page as a markup that can be moved, resized (corners keep its
   proportions; hold Shift to stretch), restyled and deleted. `at` is a page point for its centre. */
async function placeImageFile(file, at, k = 0) {
  if (!S.pdf) return openImages([file]);
  let im; try { im = await readImage(file); } catch (e) { toast(e.message, 6000); return null; }
  const id = uid(); S.images[id] = { dataUrl: bytesToDataUrl(im.bytes, im.mime), mime: im.mime };
  const z = S.zoom, vw = scroller.clientWidth, vh = scroller.clientHeight;
  // natural size at 96 dpi, shrunk to fit 80 % of what is visible and of the page
  let W = im.w * 72 / SCREEN_DPI, H = im.h * 72 / SCREEN_DPI;
  const { r, u } = frameVecs(S.P.rot), pw = S.P.w, ph = S.P.h; // visible page size in page units
  const fit = Math.min(1, 0.8 * Math.min(vw / z, pw) / W, 0.8 * Math.min(vh / z, ph) / H); W *= fit; H *= fit;
  let c = at;
  if (!c) { c = s2pdf(vw / 2, vh / 2); const ps = pdf2s(c), b = { x0: S.ox, y0: S.oy, x1: S.ox + pw * z, y1: S.oy + ph * z };
    if (ps[0] < b.x0 || ps[0] > b.x1 || ps[1] < b.y0 || ps[1] > b.y1) c = s2pdf((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2); }
  c = add(c, mul(sub(r, u), 14 * k / z)); // several dropped at once: fan them out
  const m = newMarkup('image', [sub(sub(c, mul(r, W / 2)), mul(u, H / 2)), add(add(c, mul(r, W / 2)), mul(u, H / 2))], { imgId: id, subject: 'Image', comment: file.name && !/^image\.\w+$/.test(file.name) ? file.name : '' });
  keepOnPage(m); commitMarkup(m); if (S.tool !== 'select') setTool('select'); S.sel = m.id; refreshAll();
  toast('Image placed. Drag to move, drag a corner to resize (Shift = stretch). Ctrl+Z to undo.', 4000);
  return m;
}
async function pickAndPlaceImage() {
  const files = (await pickPdfFiles(true)).filter(isImage);
  for (const [k, f] of files.entries()) await placeImageFile(f, null, k);
}
/* Clipboard: Ctrl+V pastes a screenshot (Win+Shift+S, Print Screen, "Copy image") or a copied
   markup; Ctrl+Shift+V pastes a screenshot as a new page after the current one. */
const CLIP_TAG = 'PDFMK-MARKUP:';
document.addEventListener('copy', e => {
  const tag = (e.target.tagName || '').toLowerCase(); if (tag === 'input' || tag === 'textarea' || $('#modalWrap').classList.contains('show')) return;
  const m = selected(); if (!m) return;
  e.preventDefault(); S.clip = JSON.stringify(m); e.clipboardData.setData('text/plain', CLIP_TAG + S.clip); toast('Copied');
});
document.addEventListener('paste', async e => {
  const tag = (e.target.tagName || '').toLowerCase(); if (tag === 'input' || tag === 'textarea' || $('#modalWrap').classList.contains('show')) return;
  const cd = e.clipboardData; if (!cd) return;
  let file = [...(cd.files || [])].find(isImage);
  if (!file) for (const it of cd.items || []) if (it.kind === 'file' && /^image\//.test(it.type)) { file = it.getAsFile(); break; }
  const txt = cd.getData('text/plain') || '';
  const asPage = Date.now() - (S.pasteAsPage || 0) < 1500;
  if (file && Date.now() - (S.pasteHandledAt || 0) < 1500) { e.preventDefault(); return; } // already added as a page
  if (file) {
    e.preventDefault(); S.pasteAsPage = 0;
    if (!file.name || /^image\.\w+$/.test(file.name)) file = new File([file], 'Pasted image.' + ((file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')), { type: file.type });
    if (!S.pdf) return openImages([file], 'Pasted image.pdf');
    if (asPage) { try { const info = await readPdfInfo(file); await insertFromPdf(info, [1], 'after'); } catch (err) { toast(err.message, 6000); } return; }
    return placeImageFile(file);
  }
  const json = txt.startsWith(CLIP_TAG) ? txt.slice(CLIP_TAG.length) : (!txt && S.clip) ? S.clip : null;
  if (json && S.P) { e.preventDefault(); try { pasteMarkup(JSON.parse(json)); } catch (err) { } return; }
  if (S.pdf && !json) toast('Nothing to paste. Copy a screenshot (Win+Shift+S) or a markup first.');
});
/* Read a picture straight from the system clipboard (Ctrl+Shift+V and the Pages menu). The browser may
   ask once for permission to see the clipboard. */
async function readClipboardImage() {
  if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('This browser cannot read pictures from the clipboard here. Use Ctrl+V instead.');
  let items;
  try { items = await navigator.clipboard.read(); }
  catch (e) { throw new Error('The clipboard could not be read (permission was not given). Use Ctrl+V to place the screenshot on the page instead.'); }
  for (const it of items) { const t = it.types.find(t => /^image\//.test(t)); if (t) { const b = await it.getType(t); return new File([b], 'Pasted image.' + (t.split('/')[1] || 'png').replace('jpeg', 'jpg'), { type: t }); } }
  return null;
}
async function pasteClipboardAsPage() {
  let f; try { f = await readClipboardImage(); } catch (e) { if (Date.now() - (S.pasteAsPage || 0) < 1500) toast(e.message, 6000); return; }
  if (!f) { toast('There is no picture on the clipboard. Take a screenshot first (Win+Shift+S).'); S.pasteAsPage = 0; return; }
  S.pasteAsPage = 0; S.pasteHandledAt = Date.now();
  if (!S.pdf) return openImages([f], 'Pasted image.pdf');
  try { const info = await readPdfInfo(f); await insertFromPdf(info, [1], 'after'); } catch (e) { toast(e.message, 6000); }
}
function pasteMarkup(m) {
  if (m.type === 'image' && !S.images[m.imgId]) { toast('That image is no longer available to paste'); return; }
  m.id = uid(); const off = 14 / S.zoom; if (m.page === S.pageNum) m.pts = m.pts.map(q => [q[0] + off, q[1] - off]);
  m.page = S.pageNum; m.created = m.modified = new Date().toISOString(); keepOnPage(m);
  if (S.tool !== 'select') setTool('select'); // so the pasted markup can be moved at once
  commitMarkup(m); S.sel = m.id; refreshAll();
}

/* ---------------- new blank documents and page backgrounds ---------------- */
const PATTERNS = [['blank', 'Blank'], ['grid', 'Grid, 1/4 in squares'], ['eng', 'Engineering grid, 5 per inch'], ['dots', 'Dot grid, 1/4 in'], ['lined', 'Lined (narrow ruled)']];
const patternSelect = (def = 'blank') => `<select id="bPattern">${PATTERNS.map(([k, l]) => `<option value="${k}" ${k === def ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
/* Draw a light background pattern into the page itself (it is part of the page, like printed paper). */
function drawPattern(doc, page, pattern) {
  if (!pattern || pattern === 'blank') return;
  const { width: W, height: H } = page.getSize(), M = 36, f = n => (Math.round(n * 100) / 100).toString(), ops = [];
  const lines = (step, x0, y0, x1, y1, vert, horiz) => {
    if (vert) for (let x = x0; x <= x1 + 0.01; x += step) ops.push(`${f(x)} ${f(y0)} m ${f(x)} ${f(y1)} l`);
    if (horiz) for (let y = y0; y <= y1 + 0.01; y += step) ops.push(`${f(x0)} ${f(y)} m ${f(x1)} ${f(y)} l`);
  };
  const fitGrid = step => { const nx = Math.floor((W - 2 * M) / step), ny = Math.floor((H - 2 * M) / step), x0 = (W - nx * step) / 2, y0 = (H - ny * step) / 2; return [x0, y0, x0 + nx * step, y0 + ny * step]; };
  let out = 'q 1 J 1 j ';
  if (pattern === 'grid') { const g = fitGrid(18); lines(18, ...g, true, true); out += `0.70 0.80 0.90 RG 0.4 w ${ops.join(' ')} S `; }
  else if (pattern === 'eng') {
    const g = fitGrid(72); lines(14.4, ...g, true, true); out += `0.72 0.86 0.76 RG 0.25 w ${ops.join(' ')} S `; ops.length = 0;
    lines(72, ...g, true, true); out += `0.45 0.70 0.52 RG 0.6 w ${ops.join(' ')} S `;
  } else if (pattern === 'dots') {
    const [x0, y0, x1, y1] = fitGrid(18);
    for (let x = x0; x <= x1 + 0.01; x += 18) for (let y = y0; y <= y1 + 0.01; y += 18) ops.push(`${f(x)} ${f(y)} m ${f(x)} ${f(y)} l`);
    out += `0.55 0.60 0.68 RG 1.3 w ${ops.join(' ')} S `;
  } else if (pattern === 'lined') {
    const top = H - 72; for (let y = top; y >= M + 0.01; y -= 20.25) ops.push(`${f(M)} ${f(y)} m ${f(W - M)} ${f(y)} l`);
    out += `0.68 0.80 0.92 RG 0.5 w ${ops.join(' ')} S 0.90 0.55 0.55 RG 0.6 w ${f(M + 54)} ${f(M)} m ${f(M + 54)} ${f(H - M)} l S `;
  }
  out += 'Q';
  page.node.addContentStream(doc.context.register(doc.context.flateStream(out)));
}
async function createBlankDoc(count, sizeKey, orient, pattern) {
  let [w, h] = sizeKey.split('x').map(Number); if ((orient === 'landscape') !== (w > h)) [w, h] = [h, w];
  const doc = await PDFDocument.create(); doc.setTitle('Untitled');
  for (let i = 0; i < count; i++) drawPattern(doc, doc.addPage([w, h]), pattern);
  return doc.save();
}
function openNewDocDialog() {
  const sizes = PAPER.filter(p => p[0] !== 'same');
  modal(`<h2>New blank PDF</h2>
    <div class="row"><label>Page size</label><select id="nSize">${sizes.map(([k, l]) => `<option value="${k}" ${k === LS.get('newSize', '612x792') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="row"><label>Orientation</label><select id="nOrient"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></div>
    <div class="row"><label>Pages</label><input type="number" id="nCount" min="1" max="200" value="1"></div>
    <div class="row"><label>Background</label>${patternSelect(LS.get('newPattern', 'blank'))}</div>
    <div class="note">You can add text, shapes, measurements and pasted screenshots to it, and add more pages later from the page toolbar.</div>
    <div class="err" id="mErr"></div>
    <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mOk">Create</button></div>`);
  $('#nOrient').value = LS.get('newOrient', 'portrait');
  $('#mCancel').onclick = closeModal;
  $('#mOk').onclick = async () => {
    const n = parseInt($('#nCount').value, 10);
    if (!(n >= 1 && n <= 200)) { $('#mErr').textContent = 'Enter a number of pages from 1 to 200.'; return; }
    const o = [n, $('#nSize').value, $('#nOrient').value, $('#bPattern').value];
    LS.set('newSize', o[1]); LS.set('newOrient', o[2]); LS.set('newPattern', o[3]);
    if (S.dirty && !confirm('You have unsaved changes. Start a new document and discard them?')) return;
    closeModal(); busy('Creating…');
    try { await loadBytes(await createBlankDoc(...o), 'Untitled.pdf', null); setDirty(true); toast('New document. Save (Ctrl+S) to choose where it goes.', 4000); }
    catch (e) { console.error(e); toast('Could not create the document: ' + (e.message || e), 6000); }
    busy(false);
  };
}

/* ---------------- UI wiring ---------------- */
function buildToolbar() {
  const nav = $('#tools'); let grp = null;
  for (const t of TOOLS) {
    if (t.g) { grp = document.createElement('div'); grp.className = 'tgroup'; grp.innerHTML = `<span class="glabel">${t.g}</span>`; nav.appendChild(grp); }
    const b = document.createElement('button'); b.className = 'tool'; b.dataset.tool = t.id; b.title = `${t.label} (${t.key.toUpperCase()})`;
    b.innerHTML = svg(IC[t.id], t.id === 'perimeter' ? 'stroke-dasharray="3 2"' : '') + `<span>${t.label}</span>`;
    b.onclick = () => setTool(t.id); grp.appendChild(b);
    if (t.id === 'pan') {
      const k = document.createElement('button'); k.id = 'btnKeep'; k.className = 'tool'; k.innerHTML = svg(IC.keep) + '<span>Keep tool</span>';
      k.onclick = () => { setKeepTool(!S.keepTool); toast(S.keepTool ? 'Keep tool is on: a tool stays selected until you pick another or press Esc.' : 'Keep tool is off: after one markup, Select comes back.'); focusEditor(); };
      grp.appendChild(k);
    }
  }
  setKeepTool(S.keepTool);
  $('#btnNew').innerHTML = svg(IC.newdoc) + 'New'; $('#btnOpen').innerHTML = svg(IC.open) + 'Open'; $('#btnSave').innerHTML = svg(IC.save) + 'Save';
  $('#btnUndo').innerHTML = svg(IC.undo); $('#btnRedo').innerHTML = svg(IC.redo); $('#btnSettings').innerHTML = svg(IC.gear);
}
function resizeOverlay() {
  const d = DPR(), w = viewer.clientWidth, h = viewer.clientHeight;
  overlay.width = Math.round(w * d); overlay.height = Math.round(h * d); overlay.style.width = w + 'px'; overlay.style.height = h + 'px';
  if (S.P) { if (S.fitMode) { S.zoom = fitZoom(S.fitMode === 'width'); hiresC.style.display = 'none'; } layout(); scheduleHires(); } requestDraw();
}
new ResizeObserver(resizeOverlay).observe(viewer);
buildToolbar(); applyTheme();
$('#btnOpen').onclick = openDialog; $('#btnOpen2').onclick = openDialog; $('#btnNew').onclick = () => openNewDocDialog(); $('#btnNew2').onclick = () => openNewDocDialog(); $('#btnMerge2').onclick = () => openMergeDialog([]);
$('#btnPages').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); pagesMenu(r.left, r.bottom + 4); };
$('#btnSave').onclick = save; $('#btnSaveAs').onclick = saveAs;
$('#btnUndo').onclick = doUndo; $('#btnRedo').onclick = doRedo;
// bottom view bar
$('#btnFirst').innerHTML = icon('M6 5v14 M18 6l-7 6 7 6'); $('#btnPrev').innerHTML = icon('M15 6l-6 6 6 6');
$('#btnNext').innerHTML = icon('M9 6l6 6-6 6'); $('#btnLast').innerHTML = icon('M18 5v14 M6 6l7 6-7 6');
$('#btnZoomOut').innerHTML = icon('M10.5 4a6.5 6.5 0 110 13 6.5 6.5 0 010-13z M15.5 15.5L20 20 M7.5 10.5h6');
$('#btnZoomIn').innerHTML = icon('M10.5 4a6.5 6.5 0 110 13 6.5 6.5 0 010-13z M15.5 15.5L20 20 M7.5 10.5h6 M10.5 7.5v6');
$('#btnFitW').innerHTML = icon('M3 5v14 M21 5v14 M6 12h12 M6 12l3-3 M6 12l3 3 M18 12l-3-3 M18 12l-3 3') + '<span class="lbl">Fit width</span>';
$('#btnFitP').innerHTML = icon('M5 3h14v18H5z M9 8l-1.5-1.5 M15 8l1.5-1.5 M9 16l-1.5 1.5 M15 16l1.5 1.5') + '<span class="lbl">Fit page</span>';
$('#btnActual').innerHTML = '<b style="font-size:11px;letter-spacing:-.3px">1:1</b><span class="lbl">Actual size</span>';
$('#btnFirst').onclick = () => gotoPage(1); $('#btnLast').onclick = () => gotoPage(S.numPages);
$('#btnPrev').onclick = () => gotoPage(navBase() - 1); $('#btnNext').onclick = () => gotoPage(navBase() + 1);
function selectOnFocus(inp) { // click or Ctrl+G selects the whole value so typing replaces it
  let justFocused = false;
  inp.addEventListener('focus', () => { inp.select(); justFocused = true; });
  inp.addEventListener('mouseup', e => { if (justFocused) { e.preventDefault(); inp.select(); } justFocused = false; });
}
const pageIn = $('#pageInput');
selectOnFocus(pageIn);
pageIn.addEventListener('keydown', e => {
  if (e.key === 'Enter') { const v = parseInt(pageIn.value, 10); pageIn.blur(); if (v >= 1 && v <= S.numPages) gotoPage(v); else { toast(`Enter a page from 1 to ${S.numPages}`); updateViewbar(); } }
  else if (e.key === 'Escape') { pageIn.blur(); updateViewbar(); }
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); gotoPage(navBase() + (e.key === 'ArrowUp' ? -1 : 1)); }
});
pageIn.addEventListener('blur', () => setTimeout(updateViewbar, 0));
const zoomIn = $('#zoomInput');
selectOnFocus(zoomIn);
zoomIn.addEventListener('keydown', e => {
  if (e.key === 'Enter') { const v = parseFloat(zoomIn.value); zoomIn.blur(); if (v > 0) setZoom(clamp(v, 5, 4800) / ZOOM_PCT); else updateViewbar(); }
  else if (e.key === 'Escape') { zoomIn.blur(); updateViewbar(); }
});
zoomIn.addEventListener('blur', () => setTimeout(updateViewbar, 0));
$('#btnZoomMenu').onclick = zoomMenu;
$('#btnZoomIn').onclick = () => zoomBy(1); $('#btnZoomOut').onclick = () => zoomBy(-1);
$('#btnFitW').onclick = () => fitTo('width'); $('#btnFitP').onclick = () => fitTo('page'); $('#btnActual').onclick = () => setZoom(100 / ZOOM_PCT);
updateViewbar();
$('#scaleBtn').onclick = openScaleDialog; $('#btnHelp').onclick = showHelp; $('#btnSettings').onclick = showSettings;
$('#btnCsv').onclick = exportCsv; $('#listFilter').onchange = renderList; $('#listType').onchange = renderList;
const toggle = (btn, el) => { $(btn).onclick = () => { $(el).classList.toggle('hidden'); $(btn).classList.toggle('on', !$(el).classList.contains('hidden')); LS.set('hide' + el, $(el).classList.contains('hidden')); }; if (LS.get('hide' + el, false)) { $(el).classList.add('hidden'); $(btn).classList.remove('on'); } };
toggle('#btnThumbs', '#thumbs'); toggle('#btnProps', '#props'); toggle('#btnList', '#list');
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button'); if (b) b.blur(); });
// desktop app: PDFs opened from Explorer ("Open with", drag onto the .exe) arrive here
if (window.desktopApp) window.desktopApp.onOpenFile((name, bytes) => routeFiles([new File([bytes], name, { type: mimeFromName(name) })], null));
window.addEventListener('beforeunload', e => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
setTool('select');
renderList();
// test hook
window.__pmk = { keepOnPage, viewBounds, setKeepTool, placeImageFile, routeFiles, imagesToPdf, createBlankDoc, openNewDocDialog, readImage, rotatePages, movePages, selectedPages, geom, screenBounds, hitTest, selected, fmtArea, wrapText, rangeText, fitTo, zoomBy, labelBox, frameVecs, boxFrame, describeRatio, PRESETS, PT_M, ZOOM_PCT, insertBlankPages, insertFromPdf, deletePages, parseRange, doUndo, doRedo, runMerge, addMergeFiles, openMergeDialog, extractPages, S, loadBytes, buildPdfBytes, gotoPage, setTool, setZoom, pdf2s, s2pdf, measure, parseLength, fmtLen, applyScale, fitTextBox, commitMarkup, newMarkup, startEdit, commitEdit };
