import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../.env");

try {
  const parsed = parseEnv(readFileSync(envFile, "utf8"));
  for (const [key, value] of Object.entries(parsed)) {
    // PORT belongs to the API. Do not move the HTTPS client to port 4000
    // when Next restarts after a configuration change.
    if (key !== "PORT") process.env[key] = value;
  }
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  console.error("Repo root .env was not found. The client reads that file only.");
}

const apiUrl = process.env.API_URL || "http://127.0.0.1:4000";
const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const localAddresses = Object.values(networkInterfaces()).flatMap(addresses =>
  (addresses ?? []).filter(address => address.family === "IPv4" && !address.internal).map(address => address.address),
);

const nextConfig: NextConfig = {
  env: googleClientId ? { NEXT_PUBLIC_GOOGLE_CLIENT_ID: googleClientId } : undefined,
  allowedDevOrigins: ["127.0.0.1", ...localAddresses],
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/:path*`,
      },
    ];
  },
  experimental: {
  agentUpgrade: "security",
  agentFeedback: true,
  proxyClientMaxBodySize: 13 * 1024 * 1024,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
