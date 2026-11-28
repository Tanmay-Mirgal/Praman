/* global process */
/** @type {import('next').NextConfig} */
const nextConfig = { transpilePackages: ["@praman/shared"], distDir: process.env.NEXT_DIST_DIR || ".next" };
export default nextConfig;
