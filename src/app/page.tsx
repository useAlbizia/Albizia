import { HomeHero } from "@/components/HomeHero";
import { HeroBanners } from "@/components/HeroBanners";
import { IntroAlbizia } from "@/components/IntroAlbizia";
import { getCollections, getFeaturedProducts } from "@/lib/products";
import { getActiveBanners } from "@/lib/banners";
import { getSiteSettings } from "@/lib/settings";

// Catálogo vem do painel: a página se atualiza sozinha em até 1 minuto.
export const revalidate = 60;

export default async function Home() {
  const [collections, pecas, banners, settings] = await Promise.all([
    getCollections(),
    getFeaturedProducts(200),
    getActiveBanners(),
    getSiteSettings(),
  ]);
  return (
    <>
      {/* Só na home: quem chega por um link de produto veio ver o produto,
          e uma abertura no caminho seria só espera. */}
      {settings.introEnabled && <IntroAlbizia />}
      <HeroBanners
        banners={banners}
        brandSlide={settings.brandSlideEnabled ? settings.brandSlidePosition : null}
      />
      <HomeHero collections={collections} pecas={pecas} freteGratisCents={settings.freeShippingThresholdCents} />
    </>
  );
}
