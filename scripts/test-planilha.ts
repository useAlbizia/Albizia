// Regras da ligação com a planilha e do prazo de postagem.
// Rodar: npx tsx scripts/test-planilha.ts
import {
  chaveDaLinha, decidirPreco, dividirDesconto, estoqueDoSite, foraDoSite, idDaPlanilha, textosDaCorNova,
} from "../src/lib/planilha-regras";
import { diasDePostagem, mensagemDaPeca, mensagemDoPedido, prontaEntrega } from "../src/lib/estoque";
import { somarDiasUteisIso } from "../src/lib/dias-uteis";

let falhas = 0;
function ok(nome: string, real: unknown, esperado: unknown) {
  const passou = JSON.stringify(real) === JSON.stringify(esperado);
  if (!passou) falhas++;
  console.log(`  ${passou ? "ok  " : "FALHOU"}  ${nome}${passou ? "" : ` (veio ${JSON.stringify(real)}, esperado ${JSON.stringify(esperado)})`}`);
}
const tipo = (a: number, n: number | null, m: number | null) => decidirPreco(a, n, m).tipo;

ok("acento, caixa e espaço não importam", chaveDaLinha("Oversized", "Azul  Bebê"), chaveDaLinha("OVERSIZED ", "azul bebe"));
ok("fora do site", [foraDoSite("Não está no site"), foraDoSite("Preta")], [true, false]);

ok("preço igual", tipo(7999, 7999, 5000), "igual");
ok("preço muda", tipo(7999, 8490, 5000), "aplicar");
ok("preço vazio não zera a peça", tipo(7999, null, 5000), "reter");
ok("preço zero não entra", tipo(7999, 0, null), "reter");
ok("abaixo do mínimo espera", tipo(7999, 7000, 7100), "reter");
ok("799,90 no lugar de 79,99 espera", tipo(7999, 79990, 5000), "reter");

ok("estoque simples", estoqueDoSite(3, 0, 0), 3);
ok("venda do site ainda não lançada desconta", estoqueDoSite(3, 1, 0), 2);
ok("cancelada ainda não zerada devolve", estoqueDoSite(1, 0, 2), 3);
ok("negativo na planilha vale zero", estoqueDoSite(-2, 0, 0), 0);

ok("desconto fecha no centavo", dividirDesconto([7999, 9199, 9199], 1000).reduce((a, b) => a + b, 0), 1000);
ok("sem desconto", dividirDesconto([100, 200], 0), [0, 0]);

ok("cor nova", textosDaCorNova(
  { name: "Egípcia Corte Reto Azul escuro", slug: "egipcia-azul-escuro", colorName: "Azul escuro", description: "Egípcia Corte Reto na cor azul escuro, com nome." }, "Vinho"),
  { name: "Egípcia Corte Reto Vinho", slug: "egipcia-vinho", description: "Egípcia Corte Reto na cor vinho, com nome." });
ok("id pelo link", idDaPlanilha("https://docs.google.com/spreadsheets/d/1na6RH_LbBdiVskWZqvmtp5ylsdjbc/edit?gid=0"), "1na6RH_LbBdiVskWZqvmtp5ylsdjbc");
ok("link errado", idDaPlanilha("https://exemplo.com"), null);

const D = { pronta: 1, completo: 2 };
ok("2 de 2: prazo menor", diasDePostagem([{ quantity: 2, pronta: 2 }], D), 1);
ok("3 de 2: prazo maior", diasDePostagem([{ quantity: 3, pronta: 2 }], D), 2);
ok("uma falta, o pedido todo no maior", diasDePostagem([{ quantity: 1, pronta: 2 }, { quantity: 1, pronta: 0 }], D), 2);
ok("maior nunca é menor", diasDePostagem([{ quantity: 1, pronta: 0 }], { pronta: 3, completo: 1 }), 3);
ok("negativo não é pronta entrega", prontaEntrega(-1), 0);
ok("título com 2", mensagemDaPeca(2, 2, D).titulo, "Pronta entrega");
ok("título com 3 de 2", mensagemDaPeca(3, 2, D).titulo, "2 peças a pronta entrega");
ok("título com zero", mensagemDaPeca(1, 0, D).titulo, "Disponível");
ok("pedido misto", mensagemDoPedido([{ quantity: 1, pronta: 1 }, { quantity: 1, pronta: 0 }], D).pronta, false);
const textos = [mensagemDaPeca(1, 0, D), mensagemDaPeca(3, 2, D), mensagemDoPedido([{ quantity: 3, pronta: 1 }], D)].map((m) => m.titulo + m.texto).join(" ");
ok("nunca cita fornecedor nem encomenda", /fornecedor|encomenda|demanda|esgot|falta/i.test(textos), false);

ok("pula fim de semana e Ano Novo", somarDiasUteisIso("2026-12-31", 1), "2027-01-04");
ok("zero dias é o próprio dia", somarDiasUteisIso("2026-12-28", 0), "2026-12-28");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
