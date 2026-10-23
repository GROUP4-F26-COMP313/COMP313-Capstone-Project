import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { parseArgs } from "node:util";
import { networkInterfaces } from "node:os";

const { values } = parseArgs({ options: {
  key: { type: "string" }, cert: { type: "string" }, ca: { type: "string" }, profile: { type: "string" },
  port: { type: "string", default: "8444" }, upstream: { type: "string", default: "3001" },
} });
if (!values.key || !values.cert) throw new Error("Provide --key and --cert paths for a locally trusted HTTPS certificate.");
const port = Number(values.port);
const upstream = Number(values.upstream);
const downloads = new Map([
  ["/local-ca.crt", { path: values.ca, type: "application/x-x509-ca-cert" }],
  ["/iphone-profile.mobileconfig", { path: values.profile, type: "application/x-apple-aspen-config" }],
]);
const server = https.createServer({ key: fs.readFileSync(values.key), cert: fs.readFileSync(values.cert) }, (request, response) => {
  const download = downloads.get(request.url?.split("?")[0]);
  if (request.method === "GET" && download?.path) {
    response.writeHead(200, { "Content-Type": download.type, "Cache-Control": "no-store" });
    fs.createReadStream(download.path).on("error", () => response.destroy()).pipe(response);
    return;
  }
  const proxy = http.request({
    hostname: "127.0.0.1", port: upstream, path: request.url, method: request.method,
    headers: { ...request.headers, "x-forwarded-host": request.headers.host, "x-forwarded-proto": "https" },
  }, result => {
    response.writeHead(result.statusCode ?? 502, result.headers);
    result.pipe(response);
  });
  proxy.on("error", () => {
    if (!response.headersSent) response.writeHead(502);
    response.end("Start the local frontend first.");
  });
  request.on("aborted", () => proxy.destroy());
  response.on("close", () => proxy.destroy());
  request.pipe(proxy);
});

server.on("upgrade", (request, socket, head) => {
  const peer = net.connect(upstream, "127.0.0.1", () => {
    const headers = { ...request.headers, "x-forwarded-host": request.headers.host, "x-forwarded-proto": "https" };
    peer.write(`${request.method} ${request.url} HTTP/${request.httpVersion}\r\n${Object.entries(headers).map(([name, value]) => `${name}: ${value}`).join("\r\n")}\r\n\r\n`);
    if (head.length) peer.write(head);
    socket.pipe(peer).pipe(socket);
  });
  peer.on("error", () => socket.destroy());
  socket.on("error", () => peer.destroy());
  socket.on("close", () => peer.destroy());
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Local: https://localhost:${port}`);
  for (const addresses of Object.values(networkInterfaces())) for (const address of addresses ?? []) {
    if (address.family === "IPv4" && !address.internal) console.log(`Network: https://${address.address}:${port}`);
  }
});
