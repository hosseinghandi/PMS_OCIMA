import crypto from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ConnectionManager } from "./connection-manager.js";
import { BackupManager, DataStore } from "./data-store.js";
import { OPCUAMachineService } from "./machine-service.js";
import { QgrindManager } from "./qgrind-service.js";
import { StateMonitorService, newExternalId } from "./statemonitor-service.js";

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

type StartServerOptions = {
  host?: string;
  port?: number;
  staticDirectory?: string;
  dataDirectory?: string;
};

type Role = "admin" | "operator";
// In-memory: logging in again is required after a backend restart.
const sessions = new Map<string, Role>();
// Operators only read: no machine writes, connection changes or edits to stored data.
const OPERATOR_ROUTES = new Set([
  "/api/machine/read",
  "/api/machine/status",
  "/api/data/timeline",
  "/api/data/jobs",
  "/api/data/location",
  "/api/statemonitor/machines",
  "/api/statemonitor/read",
  "/api/statemonitor/workspace",
]);

function passwordMatches(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const expected = Buffer.from(process.env.DELTA_DELETE_PASSWORD ?? "Ocima2026");
  const given = Buffer.from(value);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

function prepareStorageLayout(rootDirectory: string): {
  deltaDirectory: string;
  qgrindDirectory: string;
  mikronDirectory: string;
  generalDirectory: string;
} {
  const deltaDirectory = path.join(rootDirectory, "delta");
  const qgrindDirectory = path.join(rootDirectory, "qgrind");
  const mikronDirectory = path.join(rootDirectory, "mikron");
  const generalDirectory = path.join(rootDirectory, "general");
  fsSync.mkdirSync(rootDirectory, { recursive: true });
  fsSync.mkdirSync(deltaDirectory, { recursive: true });
  fsSync.mkdirSync(qgrindDirectory, { recursive: true });
  fsSync.mkdirSync(mikronDirectory, { recursive: true });
  fsSync.mkdirSync(generalDirectory, { recursive: true });

  return { deltaDirectory, qgrindDirectory, mikronDirectory, generalDirectory };
}

function pathsOverlap(first: string, second: string): boolean {
  const relative = path.relative(path.resolve(first), path.resolve(second));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function defaultDataDirectory(): string {
  if (process.env.APPDATA) return path.join(process.env.APPDATA, "PMS_OCIMA", "data");
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "PMS_OCIMA", "data");
  }
  return path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), "PMS_OCIMA", "data");
}

function sendJson(
  response: http.ServerResponse,
  status: number,
  data: unknown,
): void {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(data));
}

async function readJson(request: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 16 * 1024) {
      throw new Error("Request body exceeds the 16 KB limit.");
    }
    chunks.push(buffer);
  }

  const body = Buffer.concat(chunks).toString("utf8");
  return body ? JSON.parse(body) : {};
}

// Resolve static paths beneath the build directory before reading any files.
// Vite serves live files in development, so this is used only by packaged builds.
async function serveFile(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  staticDirectory: string,
  pathname: string,
): Promise<void> {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    sendJson(response, 400, { message: "Invalid URL path." });
    return;
  }

  const relativePath = decodedPath === "/" ? "index.html" : decodedPath.slice(1);
  const filePath = path.resolve(staticDirectory, relativePath);
  const fromRoot = path.relative(staticDirectory, filePath);
  if (fromRoot.startsWith("..") || path.isAbsolute(fromRoot)) {
    sendJson(response, 403, { message: "Access denied." });
    return;
  }

  try {
    const file = await fs.readFile(filePath);
    response.writeHead(200, {
      "Content-Type":
        contentTypes[path.extname(filePath).toLowerCase()] ||
        "application/octet-stream",
    });
    response.end(request.method === "HEAD" ? undefined : file);
  } catch (error) {
    if (!path.extname(relativePath)) {
      const index = await fs.readFile(path.join(staticDirectory, "index.html"));
      response.writeHead(200, { "Content-Type": contentTypes[".html"] });
      response.end(index);
      return;
    }
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      sendJson(response, 404, { message: "File not found." });
      return;
    }
    throw error;
  }
}

/**
 * Starts the OPC UA API used by both the browser UI and the installed desktop app.
 * In development the frontend proxies /api requests here. Packaged Electron
 * supplies the built UI directory so this same server hosts the renderer too.
 */
export async function startServer(options: StartServerOptions = {}) {
  const host = options.host ?? "0.0.0.0";
  const port = options.port ?? 3010;
  const dataDirectory =
    options.dataDirectory ?? process.env.DELTA_DATA_DIR ?? defaultDataDirectory();
  const layout = prepareStorageLayout(dataDirectory);
  const backup = new BackupManager(dataDirectory, layout.generalDirectory);
  const deltaStore = new DataStore(
    layout.deltaDirectory,
    backup,
    "delta",
    "signal",
  );
  const deltaMachine = new ConnectionManager(new OPCUAMachineService(), deltaStore);
  deltaMachine.start();
  // Each machine has its own link and its own data folder; the UI uses the same API shape for both.
  const qgrindStore = new DataStore(layout.qgrindDirectory, backup, "qgrind", "qgrind");
  const qgrindMachine = new QgrindManager(qgrindStore);
  qgrindMachine.start();
  const stateMonitor = new StateMonitorService(layout.generalDirectory, layout.mikronDirectory);
  const server = http.createServer(async (request, response) => {
    let url: URL;
    try {
      url = new URL(
        request.url ?? "/",
        `http://${request.headers.host ?? "localhost"}`,
      );
    } catch {
      sendJson(response, 400, { message: "Invalid request URL." });
      return;
    }
    const { pathname } = url;

    if (request.method === "GET" && pathname === "/health") {
      sendJson(response, 200, { running: true });
      return;
    }

    if (
      options.staticDirectory &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      try {
        await serveFile(request, response, options.staticDirectory, pathname);
      } catch (error) {
        console.error("Could not serve the UI:", error);
        if (!response.headersSent) {
          sendJson(response, 500, { message: "Could not serve the UI." });
        }
      }
      return;
    }

    // The renderer talks to one small HTTP API, whether opened in Electron
    // or from another computer on the network.
    if (
      request.method !== "POST" ||
      !/^\/api\/(auth|machine|data|qgrind|qgrind-data|statemonitor)\//.test(pathname)
    ) {
      sendJson(response, 404, { message: "Endpoint not found." });
      return;
    }

    try {
      const body = await readJson(request);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        sendJson(response, 400, { success: false, message: "Expected a JSON object." });
        return;
      }
      const input = body as Record<string, unknown>;
      if (pathname === "/api/auth/login") {
        const role = input.role === "admin" || input.role === "operator" ? input.role : null;
        if (!role || (role === "admin" && !passwordMatches(input.password))) {
          sendJson(response, 401, { success: false, message: "Password non corretta." });
          return;
        }
        const token = crypto.randomBytes(24).toString("hex");
        sessions.set(token, role);
        sendJson(response, 200, { success: true, token, role });
        return;
      }
      const token = request.headers["x-auth-token"];
      const role = typeof token === "string" ? sessions.get(token) : undefined;
      if (!role) {
        sendJson(response, 401, { success: false, message: "Accesso richiesto." });
        return;
      }
      if (pathname === "/api/auth/me") {
        sendJson(response, 200, { success: true, role });
        return;
      }
      if (pathname === "/api/auth/verify") {
        if (role !== "admin" || !passwordMatches(input.password)) {
          sendJson(response, 403, { success: false, message: "Password non corretta." });
          return;
        }
        sendJson(response, 200, { success: true });
        return;
      }
      if (role === "operator") {
        const normalized = pathname.replace("/api/qgrind-data/", "/api/data/").replace("/api/qgrind/", "/api/machine/");
        if (!OPERATOR_ROUTES.has(normalized)) {
          sendJson(response, 403, { success: false, message: "Operazione non consentita all'operatore." });
          return;
        }
      }
      if (pathname.startsWith("/api/statemonitor/")) {
        const address = request.socket.remoteAddress;
        if (address !== "127.0.0.1" && address !== "::1" && address !== "::ffff:127.0.0.1") {
          sendJson(response, 403, { success: false, message: "StateMonitor è accessibile solo dal computer locale." });
          return;
        }
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) {
          sendJson(response, 415, { success: false, message: "Richiesta JSON richiesta." });
          return;
        }
        let result;
        switch (pathname) {
          case "/api/statemonitor/config":
            result = { success: true, config: stateMonitor.publicConfig() };
            break;
          case "/api/statemonitor/save-config":
            await stateMonitor.saveConfig(input);
            result = { success: true };
            break;
          case "/api/statemonitor/machines":
            result = {
              success: true,
              machines: await stateMonitor.machines(),
              importIssue: await stateMonitor.importIssue(),
            };
            break;
          case "/api/statemonitor/read":
            result = { success: true, ...await stateMonitor.read(input.machineId, input.mappingMode) };
            break;
          case "/api/statemonitor/workspace":
            result = { success: true, ...await stateMonitor.workspace() };
            break;
          case "/api/statemonitor/new-id":
            result = { success: true, externalId: newExternalId() };
            break;
          case "/api/statemonitor/submit":
            result = { success: true, ...await stateMonitor.submit(input) };
            break;
          case "/api/statemonitor/submit-workspace":
            result = { success: true, ...await stateMonitor.submitWorkspace(input) };
            break;
          default:
            sendJson(response, 404, { message: "Endpoint not found." });
            return;
        }
        sendJson(response, 200, result);
        return;
      }
      let result;
      const isQgrind = pathname.startsWith("/api/qgrind");
      const machine = isQgrind ? qgrindMachine : deltaMachine;
      const store = isQgrind ? qgrindStore : deltaStore;
      const route = pathname
        .replace("/api/qgrind-data/", "/api/data/")
        .replace("/api/qgrind/", "/api/machine/");

      // Keep the network API aligned with the Electron bridge operations
      // that the renderer previously called directly.
      const num = (value: unknown) =>
        typeof value === "number" && Number.isFinite(value) ? value : undefined;
      switch (route) {
        case "/api/machine/connect":
          result = await machine.connect(input.ip, input.port);
          break;
        case "/api/machine/disconnect":
          await machine.disconnect();
          result = { success: true };
          break;
        case "/api/machine/read":
          result = machine.read();
          break;
        case "/api/machine/status":
          result = { ...machine.status(), unassignedRunning: store.hasUnassignedRunningData() };
          break;
        case "/api/machine/write":
          result = await machine.write(body);
          break;
        case "/api/data/timeline": {
          result = { success: true, ...store.timeline({ from: num(input.from), to: num(input.to) }) };
          break;
        }
        case "/api/data/jobs":
          result = {
            success: true,
            ...store.jobs({
              search: typeof input.search === "string" ? input.search.slice(0, 100) : undefined,
              Lavorazione: typeof input.Lavorazione === "string" ? input.Lavorazione : undefined,
              from: num(input.from),
              to: num(input.to),
            }),
          };
          break;
        case "/api/data/delete-job":
        case "/api/data/reset-job": {
          if (typeof input.Lavorazione !== "string") throw new Error("Lavorazione non valida.");
          if (!passwordMatches(input.password)) {
            sendJson(response, 403, { success: false, message: "Password errata." });
            return;
          }
          result = {
            success: true,
            removed:
              route === "/api/data/delete-job"
                ? store.deleteJob(input.Lavorazione)
                : store.resetJob(input.Lavorazione),
          };
          break;
        }
        case "/api/data/edit-job": {
          if (typeof input.Lavorazione !== "string") throw new Error("Lavorazione non valida.");
          const text = (value: unknown) =>
            typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined;
          store.editJob(input.Lavorazione, {
            Lavorazione: text(input.newLavorazione),
            ordine: text(input.ordine),
            qta: text(input.qtaRichiesta ?? input.qta),
          });
          result = { success: true };
          break;
        }
        case "/api/data/set-preparation": {
          if (!Array.isArray(input.names) || input.names.some((name) => typeof name !== "string")) {
            throw new Error("Registrazioni non valide.");
          }
          store.setPreparation(input.names as string[], typeof input.target === "string" ? input.target : "");
          result = { success: true };
          break;
        }
        case "/api/data/set-queue-order": {
          if (!Array.isArray(input.order) || input.order.some((name) => typeof name !== "string")) {
            throw new Error("Ordine non valido.");
          }
          store.setQueueOrder(input.order as string[]);
          result = { success: true };
          break;
        }
        case "/api/data/reset-queue-order":
          store.resetQueueOrder();
          result = { success: true };
          break;
        case "/api/data/toggle-cycle-production": {
          if (typeof input.Lavorazione !== "string") throw new Error("Lavorazione non valida.");
          if (typeof input.cycleStart !== "number") throw new Error("Cycle start time non valido.");
          if (typeof input.isProduction !== "boolean") throw new Error("isProduction deve essere booleano.");
          store.toggleCycleProduction(input.Lavorazione, input.cycleStart, input.isProduction);
          result = { success: true };
          break;
        }
        case "/api/data/apply-cycle-merges": {
          if (typeof input.Lavorazione !== "string") throw new Error("Lavorazione non valida.");
          if (!passwordMatches(input.password)) {
            sendJson(response, 403, { success: false, message: "Password errata." });
            return;
          }
          const validGroups = (value: unknown): value is number[][] =>
            Array.isArray(value) && value.every((group: unknown) =>
              Array.isArray(group) && group.every((start: unknown) => typeof start === "number"));
          if (!validGroups(input.removed) || !validGroups(input.added)) {
            throw new Error("Gruppo di cicli non valido.");
          }
          store.applyCycleMerges(input.Lavorazione, input.removed, input.added);
          result = { success: true };
          break;
        }
        case "/api/data/set-preparation-threshold": {
          if (typeof input.Lavorazione !== "string") throw new Error("Lavorazione non valida.");
          if (typeof input.preparationThresholdMinutes !== "number") throw new Error("Soglia di preparazione non valida.");
          if (typeof input.enabled !== "boolean") throw new Error("Stato della condizione non valido.");
          store.setPreparationThresholdMinutes(input.Lavorazione, input.preparationThresholdMinutes, input.enabled);
          result = { success: true };
          break;
        }
        case "/api/data/location":
          result = { success: true, ...store.location(), backup: backup.location() };
          break;
        case "/api/data/set-backup-location": {
          if (typeof input.directory !== "string" || !path.isAbsolute(input.directory.trim())) {
            throw new Error("Enter the full path of the backup folder.");
          }
          const backupTarget = path.resolve(input.directory.trim());
          if (
            pathsOverlap(backupTarget, dataDirectory) ||
            pathsOverlap(dataDirectory, backupTarget)
          ) {
            throw new Error("The backup folder must be separate from the main data folder.");
          }
          qgrindStore.flush();
          deltaStore.setBackupLocation(input.directory as string);
          qgrindStore.syncBackup();
          result = { success: true, ...backup.location() };
          break;
        }
        case "/api/data/clear":
          store.clear();
          result = { success: true };
          break;
        default:
          sendJson(response, 404, { message: "Endpoint not found." });
          return;
      }
      sendJson(response, 200, result);
    } catch (error) {
      console.error("Machine API request failed:", error);
      sendJson(response, 400, {
        success: false,
        message: error instanceof Error ? error.message : "Request failed.",
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  console.log(`Backend listening on http://${host}:${port}`);
  return {
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      qgrindMachine.stop();
      qgrindStore.close();
      await deltaMachine.stop();
      deltaStore.close();
      await stateMonitor.close();
    },
  };
}

// This file is the backend entry point in development and the server module
// imported by Electron after packaging. Keeping startup here means both modes
// run exactly the same HTTP routes and OPC UA service.
const entryPath = process.argv[1];
if (
  entryPath &&
  import.meta.url === pathToFileURL(path.resolve(entryPath)).href
) {
  void startServer({ host: "0.0.0.0", port: 3010 })
    .then((backend) => {
      const shutdown = () => {
        void backend.close().catch((error: unknown) => {
          console.error("Could not stop the backend cleanly:", error);
          process.exitCode = 1;
        });
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    })
    .catch((error: unknown) => {
      console.error("Could not start the backend:", error);
      process.exitCode = 1;
    });
}
