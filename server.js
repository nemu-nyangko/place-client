const http = require("http");
const fs = require("fs");
const path = require("path");

const preferredPort = Number(process.env.PORT || 5173);
const root = __dirname;
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
};

// Static frontend server only.
// Backend API requests are made by the browser to API_BASE_URL in app.js.
// This file intentionally does not implement /api/canvas or /ws-canvas.
function createStaticServer() {
  return http.createServer((req, res) => {
    const cleanPath = req.url.split("?")[0];
    const filePath = path.join(root, cleanPath === "/" ? "index.html" : cleanPath.slice(1));

    if (!filePath.startsWith(root)) {
      res.writeHead(403);
      res.end("forbidden");
      return;
    }

    fs.readFile(filePath, (error, data) => {
      if (error) {
        res.writeHead(404);
        res.end("not found");
        return;
      }

      res.writeHead(200, {
        "Content-Type": types[path.extname(filePath)] || "application/octet-stream",
      });
      res.end(data);
    });
  });
}

function listen(port, attemptsLeft = 10) {
  const server = createStaticServer();

  server.once("error", (error) => {
    if (error.code === "EADDRINUSE" && attemptsLeft > 0) {
      listen(port + 1, attemptsLeft - 1);
      return;
    }

    throw error;
  });

  server.listen(port, () => {
    console.log(`NonePlace frontend: http://localhost:${port}`);
  });
}

listen(preferredPort);
