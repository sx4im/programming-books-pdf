import type { MetadataRoute } from "next";
import { LANGUAGES } from "../data/languages";
import { SITE_URL as siteUrl } from "../lib/site";

/** Evaluated once at build, so every deploy (including catalog commits) refreshes it. */
const lastModified = new Date();

export default function sitemap(): MetadataRoute.Sitemap {
  const languageEntries: MetadataRoute.Sitemap = LANGUAGES.map((lang) => ({
    url: `${siteUrl}/library/${lang.id}`,
    lastModified,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [
    {
      url: siteUrl,
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${siteUrl}/library`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    ...languageEntries,
  ];
}
