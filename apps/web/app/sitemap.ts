import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    {
      url: "https://liubowen-ai.vercel.app",
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: "https://liubowen-ai.vercel.app/privacy",
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.5,
    },
  ];
}
