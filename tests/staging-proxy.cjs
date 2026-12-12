const { createServer } = require("node:https");
const { request } = require("node:http");
const { readFileSync } = require("node:fs");

const [key, cert] = process.argv.slice(2).map((path) => readFileSync(path));
createServer({ key, cert }, (incoming, response) => {
  const upstream = request({
    hostname: "127.0.0.1", port: 8310, path: incoming.url, method: incoming.method,
    headers: { ...incoming.headers, "x-forwarded-for": incoming.socket.remoteAddress, "x-forwarded-proto": "https" },
  }, (result) => {
    response.writeHead(result.statusCode, result.headers);
    result.pipe(response);
  });
  upstream.setTimeout(40_000, () => upstream.destroy());
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  incoming.on("aborted", () => upstream.destroy());
  incoming.pipe(upstream);
}).listen(8443, "127.0.0.1");
