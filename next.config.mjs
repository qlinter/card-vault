import imageLimits from "./lib/card-image-limits.js";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Load ExcelJS in Node so its optional S3 reader stays lazy for local files.
  serverExternalPackages: ["exceljs"],
  experimental: {
    proxyClientMaxBodySize: imageLimits.maxCardImageRequestBytes,
    cpus: 1,
    serverActions: {
      bodySizeLimit: imageLimits.maxCardImageRequestBytes
    },
    webpackBuildWorker: false,
    workerThreads: false
  },
  images: {
    unoptimized: true
  }
};

export default nextConfig;
