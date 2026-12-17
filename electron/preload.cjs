const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cistekDesktop', {
  isDesktop: true,
  platform: process.platform,
  notifyNative: (opts) => {
    ipcRenderer.send('cistek-notify', opts);
  },
});
