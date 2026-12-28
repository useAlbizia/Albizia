import Link from "next/link";
import { requireAdmin } from "@/lib/auth/dal";
import { money } from "@/lib/email";
import { lerLigacao, pecasSemFoto } from "@/lib/planilha";
import { ConfirmarPreco, GerarPrograma } from "./Ligar";

export const dynamic = "force-dynamic";
export const metadata = { title: "Planilha · Painel ALBIZIA" };

const quando = (d: Date | string) =>
  new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const titulo = "text-[11px] uppercase tracking-[0.2em] text-content/50";

export default async function PlanilhaPage() {
  await requireAdmin();
  const [ligacao, semFoto] = await Promise.all([lerLigacao(), pecasSemFoto()]);
  const ligada = !!ligacao?.ultimaEm;
  // O relógio da planilha bate a cada 5 minutos: 20 sem notícia é parada.
  // eslint-disable-next-line react-hooks/purity -- página dinâmica do servidor
  const parada = ligada && Date.now() - ligacao!.ultimaEm!.getTime() > 20 * 60_000;
  const e = ligacao?.estado;

  return (
    <div className="flex max-w-3xl flex-col gap-10">
      <div>
        <h1 className="text-sm uppercase tracking-[0.3em] text-content/60">Planilha</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-content/70">
          O que muda em estoque e preço na planilha muda no site em segundos. A venda do site entra na guia Vendas em até
          5 minutos.
        </p>
      </div>

      <section className="flex flex-col gap-2">
        <p className={titulo}>Situação</p>
        <p className="text-[15px]">
          {!ligada
            ? "Ainda não está ligada."
            : parada
              ? `Parada. A última atualização foi em ${quando(ligacao!.ultimaEm!)}.`
              : `Funcionando. Última atualização: ${quando(ligacao!.ultimaEm!)}.`}
        </p>
        {ligada && ligacao!.planilhaId && (
          <a
            href={`https://docs.google.com/spreadsheets/d/${ligacao!.planilhaId}/edit`}
            target="_blank"
            rel="noreferrer"
            className="btn-sec self-start"
          >
            Abrir a planilha
          </a>
        )}
        {ligada && (e?.avisos.length ?? 0) > 0 && (
          <ul className="mt-2 flex flex-col gap-1.5 border border-content/30 p-4 text-[13px] leading-relaxed">
            {e!.avisos.map((a) => <li key={a}>{a}</li>)}
          </ul>
        )}
      </section>

      {(e?.retidos.length ?? 0) > 0 && (
        <section className="flex flex-col gap-3">
          <p className={titulo}>Preços esperando conferência</p>
          {e!.retidos.map((r) => (
            <div key={r.peca} className="flex flex-wrap items-center justify-between gap-3 border-2 border-content p-4">
              <p className="text-[14px] leading-relaxed">
                <strong>{r.peca}</strong>: no site {money(r.de)}, na planilha {money(r.para)}.
                <span className="block text-[13px] text-content/60">Não entrou porque {r.motivo}.</span>
              </p>
              {r.para > 0 && !ligacao!.linkAberto && <ConfirmarPreco peca={r.peca} />}
            </div>
          ))}
        </section>
      )}

      {semFoto.length > 0 && (
        <section className="flex flex-col gap-2">
          <p className={titulo}>Falta só a foto</p>
          {semFoto.map((p) => (
            <Link key={p.id} href={`/admin/produtos/${p.id}`} className="text-[14px] underline">{p.nome}</Link>
          ))}
        </section>
      )}

      {(e?.mudancas.length ?? 0) > 0 && (
        <section className="flex flex-col gap-2">
          <p className={titulo}>O que a planilha mudou no site</p>
          <ul className="divide-y divide-content/10 text-[13px]">
            {e!.mudancas.slice(0, 30).map((m, i) => (
              <li key={`${m.quando}-${i}`} className="flex gap-4 py-2">
                <span className="shrink-0 text-content/50">{quando(m.quando)}</span>
                <span>{m.texto}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <p className={titulo}>{ligada ? "Ligar de novo" : "Ligar a planilha"}</p>
        <GerarPrograma
          jaLigada={ligada}
          link={ligacao?.planilhaId ? `https://docs.google.com/spreadsheets/d/${ligacao.planilhaId}/edit` : ""}
        />
      </section>
    </div>
  );
}
