import { createServer } from "node:http";
import next from "next";

process.on("disconnect", () => process.exit(1));
const hostname = "127.0.0.1";
const port = 3217;
// Bind first. A port collision is fatal, even if a server there answers the probe.
const server = createServer();
server.listen(port, hostname, async () => {
  const app = next({ dev: true, webpack: true, dir: process.cwd(), hostname, port });
  await app.prepare();
  server.on("request", app.getRequestHandler());
  process.send("ready");
});
