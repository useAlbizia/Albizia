// Regra única de quanto dá para vender de cada tamanho.
//
// Com a venda sem estoque ligada (Painel > Conteúdo > Estoque), a contagem do
// painel deixa de travar a compra: a equipe busca a peça depois da venda. O
// teto por tamanho continua existindo para um pedido fora do comum (dezenas de
// peças) passar antes por uma conversa. Arquivo sem banco: serve à loja e ao
// servidor.

/** Máximo de peças do mesmo tamanho em um pedido, na venda sem estoque. */
export const MAXIMO_POR_TAMANHO = 10;

export function estoqueNaLoja(estoque: number, venderSemEstoque: boolean): number {
  return venderSemEstoque ? MAXIMO_POR_TAMANHO : estoque;
}

/** Aviso para quem tenta passar do máximo que dá para comprar. */
export function avisoMaximo(maximo: number): string {
  if (maximo >= MAXIMO_POR_TAMANHO) {
    return `O máximo é de ${maximo} peças por tamanho. Para quantidade maior, fale com a gente.`;
  }
  return maximo === 1 ? "Só resta 1 peça deste tamanho." : `Só restam ${maximo} peças deste tamanho.`;
}

/** Quantas peças de uma venda não havia no estoque e precisam ser buscadas. */
export function pecasABuscar(estoque: number, vendidas: number): number {
  return Math.max(0, vendidas - Math.max(0, estoque));
}
