"use client";

import { useActionState, useState, useTransition } from "react";
import { confirmarPreco, gerarPrograma, type GerarState } from "./_actions";

const inicial: GerarState = {};

export function GerarPrograma({ link, jaLigada }: { link: string; jaLigada: boolean }) {
  const [state, action, pending] = useActionState(gerarPrograma, inicial);
  const [copiado, setCopiado] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <form
        action={action}
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          if (jaLigada && !confirm("Gerar um programa novo desliga o que está instalado hoje. Continuar?")) e.preventDefault();
        }}
      >
        <label htmlFor="link" className="text-[13px] text-content/70">Link da planilha</label>
        <input
          id="link"
          name="link"
          required
          defaultValue={link}
          placeholder="https://docs.google.com/spreadsheets/d/..."
          className="border border-content/30 bg-transparent px-4 py-3 text-sm outline-none focus:border-content"
        />
        <button type="submit" disabled={pending} className="btn-sec self-start">
          {pending ? "Gerando..." : jaLigada ? "Gerar outro programa" : "Gerar programa"}
        </button>
        {state.erro && <p role="alert" className="text-[13px] font-medium">{state.erro}</p>}
      </form>

      {state.programa && (
        <div className="flex flex-col gap-3 border-2 border-content p-4">
          <p className="text-[14px] font-medium">Programa pronto. Copie agora: por segurança, ele não aparece de novo.</p>
          <button
            type="button"
            className="btn-sec self-start"
            onClick={() =>
              navigator.clipboard.writeText(state.programa!).then(
                () => setCopiado(true),
                () => alert("Não consegui copiar. Selecione o texto abaixo e copie."),
              )
            }
          >
            {copiado ? "Copiado" : "Copiar programa"}
          </button>
          <textarea
            readOnly
            value={state.programa}
            rows={6}
            aria-label="Programa para colar no Google"
            onFocus={(e) => e.currentTarget.select()}
            className="border border-content/20 bg-transparent p-3 font-mono text-[11px]"
          />
          <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-content/80">
            <li>
              Abra{" "}
              <a href="https://script.new" target="_blank" rel="noreferrer" className="underline">script.new</a>{" "}
              com a conta do Google dona da planilha.
            </li>
            <li>Apague o que estiver lá, cole o programa e salve (Ctrl+S).</li>
            <li>No alto da tela, escolha a função <strong>instalar</strong> e toque em <strong>Executar</strong>.</li>
            <li>O Google pede autorização. Se avisar que o app não foi verificado, toque em Avançado e em Acessar: o programa é este, da própria ALBIZIA.</li>
            <li>Volte aqui e atualize a página. Tem que aparecer a última atualização.</li>
          </ol>
        </div>
      )}
    </div>
  );
}

export function ConfirmarPreco({ peca }: { peca: string }) {
  const [pending, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        className="btn-sec"
        onClick={() => start(async () => setErro((await confirmarPreco(peca)).erro ?? null))}
      >
        {pending ? "Aplicando..." : "Está certo, aplicar"}
      </button>
      {erro && <span role="alert" className="text-[12px]">{erro}</span>}
    </span>
  );
}
