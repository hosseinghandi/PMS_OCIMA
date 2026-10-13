const { app, BrowserWindow, dialog } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");

let backend;
let mainWindow;

function showStartupError(error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error("Could not start the app:", error);
  dialog.showErrorBox(
    "Delta Mini 15D Interface",
    `Could not start the local app server on port 3010.\n\n${message}`,
  );
  app.quit();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    icon: path.join(app.getAppPath(), "dist", "app-icon.ico"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Electron owns the desktop window; the backend serves its UI and API over HTTP.
  void mainWindow
    .loadURL("http://127.0.0.1:3010")
    .catch(showStartupError);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady()
  .then(async () => {
    if (app.isPackaged) {
      // The installer bundles compiled backend TypeScript. Electron starts it
      // here so the window and other network clients share the same backend.
      const serverModulePath = path.join(
        app.getAppPath(),
        "backend-dist",
        "server.js",
      );
      const { startServer } = await import(
        pathToFileURL(serverModulePath).href
      );
      backend = await startServer({
        host: "0.0.0.0",
        port: 3010,
        staticDirectory: path.join(app.getAppPath(), "dist"),
      });
    }

    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  })
  .catch(showStartupError);

app.on("before-quit", () => {
  if (backend) {
    void backend.close().catch((error) => {
      console.error("Could not stop the backend cleanly:", error);
    });
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
