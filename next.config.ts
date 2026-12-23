import type { NextConfig } from "next";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

// Security headers applied to every response. These are the ones that are safe
// to enable without breaking the payment flow. A strict Content-Security-Policy
// is deliberately NOT set here: the Mercado Pago Brick and Google Identity load
// third-party scripts and iframes, and a CSP typo would silently break checkout,
// which is worse than not having one. That needs its own tested pass.
const securityHeaders = [
  // Force HTTPS for a year, including subdomains. No "preload" on purpose:
  // preloading is submitted to a browser list and is painful to undo.
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  // Stops the browser from second-guessing a declared content type, which is
  // how an uploaded "image" gets executed as a script.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Clickjacking: nobody embeds our checkout in their own page and overlays it.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  // Do not leak the full URL (which can carry an order id) to other sites.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // We never use these, so no script on the page may ask for them.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
];

// catalogosocios.usealbizia.com.br (e catalogosocios.localhost para testar).
const CATALOGO_HOST = "catalogosocios\\..+";
const noIndex = { key: "X-Robots-Tag", value: "noindex, nofollow" };

const nextConfig: NextConfig = {
  // Fotos de banner e produto: o painel já reduz a imagem no aparelho antes de
  // enviar, mas uma foto que o navegador não consiga reduzir ainda passa. O
  // padrão (1 MB) quebrava a tela; 4 MB fica abaixo do teto da Vercel (4,5 MB).
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
  images: {
    // Foto trocada sempre ganha endereço novo, então a versão reduzida pode
    // ficar guardada por 31 dias (o padrão, 4 h, refazia tudo a toda hora e
    // deixava a primeira visita lenta).
    minimumCacheTTL: 2678400,
    remotePatterns: supabaseUrl
      ? [new URL(`${supabaseUrl}/storage/v1/object/public/product-images/**`)]
      : [],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Catálogo dos sócios: acesso só por link, fora do Google.
      { source: "/catalogo-socios/:path*", headers: [noIndex] },
      { source: "/selecao-inicial/:path*", headers: [noIndex] },
      { source: "/:path*", has: [{ type: "host", value: CATALOGO_HOST }], headers: [noIndex] },
    ];
  },
  // O catálogo dos sócios é uma página estática em public/catalogo-socios, sem
  // cabeçalho, carrinho nem chat da loja. O subdomínio mostra só ela.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", has: [{ type: "host", value: CATALOGO_HOST }], destination: "/catalogo-socios/index.html" },
        { source: "/catalogo-socios", destination: "/catalogo-socios/index.html" },
        // Só as posições escolhidas para começar, com sugestões para as costas.
        { source: "/selecao-inicial", destination: "/selecao-inicial/index.html" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async redirects() {
    return [
      // Qualquer outro endereço no subdomínio volta para o catálogo, em vez de abrir a loja.
      {
        source: "/:path((?!catalogo-socios/|logo/|icon\\.png).+)",
        has: [{ type: "host", value: CATALOGO_HOST }],
        destination: "/",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
