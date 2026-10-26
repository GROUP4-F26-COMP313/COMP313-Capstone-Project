import { spawn } from "node:child_process";
import { createPrivateKey, X509Certificate } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const week = 7 * 24 * 60 * 60 * 1000;

async function readPair(directory, name) {
  const key = path.join(directory, name + ".key");
  const cert = path.join(directory, name + ".crt");
  if (!existsSync(key) || !existsSync(cert)) return null;
  return { key: await readFile(key, "utf8"), cert: await readFile(cert, "utf8") };
}

async function writePair(directory, name, pair) {
  await writeFile(path.join(directory, name + ".key"), pair.key, { mode: 0o600 });
  await writeFile(path.join(directory, name + ".crt"), pair.cert);
}

export async function prepareCertificates(directory, addresses) {
  const { createCA, createCert } = await import("mkcert");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  let ca = await readPair(directory, "ca");
  let created = false;
  if (!ca || Date.parse(new X509Certificate(ca.cert).validTo) < Date.now() + week) {
    ca = await createCA({ organization: "HolaThere Local Development", countryCode: "CA", state: "Development", locality: "Local", validity: 3650 });
    await writePair(directory, "ca", ca);
    created = true;
  }
  const authority = new X509Certificate(ca.cert);
  if (!authority.checkPrivateKey(createPrivateKey(ca.key))) throw new Error("The local CA key does not match its certificate.");
  const domains = [...new Set(["localhost", "127.0.0.1", "::1", ...addresses])];
  const previous = await readPair(directory, "server");
  const certificate = previous && new X509Certificate(previous.cert);
  const reusable = certificate && Date.parse(certificate.validTo) > Date.now() + week &&
    certificate.verify(authority.publicKey) && certificate.checkPrivateKey(createPrivateKey(previous.key)) &&
    domains.every(domain => isIP(domain) ? certificate.checkIP(domain) : certificate.checkHost(domain));
  if (!reusable) {
    await writePair(directory, "server", await createCert({ ca, domains, validity: 90 }));
  }
  return {
    key: path.join(directory, "server.key"),
    cert: path.join(directory, "server.crt"),
    ca: path.join(directory, "ca.crt"),
    created,
  };
}

async function start() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("npm run dev is for local development. Use the production build/start commands behind the deployment's HTTPS proxy.");
  }
  const addresses = Object.values(networkInterfaces()).flatMap(items => (items ?? [])
    .filter(item => item.family === "IPv4" && !item.internal).map(item => item.address));
  const certificates = await prepareCertificates(path.join(root, ".local-https"), addresses);
  console.log("\nHolaThere local HTTPS (served directly by Next.js)");
  console.log("Local: https://localhost:3000");
  for (const address of addresses) console.log("Wi-Fi / LAN: https://" + address + ":3000");
  console.log(certificates.created ? "Created this computer's local certificate authority." : "Reusing this computer's local certificate authority.");
  console.log("One-time certificate setup: https://localhost:3000/local-dev (use the LAN address on other devices).");
  console.log("Every testing device must trust this local CA before camera/microphone access works.");
  console.log("Use HTTPS on both devices. Restart npm run dev if this computer's Wi-Fi IP changes.\n");
  const child = spawn(process.execPath, [
    path.join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "0.0.0.0", "--port", "3000",
    "--experimental-https", "--experimental-https-key", certificates.key,
    "--experimental-https-cert", certificates.cert, "--experimental-https-ca", certificates.ca,
  ], { cwd: path.join(root, "apps/client"), stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => child.kill(signal));
  child.once("error", error => { console.error(error.message); process.exitCode = 1; });
  child.once("exit", code => { process.exitCode = code ?? 1; });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch(error => {
    console.error("Local HTTPS could not start: " + error.message);
    process.exitCode = 1;
  });
}
