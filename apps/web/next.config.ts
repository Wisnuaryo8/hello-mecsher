import type { NextConfig } from "next";

const api = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  // LAN access during development (tablet or phone on the same network).
  allowedDevOrigins: (process.env.DEV_ORIGINS ?? "192.168.*.*").split(",").map((s) => s.trim()),
  async rewrites() {
    // The browser only talks to this origin, so the session cookie stays first-party.
    return [
      { source: "/api/v1/:path*", destination: `${api}/api/v1/:path*` },
      { source: "/socket.io", destination: `${api}/socket.io` },
    ];
  },
};

export default nextConfig;
