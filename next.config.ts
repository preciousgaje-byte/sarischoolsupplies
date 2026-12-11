// @ts-expect-error
import type { NextConfig } from "import NextConfig";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
