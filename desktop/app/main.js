// PDF Markup & Measure - desktop shell. Runs the single-file app inside a bundled, fixed version of
// Chromium, fully offline: every network request is blocked.
const { app, BrowserWindow, dialog, session, shell } = require('electron');
const path = require('path'), fs = require('fs');

let win = null, pendingFile = null;
const OPENABLE = /\.(pdf|png|jpe?g|jfif|gif|bmp|webp)$/i;
const fileArg = argv => argv.slice(1).find(a => OPENABLE.test(a) && fs.existsSync(a));

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (e, argv) => {
  const f = fileArg(argv);
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); if (f) sendFile(f); }
});

function sendFile(f) {
  try { const bytes = fs.readFileSync(f); win.webContents.send('open-file', { name: path.basename(f), bytes }); }
  catch (e) { dialog.showErrorBox('Could not open file', String(e.message || e)); }
}

app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|blob|data|devtools|chrome-extension):/i.test(d.url) }));
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['fileSystem', 'clipboard-sanitized-write', 'clipboard-read'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => ['fileSystem', 'clipboard-sanitized-write', 'clipboard-read'].includes(perm));

  win = new BrowserWindow({
    width: 1500, height: 950, minWidth: 900, minHeight: 600, show: false, backgroundColor: '#eef0f3',
    title: 'PDF Markup & Measure', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true }
  });
  win.setMenu(null);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.loadFile(path.join(__dirname, 'PDF-Markup-Measure.html'));
  win.webContents.on('did-finish-load', () => { const f = pendingFile || fileArg(process.argv); pendingFile = null; if (f) sendFile(f); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('will-prevent-unload', e => {
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Close without saving', 'Cancel'], defaultId: 1, cancelId: 1,
      title: 'Unsaved changes', message: 'You have unsaved markups or page changes.', detail: 'Close the app and discard them?' });
    if (r === 0) e.preventDefault();
  });
  win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools(); });
});
app.on('open-file', (e, f) => { e.preventDefault(); if (win) sendFile(f); else pendingFile = f; });
app.on('window-all-closed', () => app.quit());
