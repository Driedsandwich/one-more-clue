import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const routes = new Map([
  ["/", ["index.html", "text/html"]], ["/cover.html", ["cover.html", "text/html"]],
  ["/styles.css", ["styles.css", "text/css"]], ["/viewer.js", ["viewer.js", "text/javascript"]],
  ...["borrowed-shape", "paper-orbit", "last-passenger"].map((id) => ["/" + id + ".json", [id + ".json", "application/json"]]),
]);

export function viewerServer() {
  return createServer(async (request, response) => {
    const route = routes.get(request.url?.split("?")[0]);
    if (!route) {
      response.writeHead(404).end("Page not found.");
      return;
    }
    const [file, type] = route;
    try {
      const content = await readFile(new URL("../viewer/" + file, import.meta.url));
      response.writeHead(200, {
        "Content-Type": type + "; charset=utf-8",
        "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'",
        "X-Content-Type-Options": "nosniff",
      }).end(content);
    } catch {
      response.writeHead(500).end("Could not load this replay asset.");
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  viewerServer().listen(4173, "127.0.0.1", () => console.log("One More Clue · http://127.0.0.1:4173"));
}
