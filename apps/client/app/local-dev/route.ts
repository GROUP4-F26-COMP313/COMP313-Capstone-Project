import { randomUUID, X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

const instructions = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>HolaThere local HTTPS setup</title>
<style>
body{margin:0;background:#f6f4ed;color:#243b30;font:16px/1.6 system-ui,sans-serif}
main{max-width:720px;margin:48px auto;padding:28px}h1{line-height:1.15}
h2{margin-top:32px;font-size:20px}a{color:#315d3b}a.download{display:inline-block;padding:10px 18px;border-radius:10px;background:#d5e3bd;color:#243b30;font-weight:600;margin:4px 8px 4px 0}
.note{padding:16px;background:#fff;border-radius:12px}code{font-size:14px}
</style></head><body><main>
<p>HOLATHERE · LOCAL DEVELOPMENT</p>
<h1>One-time setup for calls over Wi-Fi</h1>
<p>The app is running directly on HTTPS. Each testing device needs to trust this computer's local certificate before its browser allows camera and microphone access.</p>
<p class="note">This certificate is for local testing on a computer you trust. Installing it is a one-time step for this computer; restarting the app keeps the same certificate authority. Production uses its existing public HTTPS certificate.</p>
<h2>iPhone / iPad</h2>
<a class="download" href="/local-dev?download=iphone">Download iPhone certificate profile</a>
<ol><li>Open this page in Safari and download the profile.</li><li>Open Settings → Profile Downloaded, or General → VPN &amp; Device Management, and install <strong>HolaThere Local Development</strong>.</li><li>Go to Settings → General → About → Certificate Trust Settings and enable full trust for <strong>HolaThere Local Development</strong>.</li><li>Reopen this site's HTTPS address and allow camera and microphone access.</li></ol>
<h2>Android</h2>
<a class="download" href="/local-dev?download=ca">Download local CA certificate</a>
<p>In Settings, install the downloaded certificate as a <strong>CA certificate</strong> (usually under Security → Encryption &amp; credentials). Reopen Chrome and this site's HTTPS address.</p>
<h2>Windows / macOS / Linux</h2>
<p>Download the local CA certificate above. On Windows, open it, choose <strong>Install Certificate → Current User → Place all certificates in the following store → Trusted Root Certification Authorities</strong>. On macOS, import it into Keychain Access and set its trust to <strong>Always Trust</strong>. On Linux, import it into your browser's certificate authorities. Restart the browser if needed.</p>
<p class="note">Continuing past a browser warning alone may not enable calls. Install and trust the certificate, then reload. Always use the printed <strong>https://</strong> URL on both devices.</p>
<p>Use two different accounts with compatible languages. If the Wi-Fi IP changes, restart <code>npm run dev</code> and use the new printed address.</p>
<a class="download" href="/dashboard">Open dashboard</a>
</main></body></html>`;

function iphoneProfile(certificate: X509Certificate) {
  const identifier = "com.holathere.local-dev." + certificate.fingerprint256.replaceAll(":", "").toLowerCase();
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict><key>PayloadContent</key><array><dict>',
    '<key>PayloadType</key><string>com.apple.security.root</string>',
    '<key>PayloadVersion</key><integer>1</integer>',
    '<key>PayloadIdentifier</key><string>' + identifier + '.ca</string>',
    '<key>PayloadUUID</key><string>' + randomUUID() + '</string>',
    '<key>PayloadDisplayName</key><string>HolaThere Local Development</string>',
    '<key>PayloadContent</key><data>' + certificate.raw.toString("base64") + '</data>',
    '</dict></array><key>PayloadType</key><string>Configuration</string>',
    '<key>PayloadVersion</key><integer>1</integer>',
    '<key>PayloadIdentifier</key><string>' + identifier + '.profile</string>',
    '<key>PayloadUUID</key><string>' + randomUUID() + '</string>',
    '<key>PayloadDisplayName</key><string>HolaThere Local Development</string>',
    "<key>PayloadDescription</key><string>Trust this computer's local HTTPS certificate for HolaThere development calls.</string>",
    '</dict></plist>',
  ].join("\n");
}

export async function GET(request: Request) {
  if (process.env.NODE_ENV !== "development") return new Response("Not found", { status: 404 });
  const download = new URL(request.url).searchParams.get("download");
  const headers = { "Cache-Control": "no-store" };
  if (!download) return new Response(instructions, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
  if (download !== "ca" && download !== "iphone") return new Response("Not found", { status: 404 });
  let ca: string;
  try {
    ca = await readFile(path.resolve(process.cwd(), "../../.local-https/ca.crt"), "utf8");
  } catch {
    return new Response("Start the app with npm run dev to create this computer's local certificate.", { status: 503, headers });
  }
  const iphone = download === "iphone";
  return new Response(iphone ? iphoneProfile(new X509Certificate(ca)) : ca, {
    headers: {
      ...headers,
      "Content-Type": iphone ? "application/x-apple-aspen-config" : "application/x-x509-ca-cert",
      "Content-Disposition": 'attachment; filename="holathere-local.' + (iphone ? "mobileconfig" : "crt") + '"',
    },
  });
}
