const port = Number(process.env.STUDIO_API_PORT || 8000);
export default process.env.STUDIO_EXPORT === "1"
  ? {
      output: "export",
      basePath: process.env.NEXT_PUBLIC_STUDIO_PATH || "",
      devIndicators: false,
      images: { unoptimized: true },
    }
  : {
      devIndicators: false,
      async rewrites() {
        return [
          {
            source: "/api/v1/:path*",
            destination: "http://127.0.0.1:" + port + "/api/v1/:path*",
          },
        ];
      },
      async headers() {
        return [
          {
            source: "/:path*",
            headers: [
              { key: "X-Frame-Options", value: "DENY" },
              { key: "Referrer-Policy", value: "no-referrer" },
              {
                key: "Content-Security-Policy",
                value:
                  "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; connect-src 'self'",
              },
            ],
          },
        ];
      },
    };
