const { T, ok, eq, near, sleep, FX, OUT, py, qpdfOk, path, fs } = require('./lib');
const I = 72;
T('core', 'every drawing tool, measurement values, save and reopen identical', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf');
  await h.key('k'); await h.click([4 * I, 3 * I]); await h.click([10 * I, 3 * I]); await h.page.fill('#cLen', "48'-0\""); await h.page.click('#mOk');
  for (const [k, a, b] of [['l', [3, 20], [8, 19]], ['a', [9, 20], [13, 18]], ['r', [14, 20], [17, 18]], ['e', [18, 20], [21, 18]], ['c', [22, 20], [26, 17]], ['i', [27, 20], [32, 19]], ['m', [4, 10], [7, 10]]])
  { await h.key(k); await h.drag([a[0] * I, a[1] * I], [b[0] * I, b[1] * I]); }
  await h.key('g'); for (const p of [[4, 12], [7, 12], [7, 15], [4, 15]]) await h.click([p[0] * I, p[1] * I]); await h.key('Enter');
  await h.key('o'); for (const x of [10, 12, 14]) await h.click([x * I, 5 * I]); await h.key('Enter');
  await h.key('t'); await h.click([10 * I, 15 * I]); await h.page.keyboard.type('Check bar spacing'); await h.key('Escape');
  await h.key('q'); await h.drag([16 * I, 10 * I], [19 * I, 12 * I]); await h.page.keyboard.type('Callout'); await h.key('Escape');
  const ms = await h.markups(); eq(ms.length, 11, '11 markups');
  eq(await h.ev(() => window.__pmk.S.markups.filter(m => ['length', 'area', 'count'].includes(m.type)).map(m => window.__pmk.measure(m).text)), ["24'-0\"", '576.00 sq ft', '3'], 'values');
  const f = await h.saveTo('core.pdf'); ok(qpdfOk(f) === true, 'valid'); await h.open(f);
  const canon = o => JSON.stringify(o, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  eq(canon(await h.markups()), canon(ms), 'identical after reopen'); eq(await h.ev(() => Object.keys(window.__pmk.S.scales)), ['1'], 'scale kept');
  await h.shot('core');
});
T('core', 'navigation, zoom and fit controls', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf');
  await h.page.click('#btnNext'); await sleep(300); eq((await h.state()).page, 2, 'next'); await h.page.click('#btnLast'); await sleep(300); eq((await h.state()).page, 3, 'last');
  await h.page.click('#pageInput'); await h.page.keyboard.type('1'); await h.key('Enter'); await sleep(300); eq((await h.state()).page, 1, 'page box');
  await h.page.click('#btnActual'); eq(await h.ev(() => document.querySelector('#zoomInput').value), '100%', 'actual'); await h.page.click('#btnZoomIn'); eq(await h.ev(() => document.querySelector('#zoomInput').value), '125%', 'zoom in');
  await h.page.click('#btnFitW'); eq(await h.ev(() => window.__pmk.S.fitMode), 'width', 'fit width');
});
T('core', 'page tools: rotate, move, delete, extract, merge, undo', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.key('r'); await h.drag([5 * I, 5 * I], [8 * I, 8 * I]); await h.key('Escape'); await h.key('Escape');
  await h.page.click('#tbRotR'); await h.idle(); eq(await h.ev(() => window.__pmk.S.pageRot[1]), 90, 'rotated');
  await h.page.click('#tbDown'); await h.idle(); eq((await h.markups())[0].page, 2, 'moved with page');
  await h.page.click('.thumb[data-n="3"]'); await sleep(200); await h.page.click('#tbDel'); await h.idle(); eq((await h.state()).n, 2, 'deleted');
  for (let i = 0; i < 3; i++) { await h.key('Control+z'); await h.idle(); } eq((await h.state()).n, 3, 'undo'); eq((await h.markups())[0].page, 1, 'markup back');
});
T('core', 'random clicking and typing never throws', async ({ newApp }) => {
  const h = await newApp(); await h.open('plan.pdf'); await h.pasteFile('shot.png', 'image/png');
  let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, b = await h.box(), keys = 'vtqalrecipkmngouy'.split('');
  for (let i = 0; i < 300 && !h.errors.length; i++) {
    const r = rnd(), x = b.x + 20 + rnd() * (b.width - 40), y = b.y + 20 + rnd() * (b.height - 40);
    if (r < 0.12) await h.page.keyboard.press(keys[Math.floor(rnd() * keys.length)]);
    else if (r < 0.45) await h.page.mouse.click(x, y);
    else if (r < 0.62) { await h.page.mouse.move(x, y); await h.page.mouse.down(); await h.page.mouse.move(x + rnd() * 200 - 100, y + rnd() * 200 - 100, { steps: 3 }); await h.page.mouse.up(); }
    else if (r < 0.7) await h.page.keyboard.press(['Escape', 'Enter', 'Backspace', 'Delete'][Math.floor(rnd() * 4)]);
    else if (r < 0.78) await h.page.keyboard.press(['Control+z', 'Control+y', 'Control+d', 'PageDown', 'PageUp'][Math.floor(rnd() * 5)]);
    else if (r < 0.85) await h.page.keyboard.type('ab'); else await h.page.mouse.dblclick(x, y);
    if (await h.modalOpen()) { if (await h.ev(() => !!document.querySelector('#cLen'))) { await h.page.fill('#cLen', '10'); await h.key('Enter'); } else await h.key('Escape'); }
  }
  ok(!h.errors.length, h.errors.join(' | ')); const n = (await h.state()).markups; const f = await h.saveTo('stress.pdf'); await h.open(f); eq((await h.state()).markups, n, 'round trip after stress (' + n + ')');
}, { timeout: 200000 });
