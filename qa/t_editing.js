// Text editing with the Properties panel, page limits, and the Keep tool option
const { T, ok, eq, near, sleep } = require('./lib');
const I = 72, TYPES = ['line', 'arrow', 'rect', 'ellipse', 'cloud', 'highlight', 'pen', 'text', 'callout', 'length', 'polylength', 'area', 'perimeter', 'count', 'angle'];
const target = h => h.ev(() => (document.querySelector('#props h3').textContent + '|' + document.querySelector('#props .target').textContent));
const editing = h => h.ev(() => !!window.__pmk.S.editingId);
const focusId = h => h.ev(() => document.activeElement.id || document.activeElement.dataset.k || document.activeElement.tagName);
const fontBox = '#props input[data-k=fontSize]';
const inside = (h, tol = 0.6) => h.ev(tol => { const P = window.__pmk; return P.S.markups.filter(m => m.page === P.S.pageNum).map(m => { const b = P.viewBounds(m); return [m.type, b.x0 >= -tol && b.y0 >= -tol && b.x1 <= P.S.P.w + tol && b.y1 <= P.S.P.h + tol, [b.x0, b.y0, b.x1, b.y1].map(Math.round)]; }).filter(r => !r[1]); }, tol);
// add one of each type around the middle of the current page, whatever its rotation
const addAll = h => h.ev(types => { const P = window.__pmk, S = P.S, v = (x, y) => P.s2pdf(S.ox + S.P.w * S.zoom * x, S.oy + S.P.h * S.zoom * y);
  const pts = { pen: [v(.4, .4), v(.45, .5), v(.5, .4)], callout: [v(.4, .6), v(.5, .4), v(.65, .45)], polylength: [v(.4, .4), v(.5, .4), v(.5, .5)], area: [v(.4, .4), v(.5, .4), v(.5, .5)], perimeter: [v(.4, .4), v(.5, .4), v(.5, .5)], count: [v(.4, .4), v(.5, .5)], angle: [v(.4, .4), v(.4, .5), v(.5, .5)] };
  return types.map(t => { const m = P.newMarkup(t, pts[t] || [v(.4, .4), v(.55, .5)], { text: t === 'text' || t === 'callout' ? 'Sample note' : '' }); if (m.text) P.fitTextBox(m, S.P.rot); P.commitMarkup(m); return m.id; }); }, TYPES);

for (const [key, type, label] of [['q', 'callout', 'Callout'], ['t', 'text', 'Text']]) for (const keep of [true, false]) {
  T('textprops', `${label}, Keep tool ${keep ? 'on' : 'off'}: panel shows while typing; font, colour and border change without ending the edit`, async ({ newApp }) => {
    const h = await newApp(); await h.open('plan.pdf'); await h.ev(k => window.__pmk.setKeepTool(k), keep);
    await h.key(key); eq(await target(h), 'Tool defaults|' + label, 'defaults before drawing');
    if (type === 'callout') await h.drag([10 * I, 10 * I], [14 * I, 13 * I]); else await h.click([10 * I, 10 * I]);
    eq(await target(h), 'Selected|' + label, 'panel shows the new text at once');
    await h.page.keyboard.type('Check '); eq(await target(h), 'Selected|' + label, 'still shown while typing');
    eq(await h.ev(() => document.querySelector('#props textarea[data-k=text]').value), 'Check ', 'panel text follows typing');
    await h.page.click(fontBox, { clickCount: 3 }); ok(await editing(h), 'clicking the font box keeps the edit open');
    await h.page.keyboard.type('24'); let m = (await h.markups())[0]; eq([m.style.fontSize, m.text], [24, 'Check '], 'font applied, text kept');
    await sleep(60); // the next screen refresh
    near(await h.ev(() => parseFloat(document.querySelector('#editor').style.fontSize) / window.__pmk.S.zoom), 24, 0.1, 'text on screen has the new size');
    await h.key('Enter'); eq(await focusId(h), 'editor', 'Enter returns to typing');
    await h.page.keyboard.type('bars'); await h.page.click('#props .sw[data-c="#1565c0"]'); eq(await focusId(h), 'editor', 'swatch keeps the cursor in the text');
    await h.page.keyboard.type(' now'); await h.page.check('#props input[data-k=hasFill]'); eq(await focusId(h), 'editor', 'tick box returns to typing');
    await h.page.keyboard.type('!'); await h.key('Tab'); eq(await focusId(h), 'fontSize', 'Tab goes to the font size'); await h.key('Escape'); eq(await focusId(h), 'editor', 'Esc goes back to typing'); ok(await editing(h), 'still editing');
    await h.page.keyboard.type('?'); await h.key('Escape'); ok(!(await editing(h)), 'Esc in the text finishes');
    m = (await h.markups())[0]; eq([m.text, m.style.fontSize, m.style.color, !!m.style.fill], ['Check bars now!?', 24, '#1565c0', true], 'everything kept');
    eq((await h.state()).tool, keep ? type : 'select', 'tool afterwards'); eq(await target(h), (keep ? 'Tool defaults|' : 'Selected|') + label, 'panel afterwards');
    eq(await h.ev(t => window.__pmk.S.styles[t].fontSize, type), 12, 'default for new markups not changed');
    await h.key('Control+z'); eq((await h.state()).markups, 0, 'one undo removes it'); await h.key('Control+y'); m = (await h.markups())[0]; eq([m.text, m.style.fontSize], ['Check bars now!?', 24], 'redo brings all back');
    await h.shot('edit_' + type + '_' + keep);
  });
}
T('textprops', 'editing existing text: text and style are one undo step; no change means no undo step', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.key('t'); await h.click([10 * I, 10 * I]); await h.page.keyboard.type('First'); await h.key('Escape'); await h.key('v');
  const u = (await h.state()).undo; await h.click([10.3 * I, 9.9 * I]); await h.key('Enter'); ok(await editing(h), 'opened'); await h.key('Escape'); eq((await h.markups())[0].text, 'First', 'Enter does not type over the text'); eq((await h.state()).undo, u, 'open and close: nothing recorded');
  await h.key('Enter'); await h.page.keyboard.type('Second'); await h.page.click(fontBox, { clickCount: 3 }); await h.page.keyboard.type('30'); await h.key('Enter'); await h.page.keyboard.type(' line'); await h.key('Escape');
  let m = (await h.markups())[0]; eq([m.text, m.style.fontSize], ['Second line', 30], 'edited'); eq((await h.state()).undo, u + 1, 'one step');
  await h.key('Control+z'); m = (await h.markups())[0]; eq([m.text, m.style.fontSize], ['First', 12], 'one undo restores text and font');
});
T('textprops', 'ways to end an edit: click away, tool button, page change, undo, save, list, Delete button', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf');
  const start = async t => { await h.key('Escape'); await h.key('Escape'); await h.key('t'); await h.click([10 * I, (4 + 3 * t) * I]); await h.page.keyboard.type('n' + t); ok(await editing(h), 'editing ' + t); };
  await start(1); const n = (await h.state()).markups; await h.click([25 * I, 15 * I]); ok(!(await editing(h)), 'click away ends'); eq((await h.state()).markups, n, 'and does not add another box'); eq((await h.state()).tool, 'text', 'tool kept');
  await h.click([25 * I, 15 * I]); ok(await editing(h), 'next click places a new box'); await h.key('Escape'); eq((await h.state()).markups, n, 'empty box is discarded');
  await start(2); await h.page.click('.tool[data-tool="rect"]'); ok(!(await editing(h)), 'tool button ends'); eq((await h.state()).tool, 'rect', 'new tool active'); eq((await h.markups()).at(-1).text, 'n2', 'text kept');
  await start(3); await h.page.click('.tool[data-tool="select"]'); ok(!(await editing(h)), 'Select ends'); eq(await target(h), 'Selected|Text', 'text stays selected for more changes');
  await start(4); await h.page.click('#btnNext'); await sleep(300); ok(!(await editing(h)), 'page change ends'); eq((await h.markups()).at(-1).text, 'n4', 'text kept'); await h.key('Home'); await sleep(300);
  await start(5); await h.page.click('#btnZoomIn'); await sleep(200); ok(await editing(h), 'zoom keeps the edit open'); await h.page.keyboard.type('z'); await h.page.click('#listFilter'); ok(!(await editing(h)), 'list ends it'); eq((await h.markups()).at(-1).text, 'n5z', 'typing after zoom works'); await h.key('Escape'); await h.page.click('#btnFitP');
  await start(5.5); await h.key('Control+s'); for (let i = 0; i < 40 && !h.downloads.length; i++) await sleep(100); eq(h.downloads.length, 1, 'Ctrl+S saves while typing'); eq((await h.markups()).at(-1).text, 'n5.5', 'text saved');
  await start(0); const c = (await h.state()).markups; await h.page.click('#pDelete'); ok(!(await editing(h)), 'Delete ends'); eq((await h.state()).markups, c - 1, 'deleted');
});
T('textprops', 'clicking existing text with the Text or Callout tool edits it instead of adding a box on top', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.key('t'); await h.click([10 * I, 10 * I]); await h.page.keyboard.type('Typo'); await h.key('Escape');
  await h.click([10.3 * I, 9.9 * I]); ok(await editing(h), 'opened'); await h.page.keyboard.type('Fixed'); await h.key('Escape'); eq((await h.markups()).map(m => m.text), ['Fixed'], 'edited in place');
  await h.key('q'); await h.click([10.3 * I, 9.9 * I]); ok(await editing(h), 'callout tool too'); await h.key('Escape'); eq((await h.state()).markups, 1, 'nothing added'); eq((await h.state()).draft, undefined, 'no leftover');
  await h.click([15 * I, 10 * I]); await h.click([18 * I, 12 * I]); await h.page.keyboard.type('two clicks'); await h.key('Escape'); eq((await h.markups()).at(-1).text, 'two clicks', 'click-click callout still works');
});

for (const pg of [1, 2]) T('limits', `page ${pg}${pg === 2 ? ' (rotated)' : ''}: no type can be dragged off any edge`, async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); if (pg > 1) { await h.ev(n => window.__pmk.gotoPage(n), pg); await sleep(300); }
  await addAll(h); await h.key('v'); eq(await inside(h), [], 'all inside at the start'); const b = await h.box();
  for (let i = 0; i < TYPES.length; i++) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) {
    // only this markup, so nothing overlaps it
    const at = await h.ev(i => { const P = window.__pmk, S = P.S; window.__all = window.__all || JSON.parse(JSON.stringify(S.markups)); const m = JSON.parse(JSON.stringify(window.__all[i])); S.markups = [m]; S.sel = null; const q = m.type === 'callout' ? m.pts[1] : ['rect', 'cloud', 'ellipse'].includes(m.type) ? null : m.pts[0]; const r = P.screenBounds(m); return q && m.type !== 'highlight' && m.type !== 'text' ? P.pdf2s(q) : m.type === 'ellipse' ? [(r.x0 + r.x1) / 2, r.y0 + 1] : m.type === 'highlight' || m.type === 'text' ? [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2] : [r.x0 + 1, (r.y0 + r.y1) / 2]; }, i);
    await h.page.mouse.move(b.x + at[0], b.y + at[1]); await h.page.mouse.down(); await h.page.mouse.move(b.x + at[0] + dx * 60, b.y + at[1] + dy * 60, { steps: 2 }); await h.page.mouse.move(b.x + at[0] + dx * 1400, b.y + at[1] + dy * 900, { steps: 3 }); await h.page.mouse.up();
    const moved = await h.ev(i => JSON.stringify(window.__all[i].pts) !== JSON.stringify(window.__pmk.S.markups[0].pts), i); ok(moved, TYPES[i] + ' did move ' + [dx, dy]);
    eq(await inside(h), [], `${TYPES[i]} dragged ${[dx, dy]}`);
  }
}, { timeout: 200000 });
T('limits', 'drawing, resizing, nudging, duplicating and typing stay on the page', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); const far = [[-20, 30], [60, 30], [60, -10], [-20, -10]].map(p => p.map(v => v * I));
  for (const k of ['l', 'a', 'r', 'e', 'c', 'i', 'm']) for (const f of far) for (const shift of [false, true]) { await h.key(k); await h.drag([18 * I, 12 * I], f, { shift }); }
  eq((await h.state()).markups, 56, 'all drawn'); eq(await h.ev(() => window.__pmk.S.markups.every(m => m.pts.every(p => p[0] >= -0.1 && p[0] <= 36 * 72 + 0.1 && p[1] >= -0.1 && p[1] <= 24 * 72 + 0.1))), true, 'all points on the page');
  const sq = await h.ev(() => window.__pmk.S.markups.filter(m => m.type === 'rect').map(m => [Math.abs(m.pts[1][0] - m.pts[0][0]), Math.abs(m.pts[1][1] - m.pts[0][1])])); for (const [w, hh] of sq.filter((_, i) => i % 2)) near(w, hh, 1, 'Shift square stays square at the edge');
  await h.ev(() => { window.__pmk.S.markups = []; }); await h.key('t'); await h.click([35.6 * I, 0.4 * I]); await h.page.keyboard.type('A long note typed in the bottom right corner. '.repeat(12)); eq(await inside(h), [], 'text grows up and stays on the page');
  await h.page.click(fontBox, { clickCount: 3 }); await h.page.keyboard.type('28'); await h.key('Enter'); await h.key('Escape'); eq(await inside(h), [], 'bigger font too');
  await h.key('q'); await h.drag([35 * I, 1 * I], [35.8 * I, 0.2 * I]); await h.page.keyboard.type('corner callout'); await h.key('Escape'); eq(await inside(h), [], 'callout in the corner');
  await h.ev(() => { window.__pmk.S.markups = []; }); await h.key('r'); await h.drag([30 * I, 5 * I], [35 * I, 1 * I]); await h.key('v'); await h.click([30 * I, 3 * I]);
  for (let i = 0; i < 40; i++) await h.page.keyboard.press('Shift+ArrowRight'); eq(await inside(h), [], 'arrow keys stop at the edge');
  const u = (await h.state()).undo; await h.key('ArrowRight'); eq((await h.state()).undo, u, 'no empty undo step at the edge'); await h.key('Control+d'); eq(await inside(h), [], 'duplicate at the edge');
  const c = await h.ev(() => { const m = window.__pmk.S.markups.at(-1); return [Math.max(m.pts[0][0], m.pts[1][0]), Math.min(m.pts[0][1], m.pts[1][1])]; }); await h.drag(c, [60 * I, -20 * I]); eq(await inside(h, 1.5), [], 'corner resize');
  await h.pasteFile('shot.png', 'image/png'); let m = (await h.markups()).at(-1); const br = [Math.max(m.pts[0][0], m.pts[1][0]), Math.min(m.pts[0][1], m.pts[1][1])]; await h.drag(br, [80 * I, -30 * I]); m = (await h.markups()).at(-1);
  near(Math.abs((m.pts[1][0] - m.pts[0][0]) / (m.pts[1][1] - m.pts[0][1])), 1.5, 0.02, 'picture keeps its proportions at the edge'); eq((await inside(h, 1.5)).filter(r => r[0] === 'image'), [], 'picture on page');
}, { timeout: 200000 });
T('limits', 'a markup already lost off the page comes back from the markups list', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await addAll(h);
  await h.ev(() => { for (const m of window.__pmk.S.markups) m.pts = m.pts.map(p => [p[0] + 9000, p[1] - 5000]); }); const f = await h.saveTo('lost.pdf'); await h.open(f);
  eq((await inside(h)).length, 15, 'all lost after reopening');
  const ids = await h.ev(() => window.__pmk.S.markups.map(m => m.id)); for (const id of ids) await h.ev(id => document.querySelector(`#listBody tr[data-id="${id}"]`).click(), id); await sleep(200);
  eq(await inside(h, 6), [], 'all back (an arrowhead at the edge may overhang by a few points)'); ok((await h.toast()).includes('moved back'), 'message'); await h.key('Control+z'); eq((await inside(h, 6)).length, 1, 'undo works');
});

const DRAW = { l: 'line', a: 'arrow', r: 'rect', e: 'ellipse', c: 'cloud', i: 'highlight', m: 'length', p: 'pen' };
const drawWith = async (h, k, y) => {
  if (k in DRAW) return h.drag([8 * I, y * I], [12 * I, (y - 1.5) * I]);
  if (k === 't') { await h.click([8 * I, y * I]); await h.page.keyboard.type('t'); return h.key('Escape'); }
  if (k === 'q') { await h.drag([8 * I, y * I], [12 * I, (y + 1) * I]); await h.page.keyboard.type('q'); return h.key('Escape'); }
  const pts = [[8, y], [12, y], [12, y - 1.5]]; for (const p of pts) await h.click(p.map(v => v * I)); if (k !== 'y') await h.key('Enter');
};
const ALL = { ...DRAW, t: 'text', q: 'callout', n: 'polylength', g: 'area', u: 'perimeter', o: 'count', y: 'angle' };
T('keeptool', 'on by default: every tool stays selected and draws twice in a row', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); eq(await h.ev(() => [window.__pmk.S.keepTool, document.querySelector('#btnKeep').getAttribute('aria-pressed')]), [true, 'true'], 'default on');
  for (const [k, type] of Object.entries(ALL)) { await h.ev(() => { window.__pmk.S.markups = []; }); await h.key(k); await drawWith(h, k, 20); eq((await h.state()).tool, type, type + ' kept'); await drawWith(h, k, 10); eq((await h.markups()).map(m => m.type), [type, type], type + ' twice'); eq((await h.state()).tool, type, type + ' still kept'); eq((await h.state()).sel, null, 'nothing left selected'); await h.key('Escape'); eq((await h.state()).tool, 'select', 'Esc leaves ' + type); }
}, { timeout: 200000 });
T('keeptool', 'off: every tool works once, then Select with the new markup selected; the choice is remembered', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.page.click('#btnKeep'); eq(await h.ev(() => window.__pmk.S.keepTool), false, 'off');
  for (const [k, type] of Object.entries(ALL)) { await h.ev(() => { window.__pmk.S.markups = []; }); await h.key(k); await drawWith(h, k, 20); const s = await h.state(); eq([s.tool, s.markups], ['select', 1], type + ' once'); eq(s.sel, (await h.markups())[0].id, type + ' selected'); }
  await h.page.reload(); await h.page.waitForFunction(() => window.__pmk); eq(await h.ev(() => window.__pmk.S.keepTool), false, 'remembered'); await h.page.click('#btnKeep'); eq(await h.ev(() => window.__pmk.S.keepTool), true, 'on again');
}, { timeout: 200000 });
T('keeptool', 'no conflicts: switch tools in every state; exactly one tool is ever active', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); const on = () => h.ev(() => [...document.querySelectorAll('.tool.on')].map(b => b.dataset.tool));
  const ids = await h.ev(() => [...document.querySelectorAll('.tool[data-tool]')].map(b => b.dataset.tool).filter(t => t !== 'image'));
  const states = { idle: async () => { }, 'half-drawn line': async () => { await h.key('l'); await h.click([8 * I, 8 * I]); }, 'open area': async () => { await h.key('g'); for (const p of [[8, 8], [12, 8], [12, 11]]) await h.click(p.map(v => v * I)); }, 'typing text': async () => { await h.key('t'); await h.click([15 * I, 15 * I]); await h.page.keyboard.type('abc'); }, 'typing callout': async () => { await h.key('q'); await h.drag([15 * I, 5 * I], [18 * I, 8 * I]); await h.page.keyboard.type('abc'); } };
  for (const [name, go] of Object.entries(states)) for (const id of ids) {
    await h.ev(() => { window.__pmk.S.markups = []; }); await h.key('Escape'); await h.key('Escape'); await go(); await h.page.click(`.tool[data-tool="${id}"]`);
    const s = await h.state(); eq([s.tool, await on(), await editing(h)], [id, [id], false], `${name} -> ${id}`); eq(await h.ev(() => window.__pmk.S.draft), null, 'no leftover drawing');
    const want = name === 'open area' || name.startsWith('typing') ? 1 : 0; eq(s.markups, want, `${name} -> ${id}: work kept`);
  }
  // typing letters that are also shortcuts must never switch tools
  await h.key('Escape'); await h.key('Escape'); await h.ev(() => { window.__pmk.S.markups = []; }); await h.key('t'); await h.click([10 * I, 10 * I]); await h.page.keyboard.type('vhtqalrecipjkmngouywf ?'); eq((await h.markups())[0].text, 'vhtqalrecipjkmngouywf ?', 'letters go to the text'); await h.ev(() => document.activeElement.blur()); await h.page.keyboard.type('r'); eq([(await h.markups())[0].text.slice(-2), (await h.state()).tool], ['?r', 'text'], 'also when focus was lost');
  await h.key('Escape'); await h.pasteFile('small.gif', 'image/gif', { as: 'small.gif' }); await h.page.waitForFunction(() => window.__pmk.S.markups.some(m => m.type === 'image')); eq((await h.state()).tool, 'select', 'a pasted picture can be dragged at once');
}, { timeout: 200000 });
