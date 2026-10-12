const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("machineApi", {
  connect: (ip, port) => ipcRenderer.invoke("machine:connect", ip, port),
  disconnect: () => ipcRenderer.invoke("machine:disconnect"),
  readData: () => ipcRenderer.invoke("machine:read"),
  writeData: (data) => ipcRenderer.invoke("machine:write", data),
});
