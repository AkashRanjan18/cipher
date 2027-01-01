import type { MetadataRoute } from "next";

/** /robots.txt: crawl the public pages, skip the API and private pages, and here is the sitemap. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/home", "/portfolio", "/settings", "/history", "/restricted"],
    },
    sitemap: "https://cipherlabs.trade/sitemap.xml",
  };
}
