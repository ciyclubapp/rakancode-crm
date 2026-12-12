import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

const config: NextConfig = {
  transpilePackages: ["@rakancode/core", "@rakancode/db"],
  serverExternalPackages: [],
};
export default config;

initOpenNextCloudflareForDev();
