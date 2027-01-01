import imageLimits from "./lib/card-image-limits.js";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Load ExcelJS in Node so its optional S3 reader stays lazy for local files.
  serverExternalPackages: ["exceljs"],
  experimental: {
    // Leave room for the streaming route to return its own 413 before proxy truncation.
    proxyClientMaxBodySize: imageLimits.maxBatchRequestBytes + 1024 * 1024,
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
