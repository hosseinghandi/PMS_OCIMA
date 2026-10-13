const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const path = require("path");
const { createServer } = require("./server.cjs");
const { OPCUAMachineService } = require("./machine-service.cjs");

const machineService = new OPCUAMachineService();
let mainWindow;
let machineServer;

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    icon: path.join(app.getAppPath(), "dist", "app-icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(app.getAppPath(), "dist", "index.html"));
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // Packaged builds serve the app to other devices on the local network.
  if (app.isPackaged) {
    machineServer = createServer({
      appPath: app.getAppPath(),
      host: "0.0.0.0",
      machineService,
      port: 3010,
    });
  }

  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error) => {
  console.error("Could not start the application server:", error);
  dialog.showErrorBox(
    "Delta Mini 15D Interface",
    `Could not start the application server on port 3010.\n\n${errorMessage(error)}`,
  );
  app.quit();
});

// Close the OPC UA session when the desktop app is exiting.
app.on("before-quit", () => {
  machineServer?.close();
  void machineService.disconnect().catch((error) => {
    console.error("Error disconnecting OPC UA during shutdown:", error);
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("machine:connect", (_, ip, port) =>
  machineService.connect(ip, port),
);
ipcMain.handle("machine:disconnect", async () => {
  try {
    await machineService.disconnect();
    return { success: true };
  } catch (error) {
    return { success: false, message: errorMessage(error) };
  }
});
ipcMain.handle("machine:read", () => machineService.readData());
ipcMain.handle("machine:write", (_, data) => machineService.writeData(data));
