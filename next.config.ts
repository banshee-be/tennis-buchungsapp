import type { NextConfig } from "next";

const embeddedOrigin = process.env.EMBEDDED_PARENT_ORIGIN;
const allowedParent = embeddedOrigin && /^https:\/\/[a-z\d.-]+(?::\d+)?$/i.test(embeddedOrigin)
  ? ` ${embeddedOrigin}`
  : "";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: `object-src 'none'; base-uri 'self'; frame-ancestors 'self'${allowedParent}; form-action 'self'` },
        ...(!allowedParent ? [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] : []),
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }
      ]
    }];
  }
};

export default nextConfig;
