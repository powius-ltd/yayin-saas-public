import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// Satış CSV'si (YAY-21) ≤ 2 MB; çok parçalı gövde payıyla 3 MB (varsayılan 1 MB).
const nextConfig: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
};

export default withNextIntl(nextConfig);
