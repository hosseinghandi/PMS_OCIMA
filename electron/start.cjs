const { spawn } = require("child_process");
const { setTimeout: delay } = require("timers/promises");
const electronPath = require("electron");

const serverUrl = "http://127.0.0.1:3010";
const npmCli = process.env.npm_execpath;

if (!npmCli) {
  console.error("Run Electron with `npm run electron` so npm can start Vite.");
  process.exit(1);
}

const vite = spawn(
  process.execPath,
  [
    npmCli,
    "run",
    "dev",
    "--",
    "--host",
    "0.0.0.0",
    "--port",
    "3010",
    "--strictPort",
  ],
  {
    env: {
      ...process.env,
      MACHINE_API_PORT: "3011",
      VITE_DEV_SERVER_URL: serverUrl,
    },
    stdio: "inherit",
  },
);

let electron;
let shuttingDown = false;

function stop(child) {
  if (child && child.exitCode === null && !child.killed) child.kill();
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  stop(electron);
  stop(vite);
  process.exitCode = code;
}

process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());
vite.on("error", (error) => {
  console.error("Could not start Vite:", error);
  shutdown(1);
});
vite.on("exit", (code) => {
  if (!shuttingDown) shutdown(code || 1);
});

async function waitForVite() {
  // Do not launch the desktop window until the renderer development server is responding.
  const deadline = Date.now() + 30000;
  while (!shuttingDown && Date.now() < deadline) {
    try {
      const response = await fetch(serverUrl);
      if (response.ok) return true;
    } catch {
      // Vite is still starting.
    }
    await delay(300);
  }
  return false;
}

waitForVite().then((ready) => {
  if (!ready) {
    if (!shuttingDown) {
      console.error(`Vite did not become available at ${serverUrl}.`);
      shutdown(1);
    }
    return;
  }
  if (shuttingDown) return;

  // Pass the Vite URL to the Electron main process so it loads the development renderer.
  electron = spawn(electronPath, ["electron/main.cjs"], {
    env: {
      ...process.env,
      MACHINE_API_PORT: "3011",
      NODE_ENV: "development",
      VITE_DEV_SERVER_URL: serverUrl,
    },
    stdio: "inherit",
  });
  electron.on("error", (error) => {
    console.error("Could not start Electron:", error);
    shutdown(1);
  });
  electron.on("exit", (code) => shutdown(code || 0));
});
