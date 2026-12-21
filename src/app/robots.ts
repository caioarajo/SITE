import type { MetadataRoute } from "next";

// Rotas internas ficam fora dos buscadores pelo cabeçalho X-Robots-Tag em
// next.config.mjs; aqui só bloqueamos a API, que não tem páginas.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/"] },
    sitemap: "https://lpcerimonial.com.br/sitemap.xml",
    host: "https://lpcerimonial.com.br",
  };
}
