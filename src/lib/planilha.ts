import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { and, asc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db/client";
import {
  orderItems,
  orders,
  planilhaLigacao,
  products,
  productVariants,
  produtoGuia,
  type EstadoPlanilha,
} from "./db/schema";
import { emailsDaEquipe } from "./destinatarios";
import { emailButton, emailShell, esc, money, sendEmail, SITE } from "./email";
import { isoDay } from "./format";
import {
  chave,
  chaveDaLinha,
  decidirPreco,
  dividirDesconto,
  estoqueDoSite,
  foraDoSite,
  hexDaCor,
  TAMANHOS_PLANILHA,
  textosDaCorNova,
} from "./planilha-regras";

// A ligação com a planilha da equipe (Google Sheets).
//
// Quem fala primeiro é sempre a planilha: um programa que mora na conta do
// Google do dono dela (lib/planilha-script.ts) manda um retrato de estoque e
// preços a cada edição e a cada 5 minutos. O site aplica o que mudou e
// responde com as vendas que faltam lançar lá.
//
// Para não contar a mesma venda duas vezes, cada peça vendida leva o próprio
// código para a planilha, e o retrato traz de volta os códigos que já estão
// lá. Venda que ainda não chegou é descontada aqui.

const linhaEstoque = z.object({
  peca: z.string().max(80),
  cor: z.string().max(80),
  nome: z.string().max(80),
  /** Quanto restou por tamanho. null = célula vazia ou com erro. */
  restou: z.record(z.string().max(10), z.number().nullable()),
});
export const retratoSchema = z.object({
  planilhaId: z.string().max(120),
  motivo: z.enum(["edicao", "relogio", "cadastro", "instalacao"]),
  estoque: z.array(linhaEstoque).max(500),
  precos: z.array(z.object({ peca: z.string().max(80), preco: z.number().nullable(), minimo: z.number().nullable() })).max(100),
  vendas: z.array(z.object({ id: z.string().uuid(), qtd: z.number().nullable() })).max(5000),
});
export type Retrato = z.infer<typeof retratoSchema>;

export type RespostaPlanilha = {
  ok: true;
  vendas: {
    id: string;
    data: string;
    pedido: string;
    peca: string;
    cor: string;
    tamanho: string;
    qtd: number;
    preco: number;
    desconto: number;
    buscar: number;
  }[];
  cancelar: string[];
  situacao: { peca: string; cor: string; texto: string }[];
};

const VAZIO: EstadoPlanilha = { mudancas: [], retidos: [], avisos: [], novas: [], avisados: [] };

export const resumoDaChave = (c: string) => createHash("sha256").update(c).digest("hex");

export async function lerLigacao() {
  const row = await db.query.planilhaLigacao.findFirst({ where: eq(planilhaLigacao.id, 1) });
  return row ? { ...row, estado: { ...VAZIO, ...(row.estado ?? {}) } } : null;
}
type Ligacao = NonNullable<Awaited<ReturnType<typeof lerLigacao>>>;

export async function ligacaoDaChave(recebida: string): Promise<Ligacao | null> {
  if (!recebida) return null;
  const l = await lerLigacao();
  if (!l) return null;
  const a = Buffer.from(resumoDaChave(recebida));
  const b = Buffer.from(l.chaveHash);
  return a.length === b.length && timingSafeEqual(a, b) ? l : null;
}

/**
 * Alguém de fora abre a planilha só com o link? O site tenta, sem login.
 * Na dúvida (Google fora do ar) mantém o que sabia.
 */
async function linkEstaAberto(id: string, antes: boolean): Promise<boolean> {
  try {
    const r = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/gviz/tq?tqx=out:csv&range=A1`, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (r.status === 200) return true;
    if (r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400)) return false;
    return antes;
  } catch {
    return antes;
  }
}

const produtosLigados = () =>
  db.query.products.findMany({
    where: isNotNull(products.planilhaPeca),
    with: { variants: true, images: { columns: { id: true }, limit: 1 }, collection: { columns: { active: true } } },
    orderBy: asc(products.createdAt),
  });
type Ligado = Awaited<ReturnType<typeof produtosLigados>>[number];

/** Vendas pagas do site que ainda não estão na planilha. */
function naoLancadas(desde: Date) {
  return and(
    gte(orders.paidAt, desde),
    isNull(orderItems.planilhaEm),
    eq(orderItems.planilhaCancelar, false),
  );
}

export class PlanilhaQuebrada extends Error {}

export async function receberRetrato(retrato: Retrato, ligacao: Ligacao): Promise<{ resposta: RespostaPlanilha; mudou: boolean }> {
  const agora = new Date();
  const estado = ligacao.estado;
  const avisos: string[] = [];
  const mudancas: string[] = [];
  const emails: { chave: string; assunto: string; titulo: string; html: string }[] = [];

  const linkAberto =
    retrato.motivo === "edicao" ? ligacao.linkAberto : await linkEstaAberto(retrato.planilhaId, ligacao.linkAberto);

  // ── Linhas do estoque ─────────────────────────────────────────────────
  const linhas = new Map<string, Retrato["estoque"][number]>();
  const repetidas = new Set<string>();
  for (const l of retrato.estoque) {
    if (!chave(l.peca) || !chave(l.cor)) continue;
    const k = chaveDaLinha(l.peca, l.cor);
    if (linhas.has(k)) repetidas.add(k);
    else linhas.set(k, l);
  }
  for (const k of repetidas) {
    const l = linhas.get(k)!;
    avisos.push(`${l.peca} ${l.cor} aparece em duas linhas da guia Estoque. O site não mexeu nela.`);
  }

  let ligados = await produtosLigados();
  const chaveDe = (p: Ligado) => chaveDaLinha(p.planilhaPeca ?? "", p.planilhaCor ?? "");
  const achadas = ligados.filter((p) => linhas.has(chaveDe(p))).length;
  if (ligados.length > 0 && achadas < ligados.length / 2) {
    // Guia renomeada, coluna movida, metade das linhas apagada: melhor não
    // mexer em nada do que zerar a loja por engano.
    throw new PlanilhaQuebrada(`Só encontrei ${achadas} das ${ligados.length} peças na guia Estoque.`);
  }

  // ── Cor nova ──────────────────────────────────────────────────────────
  const conhecidas = new Set(ligados.map(chaveDe));
  const modelos = new Set(ligados.map((p) => chave(p.planilhaPeca ?? "")));
  const novas: string[] = [];
  const situacaoNova = new Map<string, string>();
  for (const [k, l] of linhas) {
    if (conhecidas.has(k) || repetidas.has(k)) continue;
    if (foraDoSite(l.nome)) {
      situacaoNova.set(k, "Fora do site");
    } else if (!l.nome.trim()) {
      situacaoNova.set(k, "Escreva o nome no site");
    } else if (!modelos.has(chave(l.peca))) {
      situacaoNova.set(k, "Modelo novo: cadastre no painel do site");
    } else if (linkAberto) {
      situacaoNova.set(k, "Esperando fechar o link da planilha");
    } else {
      const visto = `${k}|${chave(l.nome)}`;
      novas.push(visto);
      // Pela guia Peças novas a pessoa já confirmou. Fora dela, só cadastra
      // na segunda vez que vê igual, para não pegar alguém no meio da digitação.
      const pode = retrato.motivo === "cadastro" || (retrato.motivo !== "edicao" && estado.novas.includes(visto));
      if (!pode) {
        situacaoNova.set(k, "Cadastrando no site");
        continue;
      }
      const criado = await cadastrarCor(l, ligados);
      if ("erro" in criado) {
        situacaoNova.set(k, criado.erro);
        avisos.push(`${l.peca} ${l.cor}: ${criado.erro}.`);
        continue;
      }
      mudancas.push(`${criado.nome} cadastrada. Falta a foto para aparecer na loja.`);
      emails.push({
        chave: `foto:${k}`,
        assunto: `Falta a foto: ${criado.nome}`,
        titulo: "Peça nova cadastrada",
        html: `<p style="font-size:15px;line-height:1.6;color:#121212;"><strong>${esc(criado.nome)}</strong> entrou pela planilha. Preço, estoque, tecido, medidas e texto já estão no site.</p>
          <p style="font-size:15px;line-height:1.6;color:#55534e;">Só falta a foto. Assim que a primeira foto for enviada, a peça aparece na loja sozinha.</p>
          ${emailButton("Enviar as fotos", `${SITE}/admin/produtos/${criado.id}`)}`,
      });
    }
  }
  if (mudancas.length > 0) ligados = await produtosLigados();

  // ── Estoque e preço ───────────────────────────────────────────────────
  const lancadas = new Map(retrato.vendas.map((v) => [v.id, v.qtd]));
  const retidos: EstadoPlanilha["retidos"] = [];
  const cancelar: string[] = [];

  await db.transaction(async (tx) => {
    // Uma conversa por vez, e nunca ao mesmo tempo que uma baixa de venda.
    await tx.execute(sql`select pg_advisory_xact_lock(740044)`);
    const ids = ligados.map((p) => p.id);
    const atuais = ids.length
      ? await tx
          .select({ id: productVariants.id, productId: productVariants.productId, size: productVariants.size, stock: productVariants.stock })
          .from(productVariants)
          .where(inArray(productVariants.productId, ids))
          .orderBy(asc(productVariants.id))
          .for("update")
      : [];

    if (lancadas.size > 0) {
      await tx
        .update(orderItems)
        .set({ planilhaEm: agora })
        .where(and(inArray(orderItems.id, [...lancadas.keys()]), isNull(orderItems.planilhaEm)));
    }

    const semLancar = new Map<string, number>();
    for (const r of await tx
      .select({ v: orderItems.productVariantId, n: sql<number>`sum(${orderItems.quantity} - ${orderItems.aBuscar})::int` })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(naoLancadas(ligacao.inicioEm))
      .groupBy(orderItems.productVariantId)) {
      if (r.v) semLancar.set(r.v, r.n);
    }
    const aDevolver = new Map<string, number>();
    for (const i of await tx
      .select({ id: orderItems.id, v: orderItems.productVariantId, q: orderItems.quantity, b: orderItems.aBuscar })
      .from(orderItems)
      .where(and(eq(orderItems.planilhaCancelar, true), isNotNull(orderItems.planilhaEm)))) {
      // Linha que alguém já apagou ou zerou lá não precisa de nada.
      if (!lancadas.get(i.id)) continue;
      cancelar.push(i.id);
      if (i.v) aDevolver.set(i.v, (aDevolver.get(i.v) ?? 0) + i.q - i.b);
    }

    for (const p of ligados) {
      const k = chaveDe(p);
      const l = linhas.get(k);
      if (repetidas.has(k)) continue;
      if (!l) {
        avisos.push(`${p.name} não está mais na guia Estoque. No site ela continua como estava.`);
        continue;
      }
      for (const t of TAMANHOS_PLANILHA) {
        const restou = l.restou[t];
        const v = atuais.find((x) => x.productId === p.id && x.size.trim().toUpperCase() === t);
        if (restou === null || restou === undefined || !Number.isFinite(restou)) {
          if (v) avisos.push(`${l.peca} ${l.cor} ${t}: a quantidade está vazia ou com erro na planilha.`);
          continue;
        }
        if (!v) {
          // Tamanho que a peça não tinha e agora tem.
          if (restou > 0) {
            await tx.insert(productVariants).values({ productId: p.id, size: t, stock: Math.round(restou) }).onConflictDoNothing();
            mudancas.push(`${p.name} ${t}: tamanho novo, com ${Math.round(restou)}.`);
          }
          continue;
        }
        const novo = estoqueDoSite(restou, semLancar.get(v.id) ?? 0, aDevolver.get(v.id) ?? 0);
        if (novo === v.stock) continue;
        await tx.update(productVariants).set({ stock: novo, updatedAt: agora }).where(eq(productVariants.id, v.id));
        mudancas.push(`${p.name} ${t}: estoque de ${v.stock} para ${novo}.`);
      }
    }

    // Preço é do modelo e vale para todas as cores.
    for (const pr of retrato.precos) {
      const pecas = ligados.filter((p) => chave(p.planilhaPeca ?? "") === chave(pr.peca));
      if (pecas.length === 0) continue;
      const cents = (v: number | null) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 100));
      const novo = cents(pr.preco);
      const diferentes = pecas.filter((p) => p.priceCents !== novo);
      if (diferentes.length === 0) continue;
      const de = diferentes[0].priceCents;
      if (linkAberto) {
        retidos.push({ peca: pr.peca, de, para: novo ?? 0, motivo: "a planilha está aberta para qualquer pessoa com o link" });
        continue;
      }
      const d = decidirPreco(de, novo, cents(pr.minimo));
      if (d.tipo === "reter") {
        retidos.push({ peca: pr.peca, de, para: novo ?? 0, motivo: d.motivo });
      } else if (d.tipo === "aplicar" && novo !== null) {
        await tx.update(products).set({ priceCents: novo, updatedAt: agora }).where(inArray(products.id, diferentes.map((p) => p.id)));
        mudancas.push(`${pr.peca}: preço de ${money(de)} para ${money(novo)}.`);
      }
    }
  });

  if (linkAberto) {
    avisos.unshift("A planilha está aberta para qualquer pessoa com o link. Enquanto estiver assim, o site atualiza só o estoque.");
  }
  // Só avisa do preço no relógio: na edição a pessoa ainda pode estar digitando.
  if (retrato.motivo !== "edicao" && !linkAberto) {
    for (const r of retidos) {
      emails.push({
        chave: `preco:${chave(r.peca)}:${r.para}`,
        assunto: `Confira o preço da ${r.peca}`,
        titulo: "Preço esperando conferência",
        html: `<p style="font-size:15px;line-height:1.6;color:#121212;">Na planilha, a <strong>${esc(r.peca)}</strong> está por <strong>${money(r.para)}</strong>. No site continua por ${money(r.de)}, porque ${esc(r.motivo)}.</p>
          <p style="font-size:15px;line-height:1.6;color:#55534e;">Se foi engano, corrija na planilha. Se está certo, confirme no painel.</p>
          ${emailButton("Conferir", `${SITE}/admin/planilha`)}`,
      });
    }
  }

  // ── Resposta ──────────────────────────────────────────────────────────
  const { vendas, semLinha } = await vendasParaLancar(ligacao.inicioEm);
  for (const n of semLinha) avisos.push(`${n} vendeu no site, mas não tem linha na planilha. Lance à mão.`);

  const depois = mudancas.length > 0 ? await produtosLigados() : ligados;
  const situacao = [...linhas.entries()].map(([k, l]) => {
    const p = depois.find((x) => chaveDe(x) === k);
    const texto = repetidas.has(k)
      ? "Linha repetida"
      : !p
        ? (situacaoNova.get(k) ?? "")
        : p.images.length === 0
          ? "Falta a foto"
          : !p.active || !p.collection.active
            ? "Desativada no painel"
            : p.priceCents <= 0
              ? "Falta o preço"
              : "No ar";
    return { peca: l.peca, cor: l.cor, texto };
  });

  const paraEnviar = emails.filter((e) => !estado.avisados.includes(e.chave));
  const quando = agora.toISOString();
  await db
    .update(planilhaLigacao)
    .set({
      ultimaEm: agora,
      linkAberto,
      estado: {
        mudancas: [...mudancas.map((texto) => ({ quando, texto })), ...estado.mudancas].slice(0, 80),
        retidos,
        avisos: [...new Set(avisos)].slice(0, 30),
        novas,
        avisados: [...paraEnviar.map((e) => e.chave), ...estado.avisados].slice(0, 200),
      },
    })
    .where(eq(planilhaLigacao.id, 1));

  if (paraEnviar.length > 0) {
    const para = await emailsDaEquipe();
    for (const e of paraEnviar) {
      if (para.length > 0) await sendEmail({ to: para, subject: e.assunto, html: emailShell(e.titulo, e.html) }).catch(() => false);
    }
  }

  return { resposta: { ok: true, vendas, cancelar, situacao }, mudou: mudancas.length > 0 };
}

async function vendasParaLancar(desde: Date) {
  const itens = await db
    .select({
      id: orderItems.id,
      orderId: orderItems.orderId,
      nome: orderItems.productName,
      tamanho: orderItems.size,
      qtd: orderItems.quantity,
      preco: orderItems.unitPriceCents,
      buscar: orderItems.aBuscar,
      lancar: sql<boolean>`${orderItems.planilhaEm} is null and not ${orderItems.planilhaCancelar}`,
      numero: orders.orderNumber,
      pagoEm: orders.paidAt,
      desconto: orders.discountCents,
      peca: products.planilhaPeca,
      cor: products.planilhaCor,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .leftJoin(products, eq(products.id, orderItems.productId))
    .where(
      inArray(
        orderItems.orderId,
        db.select({ id: orderItems.orderId }).from(orderItems).innerJoin(orders, eq(orders.id, orderItems.orderId)).where(naoLancadas(desde)),
      ),
    )
    .orderBy(asc(orders.orderNumber), asc(orderItems.id));

  const porPedido = new Map<string, typeof itens>();
  for (const i of itens) porPedido.set(i.orderId, [...(porPedido.get(i.orderId) ?? []), i]);

  const vendas: RespostaPlanilha["vendas"] = [];
  const semLinha: string[] = [];
  for (const grupo of porPedido.values()) {
    const partes = dividirDesconto(grupo.map((i) => i.preco * i.qtd), grupo[0].desconto);
    grupo.forEach((i, n) => {
      if (!i.lancar) return;
      if (!i.peca || !i.cor) {
        semLinha.push(`${i.nome} (${i.tamanho}), pedido #${i.numero},`);
        return;
      }
      vendas.push({
        id: i.id,
        data: isoDay(i.pagoEm ?? new Date()),
        pedido: `Site #${i.numero}`,
        peca: i.peca,
        cor: i.cor,
        tamanho: i.tamanho,
        qtd: i.qtd,
        preco: i.preco / 100,
        desconto: partes[n] / 100,
        buscar: i.buscar,
      });
    });
  }
  return { vendas: vendas.slice(0, 100), semLinha };
}

/** Cria a cor nova copiando tudo do modelo. Sem foto, ela não aparece na loja. */
async function cadastrarCor(
  l: Retrato["estoque"][number],
  ligados: Ligado[],
): Promise<{ id: string; nome: string } | { erro: string }> {
  const irmas = ligados.filter((p) => chave(p.planilhaPeca ?? "") === chave(l.peca));
  const irma = irmas.find((p) => p.active && p.images.length > 0) ?? irmas[0];
  const textos = textosDaCorNova(irma, l.nome);
  const existe = await db.query.products.findFirst({ where: eq(products.slug, textos.slug), columns: { id: true } });
  if (existe) return { erro: "Já existe no site uma peça com esse nome" };

  // Tamanhos que o modelo costuma ter, mais os que já chegaram.
  const contagem = new Map<string, number>();
  for (const p of irmas) for (const v of p.variants) contagem.set(v.size, (contagem.get(v.size) ?? 0) + 1);
  const tamanhos = new Set([...contagem].filter(([, n]) => n >= irmas.length / 2).map(([t]) => t));
  for (const t of TAMANHOS_PLANILHA) if ((l.restou[t] ?? 0) > 0) tamanhos.add(t);

  const mesmaCor = ligados.find((p) => chave(p.planilhaCor ?? "") === chave(l.cor) && p.colorHex);
  const id = await db.transaction(async (tx) => {
    const [novo] = await tx
      .insert(products)
      .values({
        ...textos,
        collectionId: irma.collectionId,
        category: irma.category,
        priceCents: irma.priceCents,
        ncm: irma.ncm,
        weightGrams: irma.weightGrams,
        lengthCm: irma.lengthCm,
        widthCm: irma.widthCm,
        heightCm: irma.heightCm,
        custoCents: irma.custoCents,
        fabric: irma.fabric,
        colorGroup: irma.colorGroup,
        colorName: l.nome.trim(),
        colorHex: hexDaCor(l.nome) || mesmaCor?.colorHex || hexDaCor(l.cor),
        planilhaPeca: l.peca.trim(),
        planilhaCor: l.cor.trim(),
      })
      .returning({ id: products.id });
    await tx.insert(productVariants).values([...tamanhos].map((size) => ({ productId: novo.id, size, stock: 0 })));
    const guia = await tx.query.produtoGuia.findFirst({ where: eq(produtoGuia.productId, irma.id) });
    if (guia) await tx.insert(produtoGuia).values({ productId: novo.id, guiaId: guia.guiaId });
    return novo.id;
  });
  return { id, nome: textos.name };
}

/** Aplica um preço que estava esperando. Usado pelo botão do painel. */
export async function aplicarPrecoRetido(peca: string): Promise<{ de: number; para: number } | null> {
  const l = await lerLigacao();
  const r = l?.estado.retidos.find((x) => chave(x.peca) === chave(peca));
  if (!l || !r || r.para <= 0 || l.linkAberto) return null;
  const ligados = await produtosLigados();
  const ids = ligados.filter((p) => chave(p.planilhaPeca ?? "") === chave(peca)).map((p) => p.id);
  if (ids.length === 0) return null;
  await db.update(products).set({ priceCents: r.para, updatedAt: new Date() }).where(inArray(products.id, ids));
  await db
    .update(planilhaLigacao)
    .set({
      estado: {
        ...l.estado,
        retidos: l.estado.retidos.filter((x) => x !== r),
        mudancas: [
          { quando: new Date().toISOString(), texto: `${r.peca}: preço de ${money(r.de)} para ${money(r.para)}, confirmado no painel.` },
          ...l.estado.mudancas,
        ].slice(0, 80),
      },
    })
    .where(eq(planilhaLigacao.id, 1));
  return { de: r.de, para: r.para };
}

/** Peças cadastradas pela planilha que ainda esperam foto. */
export async function pecasSemFoto() {
  return (await produtosLigados()).filter((p) => p.images.length === 0).map((p) => ({ id: p.id, nome: p.name }));
}

/** Horas desde a última conversa, ou null se a ligação ainda não existe. */
export async function horasSemConversa(): Promise<number | null> {
  const l = await lerLigacao();
  if (!l?.ultimaEm) return null;
  return (Date.now() - l.ultimaEm.getTime()) / 3_600_000;
}
