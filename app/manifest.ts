import type { MetadataRoute } from "next";
import { m } from "@/lib/i18n";

/** The name and icon a phone uses for the site. "browser" keeps the home-screen icon opening the site the way it did before. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: m.app.name, short_name: m.app.name, description: m.app.tagline, lang: "ar", dir: "rtl",
    start_url: "/", display: "browser", background_color: "#f6f8fa", theme_color: "#1d5080",
    icons: [192, 512].map((s) => ({ src: `/icon-${s}.png`, sizes: `${s}x${s}`, type: "image/png", purpose: "any" as const }))
      .concat([{ src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" as never }]),
  };
}
