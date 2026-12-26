const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktopApp', {
  isDesktop: true,
  onOpenFile: cb => ipcRenderer.on('open-file', (e, f) => cb(f.name, new Uint8Array(f.bytes)))
});
