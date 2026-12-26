const { T, ok, eq, near, sleep, FX, OUT, py, qpdfOk, path, fs } = require('./lib');
const I = 72;
// colour of a saved PDF page at a fractional position, rendered by pdfium (Chrome's engine)
const px = (f, page, fx, fy) => JSON.parse(py(`
import sys, json, pypdfium2 as pdfium
p = pdfium.PdfDocument(sys.argv[1])[int(sys.argv[2])]; im = p.render(scale=1, draw_annots=True).to_pil().convert('RGB')
print(json.dumps(list(im.getpixel((int(float(sys.argv[3])*(im.width-1)), int(float(sys.argv[4])*(im.height-1)))))))`, f, String(page), String(fx), String(fy)));
const info = f => JSON.parse(py(`
import sys, json
from pypdf import PdfReader
r = PdfReader(sys.argv[1]); out = []
for p in r.pages:
    res = p.get('/Resources') or {}
    xo = res.get('/XObject') or {}
    an = [a.get_object() for a in (p.get('/Annots') or [])]
    out.append({'w': round(float(p.mediabox.width), 2), 'h': round(float(p.mediabox.height), 2), 'rot': int(p.get('/Rotate', 0) or 0), 'xobj': len(xo),
      'annots': [str(a.get('/Subtype')) + ':' + str(a.get('/Name', '')) for a in an]})
imgs = set()
for i in range(1, len(r.xref_objStm) + 4000):
    try: o = r.get_object(i)
    except Exception: continue
    if hasattr(o, 'get') and o.get('/Subtype') == '/Image': imgs.add(i)
print(json.dumps({'pages': out, 'images': len(imgs)}))`, f));
const isRed = c => c[0] > 180 && c[1] < 70 && c[2] < 70;

T('images', 'open a PNG screenshot: one page at 96 dpi, unsaved new document, saves as PDF', async ({ newApp }) => {
  const h = await newApp(); await h.open('shot.png');
  const s = await h.state(); eq([s.n, s.name, s.dirty, s.markups], [1, 'shot.pdf', true, 0], 'state');
  eq(await h.ev(() => [Math.round(window.__pmk.S.P.w), Math.round(window.__pmk.S.P.h)]), [900, 600], '1200x800 px -> 12.5x8.33 in');
  ok(await h.ev(() => document.title.startsWith('•')), 'marked unsaved');
  ok((await h.toast()).includes('Save'), 'toast tells how to keep it');
  const f = await h.saveTo('shot_saved.pdf'); ok(qpdfOk(f) === true, 'valid PDF');
  ok(isRed(px(f, 0, 200 / 1199, 400 / 799)), 'red square at the same place in the saved PDF');
  const c = px(f, 0, 0.5, 40 / 799); ok(c[2] > 200 && c[0] < 80, 'blue header ' + c);
  await h.shot('img_open');
});
T('images', 'open several images at once: one page each, in order; GIF, BMP, WebP, transparent PNG', async ({ newApp }) => {
  const h = await newApp(); await h.open(['shot.png', 'small.gif', 'pic.bmp', 'pic.webp', 'alpha.png']);
  const s = await h.state(); eq([s.n, s.name], [5, 'Images.pdf'], '5 pages');
  const f = await h.saveTo('multi.pdf'); const i = info(f);
  eq(i.pages.map(p => [Math.round(p.w), Math.round(p.h)]), [[900, 600], [150, 75], [240, 180], [240, 180], [300, 225]], 'page sizes');
  const g = px(f, 1, 0.5, 0.5); ok(g[1] > 180 && g[2] > 180 && g[0] < 40, 'gif colour ' + g);
  const w = px(f, 3, 0.5, 0.5); ok(w[0] > 230 && w[1] > 90 && w[1] < 150, 'webp colour ' + w);
  const a = px(f, 4, 0.02, 0.02); ok(a[0] > 240 && a[1] > 240, 'transparent corner shows white ' + a);
});
T('images', 'phone photo with a rotation flag opens upright', async ({ newApp }) => {
  const h = await newApp(); await h.open('photo.jpg');
  eq(await h.ev(() => [Math.round(window.__pmk.S.P.w), Math.round(window.__pmk.S.P.h)]), [225, 450], 'portrait 300x600 px');
  const f = await h.saveTo('photo.pdf'); const top = px(f, 0, 0.5, 0.05); ok(top[2] > 150 && top[0] < 60, 'blue band at top after rotation ' + top);
});
T('images', 'unreadable image and mixed files', async ({ newApp }) => {
  const h = await newApp(); await h.open('fake.png');
  ok((await h.toast()).includes('could not be read'), 'friendly error: ' + await h.toast()); eq((await h.state()).n, 0, 'nothing opened');
  await h.open(['plan.pdf', 'shot.png']); ok(await h.modalOpen(), 'PDF + image -> merge dialog');
  eq(await h.ev(() => document.querySelectorAll('.mrow').length), 2, 'both listed');
  await h.page.click('#mOk'); await h.idle(); eq((await h.state()).n, 4, 'merged 3 + 1');
}, { allowErrors: true });
T('images', 'drop an image: no document opens it; open document places it where dropped', async ({ newApp }) => {
  const h = await newApp();
  const drop = (x, y) => h.ev(([b64, x, y]) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const dt = new DataTransfer(); dt.items.add(new File([u], 'shot.png', { type: 'image/png' }));
    document.querySelector('#viewer').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: x, clientY: y })); }, [fs.readFileSync(path.join(FX, 'shot.png')).toString('base64'), x, y]);
  await drop(700, 400); await h.idle(); eq((await h.state()).n, 1, 'opened');
  await h.open('plan.pdf'); const [x, y] = await h.scr([20 * I, 12 * I]); await drop(x, y); await h.idle();
  const m = (await h.markups())[0]; eq(m.type, 'image', 'image markup'); eq(m.page, 1, 'page 1');
  near((m.pts[0][0] + m.pts[1][0]) / 2, 20 * I, 6, 'centred x'); near((m.pts[0][1] + m.pts[1][1]) / 2, 12 * I, 6, 'centred y');
  eq((await h.state()).n, 3, 'document kept');
});
T('paste', 'Ctrl+V with no document opens the screenshot', async ({ newApp }) => {
  const h = await newApp(); await h.pasteFile('shot.png', 'image/png');
  const s = await h.state(); eq([s.n, s.name, s.dirty], [1, 'Pasted image.pdf', true], 'opened pasted image');
});
T('paste', 'Ctrl+V on a document places the screenshot on the page, centred and selected', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.pasteFile('shot.png', 'image/png');
  const s = await h.state(), m = (await h.markups())[0];
  eq([s.markups, m.type, s.sel === m.id, s.tool], [1, 'image', true, 'select'], 'placed and selected');
  const W = Math.abs(m.pts[1][0] - m.pts[0][0]), H = Math.abs(m.pts[1][1] - m.pts[0][1]); near(W / H, 1.5, 0.01, 'aspect kept');
  ok(W <= 900 + 0.1, 'not bigger than 96-dpi size');
  await h.key('Control+z'); eq((await h.state()).markups, 0, 'undo paste'); await h.key('Control+y'); eq((await h.state()).markups, 1, 'redo');
  await h.shot('paste_on_page');
});
T('paste', 'big screenshot on a small page is shrunk to fit', async ({ newApp }) => {
  const h = await newApp(); await h.ev(async () => { const b = await window.__pmk.createBlankDoc(1, '612x792', 'portrait', 'blank'); await window.__pmk.loadBytes(b, 'u.pdf', null); }); await h.idle();
  await h.pasteFile('shot.png', 'image/png'); const m = (await h.markups())[0];
  ok(Math.abs(m.pts[1][0] - m.pts[0][0]) <= 612 * 0.8 + 0.5, 'fits 80% of page width'); for (const p of m.pts) ok(p[0] >= 0 && p[0] <= 612 && p[1] >= 0 && p[1] <= 792, 'inside page');
});
T('paste', 'Ctrl+Shift+V inserts the screenshot as a new page after the current one', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.ev(() => window.__pmk.gotoPage(2)); await sleep(300);
  await h.ev(b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    navigator.clipboard.read = async () => [{ types: ['image/png'], getType: async () => new Blob([u], { type: 'image/png' }) }]; }, fs.readFileSync(path.join(FX, 'shot.png')).toString('base64'));
  await h.page.click('#status'); await h.key('Control+Shift+v'); await h.idle();
  const s = await h.state(); eq([s.n, s.page, s.markups], [4, 3, 0], 'page 3 is the screenshot');
  eq(await h.ev(() => [Math.round(window.__pmk.S.P.w), Math.round(window.__pmk.S.P.h)]), [900, 600], 'screenshot page size');
  await h.page.click('#btnPages'); await h.page.click('#menu button:has-text("Paste screenshot as a new page")'); await h.idle(); eq((await h.state()).n, 5, 'menu item adds another');
  await h.ev(() => { navigator.clipboard.read = async () => { throw new Error('denied'); }; }); await h.page.click('#status'); await h.key('Control+Shift+v'); await sleep(300);
  ok((await h.toast()).includes('Ctrl+V'), 'denied permission explained: ' + await h.toast()); eq((await h.state()).n, 5, 'nothing added');
});
T('paste', 'real keyboard Ctrl+V from the system clipboard', async ({ newApp }) => {
  const h = await newApp(); await h.ctx.grantPermissions(['clipboard-read', 'clipboard-write']); await h.open('plan.pdf');
  const b64 = fs.readFileSync(path.join(FX, 'shot.png')).toString('base64');
  const wrote = await h.ev(async b64 => { try { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([u], { type: 'image/png' }) })]); return true; } catch (e) { return String(e); } }, b64);
  if (wrote !== true) { console.log('    (clipboard API unavailable here: ' + wrote + ')'); return; }
  await h.page.click('#status'); await h.key('Control+v'); await h.idle();
  eq((await h.markups()).map(m => m.type), ['image'], 'pasted from real clipboard');
  await h.page.click('#status'); await h.key('Control+Shift+v'); await h.idle();
  eq((await h.state()).n, 4, 'Ctrl+Shift+V added a page');
});
T('paste', 'copy/paste of markups still works and wins over an old screenshot', async ({ newApp }) => {
  const h = await newApp(); await h.ctx.grantPermissions(['clipboard-read', 'clipboard-write']); await h.open('plan.pdf');
  await h.key('r'); await h.drag([5 * I, 5 * I], [9 * I, 8 * I]); await h.key('v'); await h.click([5 * I, 6.5 * I]);
  ok((await h.state()).sel, 'selected'); await h.key('Control+c'); await h.key('Control+v'); await h.idle();
  eq((await h.markups()).map(m => m.type), ['rect', 'rect'], 'markup pasted');
  await h.key('Control+v'); await h.idle(); eq((await h.state()).markups, 3, 'pasted again');
  await h.key('Control+d'); eq((await h.state()).markups, 4, 'duplicate');
});
T('imgmarkup', 'move, resize with locked proportions, Shift to stretch, style, delete', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.pasteFile('shot.png', 'image/png');
  let m = (await h.markups())[0]; const c = [(m.pts[0][0] + m.pts[1][0]) / 2, (m.pts[0][1] + m.pts[1][1]) / 2];
  await h.drag(c, [c[0] + 100, c[1] - 50]); let m2 = (await h.markups())[0]; near(m2.pts[0][0] - m.pts[0][0], 100, 1.5, 'moved x'); near(m2.pts[0][1] - m.pts[0][1], -50, 1.5, 'moved y');
  const corner = () => h.ev(id => { const P = window.__pmk, m = P.S.markups.find(x => x.id === id); return [Math.max(m.pts[0][0], m.pts[1][0]), Math.min(m.pts[0][1], m.pts[1][1])]; }, m.id);
  let br = await corner(); await h.drag(br, [br[0] + 200, br[1] - 30]);
  m2 = (await h.markups())[0]; let W = Math.abs(m2.pts[1][0] - m2.pts[0][0]), H = Math.abs(m2.pts[1][1] - m2.pts[0][1]); near(W / H, 1.5, 0.02, 'proportions kept');
  br = await corner(); await h.drag(br, [br[0] + 150, br[1]], { shift: true });
  m2 = (await h.markups())[0]; W = Math.abs(m2.pts[1][0] - m2.pts[0][0]); H = Math.abs(m2.pts[1][1] - m2.pts[0][1]); ok(Math.abs(W / H - 1.5) > 0.1, 'shift stretches ' + (W / H));
  ok(await h.ev(() => document.querySelector('#props .target').textContent === 'Image'), 'props panel');
  ok(await h.ev(() => !document.querySelector('#props input[data-k=fontSize]') && !document.querySelector('#props input[data-k=hasFill]')), 'no font/fill for images');
  await h.page.locator('#props input[data-k=width]').fill('2'); await h.page.locator('#props input[data-k=opacity]').fill('0.5');
  m2 = (await h.markups())[0]; eq([m2.style.width, m2.style.opacity], [2, 0.5], 'border and opacity');
  ok(await h.ev(() => document.querySelector('#listBody').textContent.includes('Image')), 'in markups list');
  await h.page.click('#status'); await h.key('Delete'); eq((await h.state()).markups, 0, 'deleted'); await h.key('Control+z'); eq((await h.state()).markups, 1, 'undo');
});
T('imgmarkup', 'save and reopen: picture lands where placed and stays editable; embedded once', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.pasteFile('shot.png', 'image/png');
  await h.key('Control+d'); await h.key('Control+d'); // three markups, one picture
  const before = await h.markups(); const f = await h.saveTo('img_saved.pdf'); ok(qpdfOk(f) === true, 'valid');
  const i = info(f); eq(i.pages[0].annots, ['/Stamp:/Image', '/Stamp:/Image', '/Stamp:/Image'], 'image stamps'); eq(i.images, 1, 'picture stored once');
  // pdfium renders the red square of the first copy where the app shows it
  const m = before[2], x0 = Math.min(m.pts[0][0], m.pts[1][0]), y1 = Math.max(m.pts[0][1], m.pts[1][1]), W = Math.abs(m.pts[1][0] - m.pts[0][0]);
  const sx = x0 + W * (200 / 1200), sy = y1 - W / 1.5 * (400 / 800); // centre of red square, page units
  ok(isRed(px(f, 0, sx / (36 * I), 1 - sy / (24 * I))), 'red square position in saved PDF (top copy)');
  await h.open(f); const after = await h.markups();
  eq(after.map(m => [m.type, m.imgId]), before.map(m => [m.type, m.imgId]), 'reopened as editable images');
  eq(await h.ev(id => !!window.__pmk.S.images[id], after[0].imgId), true, 'image data restored');
  const f2 = await h.saveTo('img_saved2.pdf'); const sz = [fs.statSync(f).size, fs.statSync(f2).size]; ok(Math.abs(sz[1] - sz[0]) < 2000, 'no growth on resave ' + sz);
});
T('imgmarkup', 'reopen in a fresh window (no cached picture) still shows it', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.pasteFile('photo.jpg', 'image/jpeg', { as: 'photo.jpg' }); const f = await h.saveTo('img_fresh.pdf'); await h.ctx.close();
  const h2 = await newApp(); await h2.open(f); const m = (await h2.markups())[0]; eq(m.type, 'image', 'image');
  eq(await h2.ev(id => window.__pmk.S.images[id].mime, m.imgId), 'image/jpeg', 'jpeg kept');
  await sleep(300); const drawn = await h2.ev(id => { const c = window.__pmk.S.imgCache[id]; return !!(c && c.naturalWidth); }, m.imgId); ok(drawn, 'picture decoded and drawn');
});
T('imgmarkup', 'pictures on rotated pages stay upright on screen and in the saved file', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.ev(() => window.__pmk.gotoPage(2)); await sleep(300);
  await h.pasteFile('shot.png', 'image/png'); const m = (await h.markups())[0];
  const b = await h.ev(m => window.__pmk.screenBounds(m), m); near((b.x1 - b.x0) / (b.y1 - b.y0), 1.5, 0.02, 'landscape on screen');
  const f = await h.saveTo('img_rot.pdf');
  const res = JSON.parse(py(`
import sys, json, pypdfium2 as pdfium
im = pdfium.PdfDocument(sys.argv[1])[1].render(scale=0.5, draw_annots=True).to_pil().convert('RGB')
W, H = im.size; red = [(x, y) for x in range(0, W, 2) for y in range(0, H, 2) if (lambda c: c[0] > 180 and c[1] < 70 and c[2] < 70)(im.getpixel((x, y)))]
blue = [(x, y) for x in range(0, W, 2) for y in range(0, H, 2) if (lambda c: c[2] > 200 and c[0] < 80 and c[1] < 140)(im.getpixel((x, y)))]
print(json.dumps({'red': [sum(p[0] for p in red)/len(red), sum(p[1] for p in red)/len(red)], 'blue': [sum(p[0] for p in blue)/len(blue), sum(p[1] for p in blue)/len(blue)], 'by': [min(p[1] for p in blue), max(p[1] for p in blue)], 'bx': [min(p[0] for p in blue), max(p[0] for p in blue)]}))`, f));
  ok(res.blue[1] < res.red[1], 'blue header is above the red square (upright) ' + JSON.stringify(res));
  ok(res.bx[1] - res.bx[0] > (res.by[1] - res.by[0]) * 4, 'header band runs left-right');
});
T('imgmarkup', 'page operations and extract keep pictures', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.pasteFile('shot.png', 'image/png');
  await h.ev(() => window.__pmk.insertBlankPages(1, 'same', '', 'start')); await h.idle();
  let m = (await h.markups())[0]; eq([m.type, m.page], ['image', 2], 'moved with its page');
  await h.ev(() => window.__pmk.rotatePages([2], 90)); await h.idle(); m = (await h.markups())[0]; eq(m.type, 'image', 'kept after rotate');
  await h.key('Control+z'); await h.idle(); await h.key('Control+z'); await h.idle(); m = (await h.markups())[0]; eq(m.page, 1, 'undo page ops');
  await h.ev(() => window.__pmk.extractPages([1], { split: false, markups: true, removeAfter: false })); await sleep(1500);
  ok(h.downloads.length === 1, 'extracted'); const f = path.join(OUT, 'img_extract.pdf'); await h.downloads[0].saveAs(f);
  eq(info(f).pages[0].annots, ['/Stamp:/Image'], 'picture in extracted page');
});
T('imgmarkup', 'Image tool button and J key open the picture chooser', async ({ newApp }) => {
  const h = await newApp(); await h.key('j'); ok((await h.toast()).includes('Open or create'), 'needs a document first');
  await h.open('plan.pdf');
  let [fc] = await Promise.all([h.page.waitForEvent('filechooser'), h.page.click('.tool[data-tool="image"]')]);
  await fc.setFiles([path.join(FX, 'shot.png'), path.join(FX, 'small.gif')]); await h.idle(); await sleep(300);
  eq((await h.markups()).map(m => m.type), ['image', 'image'], 'two pictures placed');
  await h.ev(() => { window.__picks = 0; const i = document.querySelector('#pickInput'); i.click = () => { window.__picks++; }; });
  await h.page.click('#status'); await h.key('j'); eq(await h.ev(() => window.__picks), 1, 'J opens the picture chooser');
});
T('pages', 'insert pages from an image, and drop an image on the thumbnails', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf');
  await h.page.click('#btnPages'); const [fc] = await Promise.all([h.page.waitForEvent('filechooser'), h.page.click('#menu button:has-text("Insert pages from a PDF or image")')]);
  await fc.setFiles(path.join(FX, 'shot.png')); await sleep(400); ok((await h.ev(() => document.querySelector('#iName').textContent)).includes('shot.png (1 page)'), 'listed');
  await h.page.click('#mOk'); await h.idle(); eq((await h.state()).n, 4, 'inserted');
  await h.ev(b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const dt = new DataTransfer(); dt.items.add(new File([u], 'small.gif', { type: 'image/gif' }));
    const t = document.querySelector('.thumb[data-n="1"]').getBoundingClientRect(), tl = document.querySelector('#thumbList');
    tl.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: t.left + 10, clientY: t.top + 3 })); }, fs.readFileSync(path.join(FX, 'small.gif')).toString('base64'));
  await sleep(500); await h.idle(); eq((await h.state()).n, 5, 'dropped on thumbnails');
  eq(await h.ev(async () => Math.round((await window.__pmk.S.pdf.getPage(1)).view[2])), 150, 'gif page first');
});
T('newdoc', 'New button: every paper size, orientation, page count and background', async ({ newApp }) => {
  const h = await newApp();
  ok(await h.ev(() => document.querySelector('#btnNew').textContent.includes('New')), 'New button');
  const cases = [['612x792', 'portrait', 1, 'blank', [612, 792]], ['792x1224', 'landscape', 2, 'grid', [1224, 792]], ['1728x2592', 'landscape', 1, 'eng', [2592, 1728]], ['595.28x841.89', 'portrait', 3, 'dots', [595, 842]], ['612x792', 'portrait', 1, 'lined', [612, 792]]];
  for (const [size, orient, n, pat, dims] of cases) {
    await h.page.click('#btnNew'); await h.page.selectOption('#nSize', size); await h.page.selectOption('#nOrient', orient); await h.page.fill('#nCount', String(n)); await h.page.selectOption('#bPattern', pat);
    await h.page.click('#mOk'); await h.idle();
    const s = await h.state(); eq([s.n, s.name, s.dirty], [n, 'Untitled.pdf', true], pat + ' state');
    eq(await h.ev(() => [Math.round(window.__pmk.S.P.w), Math.round(window.__pmk.S.P.h)]), dims, pat + ' size');
    const f = await h.saveTo('new_' + pat + '.pdf'); ok(qpdfOk(f) === true, 'valid ' + pat);
    const ink = Number(py(`
import sys, pypdfium2 as pdfium
im = pdfium.PdfDocument(sys.argv[1])[0].render(scale=0.5).to_pil().convert('L'); print(sum(1 for v in im.getdata() if v < 235))`, f));
    if (pat === 'blank') eq(ink, 0, 'blank page is blank'); else ok(ink > 200, pat + ' background drawn: ' + ink);
    if (pat === 'eng') await h.shot('new_eng');
  }
  ok(h.dialogs.length >= 4, 'asked before discarding unsaved new documents');
  await h.page.click('#btnNew'); ok(await h.ev(() => document.querySelector('#bPattern').value === 'lined' && document.querySelector('#nSize').value === '612x792'), 'remembers last choices');
  await h.page.fill('#nCount', '0'); await h.page.click('#mOk'); ok(await h.modalOpen(), 'rejects 0 pages'); await h.key('Escape');
});
T('newdoc', 'draw on a new page, add a picture, add a grid page, save and reopen', async ({ newApp }) => {
  const h = await newApp(); await h.page.click('#btnNew2'); await h.page.click('#mOk'); await h.idle();
  await h.key('t'); await h.click([100, 700]); await h.page.keyboard.type('Notes on a blank page'); await h.key('Escape');
  await h.key('r'); await h.drag([100, 500], [300, 400]); await h.pasteFile('small.gif', 'image/gif', { as: 'small.gif' });
  await h.page.click('#btnPages'); await h.page.click('#menu button:has-text("Insert blank pages")'); await h.page.selectOption('#bPattern', 'grid'); await h.page.click('#mOk'); await h.idle();
  eq((await h.state()).n, 2, 'grid page added'); const f = await h.saveTo('new_full.pdf');
  await h.open(f); eq((await h.markups()).map(m => m.type).sort(), ['image', 'rect', 'text'], 'all back');
  await h.ev(() => { window.__pmk.S.dirty = false; });
});
T('newdoc', 'Save on a new document asks where to save (download fallback) with its name', async ({ newApp }) => {
  const h = await newApp(); await h.page.click('#btnNew'); await h.page.click('#mOk'); await h.idle();
  await h.key('Control+s'); for (let i = 0; i < 40 && !h.downloads.length; i++) await sleep(100);
  eq(h.downloads[0] && h.downloads[0].suggestedFilename(), 'Untitled.pdf', 'downloaded as Untitled.pdf'); eq((await h.state()).dirty, false, 'clean');
});
T('newdoc', 'Ctrl+N opens the dialog (desktop app); Pages menu has New and Merge', async ({ newApp }) => {
  const h = await newApp(); await h.page.click('#status'); await h.key('Control+n'); ok(await h.modalOpen(), 'dialog'); await h.key('Escape');
  await h.page.click('#btnPages'); const items = await h.ev(() => [...document.querySelectorAll('#menu button')].filter(b => !b.disabled).map(b => b.textContent));
  eq(items, ['Merge PDFs and images…', 'New blank PDF…', 'Paste screenshot as a new page'], 'menu without a document');
});
module.exports = {};
