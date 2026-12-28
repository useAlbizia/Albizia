// Regra única de quanto dá para vender de cada tamanho e em quanto tempo sai.
//
// Com a venda sem estoque ligada (Painel > Conteúdo > Estoque), a contagem
// deixa de travar a compra: a equipe busca a peça depois da venda. O que muda
// é o prazo. Peça em mãos é pronta entrega; passou do que existe, o pedido
// inteiro sai no prazo maior, porque vai tudo em um envio só. O teto por
// tamanho continua existindo para um pedido fora do comum passar antes por uma
// conversa. Arquivo sem banco: serve à loja e ao servidor.

/** Máximo de peças do mesmo tamanho em um pedido, na venda sem estoque. */
export const MAXIMO_POR_TAMANHO = 10;

export function estoqueNaLoja(estoque: number, venderSemEstoque: boolean): number {
  return venderSemEstoque ? MAXIMO_POR_TAMANHO : estoque;
}

/** Quantas peças saem já. Acima do teto de um pedido o número não interessa. */
export function prontaEntrega(estoque: number): number {
  return Math.min(MAXIMO_POR_TAMANHO, Math.max(0, estoque));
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

/** Dias úteis entre o pagamento e a postagem, nos dois casos. */
export type DiasDePostagem = {
  /** Todas as peças do pedido estão em mãos. */
  pronta: number;
  /** Falta alguma. */
  completo: number;
};

type LinhaPrazo = { quantity: number; pronta: number };

export function tudoPronto(linhas: LinhaPrazo[]): boolean {
  return linhas.every((l) => l.quantity <= l.pronta);
}

/** O prazo de postagem do pedido: basta uma peça faltar para valer o maior. */
export function diasDePostagem(linhas: LinhaPrazo[], dias: DiasDePostagem): number {
  // O maior nunca pode ser menor que o da pronta entrega (painel mal preenchido).
  return tudoPronto(linhas) ? dias.pronta : Math.max(dias.pronta, dias.completo);
}

function postagem(dias: number): string {
  if (dias <= 0) return "Postagem no mesmo dia da confirmação do pagamento.";
  return `Postagem em até ${dias} ${dias === 1 ? "dia útil" : "dias úteis"} após o pagamento.`;
}

export type MensagemPrazo = { pronta: boolean; titulo: string; texto: string };

/** O que a página da peça diz para o tamanho e a quantidade escolhidos. */
export function mensagemDaPeca(quantidade: number, pronta: number, dias: DiasDePostagem): MensagemPrazo {
  if (quantidade <= pronta) {
    return { pronta: true, titulo: "Pronta entrega", texto: postagem(dias.pronta) };
  }
  const maior = postagem(Math.max(dias.pronta, dias.completo));
  if (pronta <= 0) return { pronta: false, titulo: "Disponível", texto: maior };
  return {
    pronta: false,
    titulo: `${pronta} ${pronta === 1 ? "peça" : "peças"} a pronta entrega`,
    texto: `Com ${quantidade}, preparamos o pedido completo e enviamos tudo junto. ${maior}`,
  };
}

/** O que o carrinho e o checkout dizem sobre o pedido inteiro. */
export function mensagemDoPedido(linhas: LinhaPrazo[], dias: DiasDePostagem): MensagemPrazo {
  if (tudoPronto(linhas)) return { pronta: true, titulo: "Pronta entrega", texto: postagem(dias.pronta) };
  const texto = postagem(Math.max(dias.pronta, dias.completo));
  const total = linhas.reduce((n, l) => n + l.quantity, 0);
  return {
    pronta: false,
    titulo: total > 1 ? "Pedido completo, em um envio só" : "Disponível",
    texto,
  };
}
