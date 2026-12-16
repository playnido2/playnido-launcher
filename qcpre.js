// Menú rápido (renderer/qc.html): lo que puede pedir al proceso principal
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('qc', {
  call: (cmd, a) => ipcRenderer.invoke('qc', cmd, a),
  i18n: () => ipcRenderer.sendSync('i18nDict'),
  on: (ch, fn) => { if (['qc:show', 'qc:hide', 'qc:bt', 'qc:friends', 'qc:capNotice', 'qc:lang'].includes(ch)) ipcRenderer.on(ch, (e, d) => fn(d)); },
});
