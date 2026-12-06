import type { MetadataRoute } from "next";
import { publicPages, siteUrl } from "@/lib/aura-discovery";

const excludedPaths = new Set(["/search", "/legacy", "/tokens"]);

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = new Set(publicPages.map(([path]) => path).filter(path => !excludedPaths.has(path)));
  paths.add("/gallery/murmeow");
  return [...paths].map(path => ({ url: siteUrl(path) }));
}
