// Contador de rendimiento encima del juego (renderer/perf.html): solo recibe los datos
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('perf', { on: fn => ipcRenderer.on('perf:data', (e, d) => fn(d)) });
