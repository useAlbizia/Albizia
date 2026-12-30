import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { linkDeRespostaVale } from "@/lib/resposta-link";
import { Formulario } from "./Formulario";

export const metadata: Metadata = {
  title: "Sua resposta · ALBIZIA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function RespostaPage(props: PageProps<"/resposta/[codigo]">) {
  const { codigo } = await props.params;
  if (!linkDeRespostaVale(codigo)) notFound();

  return (
    <section className="mx-auto max-w-xl px-6 py-16">
      <h1 className="mb-4 text-2xl">Sua resposta</h1>
      <p className="mb-8 text-sm leading-relaxed text-content/70">
        Escreva do seu jeito, usando os números das perguntas do e-mail. A resposta vai só para o Claude, na conversa em que
        ele ajuda o Nilson. Nenhuma cópia é enviada aos sócios.
      </p>
      <Formulario codigo={codigo} />
    </section>
  );
}
