import { notFound } from "next/navigation";
import { guiaDoProduto } from "@/lib/guias";
import { getAllProductSlugs, getProductBySlug, getColorSiblings, getFeaturedProducts } from "@/lib/products";
import { getSiteSettings } from "@/lib/settings";
import { ProductCard } from "@/components/ProductCard";
import { getProductReviews } from "@/lib/reviews";
import { ProductDetail } from "@/components/ProductDetail";
import { Stars } from "@/components/Stars";
import { shortDate } from "@/lib/format";
import { ReviewForm } from "./ReviewForm";

// ISR: keep the page static (fast) but refresh approved reviews periodically.
export const revalidate = 60;

export async function generateStaticParams() {
  const slugs = await getAllProductSlugs();
  return slugs.map((slug) => ({ slug }));
}

export async function generateMetadata(props: PageProps<"/produto/[slug]">) {
  const { slug } = await props.params;
  const product = await getProductBySlug(slug);
  if (!product) return { title: "ALBIZIA" };
  // Foto da própria peça ao compartilhar o link no WhatsApp e no Instagram.
  const foto = product.images[0]?.url;
  const title = `${product.name} · ALBIZIA`;
  return {
    title,
    description: product.description,
    alternates: { canonical: `/produto/${product.slug}` },
    openGraph: {
      type: "website",
      siteName: "ALBIZIA",
      locale: "pt_BR",
      title,
      description: product.description,
      url: `/produto/${product.slug}`,
      ...(foto ? { images: [{ url: foto, alt: product.name }] } : {}),
    },
  };
}

export default async function ProdutoPage(props: PageProps<"/produto/[slug]">) {
  const { slug } = await props.params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  const [reviews, colorOptions, guia, settings, catalogo] = await Promise.all([
    getProductReviews(product.id),
    getColorSiblings(product.colorGroup),
    guiaDoProduto(product.id),
    getSiteSettings(),
    getFeaturedProducts(200),
  ]);
  // Uma de cada outra modelagem, na mesma cor quando existe.
  const outras = [...new Set(catalogo.filter((p) => p.line !== product.line).map((p) => p.line))]
    .map((linha) => {
      const daLinha = catalogo.filter((p) => p.line === linha);
      return daLinha.find((p) => p.colorName === product.colorName) ?? daLinha[0];
    })
    .slice(0, 4);

  // Dados para o Google mostrar a peça na busca. Preço e estoque só entram
  // quando existem de verdade.
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
  const dadosGoogle = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description,
    image: product.images.map((i) => i.url),
    color: product.colorName || undefined,
    brand: { "@type": "Brand", name: "ALBIZIA" },
    ...(product.price > 0
      ? {
          offers: {
            "@type": "Offer",
            url: `${base}/produto/${product.slug}`,
            priceCurrency: "BRL",
            price: product.price.toFixed(2),
            availability: product.variants.some((v) => v.stock > 0)
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
          },
        }
      : {}),
    ...(reviews.count > 0
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: reviews.average.toFixed(1), reviewCount: reviews.count } }
      : {}),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(dadosGoogle).replace(/</g, "\\u003c") }}
      />
      <ProductDetail
        // Uma peça nova começa do zero: sem a key, trocar de cor levava junto o
        // tamanho e a quantidade da peça anterior.
        key={product.slug}
        freteGratisCents={settings.freeShippingThresholdCents}
        product={product}
        prazo={{ pronta: settings.diasPronta, completo: settings.diasPreparo }}
        colorOptions={colorOptions}
        guia={guia ? { cols: guia.colunas, rows: guia.linhas, obs: guia.observacao } : null}
      />

      {outras.length > 0 && (
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-8">
          <h2 className="mb-10 text-sm uppercase tracking-[0.3em] text-content/60">Outras modelagens</h2>
          <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 md:grid-cols-4">
            {outras.map((p) => (
              <ProductCard key={p.slug} product={p} />
            ))}
          </div>
        </section>
      )}

      <section className="mx-auto max-w-6xl border-t border-content/10 px-6 py-16">
        <div className="mb-10 flex flex-wrap items-baseline justify-between gap-4">
          <h2 className="text-sm uppercase tracking-[0.3em] text-content/60">Avaliações</h2>
          {reviews.count > 0 && (
            <div className="flex items-center gap-3 text-sm">
              <Stars value={reviews.average} className="text-lg tracking-widest text-content" />
              <span className="text-content/70">{reviews.average.toFixed(1)} / 5</span>
              <span className="text-content/40">
                ({reviews.count} avaliaç{reviews.count > 1 ? "ões" : "ão"})
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-12 md:grid-cols-2">
          <div>
            {reviews.count === 0 ? (
              <p className="text-sm text-content/50">
                Ainda não há avaliações. Seja o primeiro a avaliar esta peça.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-content/10">
                {reviews.items.map((r) => (
                  <div key={r.id} className="py-5 first:pt-0">
                    <div className="flex items-center justify-between">
                      <Stars value={r.rating} className="tracking-widest text-content" />
                      <span className="text-[12px] text-content/40">{shortDate(r.createdAt)}</span>
                    </div>
                    <p className="mt-2 text-sm text-content/80">{r.authorName}</p>
                    {r.comment && (
                      <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-content/60">
                        {r.comment}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-4 text-[11px] uppercase tracking-[0.2em] text-content/50">
              Deixe sua avaliação
            </h3>
            <ReviewForm productId={product.id} />
          </div>
        </div>
      </section>
    </>
  );
}
