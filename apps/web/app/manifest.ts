import type { MetadataRoute } from "next";

/*
 * Makes cipher installable ("Add to Home Screen"). On an iPhone that is not
 * cosmetic: Apple delivers web push alerts only to an installed site.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "cipher",
    short_name: "cipher",
    description: "From thoughts to trade",
    start_url: "/trade",
    display: "standalone",
    background_color: "#06070a",
    theme_color: "#06070a",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
