import type { NextConfig } from "next";
/** Desktop app ke liye alag build (desktop/scripts/build.mjs). Website ki build waisi hi rehti hai. */
const desktop = process.env.MADSUN_DESKTOP_BUILD === "1";
const nextConfig: NextConfig = {
  ...(desktop ? { output: "standalone" as const, distDir: ".next-desktop", outputFileTracingRoot: process.cwd() } : {}),
  async headers() {
    return [{
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" } /* Help ka practice frame; bahar ki site ab bhi nahi */,
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      ],
    }];
  },
};
export default nextConfig;
