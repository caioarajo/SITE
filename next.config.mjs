/** @type {import('next').NextConfig} */
const nextConfig = {
  // Só vale em `next dev`: libera celulares na mesma rede local para testar
  // a LP Memórias (/lp-memorias) pelo IP do computador.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
  // /llm.txt é um nome comum digitado por engano; leva ao arquivo padrão /llms.txt.
  async redirects() {
    return [
      { source: "/llm.txt", destination: "/llms.txt", permanent: true },
      // www.lpcerimonial.com.br leva ao endereço sem www, para o Google ver um só site.
      // O arquivo de verificação do Search Console fica de fora: a propriedade com www
      // foi verificada por ele e o Google não segue redirecionamento para achá-lo.
      {
        source: "/:path((?!google588745944dca223e\\.html$).*)",
        has: [{ type: "host", value: "www.lpcerimonial.com.br" }],
        destination: "https://lpcerimonial.com.br/:path",
        permanent: true,
      },
    ];
  },
  // LP Casar em homologação: fora dos buscadores, inclusive nas páginas de erro.
  async headers() {
    return [
      { source: "/lp-casar", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/lp-casar/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      // Áreas internas (painel, login, convites de fornecedor) também ficam fora.
      { source: "/admin", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/admin/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/convite-fornecedor/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/lp-memorias/entrar", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
};

export default nextConfig;
