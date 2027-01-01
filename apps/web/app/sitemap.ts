import type { MetadataRoute } from "next";

/**
 * /sitemap.xml: the public pages, so search engines can find and list them
 * (2 Jan 2027). Signed-in pages (home, portfolio, settings, history) are
 * left out; they show nothing to a crawler.
 */
const SITE = "https://cipherlabs.trade";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: `${SITE}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/discover`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE}/beads`, lastModified: now, changeFrequency: "hourly", priority: 0.8 },
    { url: `${SITE}/trade`, lastModified: now, changeFrequency: "hourly", priority: 0.8 },
    { url: `${SITE}/traders`, lastModified: now, changeFrequency: "daily", priority: 0.7 },
  ];
}
