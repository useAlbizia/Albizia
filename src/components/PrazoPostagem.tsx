import type { MensagemPrazo } from "@/lib/estoque";

/**
 * O prazo de postagem em duas linhas. O ponto cheio é pronta entrega; o vazado,
 * o prazo maior. aria-live porque o texto muda quando a quantidade muda.
 */
export function PrazoPostagem({ mensagem, className = "" }: { mensagem: MensagemPrazo; className?: string }) {
  return (
    <div className={`flex items-start gap-2.5 text-[13px] leading-relaxed ${className}`} aria-live="polite">
      <span
        aria-hidden
        className={`mt-[7px] h-2 w-2 shrink-0 rounded-full border border-content ${mensagem.pronta ? "bg-content" : ""}`}
      />
      <p className="text-content/70">
        <span className="block text-content">{mensagem.titulo}</span>
        {mensagem.texto}
      </p>
    </div>
  );
}
