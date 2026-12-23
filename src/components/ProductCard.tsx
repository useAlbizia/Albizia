import Link from "next/link";
import Image from "next/image";
import { ProductPlaceholder } from "./ProductPlaceholder";
import { precoVitrine } from "@/lib/format";
import type { Product } from "@/lib/products";

// Cartão de peça das vitrines. Frente por padrão; no computador, ao passar o
// mouse, mostra as costas (é lá que fica a árvore). No celular a segunda foto
// nem é baixada.
export function ProductCard({
  product,
  cores = 0,
  titulo: Titulo = "h3",
}: {
  product: Product;
  /** Quantas cores o modelo tem (só aparece com 2 ou mais). */
  cores?: number;
  titulo?: "h2" | "h3";
}) {
  const frente = product.images.find((i) => i.role === "studio") ?? product.images[0];
  const costas = product.images.find((i) => i.role === "gallery" && i.id !== frente?.id);
  const sizes = "(min-width: 1152px) 270px, (min-width: 640px) 33vw, 50vw";

  return (
    <Link href={`/produto/${product.slug}`} className="group block">
      {frente ? (
        <div className="relative aspect-[4/5] w-full overflow-hidden bg-surface-soft">
          <Image src={frente.url} alt={product.name} fill sizes={sizes} className="object-cover" />
          {costas && (
            <Image
              src={costas.url}
              alt=""
              fill
              sizes={sizes}
              className="hidden object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100 md:block"
            />
          )}
        </div>
      ) : (
        <ProductPlaceholder name={product.name} className="aspect-[4/5] w-full" />
      )}
      <Titulo className="mt-3 text-[13px] uppercase leading-snug tracking-[0.08em] text-content/85 group-hover:text-content">
        {product.name}
      </Titulo>
      <p className="mt-1 text-sm text-content/65">
        {precoVitrine(product.price)}
        {cores > 1 && <span className="text-content/60"> · {cores} cores</span>}
      </p>
    </Link>
  );
}
