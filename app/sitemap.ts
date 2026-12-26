import type { MetadataRoute } from "next";

const BASE_URL = "https://www.gymapra.com";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${BASE_URL}/`,
      lastModified: "2026-12-26",
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}