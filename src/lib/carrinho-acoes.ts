"use server";

import { inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { productVariants } from "@/lib/db/schema";
import { getSiteSettings } from "@/lib/settings";
import { estoqueNaLoja, prontaEntrega, type DiasDePostagem } from "@/lib/estoque";

export type ConferenciaCarrinho = {
  prazo: DiasDePostagem;
  /** Por tamanho: preço em reais, quantas dá para comprar e quantas saem já. */
  itens: Record<string, { preco: number; estoque: number; pronta: number }>;
};

/**
 * O que vale agora para as peças do carrinho. Só informa: quem decide preço e
 * prazo do pedido é o checkout, no servidor. Peça que saiu da loja não volta
 * na lista, e o checkout explica isso ao cliente.
 */
export async function conferirCarrinho(variantIds: string[]): Promise<ConferenciaCarrinho> {
  const ids = z.array(z.string().uuid()).max(60).safeParse(variantIds);
  const settings = await getSiteSettings();
  const prazo = { pronta: settings.diasPronta, completo: settings.diasPreparo };
  if (!ids.success || ids.data.length === 0) return { prazo, itens: {} };

  const rows = await db.query.productVariants.findMany({
    where: inArray(productVariants.id, [...new Set(ids.data)]),
    columns: { id: true, stock: true },
    with: { product: { columns: { priceCents: true, active: true } } },
  });
  return {
    prazo,
    itens: Object.fromEntries(
      rows
        .filter((r) => r.product.active && r.product.priceCents > 0)
        .map((r) => [
          r.id,
          {
            preco: r.product.priceCents / 100,
            estoque: estoqueNaLoja(r.stock, settings.venderSemEstoque),
            pronta: prontaEntrega(r.stock),
          },
        ]),
    ),
  };
}
