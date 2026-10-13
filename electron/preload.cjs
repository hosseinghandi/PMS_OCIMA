const { contextBridge, ipcRenderer } = require("electron");

// Expose only the machine operations the renderer needs; Electron internals stay isolated.
contextBridge.exposeInMainWorld("machineApi", {
  connect: (ip, port) => ipcRenderer.invoke("machine:connect", ip, port),
  disconnect: () => ipcRenderer.invoke("machine:disconnect"),
  readData: () => ipcRenderer.invoke("machine:read"),
  writeData: (data) => ipcRenderer.invoke("machine:write", data),
});
