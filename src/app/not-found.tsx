import Link from "next/link";
import { ProductCard } from "@/components/ProductCard";
import { getFeaturedProducts } from "@/lib/products";

export const metadata = { title: "Página não encontrada · ALBIZIA" };

// Link antigo (Google, Instagram, conversa) cai aqui: em vez de beco sem
// saída, mostra o que está na loja hoje.
export default async function NaoEncontrada() {
  const pecas = await getFeaturedProducts(4).catch(() => []);
  return (
    <section className="mx-auto max-w-6xl px-6 py-20">
      <div className="text-center">
        <h1 className="text-sm uppercase tracking-[0.3em] text-content/80">Esta página não existe mais</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-content/70">
          O link pode ser de uma coleção que já saiu. Veja o que temos agora.
        </p>
        <Link
          href="/produtos"
          className="mt-7 inline-block border border-content bg-content px-8 py-3.5 text-[13px] uppercase tracking-[0.15em] text-surface hover:opacity-90"
        >
          Ver todas as peças
        </Link>
      </div>
      {pecas.length > 0 && (
        <div className="mt-14 grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 md:grid-cols-4">
          {pecas.map((p) => (
            <ProductCard key={p.slug} product={p} titulo="h2" />
          ))}
        </div>
      )}
    </section>
  );
}
