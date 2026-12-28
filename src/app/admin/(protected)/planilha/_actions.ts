"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth/dal";
import { logAudit } from "@/lib/audit";
import { db } from "@/lib/db/client";
import { planilhaLigacao } from "@/lib/db/schema";
import { SITE } from "@/lib/email";
import { aplicarPrecoRetido, lerLigacao, resumoDaChave } from "@/lib/planilha";
import { idDaPlanilha } from "@/lib/planilha-regras";
import { programaDaPlanilha } from "@/lib/planilha-script";

export type GerarState = { erro?: string; programa?: string };

/**
 * Gera a chave e o programa para colar no Google. A chave aparece só nesta
 * resposta: o banco guarda apenas o resumo dela. Gerar de novo desliga a
 * anterior.
 */
export async function gerarPrograma(_prev: GerarState, formData: FormData): Promise<GerarState> {
  await requireAdmin();
  const planilhaId = idDaPlanilha(String(formData.get("link") ?? ""));
  if (!planilhaId) return { erro: "Cole o link da planilha do Google, começando com https://docs.google.com/spreadsheets." };

  const chave = randomBytes(32).toString("base64url");
  const atual = await lerLigacao();
  const chaveHash = resumoDaChave(chave);
  if (!atual) {
    await db.insert(planilhaLigacao).values({ id: 1, chaveHash, planilhaId });
  } else {
    await db
      .update(planilhaLigacao)
      .set({
        chaveHash,
        planilhaId,
        // Trocou de planilha: recomeça a contagem do que já foi lançado.
        ...(atual.planilhaId !== planilhaId ? { inicioEm: new Date(), ultimaEm: null, linkAberto: true, estado: null } : {}),
      })
      .where(eq(planilhaLigacao.id, 1));
  }
  await logAudit({ action: "planilha.chave", entity: "planilha", entityId: "1" });
  revalidatePath("/admin/planilha");
  return { programa: programaDaPlanilha({ planilhaId, chave, site: `${SITE.replace(/\/$/, "")}/api/planilha` }) };
}

export async function confirmarPreco(peca: string): Promise<{ erro?: string }> {
  await requireAdmin();
  const r = await aplicarPrecoRetido(String(peca));
  if (!r) return { erro: "Este preço não está mais esperando. Atualize a página." };
  await logAudit({ action: "planilha.preco", entity: "planilha", entityId: "1", detail: { peca, ...r } });
  revalidatePath("/", "layout");
  return {};
}
