"use server";

import { z } from "zod";
import { db } from "@/lib/db/client";
import { emailMensagens } from "@/lib/db/schema";
import { registrarErro } from "@/lib/erros";
import { dentroDoLimite, quemPede } from "@/lib/limite";
import { linkDeRespostaVale } from "@/lib/resposta-link";

export type RespostaState = { ok?: boolean; error?: string; nome?: string; texto?: string };

const schema = z.object({
  nome: z.string().trim().min(2, "Escreva seu nome.").max(80),
  texto: z.string().trim().min(2, "Escreva a sua resposta.").max(10000, "O texto passou de 10.000 letras. Envie em duas partes."),
});

/**
 * Guarda a resposta para ser lida na conversa, e só. Não manda cópia a
 * ninguém, e a direção "conversa" fica fora de todas as pastas de E-mails do
 * painel (ver filtroDaPasta em lib/emails.ts).
 */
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
  try {
    await db.insert(emailMensagens).values({
      direcao: "conversa",
      deEmail: "link de resposta",
      deNome: d.nome,
      paraEmail: "conversa",
      assunto: `Resposta de ${d.nome}`,
      texto: d.texto,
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

  return { ok: true };
}
