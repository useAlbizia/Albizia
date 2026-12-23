import Link from "next/link";
import Image from "next/image";
import { ProductCard } from "@/components/ProductCard";
import { CollectionRow } from "@/components/CollectionRow";
import { Garantias } from "@/components/Garantias";
import { AviseMe } from "@/components/AviseMe";
import type { CollectionInfo, Product } from "@/lib/products";

const tituloSecao = "text-center text-sm uppercase tracking-[0.3em] text-content/70";

// O topo da home (árvore, nome, frase) virou o slide da marca dentro do
// banner (ver BrandSlide e HeroBanners), configurável no painel. Daqui para
// baixo: condições da loja, modelagens, peças, a frase da marca, as coleções e
// a lista de avisos. As peças vêm sem animação de entrada, para aparecerem
// junto com a rolagem e não depois dela.
export function HomeHero({
  collections,
  pecas,
  freteGratisCents,
}: {
  collections: CollectionInfo[];
  /** Todas as peças da loja, já intercaladas por coleção. */
  pecas: Product[];
  freteGratisCents: number;
}) {
  const cores = new Map<string, number>();
  for (const p of pecas) if (p.colorGroup) cores.set(p.colorGroup, (cores.get(p.colorGroup) ?? 0) + 1);

  const vendendo = pecas.some((p) => p.price > 0);
  const ambiente = (slug: string) =>
    pecas.find((p) => p.line === slug)?.images.find((i) => i.role === "lifestyle")?.url;

  return (
    <>
      <h1 className="sr-only">ALBIZIA, camisetas e regatas premium</h1>
      <Garantias freteGratisCents={freteGratisCents} />

      {collections.length > 1 && (
        <section className="mx-auto max-w-6xl px-6 pt-14">
          <h2 className={`mb-8 ${tituloSecao}`}>Navegue por modelagem</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
            {collections.map((c) => {
              const foto = ambiente(c.slug) ?? c.coverUrl;
              return (
                <Link
                  key={c.slug}
                  href={`/colecoes/${c.slug}`}
                  className="group relative block aspect-[3/4] overflow-hidden bg-surface-soft"
                >
                  {foto && (
                    <Image
                      src={foto}
                      alt=""
                      fill
                      sizes="(min-width: 1152px) 276px, (min-width: 768px) 25vw, 50vw"
                      className="object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                    />
                  )}
                  <span className="absolute inset-0 bg-linear-to-t from-black/75 via-black/10 via-40% to-transparent" />
                  <span className="absolute inset-x-0 bottom-0 p-4 text-[13px] uppercase leading-snug tracking-[0.1em] text-white">
                    {c.name}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {pecas.length > 0 && (
        <section className="mx-auto max-w-6xl px-6 pb-24 pt-16">
          <h2 className={`mb-10 ${tituloSecao}`}>Peças</h2>
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
            {pecas.slice(0, 6).map((p) => (
              <ProductCard key={p.slug} product={p} cores={p.colorGroup ? cores.get(p.colorGroup) : 0} />
            ))}
          </div>
          <div className="mt-12 text-center">
            <Link
              href="/produtos"
              className="inline-block border border-content px-10 py-4 text-[13px] uppercase tracking-[0.2em] hover:bg-content hover:text-surface"
            >
              Ver as {pecas.length} peças
            </Link>
          </div>
        </section>
      )}

      <section className="mx-auto max-w-2xl px-6 pb-24 text-center">
        <p className="text-lg leading-relaxed text-content/80 sm:text-xl">
          A Albizia fecha as folhas ao anoitecer para se preservar. A verdadeira força não está em estar sempre
          alerta, e sim em saber o momento exato de se recolher.
        </p>
      </section>

      <section className="pb-20">
        <h2 className={`mb-4 ${tituloSecao}`}>Coleções</h2>
        <div className="flex flex-col">
          {collections.map((collection, i) => (
            <CollectionRow key={collection.slug} collection={collection} index={i} />
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-xl px-6 text-center">
        <h2 className={tituloSecao}>{vendendo ? "Saiba antes" : "As vendas abrem em breve"}</h2>
        <p className="mx-auto mb-7 mt-4 max-w-md text-[15px] leading-relaxed text-content/75">
          {vendendo
            ? "Peças e cores novas chegam primeiro para quem está na lista."
            : "Deixe seu e-mail e avisamos quando as peças estiverem à venda."}
        </p>
        <AviseMe
          origem="home"
          botao={vendendo ? "Entrar na lista" : "Quero ser avisado"}
          sucesso="Pronto, você está na lista."
        />
      </section>
    </>
  );
}
