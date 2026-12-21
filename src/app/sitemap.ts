import type { MetadataRoute } from "next";

// Só as páginas públicas que devem aparecer nas buscas. LP Memórias e
// LP Casar ficam de fora enquanto estiverem com noindex.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: "https://lpcerimonial.com.br",
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}
