"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { eq, or } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db/client";
import { lancamentoAprovacoes, lancamentoPagadores, lancamentos, metasMensais, socios } from "@/lib/db/schema";
import { logAudit } from "@/lib/audit";
import { isoDay } from "@/lib/format";
import { dividirIgual, dividirPorPeso, gerarParcelas, parseReais, somarMeses } from "@/lib/financeiro-calc";
import { sincronizarPendentes } from "@/lib/mp-sync";
import { atualizarStatusPeloPagamento } from "@/lib/financeiro";
import { avisarPagamento } from "@/lib/lembretes";
import { proximoDiaUtil } from "@/lib/dias-uteis";
import { avisarAprovadores, avisarContestacao, recalcularAprovacao, socioPorEmail } from "@/lib/aprovacao";
import { AVISO_MANUTENCAO, LANCAMENTOS_EM_MANUTENCAO } from "@/lib/manutencao";

export type FinState = { ok?: boolean; error?: string; mensagem?: string };

const TIPOS = ["despesa", "receita", "aporte", "devolucao_aporte", "distribuicao_lucro"] as const;
type Tipo = (typeof TIPOS)[number];

function refresh() {
  revalidatePath("/admin/socios");
  revalidatePath("/admin/lancamentos");
}

/**
 * Lança um movimento no livro caixa.
 *
 * O campo "quem pagou" é o que decide para onde o dinheiro conta:
 * "empresa" sai do caixa; um sócio vira capital investido por ele;
 * "dividir" reparte entre os sócios ativos pelas cotas (a prensa paga pelos
 * três). Compra parcelada vira uma linha por parcela, todas com o mesmo
 * grupo, para cada fatura poder ser marcada como paga no mês dela.
 */
export async function criarLancamento(_prev: FinState, fd: FormData): Promise<FinState> {
  const user = await requireAdmin();
  if (LANCAMENTOS_EM_MANUTENCAO) return { error: AVISO_MANUTENCAO };

  const tipo = String(fd.get("tipo") ?? "") as Tipo;
  if (!TIPOS.includes(tipo)) return { error: "Escolha o tipo do lançamento." };

  const descricao = String(fd.get("descricao") ?? "").trim();
  if (!descricao) return { error: "Descreva o que foi." };

  const valorCents = parseReais(String(fd.get("valor") ?? ""));
  if (valorCents === null || valorCents <= 0) {
    return { error: "Valor inválido. Use, por exemplo, 1.234,56 ou 89,90." };
  }

  const data = String(fd.get("data") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return { error: "Data inválida." };

  const parcelas = Math.min(48, Math.max(1, Number(fd.get("parcelas") ?? 1) || 1));
  // Conta fixa: o mesmo valor todo mês (DAS, domínio, internet), criada já
  // nos próximos meses para aparecer no calendário e gerar lembrete.
  const fixa = fd.get("fixa") === "on";
  // Parcelado e conta fixa: a data que importa é o VENCIMENTO da 1ª parcela
  // (o dia da fatura do cartão, do boleto), não o dia da compra.
  const vencimentoInformado = String(fd.get("vencimento") ?? "");
  const primeiroVencimento = /^\d{4}-\d{2}-\d{2}$/.test(vencimentoInformado) ? vencimentoInformado : data;
  const meses = Math.min(24, Math.max(2, Number(fd.get("meses") ?? 12) || 12));
  const quemPagou = String(fd.get("quemPagou") ?? "");
  const socioId = String(fd.get("socioId") ?? "") || null;

  const ativos = await db.select().from(socios).where(eq(socios.ativo, true));
  const autor = await socioPorEmail(user.email);
  const existe = (id: string | null) => !!id && ativos.some((s) => s.id === id);

  // Aporte, devolução e distribuição são sempre de UM sócio.
  if (tipo === "aporte" || tipo === "devolucao_aporte" || tipo === "distribuicao_lucro") {
    if (!existe(socioId)) return { error: "Escolha o sócio." };
  }
  // "alguns:id1,id2": só os sócios marcados pagaram, em partes iguais (a
  // prensa que só dois dos três estão pagando, meio a meio).
  const alguns = quemPagou.startsWith("alguns:")
    ? [...new Set(quemPagou.slice(7).split(",").filter(Boolean))]
    : null;
  if (alguns) {
    if (alguns.length < 2) return { error: "Marque pelo menos dois sócios, ou escolha um sócio só." };
    if (!alguns.every(existe)) return { error: "Algum sócio marcado não está ativo." };
  }
  if (tipo === "despesa" && !alguns && quemPagou !== "empresa" && quemPagou !== "dividir" && !existe(quemPagou)) {
    return { error: "Diga quem pagou." };
  }
  if (tipo !== "despesa" && (parcelas > 1 || fixa)) {
    return { error: "Só despesa pode ser parcelada ou conta fixa." };
  }
  if (fixa && parcelas > 1) return { error: "Conta fixa não é parcelada: escolha uma das duas." };

  // Divide o valor de UMA parcela entre quem pagou.
  function pagadoresDe(valor: number): { socioId: string | null; valorCents: number }[] {
    if (tipo !== "despesa") return [];
    if (quemPagou === "empresa") return [{ socioId: null, valorCents: valor }];
    if (quemPagou === "dividir") {
      const partes = dividirPorPeso(valor, ativos.map((s) => s.cotas));
      return ativos.map((s, i) => ({ socioId: s.id, valorCents: partes[i] }));
    }
    if (alguns) {
      // Partes iguais entre os marcados; o centavo que sobra vai para o
      // primeiro, e a soma é sempre exatamente o valor da parcela.
      const partes = dividirIgual(valor, alguns.length);
      return alguns.map((id, i) => ({ socioId: id, valorCents: partes[i] }));
    }
    return [{ socioId: quemPagou, valorCents: valor }];
  }

  const hoje = isoDay(new Date());
  const brutas = fixa
    ? Array.from({ length: meses }, (_, i) => ({ num: i + 1, total: meses, data: somarMeses(primeiroVencimento, i), valorCents }))
    : parcelas > 1
      ? gerarParcelas(valorCents, parcelas, primeiroVencimento, hoje)
      : [{ num: 1, total: 1, data, valorCents }];
  // Vencimento em fim de semana ou feriado passa para o próximo dia útil.
  // A que já venceu nasce paga; a futura espera o Pagar de cada um.
  const linhas = brutas.map((b) => {
    const d = brutas.length > 1 ? proximoDiaUtil(b.data) : b.data;
    return { ...b, data: d, status: (brutas.length === 1 || d <= hoje ? "pago" : "previsto") as "pago" | "previsto" };
  });
  const grupoId = linhas.length > 1 ? randomUUID() : null;

  const base = {
    tipo,
    descricao,
    categoria: String(fd.get("categoria") ?? ""),
    fornecedor: String(fd.get("fornecedor") ?? "").trim(),
    formaPagamento: String(fd.get("formaPagamento") ?? ""),
    observacao: String(fd.get("observacao") ?? "").trim(),
    socioId: tipo === "despesa" || tipo === "receita" ? null : socioId,
    criadoPor: user.email ?? "",
    criadoPorSocioId: autor?.id ?? null,
    // Nasce aguardando os outros sócios; o recálculo logo abaixo aprova na
    // hora se não houver ninguém para aprovar.
    aprovacao: "pendente",
    // "fixa" separa conta do mês de compra parcelada, na lista e no calendário.
    origem: fixa ? "fixa" : "painel",
  };

  let primeiroId = "";
  await db.transaction(async (tx) => {
    for (const p of linhas) {
      const [l] = await tx
        .insert(lancamentos)
        .values({
          ...base,
          data: p.data,
          valorCents: p.valorCents,
          status: p.status,
          grupoId,
          parcelaNum: grupoId ? p.num : null,
          parcelaTotal: grupoId ? p.total : null,
        })
        .returning({ id: lancamentos.id });
      if (!primeiroId) primeiroId = l.id;
      const pag = pagadoresDe(p.valorCents).filter((x) => x.valorCents > 0);
      if (pag.length) {
        // Parcela que já venceu na data do lançamento nasce paga (quem lança
        // compra antiga já pagou); a futura espera cada um tocar em Pagar.
        await tx.insert(lancamentoPagadores).values(
          pag.map((x) => ({
            lancamentoId: l.id,
            ...x,
            pagoEm: p.status === "pago" ? p.data : null,
            pagoMarcadoPor: p.status === "pago" ? (user.email ?? "") : "",
          })),
        );
      }
    }
  });

  await logAudit({
    action: "financeiro.lancamento",
    entity: "lancamento",
    entityId: grupoId ?? "",
    detail: { tipo, descricao, valorCents, parcelas, quemPagou: quemPagou || socioId },
  });
  const chave = grupoId ?? primeiroId;
  const sit = await recalcularAprovacao(chave);
  if (sit === "pendente") await avisarAprovadores(chave, autor?.nome ?? user.email ?? "Alguém").catch(() => {});
  refresh();

  const previstas = linhas.filter((l) => l.status === "previsto").length;
  const parcelado = fixa
    ? `Conta fixa lançada para ${meses} meses. Cada mês aparece em Contas a pagar e gera lembrete no dia. `
    : parcelas > 1
      ? `Lançado em ${parcelas} parcelas (${parcelas - previstas} já pagas, ${previstas} a pagar). Cada uma aparece em Contas a pagar. `
      : "Lançado. ";
  return {
    ok: true,
    mensagem:
      sit === "pendente"
        ? parcelado + "Os outros sócios foram avisados. Ele entra nas contas quando mais um sócio aprovar."
        : parcelado,
  };
}

/**
 * Botão Pagar: marca UMA parte de uma parcela como paga, na data informada.
 * Só a parte paga entra no capital de quem pagou. Fica registrado quem marcou
 * e quando, e o lançamento passa a "pago" quando todas as partes estiverem
 * pagas.
 */
export async function registrarPagamento(pagadorId: string, data: string): Promise<{ erro?: string }> {
  // De propósito sem a trava LANCAMENTOS_EM_MANUTENCAO: marcar "Paguei" é a
  // única gravação liberada enquanto a tela nova não fica pronta.
  const user = await requireAdmin();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return { erro: "Data inválida." };
  if (data > isoDay(new Date())) return { erro: "A data do pagamento não pode ser no futuro." };
  const [parte] = await db.select().from(lancamentoPagadores).where(eq(lancamentoPagadores.id, pagadorId));
  if (!parte) return { erro: "Parcela não encontrada." };
  if (parte.pagoEm) return { erro: "Esta parte já estava paga." };
  await db
    .update(lancamentoPagadores)
    .set({ pagoEm: data, pagoMarcadoPor: user.email ?? "" })
    .where(eq(lancamentoPagadores.id, pagadorId));
  await atualizarStatusPeloPagamento(parte.lancamentoId);
  await logAudit({
    action: "financeiro.pagamento",
    entity: "lancamento",
    entityId: parte.lancamentoId,
    detail: { pagadorId, socioId: parte.socioId, valorCents: parte.valorCents, data },
  });
  // Os outros sócios ficam sabendo na hora, para conferir.
  await avisarPagamento(pagadorId, user.email ?? "");
  refresh();
  return {};
}

/** Desfaz um Pagar marcado por engano. Também fica na auditoria. */
export async function desfazerPagamento(pagadorId: string): Promise<void> {
  const user = await requireAdmin();
  if (LANCAMENTOS_EM_MANUTENCAO) return refresh();
  const [parte] = await db.select().from(lancamentoPagadores).where(eq(lancamentoPagadores.id, pagadorId));
  if (!parte?.pagoEm) return;
  await db
    .update(lancamentoPagadores)
    .set({ pagoEm: null, pagoMarcadoPor: "" })
    .where(eq(lancamentoPagadores.id, pagadorId));
  await atualizarStatusPeloPagamento(parte.lancamentoId);
  await logAudit({
    action: "financeiro.pagamento_desfeito",
    entity: "lancamento",
    entityId: parte.lancamentoId,
    detail: { pagadorId, socioId: parte.socioId, valorCents: parte.valorCents, eraDe: parte.pagoEm },
  });
  await avisarPagamento(pagadorId, user.email ?? "", true);
  refresh();
}


/**
 * Exclui um lançamento, ou a compra parcelada inteira.
 *
 * O que foi apagado fica na auditoria com valor e descrição: em dinheiro de
 * sócio, sumir sem rastro é o que gera desconfiança.
 */
export async function excluirLancamento(id: string, grupoInteiro: boolean): Promise<void> {
  await requireAdmin();
  if (LANCAMENTOS_EM_MANUTENCAO) return refresh();
  const atual = await db.query.lancamentos.findFirst({ where: eq(lancamentos.id, id) });
  if (!atual) return;
  if (grupoInteiro && atual.grupoId) {
    await db.delete(lancamentos).where(eq(lancamentos.grupoId, atual.grupoId));
  } else {
    await db.delete(lancamentos).where(eq(lancamentos.id, id));
  }
  await logAudit({
    action: "financeiro.exclusao",
    entity: "lancamento",
    entityId: id,
    detail: {
      descricao: atual.descricao,
      valorCents: atual.valorCents,
      data: atual.data,
      grupoInteiro: grupoInteiro && !!atual.grupoId,
    },
  });
  refresh();
}

export async function salvarSocio(id: string, _prev: FinState, fd: FormData): Promise<FinState> {
  await requireAdmin();
  const nome = String(fd.get("nome") ?? "").trim();
  if (!nome) return { error: "Nome obrigatório." };
  const cotas = Math.max(1, Math.min(100, Number(fd.get("cotas") ?? 1) || 1));
  await db
    .update(socios)
    .set({
      nome,
      email: String(fd.get("email") ?? "").trim().toLowerCase(),
      telefone: String(fd.get("telefone") ?? "").replace(/\D/g, ""),
      cotas,
      ativo: fd.get("ativo") === "on",
    })
    .where(eq(socios.id, id));
  await logAudit({ action: "financeiro.socio", entity: "socio", entityId: id, detail: { nome, cotas } });
  refresh();
  return { ok: true };
}


/**
 * Lê agora no Mercado Pago as vendas que ainda estão sem taxa e liberação.
 * A tela já faz isso sozinha, poucas por vez; o botão serve para quando há
 * muitas acumuladas (por exemplo, depois de reconectar a conta).
 */
export async function sincronizarMercadoPago(): Promise<FinState> {
  await requireAdmin();
  const r = await sincronizarPendentes(100);
  refresh();
  if (r.semToken) return { error: "A conta do Mercado Pago não está conectada." };
  if (r.erros > 0) return { error: `${r.atualizados} venda(s) atualizada(s), ${r.erros} com erro.` };
  return { ok: true, mensagem: r.atualizados ? `${r.atualizados} venda(s) atualizada(s).` : "Tudo já estava em dia." };
}

/** Meta de vendas de um mês. Valor vazio ou zero apaga a meta. */
export async function salvarMeta(mes: string, _prev: FinState, fd: FormData): Promise<FinState> {
  await requireAdmin();
  if (!/^\d{4}-\d{2}$/.test(mes)) return { error: "Mês inválido." };
  const texto = String(fd.get("meta") ?? "").trim();
  const valor = texto ? parseReais(texto) : 0;
  if (valor === null) return { error: "Valor inválido. Use, por exemplo, 5.000,00." };

  if (!valor) {
    await db.delete(metasMensais).where(eq(metasMensais.mes, mes));
  } else {
    await db
      .insert(metasMensais)
      .values({ mes, vendasCents: valor, updatedAt: new Date() })
      .onConflictDoUpdate({ target: metasMensais.mes, set: { vendasCents: valor, updatedAt: new Date() } });
  }
  await logAudit({ action: "financeiro.meta", entity: "meta", entityId: mes, detail: { vendasCents: valor } });
  revalidatePath("/admin/fechamento");
  return { ok: true };
}

/**
 * Voto de um sócio sobre um lançamento (ou a compra parcelada inteira).
 * Só sócio vota, e nunca no que ele mesmo lançou.
 */
export async function votar(chave: string, decisao: "aprovado" | "contestado", comentario: string): Promise<FinState> {
  const user = await requireAdmin();
  if (LANCAMENTOS_EM_MANUTENCAO) return { error: AVISO_MANUTENCAO };
  if (decisao !== "aprovado" && decisao !== "contestado") return { error: "Decisão inválida." };
  const eu = await socioPorEmail(user.email);
  if (!eu) return { error: "Só sócios aprovam lançamentos. Seu e-mail não está no cadastro de sócios." };

  const [l] = await db.select().from(lancamentos).where(or(eq(lancamentos.grupoId, chave), eq(lancamentos.id, chave))).limit(1);
  if (!l) return { error: "Lançamento não encontrado." };
  if (l.criadoPorSocioId === eu.id) return { error: "Quem lançou não aprova o próprio lançamento." };
  const motivo = comentario.trim().slice(0, 500);
  if (decisao === "contestado" && !motivo) return { error: "Diga o motivo da contestação." };

  await db
    .insert(lancamentoAprovacoes)
    .values({ chave, socioId: eu.id, decisao, comentario: motivo })
    .onConflictDoUpdate({
      target: [lancamentoAprovacoes.chave, lancamentoAprovacoes.socioId],
      set: { decisao, comentario: motivo, createdAt: new Date() },
    });
  const sit = await recalcularAprovacao(chave);
  await logAudit({ action: `financeiro.${decisao}`, entity: "lancamento", entityId: chave, detail: { descricao: l.descricao, motivo, situacao: sit } });
  if (decisao === "contestado") await avisarContestacao(chave, eu.nome, motivo).catch(() => {});
  refresh();
  return { ok: true, mensagem: sit === "aprovado" ? "Aprovado. Já entrou nas contas." : decisao === "contestado" ? "Contestação registrada." : "Aprovação registrada. Falta outro sócio." };
}

/**
 * Ajusta os vencimentos de uma compra parcelada ou conta fixa já lançada:
 * informa o vencimento da 1ª parcela e as outras seguem mês a mês, sempre em
 * dia útil. Partes já pagas continuam pagas; só a data de vencimento muda.
 */
export async function ajustarVencimento(grupoId: string, primeiro: string): Promise<{ erro?: string }> {
  await requireAdmin();
  if (LANCAMENTOS_EM_MANUTENCAO) return { erro: AVISO_MANUTENCAO };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(primeiro)) return { erro: "Data inválida." };
  const parcelas = await db.select().from(lancamentos).where(eq(lancamentos.grupoId, grupoId));
  if (parcelas.length === 0) return { erro: "Compra não encontrada." };
  parcelas.sort((a, b) => (a.parcelaNum ?? 0) - (b.parcelaNum ?? 0));
  for (const [i, l] of parcelas.entries()) {
    const nova = proximoDiaUtil(somarMeses(primeiro, i));
    if (nova !== l.data) await db.update(lancamentos).set({ data: nova, updatedAt: new Date() }).where(eq(lancamentos.id, l.id));
  }
  await logAudit({
    action: "financeiro.vencimento",
    entity: "lancamento",
    entityId: grupoId,
    detail: { descricao: parcelas[0].descricao, primeiroVencimento: primeiro, de: parcelas[0].data },
  });
  refresh();
  return {};
}
