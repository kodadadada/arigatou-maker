// ページ（index.html）からアプリの機能を使うための窓口。これがあるとき、ページはアプリとして動く
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('arigatouApp', {
  saveToOneComme: (json) => ipcRenderer.invoke('save-onecomme', json),
  loadLast: () => ipcRenderer.invoke('load-last'),
  saveLast: (json) => ipcRenderer.invoke('save-last', json),
  saveLastSync: (json) => ipcRenderer.sendSync('save-last-sync', json),
  openOneCommeFolder: () => ipcRenderer.invoke('open-onecomme-folder'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  openReleases: () => ipcRenderer.invoke('open-releases'),
});
