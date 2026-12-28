import "server-only";
import { emailsDaEquipe } from "@/lib/destinatarios";
import { eq } from "drizzle-orm";
import { db } from "./db/client";
import { orders } from "./db/schema";
import { sendEmail, emailShell, money, SITE, esc } from "./email";
import { getSiteSettings } from "./settings";
import { somarDiasUteis } from "./chamados";
import { brtDayStartUtc } from "./metrics";

type OrderWithItems = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

function loadOrder(orderId: string) {
  return db.query.orders.findFirst({
    where: eq(orders.id, orderId),
    with: { items: true },
  });
}

function summaryHtml(order: OrderWithItems): string {
  const itemsRows = order.items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0;color:#55534e;">${esc(i.productName)} (${esc(i.size)}) × ${i.quantity}</td>
         <td style="padding:6px 0;text-align:right;">${money(i.unitPriceCents * i.quantity)}</td></tr>`
    )
    .join("");

  const shippingLabel = order.shippingCents === 0 ? "Grátis" : money(order.shippingCents);
  const discountRow =
    order.discountCents > 0
      ? `<tr><td style="padding:4px 0;color:#8a857c;">Desconto${order.couponCode ? ` (${esc(order.couponCode)})` : ""}</td>
         <td style="padding:4px 0;text-align:right;color:#8a857c;">−${money(order.discountCents)}</td></tr>`
      : "";
  return `
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px;">
      ${itemsRows}
      <tr><td style="padding-top:12px;border-top:1px solid #d9d2c6;color:#8a857c;">Subtotal</td>
      <td style="padding-top:12px;border-top:1px solid #d9d2c6;text-align:right;color:#8a857c;">${money(order.subtotalCents)}</td></tr>
      ${discountRow}
      <tr><td style="padding:4px 0;color:#8a857c;">Frete</td>
      <td style="padding:4px 0;text-align:right;color:#8a857c;">${shippingLabel}</td></tr>
      <tr><td style="padding-top:8px;text-transform:uppercase;letter-spacing:1px;color:#55534e;">Total</td>
      <td style="padding-top:8px;text-align:right;font-size:16px;">${money(order.totalCents)}</td></tr>
    </table>`;
}

/** Link que abre /acompanhar já com o pedido na tela, sem a pessoa digitar nada. */
export function trackLink(orderNumber: number, email: string): string {
  const p = new URLSearchParams({ numero: String(orderNumber), email });
  return `${SITE.replace(/\/$/, "")}/acompanhar?${p.toString()}`;
}

async function customerReceipt(order: OrderWithItems): Promise<boolean> {
  return sendEmail({
    to: order.customerEmail,
    subject: `Pedido #${order.orderNumber} confirmado · ALBIZIA`,
    html: emailShell(
      "Pagamento confirmado",
      `<p style="font-size:14px;line-height:1.6;color:#55534e;">Olá, ${esc(order.customerName)}. Recebemos a confirmação do seu pagamento e seu pedido já está sendo preparado.</p>
       ${summaryHtml(order)}
       <div style="text-align:center;margin:28px 0 8px;">
         <a href="${trackLink(order.orderNumber, order.customerEmail)}" style="display:inline-block;background:#121212;color:#f2ede5;text-decoration:none;padding:14px 32px;font-size:12px;letter-spacing:2px;text-transform:uppercase;">Acompanhar pedido</a>
       </div>
       <p style="font-size:13px;color:#8a857c;margin-top:20px;">Você recebe uma nova mensagem quando o pedido for enviado.</p>`
    ),
  });
}

/**
 * O que a equipe precisa fazer neste pedido: buscar as peças que faltam e
 * postar até o dia que cumpre o prazo mostrado ao cliente.
 */
async function tarefasDaEquipe(order: OrderWithItems): Promise<string> {
  const faltam = order.items.filter((i) => i.aBuscar > 0);
  const dias = await getSiteSettings()
    .then((s) => s.diasPreparo)
    .catch(() => 0);
  const linhas: string[] = [];
  if (faltam.length > 0) {
    linhas.push(
      `<strong>Buscar no fornecedor:</strong> ${faltam
        .map((i) => `${i.aBuscar}x ${esc(i.productName)} (${esc(i.size)})`)
        .join("; ")}. Pelo estoque do painel, não temos essa quantidade.`,
    );
  }
  if (dias > 0) {
    // Meio-dia de Brasília do dia do pagamento: o servidor conta em UTC, e um
    // Pix às 22h de sexta cairia no sábado e erraria o dia da semana.
    const meioDia = new Date(brtDayStartUtc(order.paidAt ?? new Date()).getTime() + 12 * 3600_000);
    const limite = somarDiasUteis(meioDia, dias).toLocaleDateString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      weekday: "long",
      day: "2-digit",
      month: "2-digit",
    });
    linhas.push(`<strong>Postar até:</strong> ${limite}.`);
  }
  if (linhas.length === 0) return "";
  return `<div style="border:1px solid #121212;padding:14px 16px;margin:16px 0;font-size:14px;line-height:1.6;color:#121212;">${linhas.join("<br>")}</div>`;
}

/**
 * Reenvia só o recibo do cliente.
 *
 * Existe para o caso do e-mail digitado errado: depois de corrigir o endereço
 * no painel, o cliente precisa receber a confirmação que nunca chegou. Os
 * fundadores não são avisados de novo, porque para eles nada mudou.
 */
export async function resendCustomerReceipt(orderId: string): Promise<boolean> {
  const order = await loadOrder(orderId);
  if (!order) return false;
  return customerReceipt(order);
}

// Sends the "payment confirmed" emails for an order: a receipt to the
// customer and an alert to the founders. Called from the Mercado Pago
// webhook once an order flips to paid. Never throws.
export async function sendOrderPaidEmails(orderId: string): Promise<void> {
  const order = await loadOrder(orderId);
  if (!order) return;

  await customerReceipt(order);

  // Founder alert. ORDER_NOTIFICATION_EMAIL may list several recipients,
  // comma-separated (e.g. both founders).
  const notify = await emailsDaEquipe();
  if (notify.length > 0) {
    const addr = order.shippingAddress as Record<string, string>;
    await sendEmail({
      to: notify,
      replyTo: order.customerEmail,
      subject: `Novo pedido pago #${order.orderNumber} · ${money(order.totalCents)}`,
      html: emailShell(
        `Novo pedido #${order.orderNumber}`,
        `<p style="font-size:14px;color:#55534e;">${esc(order.customerName)} · ${esc(order.customerEmail)} · ${esc(order.customerPhone)}</p>
         <p style="font-size:13px;color:#8a857c;">${esc(addr.street)}, ${esc(addr.number)}${addr.complement ? ", " + esc(addr.complement) : ""} · ${esc(addr.neighborhood)} · ${esc(addr.city)}/${esc(addr.state)} · ${esc(addr.zip)}</p>
         ${await tarefasDaEquipe(order)}
         ${summaryHtml(order)}`
      ),
    });
  }
}
