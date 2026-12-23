"use client";

import { useActionState } from "react";
import { subscribe, type SubscribeState } from "@/lib/newsletter";

const inicial: SubscribeState = {};

// Captura de e-mail fora do rodapé: na home e na peça que ainda não está à
// venda. Usa a mesma lista da newsletter (painel, Marketing).
export function AviseMe({ origem, botao, sucesso }: { origem: string; botao: string; sucesso: string }) {
  const [state, action, pending] = useActionState(subscribe, inicial);

  if (state.ok) {
    return (
      <p role="status" className="border border-content/20 px-4 py-3 text-sm text-content/80">
        {sucesso}
      </p>
    );
  }
  return (
    <form action={action} className="w-full">
      <input type="hidden" name="origem" value={origem} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="Seu e-mail"
          aria-label="Seu e-mail"
          className="min-w-0 flex-1 border border-content/40 bg-transparent px-4 py-3.5 text-sm outline-none focus:border-content"
        />
        <button
          type="submit"
          disabled={pending}
          className="shrink-0 border border-content bg-content px-7 py-3.5 text-[12px] uppercase tracking-[0.15em] text-surface hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Enviando..." : botao}
        </button>
      </div>
      {state.error && <p role="alert" className="mt-2 text-[13px] text-content/80">{state.error}</p>}
      <p className="mt-2 text-[12px] leading-relaxed text-content/60">
        Você também recebe as novidades da ALBIZIA. Dá para sair da lista quando quiser.
      </p>
    </form>
  );
}
