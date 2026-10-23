import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

const apiUrl = process.env.API_URL || "http://127.0.0.1:4000";
const localAddresses = Object.values(networkInterfaces()).flatMap(addresses =>
  (addresses ?? []).filter(address => address.family === "IPv4" && !address.internal).map(address => address.address),
);

const nextConfig: NextConfig = {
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
    agentFeedback: true,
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
