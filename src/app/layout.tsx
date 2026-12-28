import type { Metadata } from "next";
import { Montserrat } from "next/font/google";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { CartDrawer } from "@/components/CartDrawer";
import { AnnouncementBar } from "@/components/AnnouncementBar";
import { CookieConsent } from "@/components/CookieConsent";
import { ChatWidget } from "@/components/ChatWidget";
import { PedidoACaminho } from "@/components/PedidoACaminho";
import { ErrosLoja } from "@/components/ErrosLoja";
import { CartProvider } from "@/lib/cart-context";
import { ThemeProvider } from "@/lib/theme";
import { getSiteSettings } from "@/lib/settings";
import { getMenu } from "@/lib/menu";
import { Tracker } from "@/components/Tracker";

const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "ALBIZIA | Camisetas e regatas premium",
    template: "%s",
  },
  description:
    "Camisetas e regatas premium em quatro modelagens: corte reto, oversized, manga over e regata. Envio para todo o Brasil e 7 dias para trocar.",
  keywords: ["ALBIZIA", "moda premium", "camiseta premium", "camiseta oversized", "regata", "luxo silencioso"],
  openGraph: {
    type: "website",
    siteName: "ALBIZIA",
    title: "ALBIZIA",
    description: "Moda premium. Silence becomes style.",
    locale: "pt_BR",
  },
  twitter: {
    card: "summary_large_image",
    title: "ALBIZIA",
    description: "Moda premium. Silence becomes style.",
  },
};

// Roda antes da primeira pintura, direto do relógio local de quem acessa (a
// loja fica clara de dia e escura à noite, sem consultar fuso: o navegador já
// sabe). Dentro do /admin, respeita a preferência salva pelo seletor do
// painel. Sem este script, escolher "escuro" ainda daria um flash de tela
// branca a cada carregamento, que é justamente o que incomoda.
const THEME_INIT_SCRIPT = `(function(){try{var p=location.pathname,f=null;try{f=localStorage.getItem('albizia-admin-theme')}catch(e){}var t;if((p==='/admin'||p.indexOf('/admin/')===0)&&(f==='dark'||f==='light')){t=f}else{var h=new Date().getHours();t=(h>=18||h<6)?'dark':'light'}document.documentElement.setAttribute('data-theme',t)}catch(e){}})();`;

// A abertura da árvore aparece uma vez por visitante. Este script roda antes
// da pintura e esconde ela para quem já viu; feito depois, no React, a
// pessoa veria um quadro da abertura piscar a cada visita.
const INTRO_INIT_SCRIPT = `(function(){try{if(localStorage.getItem('albizia-intro-visto'))document.documentElement.setAttribute('data-intro','visto')}catch(e){}})();`;

// O aviso do topo já fechado some antes da pintura (ver AnnouncementBar). Muda
// o texto no painel, o aviso volta a aparecer.
const avisoInitScript = (texto: string) =>
  `(function(){try{if(localStorage.getItem('albizia-announcement-dismissed')===${JSON.stringify(texto).replace(/</g, "\\u003c")})document.documentElement.setAttribute('data-aviso','fechado')}catch(e){}})();`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [settings, menu] = await Promise.all([getSiteSettings(), getMenu()]);
  return (
    <html
      lang="pt-BR"
      className={`${montserrat.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INTRO_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: avisoInitScript(settings.announcementText) }} />
      </head>
      <body className="flex min-h-full flex-col bg-surface text-content">
        <ThemeProvider>
          <CartProvider>
            <Tracker />
            {settings.announcementActive && (
              <AnnouncementBar text={settings.announcementText} />
            )}
            <Header menu={menu} />
            <main className="flex-1">{children}</main>
            <Footer
              settings={{
                companyName: settings.companyName,
                cnpj: settings.cnpj,
                address: settings.address,
                contactEmail: settings.contactEmail,
                instagram: settings.instagram,
                facebook: settings.facebook,
                tiktok: settings.tiktok,
                whatsapp: settings.whatsapp,
              }}
            />
            <CartDrawer />
            <CookieConsent />
            <ChatWidget />
            <PedidoACaminho />
            <ErrosLoja />
          </CartProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
