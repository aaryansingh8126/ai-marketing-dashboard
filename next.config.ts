import type { NextConfig } from "next";
const dev = process.env.NODE_ENV !== "production";
export default {
  output: "standalone",
  serverExternalPackages: ["pdfkit", "exceljs", "bullmq", "pg"],
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Content-Security-Policy", value: `default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}; connect-src 'self'${dev ? " ws:" : ""}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` },
      ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
    ] }];
  },
} satisfies NextConfig;
