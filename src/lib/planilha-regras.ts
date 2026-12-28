// Regras da ligação com a planilha, sem banco: o que entra, o que fica
// esperando e o que é ignorado. Ver lib/planilha.ts para o resto.

export const TAMANHOS_PLANILHA = ["P", "M", "G", "GG", "XG"] as const;

/** Mudança de preço acima disto espera alguém confirmar no painel. */
export const VARIACAO_MAXIMA = 0.3;

/** "Azul  Bebê" e "azul bebe" são a mesma coisa. */
export function chave(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export const chaveDaLinha = (peca: string, cor: string) => `${chave(peca)}|${chave(cor)}`;

export function slugDe(texto: string): string {
  return chave(texto)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Quem escreve isto na coluna "Nome no site" quer a peça fora da loja. */
export function foraDoSite(nome: string): boolean {
  return /^(nao esta no site|fora do site|-)$/.test(chave(nome));
}

export type DecisaoPreco = { tipo: "igual" } | { tipo: "aplicar" } | { tipo: "reter"; motivo: string };

/** Vale mudar o preço sozinho? `null` = célula vazia ou com erro. */
export function decidirPreco(atualCents: number, novoCents: number | null, minimoCents: number | null): DecisaoPreco {
  if (novoCents === atualCents) return { tipo: "igual" };
  if (novoCents === null || novoCents <= 0) return { tipo: "reter", motivo: "o preço está vazio ou com erro na planilha" };
  if (minimoCents !== null && novoCents < minimoCents) return { tipo: "reter", motivo: "fica abaixo do preço mínimo e dá prejuízo" };
  if (atualCents > 0 && Math.abs(novoCents - atualCents) / atualCents > VARIACAO_MAXIMA) {
    return { tipo: "reter", motivo: "a mudança é grande demais para entrar sem conferência" };
  }
  return { tipo: "aplicar" };
}

/**
 * O estoque do site a partir do que a planilha diz que restou.
 *
 * `semLancar`: vendas do site que a planilha ainda não tem. `aDevolver`:
 * vendas canceladas que a planilha ainda não zerou. Estoque negativo na
 * planilha (venderam sem ter) vale zero para a loja.
 */
export function estoqueDoSite(restou: number, semLancar: number, aDevolver: number): number {
  return Math.max(0, Math.round(restou) + aDevolver - semLancar);
}

/** Desconto do pedido dividido entre as linhas, sem perder centavo. */
export function dividirDesconto(linhas: number[], desconto: number): number[] {
  const total = linhas.reduce((a, b) => a + b, 0);
  if (total <= 0 || desconto <= 0) return linhas.map(() => 0);
  let resta = Math.min(desconto, total);
  return linhas.map((v, i) => {
    const parte = i === linhas.length - 1 ? resta : Math.min(resta, Math.round((desconto * v) / total));
    resta -= parte;
    return parte;
  });
}

type Irma = { name: string; slug: string; colorName: string; description: string };

/** Nome, endereço e texto da cor nova, copiando o jeito de uma cor que já existe. */
export function textosDaCorNova(irma: Irma, nome: string): { name: string; slug: string; description: string } {
  const cor = nome.trim();
  const tira = (texto: string, fim: string) =>
    fim && texto.toLowerCase().endsWith(fim.toLowerCase()) ? texto.slice(0, -fim.length).trim() : texto.trim();
  const modelo = tira(irma.name, irma.colorName);
  const base = tira(irma.slug, slugDe(irma.colorName)).replace(/-+$/, "") || slugDe(modelo);
  const trecho = `na cor ${irma.colorName.toLowerCase()}`;
  const description = irma.description.toLowerCase().includes(trecho)
    ? irma.description.replace(new RegExp(trecho.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), `na cor ${cor.toLowerCase()}`)
    : `${modelo} na cor ${cor.toLowerCase()}.`;
  return { name: `${modelo} ${cor}`, slug: `${base}-${slugDe(cor)}`, description };
}

const HEX: Record<string, string> = {
  preto: "#1c1c1c", preta: "#1c1c1c", branco: "#e3dfdc", branca: "#e3dfdc", cinza: "#6b6970", grafite: "#4a4a4c",
  "cinza claro": "#b0b3b7", azul: "#2b3350", "azul escuro": "#2b3048", "azul bebe": "#a9bccd", verde: "#4d5a44",
  "verde militar": "#5a5646", "verde musgo": "#54533f", "verde claro": "#a3b18f", oliva: "#5c5746", bege: "#c9b49c",
  areia: "#c9b49c", caramelo: "#996848", marrom: "#6f5444", taupe: "#89746d", vinho: "#5f2530", vermelho: "#8c2b2b",
  "off white": "#ece7dd", rosa: "#cf9fa3", amarelo: "#d3b25c", laranja: "#bf6b3c", roxo: "#4d3a5c", lilas: "#a99bbb",
};
export function hexDaCor(...nomes: string[]): string {
  for (const n of nomes) {
    const h = HEX[chave(n)];
    if (h) return h;
  }
  return "";
}

/** O id da planilha, a partir do link colado ou do próprio id. */
export function idDaPlanilha(texto: string): string | null {
  const t = texto.trim();
  const m = t.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})/) ?? t.match(/^([A-Za-z0-9_-]{20,100})$/);
  return m?.[1] ?? null;
}
