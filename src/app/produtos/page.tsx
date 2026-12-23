import {
  getFilteredProducts,
  getProductsBySlugs,
  getCollections,
  type ProductFilters,
  type Product,
} from "@/lib/products";
import { aiSearchProducts } from "@/lib/ai";
import { ProductCard } from "@/components/ProductCard";

export const metadata = {
  title: "Camisetas e regatas · ALBIZIA",
  description: "Todas as peças da ALBIZIA: camisetas de corte reto, oversized, manga over e regatas, em várias cores.",
  alternates: { canonical: "/produtos" },
};

const SORTS = [
  { value: "recentes", label: "Mais recentes" },
  { value: "menor-preco", label: "Menor preço" },
  { value: "maior-preco", label: "Maior preço" },
];

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function ProdutosPage(props: PageProps<"/produtos">) {
  const sp = await props.searchParams;
  const filters: ProductFilters = {
    q: one(sp.q),
    line: one(sp.linha),
    category: one(sp.categoria),
    sort: (one(sp.ordem) as ProductFilters["sort"]) ?? "recentes",
  };

  const collections = await getCollections();

  // Smart search: when there's a query, let the AI rank relevant products
  // (understands intent/occasion/color). Falls back to text match if the AI
  // is unavailable or returns nothing.
  let products: Product[];
  let aiUsed = false;
  const slugs = filters.q?.trim() ? await aiSearchProducts(filters.q) : null;
  if (slugs && slugs.length > 0) {
    products = (await getProductsBySlugs(slugs)).filter(
      (p) =>
        (!filters.line || p.line === filters.line) &&
        (!filters.category || p.category === filters.category)
    );
    aiUsed = true;
  } else {
    products = await getFilteredProducts(filters);
  }

  const selectClass =
    "border border-content/30 bg-transparent px-3 py-2 text-sm outline-none focus:border-content";

  return (
    <section className="mx-auto max-w-6xl px-6 py-20">
      <h1 className="mb-10 text-center text-sm uppercase tracking-[0.3em] text-content/60">
        Produtos
      </h1>

      {/* Search + filters (plain GET form — works without JS) */}
      <form className="mb-12 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <input
          name="q"
          defaultValue={filters.q ?? ""}
          placeholder="Buscar peças..."
          className={`${selectClass} flex-1 sm:min-w-[220px]`}
        />
        <select name="linha" defaultValue={filters.line ?? ""} className={selectClass}>
          <option value="">Todas as coleções</option>
          {collections.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
        <select name="ordem" defaultValue={filters.sort} className={selectClass}>
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="border border-content px-6 py-2 text-[13px] uppercase tracking-[0.15em] transition-colors hover:bg-content hover:text-surface"
        >
          Filtrar
        </button>
      </form>

      {aiUsed && (
        <p className="mb-6 text-center text-[12px] uppercase tracking-[0.15em] text-content/50">
          ✦ Busca inteligente para “{filters.q}”
        </p>
      )}

      {products.length === 0 ? (
        <p className="py-16 text-center text-sm text-content/50">
          Nenhuma peça encontrada. Tente outra busca ou filtro.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
          {products.map((product) => (
            <ProductCard key={product.slug} product={product} titulo="h2" />
          ))}
        </div>
      )}
    </section>
  );
}
