"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Product, ColorOption } from "@/lib/products";
import { useCart } from "@/lib/cart-context";
import { ProductGallery } from "./ProductGallery";
import { SizeGuide, type TabelaGuia } from "./SizeGuide";
import { track } from "@/lib/analytics-client";
import { precoVitrine } from "@/lib/format";
import { avisoMaximo, mensagemDaPeca, type DiasDePostagem } from "@/lib/estoque";
import { PrazoPostagem } from "./PrazoPostagem";
import { AviseMe } from "./AviseMe";
import { Garantias } from "./Garantias";

export function ProductDetail({
  product,
  colorOptions = [],
  guia = null,
  freteGratisCents = 0,
  prazo,
}: {
  product: Product;
  colorOptions?: ColorOption[];
  /** Guia de tamanhos do modelo, cadastrado no painel. */
  guia?: TabelaGuia | null;
  freteGratisCents?: number;
  prazo: DiasDePostagem;
}) {
  // Começa no tamanho que chega mais rápido.
  const inStock = product.variants.find((v) => v.pronta > 0) ?? product.variants.find((v) => v.stock > 0);
  const [size, setSize] = useState(inStock?.size ?? product.variants[0]?.size);
  const [qty, setQty] = useState(1);
  // Aviso só quando a pessoa TENTA passar do estoque (pedido do Jair: ao
  // chegar no máximo não precisa avisar; ao tentar o seguinte, sim).
  const [passouEstoque, setPassouEstoque] = useState(false);
  const { addItem } = useCart();

  useEffect(() => {
    track({ type: "product_view", productSlug: product.slug });
  }, [product.slug]);

  const selectedVariant = product.variants.find((v) => v.size === size);
  // Sem preço cadastrado a peça é só vitrine ("Em breve").
  const emBreve = product.price <= 0;
  const canAdd = !emBreve && !!selectedVariant && selectedVariant.stock > 0;
  const maxQty = selectedVariant?.stock ?? 1;

  function handleAdd() {
    if (!canAdd || !selectedVariant) return;
    addItem({
      slug: product.slug,
      name: product.name,
      price: product.price,
      size: selectedVariant.size,
      variantId: selectedVariant.id,
      quantity: Math.min(qty, selectedVariant.stock),
      image: product.images[0]?.url,
      estoque: selectedVariant.stock,
      pronta: selectedVariant.pronta,
    });
    track({ type: "add_to_cart", productSlug: product.slug });
  }

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-14 px-6 py-20 lg:grid-cols-2">
      <ProductGallery images={product.images} name={product.name} />

      <div className="lg:pt-6">
        <p className="text-[11px] uppercase tracking-[0.25em] text-content/40">{product.fabric}</p>
        <h1 className="mt-3 text-2xl uppercase tracking-[0.1em]">{product.name}</h1>
        <p className="mt-3 text-lg text-content/70">
          {precoVitrine(product.price)}
        </p>
        <p className="mt-6 max-w-md text-sm leading-relaxed text-content/60">
          {product.description}
        </p>

        {colorOptions.length > 1 && (
          <div className="mt-8">
            <p className="mb-3 text-[11px] uppercase tracking-[0.2em] text-content/50">
              Cor: <span className="text-content/80">{product.colorName}</span>
            </p>
            <div className="flex flex-wrap gap-2.5">
              {colorOptions.map((c) => {
                const current = c.slug === product.slug;
                return (
                  <Link
                    key={c.slug}
                    href={`/produto/${c.slug}`}
                    aria-label={c.colorName}
                    title={c.colorName}
                    aria-current={current ? "true" : undefined}
                    className={`h-8 w-8 rounded-full border transition-transform hover:scale-110 ${
                      current
                        ? "border-content ring-1 ring-content ring-offset-2 ring-offset-surface"
                        : "border-content/25"
                    }`}
                    style={{ backgroundColor: c.colorHex }}
                  />
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-10">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-[0.2em] text-content/50">Tamanho</p>
            <SizeGuide category={product.category} tabela={guia} />
          </div>
          <div className="flex flex-wrap gap-2">
            {product.variants.map((v) => {
              const outOfStock = !emBreve && v.stock <= 0;
              return (
                <button
                  key={v.size}
                  onClick={() => !outOfStock && setSize(v.size)}
                  disabled={outOfStock}
                  title={outOfStock ? "Esgotado" : undefined}
                  className={`border px-4 py-2 text-[13px] uppercase tracking-[0.1em] transition-colors ${
                    outOfStock
                      ? "cursor-not-allowed border-content/10 text-content/30 line-through"
                      : size === v.size
                        ? "border-content bg-content text-surface"
                        : "border-content/30 text-content/70 hover:border-content"
                  }`}
                >
                  {v.size}
                </button>
              );
            })}
          </div>
        </div>

        {canAdd && (
          <div className="mt-10">
            <p className="mb-3 text-[11px] uppercase tracking-[0.2em] text-content/50">Quantidade</p>
            <div className="inline-flex items-center border border-content/30">
              <button
                type="button"
                onClick={() => {
                  setPassouEstoque(false);
                  setQty((q) => Math.max(1, q - 1));
                }}
                aria-label="Diminuir quantidade"
                className="px-4 py-2.5 text-content/60 transition-colors hover:text-content disabled:opacity-30"
                disabled={qty <= 1}
              >
                −
              </button>
              <span className="min-w-[3ch] text-center text-sm">{qty}</span>
              <button
                type="button"
                onClick={() => {
                  if (qty >= maxQty) setPassouEstoque(true);
                  else setQty((q) => q + 1);
                }}
                aria-label="Aumentar quantidade"
                className="px-4 py-2.5 text-content/60 transition-colors hover:text-content"
              >
                +
              </button>
            </div>
            {/* Antes o + só parava, sem explicar (relato do Jair). */}
            {passouEstoque && qty >= maxQty && (
              <p className="mt-2 text-[12px] text-content/70">
                {avisoMaximo(maxQty)}
              </p>
            )}
          </div>
        )}

        {canAdd && selectedVariant && (
          <PrazoPostagem mensagem={mensagemDaPeca(qty, selectedVariant.pronta, prazo)} className="mt-6 max-w-md" />
        )}

        {emBreve ? (
          <div className="mt-10 max-w-md">
            <p className="mb-3 text-sm text-content/80">
              Esta peça ainda não está à venda. Deixe seu e-mail e avisamos quando chegar.
            </p>
            <AviseMe
              origem={`peca:${product.slug}`}
              botao="Avise-me"
              sucesso="Pronto. Avisamos você quando a peça estiver à venda."
            />
          </div>
        ) : (
        <button
          onClick={handleAdd}
          disabled={!canAdd}
          className="mt-8 w-full border border-content bg-content py-4 text-[13px] uppercase tracking-[0.2em] text-surface transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:border-content/20 disabled:bg-transparent disabled:text-content/30 sm:w-auto sm:px-12"
        >
          {canAdd ? "Adicionar ao carrinho" : "Esgotado"}
        </button>
        )}

        <Garantias compacto freteGratisCents={freteGratisCents} />
      </div>
    </div>
  );
}
