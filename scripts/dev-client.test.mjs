import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { prepareCertificates } from "./dev-client.mjs";

const prefix = "holathere-dev-client-test-";

async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(tmpdir(), prefix));
  t.after(async () => {
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), path.resolve(tmpdir()));
    assert.ok(path.basename(resolved).startsWith(prefix));
    await rm(resolved, { recursive: true, force: true });
  });
  return directory;
}

async function readCertificates(directory) {
  return Object.fromEntries(await Promise.all(
    ["ca.key", "ca.crt", "server.key", "server.crt"].map(async name =>
      [name, await readFile(path.join(directory, name), "utf8")]),
  ));
}

test("creates a CA-signed certificate for localhost and the requested LAN IP", async t => {
  const directory = await temporaryDirectory(t);
  const result = await prepareCertificates(directory, ["192.0.2.25"]);
  const files = await readCertificates(directory);
  const authority = new X509Certificate(files["ca.crt"]);
  const certificate = new X509Certificate(files["server.crt"]);

  assert.equal(result.created, true);
  assert.equal(result.key, path.join(directory, "server.key"));
  assert.equal(result.cert, path.join(directory, "server.crt"));
  assert.equal(result.ca, path.join(directory, "ca.crt"));
  assert.equal(authority.ca, true);
  assert.equal(certificate.ca, false);
  assert.equal(certificate.verify(authority.publicKey), true);
  assert.equal(certificate.checkIssued(authority), true);
  assert.equal(certificate.checkHost("localhost"), "localhost");
  for (const address of ["127.0.0.1", "::1", "192.0.2.25"]) {
    assert.ok(certificate.checkIP(address), "Missing IP SAN: " + address);
  }
});

test("restarting with the same LAN IP reuses both certificate pairs", async t => {
  const directory = await temporaryDirectory(t);
  await prepareCertificates(directory, ["192.0.2.25"]);
  const before = await readCertificates(directory);

  const result = await prepareCertificates(directory, ["192.0.2.25"]);

  assert.equal(result.created, false);
  assert.deepEqual(await readCertificates(directory), before);
});

test("changing LAN IP replaces the server certificate and preserves the trusted CA", async t => {
  const directory = await temporaryDirectory(t);
  await prepareCertificates(directory, ["192.0.2.25"]);
  const before = await readCertificates(directory);

  const result = await prepareCertificates(directory, ["192.0.2.84"]);
  const after = await readCertificates(directory);
  const authority = new X509Certificate(after["ca.crt"]);
  const certificate = new X509Certificate(after["server.crt"]);

  assert.equal(result.created, false);
  assert.equal(after["ca.key"], before["ca.key"]);
  assert.equal(after["ca.crt"], before["ca.crt"]);
  assert.notEqual(after["server.crt"], before["server.crt"]);
  assert.equal(certificate.verify(authority.publicKey), true);
  assert.equal(certificate.checkIP("192.0.2.84"), "192.0.2.84");
  assert.equal(certificate.checkIP("192.0.2.25"), undefined);
});

test("production invocation exits before creating certificates or starting Next.js", async t => {
  const directory = await temporaryDirectory(t);
  const scripts = path.join(directory, "scripts");
  await mkdir(scripts);
  const script = path.join(scripts, "dev-client.mjs");
  await copyFile(fileURLToPath(new URL("./dev-client.mjs", import.meta.url)), script);

  const result = spawnSync(process.execPath, [script], {
    cwd: directory,
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
    timeout: 10000,
  });

  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /npm run dev is for local development/);
  assert.doesNotMatch(result.stdout, /HolaThere local HTTPS/);
  assert.equal(existsSync(path.join(directory, ".local-https")), false);
});
