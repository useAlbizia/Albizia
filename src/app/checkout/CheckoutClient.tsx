"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useCart } from "@/lib/cart-context";
import {
  createPendingOrder,
  applyCoupon,
  quoteFreteAction,
  type CheckoutState,
} from "@/lib/checkout/actions";
import { track } from "@/lib/analytics-client";
import { computeShipping, type ShippingConfig, type ShippingOption } from "@/lib/shipping-calc";
import { PaymentStep } from "./PaymentStep";
import { OrderSummary } from "./OrderSummary";
import { SeloCompraSegura } from "@/components/CompraSegura";
import { PrazoPostagem } from "@/components/PrazoPostagem";
import { mensagemDoPedido } from "@/lib/estoque";
import { somarDiasUteisIso } from "@/lib/dias-uteis";
import { isoDay } from "@/lib/format";

const initialState: CheckoutState = {};

const inputClass =
  "border border-content/30 bg-transparent px-4 py-3 text-sm outline-none focus:border-content";

function money(reais: number): string {
  return reais.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// Máscara conforme digita: CPF até 11 dígitos, CNPJ a partir daí, porque
// pessoa jurídica também compra. A validação de verdade (dígito verificador)
// acontece no servidor, em lib/fiscal.ts.
function formatDocumentoDigitando(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, "$1.$2")
      .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
      .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
  }
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

/** "terça, 05/01": o último dia do prazo para quem paga hoje. */
function chegaAte(dias: number): string {
  const dia = somarDiasUteisIso(isoDay(new Date()), dias);
  return new Date(`${dia}T12:00:00Z`)
    .toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "2-digit" })
    .replace("-feira", "");
}

export function CheckoutClient({
  method,
  shipping,
  publicKey,
}: {
  method: "flat" | "melhor_envio";
  shipping: ShippingConfig;
  publicKey: string;
}) {
  const { items, totalPrice, prazo } = useCart();
  const action = createPendingOrder.bind(null, items);
  const [state, formAction, pending] = useActionState(action, initialState);

  // Kept in state so the Payment Brick can pre-fill the payer once the order
  // moves to the payment step.
  const [email, setEmail] = useState("");
  const [documento, setDocumento] = useState("");

  const [couponInput, setCouponInput] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [discountCents, setDiscountCents] = useState(0);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [couponPending, startCoupon] = useTransition();

  const [zip, setZip] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const [buscandoCep, setBuscandoCep] = useState(false);
  // As opções reais da transportadora, para o cliente escolher entre pagar
  // menos e receber antes. Antes disso a loja escolhia sozinha a mais barata
  // e nem guardava qual era, o que impedia emitir a etiqueta depois.
  const [freteOptions, setFreteOptions] = useState<ShippingOption[]>([]);
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [quotedCents, setQuotedCents] = useState<number | null>(null);
  const [freteMsg, setFreteMsg] = useState<string | null>(null);
  const [fretePending, startFrete] = useTransition();

  const hasItems = items.length > 0;
  useEffect(() => {
    if (hasItems) track({ type: "checkout_start" });
  }, [hasItems]);

  if (items.length === 0) {
    return (
      <section className="mx-auto flex max-w-xl flex-col items-center px-6 py-28 text-center">
        <p className="text-sm uppercase tracking-[0.2em] text-content/50">
          Seu carrinho está vazio
        </p>
        <Link
          href="/colecoes"
          className="mt-8 border border-content px-8 py-3 text-[13px] uppercase tracking-[0.2em] transition-colors hover:bg-content hover:text-surface"
        >
          Ver coleções
        </Link>
      </section>
    );
  }

  const subtotalCents = Math.round(totalPrice * 100);
  const isME = method === "melhor_envio";
  // Flat: computed instantly. Melhor Envio: null until the customer quotes a CEP.
  const shippingCents = isME ? quotedCents : computeShipping(subtotalCents, shipping);
  const effectiveDiscount = Math.min(discountCents, subtotalCents);
  const totalCents = subtotalCents - effectiveDiscount + (shippingCents ?? 0);
  const totalQty = items.reduce((s, i) => s + i.quantity, 0);
  // The order exists: the customer moves from "seus dados" to paying in place.
  const paying = !!state.orderId;

  // CEP completo: preenche rua, bairro, cidade e UF pelos Correios (ViaCEP,
  // público e gratuito) e já calcula o frete. Menos digitação, menos
  // desistência no checkout. Se falhar, o cliente só digita como antes.
  async function preencherPeloCep(cep: string) {
    const f = formRef.current;
    if (!f) return;
    setBuscandoCep(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const d = (await r.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
      if (!d.erro) {
        const pos: Record<string, string | undefined> = {
          street: d.logradouro,
          neighborhood: d.bairro,
          city: d.localidade,
          state: d.uf,
        };
        for (const [nome, valor] of Object.entries(pos)) {
          const el = f.elements.namedItem(nome) as HTMLInputElement | null;
          if (el && valor && !el.value.trim()) el.value = valor;
        }
        (f.elements.namedItem(d.logradouro ? "number" : "street") as HTMLInputElement | null)?.focus();
      }
    } catch {
      // sem problema: o cliente preenche à mão
    } finally {
      setBuscandoCep(false);
    }
  }

  function calcFrete(cepInformado?: string) {
    const cep = cepInformado ?? zip;
    startFrete(async () => {
      // Sem isto, qualquer falha (internet caindo, site atualizado no meio da
      // compra) fazia o botão "não fazer nada, nenhum erro" (relato do Jair).
      let r: Awaited<ReturnType<typeof quoteFreteAction>>;
      try {
        r = await quoteFreteAction(cep, items);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/Server Action|failed-to-find|UnrecognizedAction/i.test(msg)) {
          // O site foi atualizado com a página aberta: recarrega e o
          // carrinho continua (ele fica guardado no aparelho).
          setFreteMsg("O site acabou de ser atualizado. Recarregando a página...");
          setTimeout(() => window.location.reload(), 1200);
        } else {
          setFreteMsg("Não consegui calcular o frete agora. Confira sua internet e toque em Calcular frete de novo.");
        }
        return;
      }
      setFreteOptions(r.options);
      if (r.options.length > 0) {
        // Vem ordenado do mais barato para o mais caro, então o primeiro é o
        // padrão. O cliente troca se quiser receber antes.
        setServiceId(r.options[0].id);
        setQuotedCents(r.options[0].priceCents);
        setFreteMsg(null);
      } else {
        setServiceId(null);
        setQuotedCents(r.flatCents);
        setFreteMsg(
          r.flatCents === null
            ? "Não foi possível calcular o frete para este CEP. Confira o número."
            : null
        );
      }
    });
  }

  function escolherServico(o: ShippingOption) {
    setServiceId(o.id);
    setQuotedCents(o.priceCents);
  }

  // onSubmit em vez de action={...}: com action, o React limpa os campos depois
  // do envio, e um CPF errado apagava nome, telefone e endereço.
  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    // Sem frete na tela o total mudaria só na hora de pagar.
    if (isME && quotedCents === null) {
      if (fretePending) return;
      if (zip.replace(/\D/g, "").length === 8) {
        setFreteMsg("Calculando o frete. Confira o valor e toque em Continuar de novo.");
        calcFrete();
      } else {
        setFreteMsg("Informe um CEP válido para calcular o frete.");
      }
      return;
    }
    const dados = new FormData(e.currentTarget);
    startTransition(() => formAction(dados));
  }

  function handleApply() {
    // Apertar Aplicar de novo com o mesmo cupom não duplica o desconto, e
    // agora também avisa (pedido do Jair).
    if (couponCode && couponInput.trim().toUpperCase() === couponCode) {
      setCouponMsg(`O cupom ${couponCode} já está aplicado.`);
      return;
    }
    startCoupon(async () => {
      let r: Awaited<ReturnType<typeof applyCoupon>>;
      try {
        r = await applyCoupon(couponInput, subtotalCents);
      } catch {
        setCouponMsg("Não consegui conferir o cupom agora. Tente de novo em instantes.");
        return;
      }
      if (r.ok) {
        setDiscountCents(r.discountCents);
        setCouponCode(r.code);
        setCouponMsg(`${r.code}: ${money(r.discountCents / 100)} de desconto`);
      } else {
        setDiscountCents(0);
        setCouponCode("");
        setCouponMsg(r.message);
      }
    });
  }

  return (
    <section className="mx-auto max-w-5xl px-6 py-20">
      <h1 className="mb-10 text-center text-sm uppercase tracking-[0.3em] text-content/60">
        Checkout
      </h1>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
        {/* No celular o resumo vem primeiro, como barra com o total sempre
            à vista. No desktop ele vai para a direita e gruda enquanto a
            pessoa preenche o endereço. */}
        <div className="order-1 lg:order-2">
          <OrderSummary
            items={items}
            subtotalCents={subtotalCents}
            discountCents={effectiveDiscount}
            couponCode={couponCode}
            shippingCents={shippingCents}
            awaitingCep={isME}
            totalCents={totalCents}
            couponInput={couponInput}
            onCouponInput={setCouponInput}
            onApplyCoupon={handleApply}
            couponPending={couponPending}
            couponMsg={couponMsg}
          />
        </div>

        <div className="order-2 min-w-0 lg:order-1">
      {paying ? (
        <div>
          <PaymentStep
            publicKey={publicKey}
            orderId={state.orderId as string}
            amountCents={state.totalCents ?? totalCents}
            email={email}
          />
        </div>
      ) : (
      <form ref={formRef} onSubmit={enviar} className="flex flex-col gap-4">
        <input type="hidden" name="couponCode" value={couponCode} />
        <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-content">1. Seus dados</p>
        <input name="name" autoComplete="name" placeholder="Nome completo" required className={inputClass} />
        <input
          name="email"
          type="email"
          autoComplete="email"
          placeholder="E-mail"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
        />
        <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="Telefone (com DDD)" required className={inputClass} />
        <div className="flex flex-col gap-1">
          <input
            name="document"
            inputMode="numeric"
            autoComplete="off"
            placeholder="CPF"
            required
            value={documento}
            onChange={(e) => setDocumento(formatDocumentoDigitando(e.target.value))}
            className={inputClass}
          />
          <p className="text-[11px] text-content/40">
            Necessário para a nota e o envio do seu pedido.
          </p>
        </div>

        <p className="mt-6 text-[13px] font-semibold uppercase tracking-[0.16em] text-content">2. Endereço e frete</p>
        <div className="flex gap-2">
          <input
            name="zip"
            value={zip}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={9}
            onChange={(e) => {
              const v = e.target.value;
              setZip(v);
              const digitos = v.replace(/\D/g, "");
              if (digitos.length === 8) {
                void preencherPeloCep(digitos);
                if (isME) calcFrete(digitos);
              }
              setQuotedCents(null);
              setFreteOptions([]);
              setServiceId(null);
              setFreteMsg(null);
            }}
            placeholder="CEP (preenche o endereço)"
            required
            className={`${inputClass} min-w-0 flex-1`}
          />
          {isME && (
            <button
              type="button"
              onClick={() => calcFrete()}
              disabled={fretePending || zip.replace(/\D/g, "").length !== 8}
              className="shrink-0 whitespace-nowrap border border-content bg-content px-4 text-[12px] uppercase tracking-[0.12em] text-surface transition-opacity hover:opacity-85 disabled:opacity-40"
            >
              {fretePending || buscandoCep ? "Calculando..." : "Calcular frete"}
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3">
          <input name="street" autoComplete="address-line1" placeholder="Endereço" required className={`${inputClass} col-span-2`} />
          <input name="number" placeholder="Número" required className={inputClass} />
        </div>
        <input name="complement" placeholder="Complemento (opcional)" className={inputClass} />
        <input name="neighborhood" autoComplete="address-level3" placeholder="Bairro" required className={inputClass} />
        <div className="grid grid-cols-3 gap-3">
          <input name="city" autoComplete="address-level2" placeholder="Cidade" required className={`${inputClass} col-span-2`} />
          <input name="state" autoComplete="address-level1" placeholder="UF" maxLength={2} required className={inputClass} />
        </div>
        {/* O serviço escolhido viaja junto com o pedido. Sem ele o painel não
            tem como comprar a etiqueta certa depois. */}
        <input type="hidden" name="shippingServiceId" value={serviceId ?? ""} />

        {freteMsg && <p className="text-[13px] font-medium text-content" role="alert">{freteMsg}</p>}

        {freteOptions.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[13px] font-semibold uppercase tracking-[0.16em] text-content">
              Escolha o frete
            </legend>
            {freteOptions.map((o) => {
              const ativo = o.id === serviceId;
              return (
                <label
                  key={o.id}
                  className={`flex cursor-pointer items-center justify-between gap-3 border px-4 py-3 text-sm transition-colors ${
                    ativo ? "border-content" : "border-content/20 hover:border-content/40"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="shippingService"
                      checked={ativo}
                      onChange={() => escolherServico(o)}
                      className="accent-content"
                    />
                    <span>
                      <span className="block">
                        {o.company} {o.name}
                      </span>
                      <span className="block text-[12px] text-content/50">
                        {o.deliveryDays === null
                          ? "prazo informado pela transportadora"
                          : `até ${o.deliveryDays} ${o.deliveryDays === 1 ? "dia útil" : "dias úteis"} · pagando hoje, ${
                              o.id === 0 ? "pronto" : "chega"
                            } até ${chegaAte(o.deliveryDays)}`}
                      </span>
                      {o.campanha && (
                        <span className="mt-0.5 block text-[12px] font-semibold text-content">Promoção: {o.campanha}</span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium">{o.priceCents === 0 ? "Grátis" : money(o.priceCents / 100)}</span>
                </label>
              );
            })}
            {prazo && (
              <PrazoPostagem
                mensagem={mensagemDoPedido(items.map((i) => ({ quantity: i.quantity, pronta: i.pronta ?? 0 })), prazo)}
                className="mt-2"
              />
            )}
          </fieldset>
        )}

        {state.error && (
          <p className="text-[13px] text-content/70" role="alert">
            {state.error}
          </p>
        )}

        <div className="mt-6">
          <SeloCompraSegura />
        </div>

        <button
          type="submit"
          disabled={pending}
          className="mt-4 w-full border border-content py-4 text-[13px] uppercase tracking-[0.2em] text-content transition-colors hover:bg-content hover:text-surface disabled:opacity-50"
        >
          {pending ? "Aguarde..." : "Continuar para pagamento"}
        </button>

        <p className="text-center text-[11px] text-content/40">
          Você paga aqui mesmo, sem sair da ALBIZIA. Cartão, Pix ou boleto.
        </p>
      </form>
      )}
        </div>
      </div>
    </section>
  );
}
