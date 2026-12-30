import "server-only";
import { createHash } from "node:crypto";

// Página de resposta da equipe (/resposta/<código>). O código só existe no
// link enviado; aqui fica o resumo dele, que não serve para abrir a página.
// Para fechar o link, basta tirar o resumo desta lista.
const RESUMOS = ["03a03e7399ca3690374f0068f67fadae8961d815f5d26272b888c868a99cc866"];

export function linkDeRespostaVale(codigo: string): boolean {
  if (!/^[0-9a-f]{24}$/.test(codigo)) return false;
  return RESUMOS.includes(createHash("sha256").update(codigo).digest("hex"));
}
