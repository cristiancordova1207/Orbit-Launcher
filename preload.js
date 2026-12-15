const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  call: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  on: (event, cb) => ipcRenderer.on(event, (_e, data) => cb(data)),
});
