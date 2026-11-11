const { app, BrowserWindow, Menu, dialog } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");
const { prepareUninstall } = require("./uninstall.cjs");

let backend;
let mainWindow;
const useDevServer = process.env.ELECTRON_DEV === "1";

function showStartupError(error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error("Could not start the app:", error);
  dialog.showErrorBox(
    "PMS OCIMA",
    `Impossibile avviare il servizio locale sulla porta 3010.\n\n${message}`,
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
  // ELECTRON_DEV=1 uses the Vite dev server (hot reload); otherwise the embedded backend serves the built UI.
  const target = useDevServer
    ? "http://127.0.0.1:5173"
    : "http://127.0.0.1:3010";
  const showLoadError = (detail) => {
    const html = `<body style="font-family:sans-serif;padding:2rem;background:#cbd5e1;color:#0f172a">
      <h2>Impossibile caricare l'interfaccia</h2>
      <p>${String(detail).replace(/</g, "&lt;")}</p>
      <p>Indirizzo: ${target}</p>
      ${useDevServer ? "<p>Avvia prima <code>npm run dev</code> e <code>npm run backend</code>.</p>" : ""}
      <button onclick="location.href='${target}'" style="padding:.5rem 1rem">Riprova</button></body>`;
    void mainWindow?.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
    );
  };
  mainWindow.webContents.on(
    "did-fail-load",
    (_event, code, description, url, isMainFrame) => {
      if (isMainFrame && url.startsWith(target)) showLoadError(description);
    },
  );
  void mainWindow.loadURL(target).catch(() => undefined);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

async function chooseBackupFolder() {
  const apiUrl = "http://127.0.0.1:3010/api/data";
  const post = async (endpoint, body = {}) => {
    const response = await fetch(`${apiUrl}/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Richiesta fallita.");
    return result;
  };
  try {
    const current = await post("location");
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: "Seleziona cartella backup…",
      defaultPath:
        current.backup?.directory || path.join(app.getPath("userData"), "backup"),
      properties: ["openDirectory", "createDirectory"],
    });
    if (picked.canceled || !picked.filePaths[0]) return;
    const result = await post("set-backup-location", { directory: picked.filePaths[0] });
    await dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "PMS OCIMA",
      message: "Cartella backup aggiornata",
      detail: `${result.directory}\n\nIl backup viene aggiornato automaticamente ogni 10 minuti.`,
      buttons: ["OK"],
    });
  } catch (error) {
    dialog.showErrorBox(
      "Cartella backup",
      error instanceof Error ? error.message : String(error),
    );
  }
}

app.whenReady()
  .then(async () => {
    if (process.argv.includes("--prepare-uninstall")) {
      try {
        const completed = await prepareUninstall({
          userData: app.getPath("userData"),
          installDirectory: path.dirname(process.execPath),
          dialog,
        });
        app.exit(completed ? 0 : 1);
      } catch (error) {
        console.error("Could not prepare uninstall:", error);
        dialog.showErrorBox(
          "Disinstallazione annullata",
          `Impossibile completare la preparazione. La disinstallazione è stata annullata; alcuni dati potrebbero già essere stati eliminati se la copia era stata completata.\n\n${error instanceof Error ? error.message : String(error)}`,
        );
        app.exit(1);
      }
      return;
    }
    if (!useDevServer) {
      // Electron starts the compiled backend (built by `npm run build`) so the
      // window and other network clients share the same backend.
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
        dataDirectory: path.join(app.getPath("userData"), "data"),
      });
    }

    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "File",
          submenu: [
            {
              label: "Configura cartella backup…",
              click: () => void chooseBackupFolder(),
            },
            { type: "separator" },
            { role: "quit", label: "Esci" },
          ],
        },
        { label: "Tool", submenu: [{ role: "reload" }, { role: "togglefullscreen" }, { role: "toggleDevTools" }] },
      ]),
    );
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
