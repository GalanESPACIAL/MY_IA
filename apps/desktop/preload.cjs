// MY_IA · preload: superficie mínima y allowlist hacia la web.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('myiaBridge', {
  detectTools: () => ipcRenderer.invoke('myia:detectTools'),
  launchTool: (kind) => ipcRenderer.invoke('myia:launchTool', kind),
  compile: (payload) => ipcRenderer.invoke('myia:compile', payload),
  openFolder: (p) => ipcRenderer.invoke('myia:openFolder', p),
});
