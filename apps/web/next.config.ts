import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't advertise the framework, and let sandbox sites set their own x-powered-by
  // (e.g. "Nuxt") so tech-stack detection sees each fictional site's stack, not ours.
  poweredByHeader: false,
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
