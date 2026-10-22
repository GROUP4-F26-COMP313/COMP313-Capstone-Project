import type { NextConfig } from "next";

const apiUrl = process.env.API_URL || "http://127.0.0.1:4000";

const nextConfig: NextConfig = {
  // Playwright uses 127.0.0.1. Dev resources are otherwise blocked for that host.
  allowedDevOrigins: ["127.0.0.1"],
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
