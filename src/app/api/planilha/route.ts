import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { registrarErro } from "@/lib/erros";
import { ligacaoDaChave, PlanilhaQuebrada, receberRetrato, retratoSchema } from "@/lib/planilha";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

// A planilha da equipe fala com o site por aqui (ver lib/planilha.ts). Só
// entra quem tem a chave gerada em Painel > Planilha.
export async function POST(request: NextRequest) {
  const recebida = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const ligacao = await ligacaoDaChave(recebida);
  if (!ligacao) return NextResponse.json({ error: "chave inválida" }, { status: 401 });

  const texto = await request.text();
  if (texto.length > 600_000) return NextResponse.json({ error: "retrato grande demais" }, { status: 413 });
  let corpo: unknown;
  try {
    corpo = JSON.parse(texto);
  } catch {
    return NextResponse.json({ error: "retrato inválido" }, { status: 400 });
  }
  const retrato = retratoSchema.safeParse(corpo);
  if (!retrato.success) return NextResponse.json({ error: "retrato inválido" }, { status: 400 });
  if (retrato.data.planilhaId !== ligacao.planilhaId) {
    return NextResponse.json({ error: "esta não é a planilha ligada ao site" }, { status: 409 });
  }

  try {
    const { resposta, mudou } = await receberRetrato(retrato.data, ligacao);
    // A próxima visita a qualquer página já vê o que mudou.
    if (mudou) revalidatePath("/", "layout");
    return NextResponse.json(resposta);
  } catch (err) {
    const quebrada = err instanceof PlanilhaQuebrada;
    await registrarErro({
      origem: "servidor",
      area: "estoque",
      gravidade: "alta",
      caminho: "POST /api/planilha",
      mensagem: quebrada
        ? `A planilha mudou de formato e o site parou de ler. ${err.message} Nada foi alterado na loja.`
        : `Não consegui aplicar a planilha no site: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500),
      detalhe: err instanceof Error ? (err.stack ?? "") : "",
    });
    return NextResponse.json({ error: quebrada ? err.message : "falha ao aplicar" }, { status: quebrada ? 422 : 500 });
  }
}
