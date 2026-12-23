// O que tira a dúvida de quem ainda não conhece a loja. Cada linha é um fato
// verificável (política de trocas, meios do checkout, Melhor Envio). Mudou a
// regra da loja, muda aqui também.
const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

const icone = {
  width: 20,
  height: 20,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.4,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function itens(freteGratisCents: number) {
  return [
    {
      titulo: freteGratisCents > 0 ? "Frete grátis" : "Todo o Brasil",
      texto: freteGratisCents > 0 ? `Nas compras acima de ${brl(freteGratisCents)}` : "Envio com código de rastreio",
      svg: <svg {...icone}><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></svg>,
    },
    {
      titulo: "7 dias para trocar",
      texto: "Troca ou devolução após receber",
      svg: <svg {...icone}><path d="M4 9h13l-3-3M20 15H7l3 3" /></svg>,
    },
    {
      titulo: "Pix, cartão ou boleto",
      texto: "Você paga sem sair do site",
      svg: <svg {...icone}><rect x="3" y="6" width="18" height="12" rx="1.5" /><path d="M3 10h18M7 15h3" /></svg>,
    },
    {
      titulo: "Compra segura",
      texto: "Pagamento pelo Mercado Pago",
      svg: <svg {...icone}><path d="M12 3l7 3v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6l7-3z" /><path d="M9 12l2.2 2.2L15.5 10" /></svg>,
    },
  ];
}

export function Garantias({ freteGratisCents = 0, compacto = false }: { freteGratisCents?: number; compacto?: boolean }) {
  if (compacto) {
    return (
      <ul className="mt-8 flex flex-col gap-3 border-t border-content/10 pt-6">
        {itens(freteGratisCents).map((i) => (
          <li key={i.titulo} className="flex items-center gap-3 text-[13px] text-content/70">
            <span className="shrink-0 text-content/70">{i.svg}</span>
            <span>
              <strong className="font-medium text-content/90">{i.titulo}.</strong> {i.texto}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <section aria-label="Condições da loja" className="border-b border-content/10">
      <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-x-4 gap-y-6 px-6 py-7 md:grid-cols-4">
        {itens(freteGratisCents).map((i) => (
          <li key={i.titulo} className="flex items-start gap-3">
            <span className="mt-0.5 shrink-0 text-content/70">{i.svg}</span>
            <span>
              <span className="block text-[13px] font-medium text-content/90">{i.titulo}</span>
              <span className="mt-0.5 block text-[12px] leading-snug text-content/65">{i.texto}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
