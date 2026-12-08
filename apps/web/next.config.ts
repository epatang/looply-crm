import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: false,
  allowedDevOrigins: ['127.0.0.1', 'localhost', '0.0.0.0'],
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  experimental: {
    agentUpgrade: 'security',
    optimizePackageImports: ['lucide-react', 'recharts'],
  },
  async rewrites() {
    // Proxy uploaded files (avatars etc.) to the Nest API which serves /uploads statically.
    const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:4000';
    return [
      { source: '/uploads/:path*', destination: `${apiTarget}/uploads/:path*` },
    ];
  },
  async headers() {
    return [
      {
        // PWA assets must always be public and correctly typed for iOS Safari
        source: '/:path(manifest.webmanifest|manifest.json|sw.js|apple-touch-icon.png|icons/:path*)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
    ];
  },
};

export default nextConfig;
