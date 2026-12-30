import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Gera .next/standalone para a imagem Docker da VPS.
  output: "standalone",
  // Cache Components desligado: todas as telas do sistema dependem da sessão
  // e o cliente do Supabase lê o relógio ao iniciar, o que o modo de
  // prerender parcial rejeita. Reavaliar quando o Supabase SSR suportar.
  cacheComponents: false,
  poweredByHeader: false,
  // Gerador de PDF (Análise Dimensional e Diagnóstico) roda só no servidor.
  serverExternalPackages: ["@react-pdf/renderer"],
  experimental: {
    // Fotos da OS chegam por Server Action já comprimidas no navegador
    // (alvo de ~500 KB); o limite deixa folga para câmeras sem compressão.
    serverActions: { bodySizeLimit: "4mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    // A tela de autorização da IA não pode ser aberta dentro de outro site.
    return [
      {
        source: "/oauth/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
  async redirects() {
    return [{ source: "/", destination: "/painel", permanent: false }];
  },
};

export default nextConfig;
