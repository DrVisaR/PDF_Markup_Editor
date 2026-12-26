const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const APP = 'file://' + path.resolve(__dirname, '../dist/PDF-Markup-Measure.html');
const FX = path.join(__dirname, 'fx'), OUT = path.join(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
class AE extends Error { }
const ok = (c, m) => { if (!c) throw new AE(m || 'assertion failed'); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new AE(`${m}: got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`); };
const near = (a, b, t, m) => { if (!(Math.abs(a - b) <= t)) throw new AE(`${m}: got ${a} expected ${b} ±${t}`); };
const tests = []; const T = (g, n, fn, o = {}) => tests.push({ g, n, fn, o });
let browser;
class H {
  constructor(p, c) { this.page = p; this.ctx = c; this.errors = []; this.dialogs = []; this.downloads = []; this.dismissNext = false; }
  ev(f, a) { return this.page.evaluate(f, a); }
  async open(name) { const b = await this.ev(() => window.__pmk.S.pdf ? window.__pmk.S.fileName + window.__pmk.S.numPages + Math.random() : null);
    await this.page.setInputFiles('#fileInput', [].concat(name).map(n => path.isAbsolute(n) ? n : path.join(FX, n)));
    await this.idle(); await sleep(250); }
  async idle() { await sleep(120); await this.page.waitForFunction(() => !document.querySelector('#busy').classList.contains('show'), null, { timeout: 60000 }); await sleep(120); }
  state() { return this.ev(() => { const S = window.__pmk.S; return { n: S.numPages, page: S.pageNum, tool: S.tool, sel: S.sel, dirty: S.dirty, markups: S.markups.length, name: S.fileName, undo: S.undo.length }; }); }
  markups() { return this.ev(() => JSON.parse(JSON.stringify(window.__pmk.S.markups))); }
  async box() { return this._b || (this._b = await this.page.locator('#scroller').boundingBox()); }
  async scr(p) { const b = await this.box(), s = await this.ev(p => window.__pmk.pdf2s(p), p); return [b.x + s[0], b.y + s[1]]; }
  async click(p, o) { const [x, y] = await this.scr(p); await this.page.mouse.click(x, y, o); await sleep(50); }
  async drag(a, b, o = {}) { const [x1, y1] = await this.scr(a), [x2, y2] = await this.scr(b); if (o.shift) await this.page.keyboard.down('Shift');
    await this.page.mouse.move(x1, y1); await this.page.mouse.down(); await this.page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 }); await this.page.mouse.move(x2, y2, { steps: 3 }); await this.page.mouse.up();
    if (o.shift) await this.page.keyboard.up('Shift'); await sleep(60); }
  async key(k) { await this.page.keyboard.press(k); await sleep(50); }
  toast() { return this.ev(() => { const t = document.querySelector('#toast'); return t.style.display === 'block' ? t.textContent : ''; }); }
  modalOpen() { return this.ev(() => document.querySelector('#modalWrap').classList.contains('show')); }
  async shot(n) { await this.page.screenshot({ path: path.join(OUT, n + '.png') }); }
  async saveTo(n) { const b64 = await this.ev(async () => { const b = await window.__pmk.buildPdfBytes(); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); });
    const f = path.join(OUT, n); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; }
  // simulate a real clipboard paste of a file (what Win+Shift+S then Ctrl+V delivers)
  async pasteFile(name, mime, opts = {}) { const b64 = fs.readFileSync(path.join(FX, name)).toString('base64');
    if (opts.shift) { await this.page.keyboard.down('Control'); await this.page.keyboard.down('Shift'); await this.page.keyboard.press('KeyV'); await this.page.keyboard.up('Shift'); await this.page.keyboard.up('Control'); }
    await this.ev(([b64, mime, fname]) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const dt = new DataTransfer(); dt.items.add(new File([u], fname, { type: mime })); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, [b64, mime, opts.as || 'image.png']);
    await this.idle(); }
}
async function newApp(o = {}) {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: o.viewport || { width: 1500, height: 950 } });
  await ctx.addInitScript(() => { window.showOpenFilePicker = undefined; window.showSaveFilePicker = undefined; window.showDirectoryPicker = undefined; });
  const p = await ctx.newPage(), h = new H(p, ctx);
  p.on('pageerror', e => h.errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') h.errors.push('console: ' + m.text()); });
  p.on('dialog', async d => { h.dialogs.push(d.type() + ':' + d.message()); if (h.dismissNext) { h.dismissNext = false; await d.dismiss(); } else await d.accept(); });
  p.on('download', d => h.downloads.push(d));
  await p.goto(APP); await p.waitForFunction(() => window.__pmk); return h;
}
const py = (code, ...a) => execFileSync('python3', ['-W', 'ignore', '-c', code, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const qpdfOk = f => { try { execFileSync('qpdf', ['--check', f]); return true; } catch (e) { return String(e.stdout); } };
async function run(filter) {
  browser = await chromium.launch(); const res = []; const t0 = Date.now();
  for (const t of tests) {
    const id = t.g + ' / ' + t.n; if (filter && !id.toLowerCase().includes(filter.toLowerCase())) continue;
    let h = null, st = 'PASS', err = ''; const s0 = Date.now();
    try { await Promise.race([t.fn({ newApp: async o => (h = await newApp(o)) }), sleep(t.o.timeout || 120000).then(() => { throw new Error('timeout'); })]);
      if (h && h.errors.length && !t.o.allowErrors) { st = 'FAIL'; err = 'JS errors: ' + h.errors.slice(0, 3).join(' | '); } }
    catch (e) { st = 'FAIL'; err = (e instanceof AE ? '' : (e.stack || '').split('\n').slice(0, 2).join(' ') + ' ') + e.message + (h && h.errors.length ? ' | JS: ' + h.errors.slice(0, 2).join(' | ') : ''); if (h) await h.shot('FAIL_' + id.replace(/\W+/g, '_')).catch(() => { }); }
    if (h) await h.ctx.close().catch(() => { });
    res.push({ id, st }); console.log(`${st === 'PASS' ? '✓' : '✗'} ${id} (${Date.now() - s0} ms)${err ? '\n    ' + err.slice(0, 600) : ''}`);
  }
  await browser.close(); const f = res.filter(r => r.st !== 'PASS').length;
  console.log(`\n${res.length - f}/${res.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`); return f;
}
module.exports = { T, run, ok, eq, near, sleep, FX, OUT, py, qpdfOk, path, fs };
