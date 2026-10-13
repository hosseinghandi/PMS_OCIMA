const fs = require("fs");
const http = require("http");
const path = require("path");

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(data));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16 * 1024) throw new Error("Request body is too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function createServer({ appPath, host, machineService, port }) {
  const distPath = path.join(appPath, "dist");

  const server = http.createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");

    // Serve the built UI and its assets from the same address as the machine API.
    if (request.method === "GET") {
      let requestedPath;
      try {
        requestedPath = decodeURIComponent(pathname);
      } catch {
        sendJson(response, 400, { message: "Invalid URL path." });
        return;
      }

      const filePath = path.resolve(
        distPath,
        `.${requestedPath === "/" ? "/index.html" : requestedPath}`,
      );
      if (!filePath.startsWith(`${distPath}${path.sep}`)) {
        sendJson(response, 403, { message: "Access denied." });
        return;
      }

      try {
        const file = await fs.promises.readFile(filePath);
        response.writeHead(200, {
          "Content-Type":
            contentTypes[path.extname(filePath).toLowerCase()] ||
            "application/octet-stream",
        });
        response.end(file);
      } catch (error) {
        if (!path.extname(pathname)) {
          try {
            const index = await fs.promises.readFile(
              path.join(distPath, "index.html"),
            );
            response.writeHead(200, {
              "Content-Type": contentTypes[".html"],
            });
            response.end(index);
          } catch (indexError) {
            console.error("Could not serve the app:", indexError);
            sendJson(response, 500, { message: "Could not load the app." });
          }
        } else {
          sendJson(response, 404, { message: "File not found." });
        }
      }
      return;
    }

    if (request.method !== "POST" || !pathname.startsWith("/api/machine/")) {
      sendJson(response, 404, { message: "Endpoint not found." });
      return;
    }

    try {
      const body = await readJson(request);
      let result;

      switch (pathname) {
        case "/api/machine/connect":
          result = await machineService.connect(body.ip, body.port);
          break;
        case "/api/machine/disconnect":
          await machineService.disconnect();
          result = { success: true };
          break;
        case "/api/machine/read":
          result = await machineService.readData();
          break;
        case "/api/machine/write":
          result = await machineService.writeData(body);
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

  // Packaged builds serve on all network interfaces; development uses Vite on 3010.
  server.listen(port, host, () => {
    console.log(`App server listening on http://${host}:${port}`);
  });

  return server;
}

module.exports = { createServer };
