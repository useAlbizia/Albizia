"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { conferirCarrinho } from "./carrinho-acoes";
import type { DiasDePostagem } from "./estoque";

export type CartItem = {
  slug: string;
  name: string;
  price: number;
  size: string;
  /** DB id of the specific product_variants row — lets checkout decrement
   * the exact stock row without a re-lookup join. */
  variantId: string;
  quantity: number;
  /** First product photo URL, for the cart thumbnail (optional). */
  image?: string;
  /** Estoque do tamanho quando foi adicionado: o carrinho não deixa passar
   * disso (antes dava para pôr quantas quisesse e a compra falhava depois). */
  estoque?: number;
  /** Quantas deste tamanho saem já (pronta entrega). */
  pronta?: number;
};

/** Quantidade dentro do estoque conhecido (sem estoque informado, sem limite). */
export function limitarAoEstoque(item: Pick<CartItem, "estoque">, quantidade: number): number {
  return item.estoque != null && item.estoque > 0 ? Math.min(quantidade, item.estoque) : quantidade;
}

type CartContextValue = {
  items: CartItem[];
  addItem: (item: CartItem) => void;
  removeItem: (slug: string, size: string) => void;
  setQuantity: (slug: string, size: string, quantity: number) => void;
  clear: () => void;
  totalPrice: number;
  totalCount: number;
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  /** Prazos de postagem do painel; nulo até a primeira conferência. */
  prazo: DiasDePostagem | null;
};

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = "albizia-cart";

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [prazo, setPrazo] = useState<DiasDePostagem | null>(null);
  const itensAgora = useRef(items);

  useEffect(() => {
    // Reads browser-only storage after mount, intentionally after the
    // SSR-matching empty first render (avoids a hydration mismatch).
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setItems(JSON.parse(raw));
    } catch {
      // ignore malformed storage
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items, hydrated]);

  useEffect(() => {
    itensAgora.current = items;
  }, [items]);

  // O carrinho mora no navegador e pode ter ficado velho: preço que mudou,
  // peça que saiu do estoque. Confere com a loja ao abrir o site, sempre que
  // o carrinho abre ou fecha, e quando entra uma peça diferente.
  const pecas = items.map((i) => i.variantId).sort().join(",");
  useEffect(() => {
    if (!hydrated || !pecas) return;
    let ativo = true;
    conferirCarrinho(itensAgora.current.map((i) => i.variantId))
      .then((r) => {
        if (!ativo) return;
        setPrazo(r.prazo);
        setItems((prev) =>
          prev.map((i) => {
            const v = r.itens[i.variantId];
            if (!v) return i;
            const novo = { ...i, price: v.preco, estoque: v.estoque, pronta: v.pronta };
            return { ...novo, quantity: limitarAoEstoque(novo, i.quantity) };
          }),
        );
      })
      .catch(() => {
        // Sem conexão: segue com o que tem. O checkout confere tudo de novo.
      });
    return () => {
      ativo = false;
    };
  }, [hydrated, isOpen, pecas]);

  function addItem(item: CartItem) {
    setItems((prev) => {
      const existing = prev.find((i) => i.slug === item.slug && i.size === item.size);
      if (existing) {
        return prev.map((i) =>
          i.slug === item.slug && i.size === item.size
            ? { ...i, price: item.price, estoque: item.estoque ?? i.estoque, pronta: item.pronta ?? i.pronta, quantity: limitarAoEstoque({ estoque: item.estoque ?? i.estoque }, i.quantity + item.quantity) }
            : i
        );
      }
      return [...prev, item];
    });
    setIsOpen(true); // open the drawer so it's obvious the item landed
  }

  function removeItem(slug: string, size: string) {
    setItems((prev) => prev.filter((i) => !(i.slug === slug && i.size === size)));
  }

  function setQuantity(slug: string, size: string, quantity: number) {
    setItems((prev) =>
      quantity <= 0
        ? prev.filter((i) => !(i.slug === slug && i.size === size))
        : prev.map((i) => (i.slug === slug && i.size === size ? { ...i, quantity: limitarAoEstoque(i, quantity) } : i))
    );
  }

  function clear() {
    setItems([]);
  }

  const totalPrice = useMemo(
    () => items.reduce((sum, i) => sum + i.price * i.quantity, 0),
    [items]
  );
  const totalCount = useMemo(() => items.reduce((sum, i) => sum + i.quantity, 0), [items]);

  return (
    <CartContext.Provider
      value={{
        items,
        addItem,
        removeItem,
        setQuantity,
        clear,
        totalPrice,
        totalCount,
        isOpen,
        openCart: () => setIsOpen(true),
        closeCart: () => setIsOpen(false),
        prazo,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
