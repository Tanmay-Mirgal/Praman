/* global process */
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@praman/shared"],
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Resolve "@/..." here too, so the build does not depend on Next being able to read tsconfig.json.
  webpack: (config) => {
    config.resolve.alias["@"] = path.join(here, "src");
    return config;
  },
  // The old student home moved to /dashboard; keep bookmarks and old links working.
  async redirects() {
    return [{ source: "/student", destination: "/dashboard", permanent: false }];
  },
  // In production the browser calls /api on the Vercel domain and Vercel forwards it to Render.
  // That keeps the login cookie first-party (a cookie from onrender.com would be blocked as third-party).
  async rewrites() {
    const target = process.env.API_PROXY_TARGET;
    return target ? [{ source: "/api/:path*", destination: `${target.replace(/\/$/, "")}/api/:path*` }] : [];
  },
};
export default nextConfig;
