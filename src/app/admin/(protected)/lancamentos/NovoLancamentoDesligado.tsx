"use client";

import { useState } from "react";
import { AVISO_MANUTENCAO } from "@/lib/manutencao";

/** Mesmo botão de sempre, mas sem formulário: ao tocar, só mostra o aviso. */
export function NovoLancamentoDesligado() {
  const [avisar, setAvisar] = useState(false);
  return (
    <div data-tour="lancar" className="flex flex-col items-start gap-3">
      <button
        type="button"
        onClick={() => setAvisar(true)}
        className="w-full bg-content py-4 text-[13px] uppercase tracking-[0.2em] text-surface sm:w-auto sm:px-10"
      >
        + Novo lançamento
      </button>
      <div role="status" className="w-full">
        {avisar && (
          <p className="border-[1.5px] border-content px-5 py-4 text-[16px] font-medium">{AVISO_MANUTENCAO}</p>
        )}
      </div>
      <p className="text-[13px] leading-relaxed text-content/70">
        Por enquanto dá para consultar tudo e marcar o que foi pago. Confira antes de confirmar: aqui não dá para desfazer.
      </p>
    </div>
  );
}
