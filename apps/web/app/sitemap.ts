import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    {
      url: "https://jianlian.site",
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: "https://jianlian.site/privacy",
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.5,
    },
  ];
}
