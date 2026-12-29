import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector", "pg"],
  // the local database and its seed are read from disk at run time
  outputFileTracingIncludes: { "/*": ["./supabase/**/*.sql"] },
  poweredByHeader: false,
  // With a proxy, Next keeps a copy of every request's body in memory, 10 MB by default. The longest body the app takes is
  // 2,000,000 bytes (app/api/progress); a longer one is cut here and then refused there.
  experimental: { proxyClientMaxBodySize: 2_100_000 },
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // no-referrer would break the YouTube player (error 153)
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
      { source: "/kitab.webp", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ];
  },
};

export default nextConfig;
