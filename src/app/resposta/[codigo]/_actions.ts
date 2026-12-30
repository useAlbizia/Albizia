"use server";

import { z } from "zod";
import { db } from "@/lib/db/client";
import { emailMensagens } from "@/lib/db/schema";
import { emailsDaEquipe } from "@/lib/destinatarios";
import { emailButton, emailShell, esc, sendEmail, SITE } from "@/lib/email";
import { registrarErro } from "@/lib/erros";
import { dentroDoLimite, quemPede } from "@/lib/limite";
import { linkDeRespostaVale } from "@/lib/resposta-link";

export type RespostaState = { ok?: boolean; error?: string; nome?: string; texto?: string };

const schema = z.object({
  nome: z.string().trim().min(2, "Escreva seu nome.").max(80),
  texto: z.string().trim().min(2, "Escreva a sua resposta.").max(10000, "O texto passou de 10.000 letras. Envie em duas partes."),
});

/** Guarda a resposta na caixa de E-mails do painel e manda cópia aos sócios. */
export async function enviarResposta(codigo: string, _prev: RespostaState, fd: FormData): Promise<RespostaState> {
  if (!linkDeRespostaVale(codigo)) return { error: "Este link não está mais ativo." };

  const nome = String(fd.get("nome") ?? "");
  const texto = String(fd.get("texto") ?? "");
  const dados = schema.safeParse({ nome, texto });
  if (!dados.success) return { error: dados.error.issues[0]?.message ?? "Confira os campos.", nome, texto };

  if (!(await dentroDoLimite(`resposta:${await quemPede()}`, 10, 3600))) {
    return { error: "Foram muitas respostas seguidas. Espere um pouco e tente de novo.", nome, texto };
  }

  const d = dados.data;
  const assunto = `Resposta de ${d.nome}`;
  try {
    await db.insert(emailMensagens).values({
      direcao: "in",
      deEmail: "link de resposta",
      deNome: d.nome,
      paraEmail: "equipe",
      assunto,
      texto: d.texto,
      importante: true,
    });
  } catch (err) {
    await registrarErro({
      origem: "servidor",
      area: "email",
      gravidade: "alta",
      caminho: "link de resposta da equipe",
      mensagem: `Resposta não foi gravada: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500),
    }).catch(() => {});
    return { error: "Não consegui guardar agora. Seu texto continua aqui: tente de novo em instantes.", nome, texto };
  }

  // A resposta já está guardada: se a cópia falhar, ela não se perde.
  const equipe = await emailsDaEquipe();
  if (equipe.length > 0) {
    await sendEmail({
      to: equipe,
      subject: assunto.replace(/[\r\n]+/g, " "),
      html: emailShell(
        "Resposta recebida",
        `<p style="margin:0 0 18px;font-size:15px;line-height:1.7;"><strong>${esc(d.nome)}</strong> escreveu:</p>
        <p style="margin:0;font-size:15px;line-height:1.7;white-space:pre-line;">${esc(d.texto)}</p>
        ${emailButton("Abrir no painel", `${SITE}/admin/emails`)}`,
      ),
    }).catch(() => false);
  }
  return { ok: true };
}
