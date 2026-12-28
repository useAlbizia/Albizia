import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { brl } from "@/lib/format";
import { getSiteSettings } from "@/lib/settings";
import { cfopFor, formatDocument, ncmFor, reais } from "@/lib/fiscal";
import { faltaParaEtiqueta, getShippingSettings } from "@/lib/shipping";
import { StatusControl } from "./StatusControl";
import { TrackingForm } from "./TrackingForm";
import { DadosNotaFiscal } from "./DadosNotaFiscal";
import { EtiquetaPanel } from "./EtiquetaPanel";
import { EmailClienteForm } from "./EmailClienteForm";

type ShippingAddress = {
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string;
  city: string;
  state: string;
  zip: string;
};

export default async function PedidoDetailPage(props: PageProps<"/admin/pedidos/[id]">) {
  const { id } = await props.params;

  const order = await db.query.orders.findFirst({
    where: eq(orders.id, id),
    with: { items: { with: { product: { columns: { category: true, ncm: true } } } } },
  });
  if (!order) notFound();

  const address = order.shippingAddress as ShippingAddress;

  // Dados prontos para digitar no emissor. A loja é MEI e emite manualmente,
  // então o trabalho aqui é juntar tudo em ordem, não emitir.
  const config = await getSiteSettings();
  const freteSettings = await getShippingSettings();
  const cfop = cfopFor(config.storeUf, address.state ?? "");
  const enderecoUmaLinha = [
    `${address.street}, ${address.number}`,
    address.complement || null,
    address.neighborhood,
    `${address.city}/${address.state}`,
    `CEP ${address.zip}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const destinatario = [
    { rotulo: "Nome", valor: order.customerName },
    {
      rotulo: "CPF ou CNPJ",
      valor: order.customerDocument ? formatDocument(order.customerDocument) : "",
      dica: order.customerDocument ? undefined : "Pedido feito antes do campo existir no checkout",
    },
    { rotulo: "E-mail", valor: order.customerEmail },
    { rotulo: "Telefone", valor: order.customerPhone },
    { rotulo: "Endereço completo", valor: enderecoUmaLinha },
    { rotulo: "CEP", valor: address.zip ?? "" },
  ];

  const itensNota = order.items.map((i) => ({
    descricao: `${i.productName} (${i.size})`,
    ncm: ncmFor(i.product?.category ?? "", i.product?.ncm),
    quantidade: i.quantity,
    unitario: reais(i.unitPriceCents),
    total: reais(i.unitPriceCents * i.quantity),
  }));

  const totais = [
    { rotulo: "Valor dos produtos", valor: reais(order.subtotalCents) },
    { rotulo: "Frete", valor: reais(order.shippingCents) },
    { rotulo: "Desconto", valor: reais(order.discountCents) },
    { rotulo: "Valor total da nota", valor: reais(order.totalCents) },
    {
      rotulo: "CFOP",
      valor: cfop,
      dica: cfop
        ? cfop === "5102"
          ? "Venda dentro do estado"
          : "Venda para fora do estado"
        : "Informe a UF de despacho em Configurações, Conteúdo",
    },
  ];

  // Tudo de uma vez, para colar num bloco de notas ao lado do emissor.
  const blocoCompleto = [
    `Pedido #${order.orderNumber}`,
    ...destinatario.map((c) => `${c.rotulo}: ${c.valor}`),
    "",
    "Itens:",
    ...itensNota.map(
      (i) => `- ${i.descricao} | NCM ${i.ncm} | ${i.quantidade} x ${i.unitario} = ${i.total}`,
    ),
    "",
    ...totais.map((c) => `${c.rotulo}: ${c.valor}`),
  ].join("\n");

  return (
    <div className="max-w-2xl">
      <div className="mb-8 flex items-center justify-between">
        <h1 className="text-sm uppercase tracking-[0.3em] text-content/60">
          Pedido #{order.orderNumber}
        </h1>
        <StatusControl orderId={order.id} status={order.status} />
      </div>

      <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
        <div className="min-w-0">
          <p className="mb-2 text-[11px] uppercase tracking-[0.2em] text-content/50">Cliente</p>
          <p className="text-sm">{order.customerName}</p>
          <p className="text-sm text-content/60">{order.customerPhone}</p>
          <EmailClienteForm
            orderId={order.id}
            email={order.customerEmail}
            pago={order.status === "paid" || order.status === "shipped"}
          />
        </div>

        <div className="min-w-0">
          <p className="mb-2 text-[11px] uppercase tracking-[0.2em] text-content/50">Entrega</p>
          <p className="text-sm text-content/60">
            {address.street}, {address.number}
            {address.complement ? ` — ${address.complement}` : ""}
          </p>
          <p className="text-sm text-content/60">{address.neighborhood}</p>
          <p className="text-sm text-content/60">
            {address.city} — {address.state}, {address.zip}
          </p>
        </div>
      </div>

      <div className="mt-10">
        <p className="mb-3 text-[11px] uppercase tracking-[0.2em] text-content/50">Itens</p>
        <div className="divide-y divide-content/10 border-y border-content/10">
          {order.items.map((item) => (
            <div key={item.id} className="flex justify-between py-3 text-sm">
              <span className="text-content/70">
                {item.productName} ({item.size}) × {item.quantity}
                {item.aBuscar > 0 && order.status === "paid" && (
                  <span className="mt-1 block text-[12px] text-amber-700 dark:text-amber-300">
                    Buscar no fornecedor: {item.aBuscar}
                  </span>
                )}
              </span>
              <span>{brl(item.unitPriceCents * item.quantity)}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-1 text-sm">
          <div className="flex justify-between text-content/60">
            <span>Subtotal</span>
            <span>{brl(order.subtotalCents)}</span>
          </div>
          {order.discountCents > 0 && (
            <div className="flex justify-between text-content/60">
              <span>Desconto{order.couponCode ? ` (${order.couponCode})` : ""}</span>
              <span>−{brl(order.discountCents)}</span>
            </div>
          )}
          <div className="flex justify-between text-content/60">
            <span>Frete</span>
            <span>{order.shippingCents === 0 ? "Grátis" : brl(order.shippingCents)}</span>
          </div>
          <div className="mt-1 flex justify-between border-t border-content/10 pt-2">
            <span className="uppercase tracking-[0.15em] text-content/60">Total</span>
            <span className="text-lg">{brl(order.totalCents)}</span>
          </div>
        </div>
      </div>

      {/* Shipping / tracking */}
      <div className="mt-10">
        <p className="text-[11px] uppercase tracking-[0.2em] text-content/50">
          Rastreio {order.trackingCode ? "" : "— marcar como enviado"}
        </p>
        {order.trackingCode && (
          <p className="mt-2 font-mono text-sm">{order.trackingCode}</p>
        )}
        <TrackingForm orderId={order.id} currentCode={order.trackingCode} />
        <p className="mt-2 text-[11px] text-content/40">
          Ao salvar, o pedido é marcado como “Enviado” e o cliente recebe o código por e-mail.
        </p>
      </div>

      {order.meServiceId === 0 ? (
        // Retirada no local: não tem etiqueta nem transportadora.
        <div className="mt-10 border-2 border-content px-5 py-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em]">Retirada no local</p>
          <p className="mt-2 text-[14px] leading-relaxed text-content/75">
            O cliente escolheu retirar. Não há etiqueta. Quando ele retirar, marque o pedido como Enviado no topo
            da tela.
          </p>
        </div>
      ) : (
      <EtiquetaPanel
        info={{
          orderId: order.id,
          pago: order.status === "paid" || order.status === "shipped",
          servico: order.meServiceName
            ? `${order.meCompany ?? ""} ${order.meServiceName}`.trim()
            : null,
          meStatus: order.meStatus,
          custo: order.meLabelCostCents === null ? null : brl(order.meLabelCostCents),
          freteCobrado: brl(order.shippingCents),
          margem: order.meLabelCostCents === null ? null : brl(order.shippingCents - order.meLabelCostCents),
          margemNegativa:
            order.meLabelCostCents !== null && order.shippingCents - order.meLabelCostCents < 0,
          labelUrl: order.meLabelUrl,
          trackingCode: order.trackingCode,
          falta: faltaParaEtiqueta(freteSettings),
        }}
      />
      )}

      <DadosNotaFiscal
        destinatario={destinatario}
        itens={itensNota}
        totais={totais}
        blocoCompleto={blocoCompleto}
      />

      {order.mpPaymentId && (
        <p className="mt-8 text-[11px] text-content/40">
          Mercado Pago: pagamento {order.mpPaymentId} · status {order.mpStatus}
        </p>
      )}
    </div>
  );
}
