"use client";

import { useActionState } from "react";
import { enviarResposta, type RespostaState } from "./_actions";

export function Formulario({ codigo }: { codigo: string }) {
  const [state, action, pending] = useActionState<RespostaState, FormData>(enviarResposta.bind(null, codigo), {});

  if (state.ok) {
    return (
      // O formulário some e a página encolhe: traz a confirmação para a tela.
      <div
        ref={(el) => el?.scrollIntoView({ block: "center" })}
        className="border border-content/15 bg-surface-soft p-6"
        role="status"
      >
        <p className="text-lg">Resposta enviada. Obrigado!</p>
        <p className="mt-2 text-sm leading-relaxed text-content/70">
          Ela já está guardada para o Claude ler. Lembrou de mais alguma coisa? Abra o link de novo e escreva outra vez.
        </p>
      </div>
    );
  }

  const campo = "w-full border border-content/30 bg-transparent px-3 py-2.5 text-base outline-none focus:border-content";
  const rotulo = "mb-1.5 block text-sm text-content/70";
  return (
    <form action={action} className="space-y-5">
      <label className="block">
        <span className={rotulo}>Seu nome</span>
        <input name="nome" required maxLength={80} autoComplete="given-name" defaultValue={state.nome} className={campo} />
      </label>
      <label className="block">
        <span className={rotulo}>Sua resposta</span>
        <textarea
          name="texto"
          required
          maxLength={10000}
          rows={12}
          defaultValue={state.texto}
          placeholder={"1.\n2.\n3."}
          className={`${campo} resize-y leading-relaxed`}
        />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="w-full bg-content px-4 py-3.5 text-[12px] uppercase tracking-[0.2em] text-surface transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {pending ? "Enviando..." : "Enviar resposta"}
      </button>
    </form>
  );
}
