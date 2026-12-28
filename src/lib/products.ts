import { cache } from "react";
import { and, asc, eq, or, ilike } from "drizzle-orm";
import { db } from "./db/client";
import { collections as collectionsTable, products as productsTable, siteSettings } from "./db/schema";
import { estoqueNaLoja, prontaEntrega } from "./estoque";

// Slug da coleção. Antes era uma lista fixa; agora a coleção é cadastro no
// banco, e coleção nova entra sem mexer em código.
export type ProductLine = string;

// Peça só aparece na loja se ela E a coleção dela estiverem ativas.
const naLoja = (r: { collection: { active: boolean } }) => r.collection.active;

export type ProductVariant = {
  id: string;
  size: string;
  /** Quantas dá para comprar (ver lib/estoque.ts). */
  stock: number;
  /** Quantas saem já, por estarem em mãos. O resto sai no prazo maior. */
  pronta: number;
};
export type ProductImage = { id: string; url: string; role: string | null; sortOrder: number };

export type Product = {
  id: string;
  slug: string;
  name: string;
  category: string;
  line: ProductLine;
  /** reais, e.g. 219 for R$219,00 — converted from price_cents for display */
  price: number;
  fabric: string;
  /** Classificação fiscal (NCM) usada na nota. Vazio = padrão da categoria. */
  ncm: string;
  description: string;
  colorGroup: string | null;
  colorName: string;
  colorHex: string;
  variants: ProductVariant[];
  images: ProductImage[];
};

/** One color option within a color group (used for the swatch selector). */
export type ColorOption = {
  slug: string;
  colorName: string;
  colorHex: string;
};

export type CollectionInfo = {
  slug: ProductLine;
  name: string;
  tagline: string;
  description: string;
  fabric: string;
  /** A representative product photo used as the collection's editorial cover */
  coverUrl?: string;
};


// Tamanhos sempre na ordem de vestir (PP, P, M, G, GG...), não na ordem em
// que foram cadastrados. Tamanho desconhecido vai para o fim.
const ORDEM_TAMANHOS = ["PP", "P", "M", "G", "GG", "XG", "XGG", "EG", "EGG"];
export function ordenarTamanhos<T extends { size: string }>(v: T[]): T[] {
  const pos = (s: string) => {
    const i = ORDEM_TAMANHOS.indexOf(s.trim().toUpperCase());
    return i === -1 ? 100 + (Number.parseInt(s, 10) || 0) : i;
  };
  return [...v].sort((a, b) => pos(a.size) - pos(b.size));
}

// Uma leitura por página, mesmo com várias listas de peças na mesma tela.
const vendeSemEstoque = cache(async (): Promise<boolean> => {
  const row = await db.query.siteSettings.findFirst({
    where: eq(siteSettings.id, 1),
    columns: { venderSemEstoque: true },
  });
  return row?.venderSemEstoque ?? false;
});

type LinhaProduto = {
  id: string;
  slug: string;
  name: string;
  category: string;
  priceCents: number;
  fabric: string;
  ncm: string;
  description: string;
  colorGroup: string | null;
  colorName: string;
  colorHex: string;
  collection: { slug: string; active: boolean };
  variants: { id: string; size: string; stock: number }[];
  images: { id: string; url: string; role: string | null; sortOrder: number }[];
};

/**
 * Conversor de linha do banco para peça da loja. O estoque que sai daqui é o
 * que a loja pode vender (ver lib/estoque.ts), não a contagem do painel.
 */
async function conversor(): Promise<(row: LinhaProduto) => Product> {
  const semEstoque = await vendeSemEstoque();
  return (row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    line: row.collection.slug,
    price: row.priceCents / 100,
    fabric: row.fabric,
    ncm: row.ncm ?? "",
    description: row.description,
    colorGroup: row.colorGroup,
    colorName: row.colorName,
    colorHex: row.colorHex,
    variants: ordenarTamanhos(row.variants).map((v) => ({
      id: v.id,
      size: v.size,
      stock: estoqueNaLoja(v.stock, semEstoque),
      pronta: prontaEntrega(v.stock),
    })),
    images: [...row.images].sort((a, b) => a.sortOrder - b.sortOrder),
  });
}

// Other active products in the same color group — the color options shown as
// swatches on a product page. Returns [] when the product has no group.
export async function getColorSiblings(colorGroup: string | null): Promise<ColorOption[]> {
  if (!colorGroup) return [];
  const rows = await db.query.products.findMany({
    where: (p, { eq: eqOp, and }) =>
      and(eqOp(p.active, true), eqOp(p.colorGroup, colorGroup)),
    columns: { slug: true, colorName: true, colorHex: true, priceCents: true },
    with: { images: { columns: { id: true }, limit: 1 } },
    // Mesma ordem em que as cores foram cadastradas.
    orderBy: (p, { asc: ascOp }) => [ascOp(p.priceCents), ascOp(p.createdAt)],
  });
  // Cor cadastrada que ainda espera a foto não vira bolinha na loja.
  return rows
    .filter((r) => r.images.length > 0)
    .map((r) => ({ slug: r.slug, colorName: r.colorName, colorHex: r.colorHex }));
}

export async function getCollections(): Promise<CollectionInfo[]> {
  // Só coleção ativa, e só a que tem peça à venda: coleção vazia não vira
  // página vazia na loja.
  const rows = await db.query.collections.findMany({
    where: eq(collectionsTable.active, true),
    orderBy: asc(collectionsTable.sortOrder),
    with: {
      products: {
        where: (products, { eq: eqOp }) => eqOp(products.active, true),
        with: { images: true },
      },
    },
  });

  return rows.filter((c) => c.products.some((p) => p.images.length > 0)).map((c) => {
    // Pick a representative photo: prefer a studio shot, else any image, from
    // the first product in the collection that has one.
    let coverUrl: string | undefined;
    for (const p of c.products) {
      if (!p.images.length) continue;
      const studio = [...p.images].sort((a, b) => a.sortOrder - b.sortOrder).find((img) => img.role === "studio");
      coverUrl = (studio ?? p.images[0]).url;
      break;
    }
    return {
      slug: c.slug,
      name: c.name,
      tagline: c.tagline,
      description: c.description,
      fabric: c.fabric,
      coverUrl,
    };
  });
}

/**
 * Coleções para os formulários de produto do painel: só as ativas (mesmo sem
 * peça ainda, para dar para cadastrar a primeira) e, ao editar, também a da
 * peça, para o formulário não trocar a coleção dela sem querer.
 */
export async function getColecoesDoPainel(incluirSlug?: string): Promise<CollectionInfo[]> {
  const rows = await db.query.collections.findMany({ orderBy: asc(collectionsTable.sortOrder) });
  return rows
    .filter((c) => c.active || c.slug === incluirSlug)
    .map((c) => ({
      slug: c.slug,
      name: c.active ? c.name : `${c.name} (desativada)`,
      tagline: c.tagline,
      description: c.description,
      fabric: c.fabric,
    }));
}

export async function getCollection(slug: string): Promise<CollectionInfo | undefined> {
  const row = await db.query.collections.findFirst({
    where: and(eq(collectionsTable.slug, slug), eq(collectionsTable.active, true)),
  });
  if (!row) return undefined;
  return {
    slug: row.slug,
    name: row.name,
    tagline: row.tagline,
    description: row.description,
    fabric: row.fabric,
  };
}

export async function getProductsByLine(line: ProductLine): Promise<Product[]> {
  const collection = await db.query.collections.findFirst({
    where: and(eq(collectionsTable.slug, line), eq(collectionsTable.active, true)),
  });
  if (!collection) return [];

  const rows = await db.query.products.findMany({
    where: (products, { eq: eqOp, and }) =>
      and(eqOp(products.active, true), eqOp(products.collectionId, collection.id)),
    with: { collection: true, variants: true, images: true },
    orderBy: (p, { asc: ascOp }) => ascOp(p.createdAt),
  });
  // Never show a product without photos on the storefront.
  return rows.map(await conversor()).filter((p) => p.images.length > 0);
}

export async function getProductBySlug(slug: string): Promise<Product | undefined> {
  // Só produto ativo. Sem isso, um modelo que saiu do catálogo continuava
  // abrindo (e podendo ser comprado) por qualquer link antigo: Google,
  // Instagram, mensagem compartilhada.
  const row = await db.query.products.findFirst({
    where: and(eq(productsTable.slug, slug), eq(productsTable.active, true)),
    with: { collection: true, variants: true, images: true },
  });
  // Sem foto a peça ainda não foi publicada: é como se não existisse.
  if (!row || !naLoja(row) || row.images.length === 0) return undefined;
  return (await conversor())(row);
}

export type ProductFilters = {
  q?: string;
  line?: string;
  category?: string;
  sort?: "recentes" | "menor-preco" | "maior-preco";
};

// Catalog search + filter for the /produtos page. Matches name/description,
// optionally narrows by collection line and category, and sorts.
export async function getFilteredProducts(filters: ProductFilters): Promise<Product[]> {
  let collectionId: string | undefined;
  if (filters.line) {
    const c = await db.query.collections.findFirst({
      where: and(eq(collectionsTable.slug, filters.line), eq(collectionsTable.active, true)),
    });
    collectionId = c?.id;
    if (!collectionId) return [];
  }

  const rows = await db.query.products.findMany({
    where: (p, { eq: eqOp, and: andOp }) => {
      const conds = [eqOp(p.active, true)];
      if (collectionId) conds.push(eqOp(p.collectionId, collectionId));
      if (filters.category) conds.push(eqOp(p.category, filters.category));
      if (filters.q?.trim()) {
        const term = `%${filters.q.trim()}%`;
        conds.push(or(ilike(p.name, term), ilike(p.description, term))!);
      }
      return andOp(...conds);
    },
    with: { collection: true, variants: true, images: true },
    orderBy: (p, { asc: ascOp, desc }) => {
      if (filters.sort === "menor-preco") return ascOp(p.priceCents);
      if (filters.sort === "maior-preco") return desc(p.priceCents);
      return desc(p.createdAt);
    },
  });
  return rows.filter(naLoja).map(await conversor()).filter((p) => p.images.length > 0);
}

// Products for a list of slugs, returned IN THAT ORDER (used by AI search to
// preserve the relevance ranking). Only active products with photos.
export async function getProductsBySlugs(slugs: string[]): Promise<Product[]> {
  if (slugs.length === 0) return [];
  const rows = await db.query.products.findMany({
    where: (p, { and, eq, inArray }) => and(eq(p.active, true), inArray(p.slug, slugs)),
    with: { collection: true, variants: true, images: true },
  });
  const toProduct = await conversor();
  const bySlug = new Map(rows.filter(naLoja).map((r) => [r.slug, toProduct(r)]));
  return slugs
    .map((s) => bySlug.get(s))
    .filter((p): p is Product => !!p && p.images.length > 0);
}

export async function getAllProductSlugs(): Promise<string[]> {
  const rows = await db.query.products.findMany({
    where: eq(productsTable.active, true),
    columns: { slug: true },
    with: { collection: { columns: { active: true } }, images: { columns: { id: true }, limit: 1 } },
  });
  return rows.filter((r) => naLoja(r) && r.images.length > 0).map((r) => r.slug);
}

// Vitrine da home: peças com foto, misturando as coleções (uma de cada, na
// ordem das coleções, e repete a volta), para a vitrine não mostrar uma só.
export async function getFeaturedProducts(limit = 6): Promise<Product[]> {
  const rows = await db.query.products.findMany({
    where: eq(productsTable.active, true),
    with: { collection: true, variants: true, images: true },
    orderBy: (p, { asc: ascOp }) => ascOp(p.createdAt),
  });
  const toProduct = await conversor();
  const porColecao = new Map<string, { ordem: number; pecas: Product[] }>();
  for (const r of rows) {
    if (!naLoja(r) || r.images.length === 0) continue;
    const g = porColecao.get(r.collection.slug) ?? { ordem: r.collection.sortOrder, pecas: [] };
    g.pecas.push(toProduct(r));
    porColecao.set(r.collection.slug, g);
  }
  const filas = [...porColecao.values()].sort((a, b) => a.ordem - b.ordem).map((g) => g.pecas);
  const vitrine: Product[] = [];
  for (let i = 0; vitrine.length < limit && filas.some((f) => i < f.length); i++) {
    for (const f of filas) if (f[i] && vitrine.length < limit) vitrine.push(f[i]);
  }
  return vitrine;
}
