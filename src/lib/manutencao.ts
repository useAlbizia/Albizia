/**
 * Trava temporária da aba Lançamentos do painel, até a tela nova ficar pronta.
 *
 * Com `true`, a aba abre só para consulta e para marcar "Paguei". Nenhum
 * lançamento pode ser criado, aprovado, alterado ou excluído, e pagamento
 * marcado não pode ser desfeito. Nada é apagado: para liberar, troque para
 * `false` e tudo volta como estava.
 */
export const LANCAMENTOS_EM_MANUTENCAO: boolean = true;

export const AVISO_MANUTENCAO = "Relaxa, funcionalidade em desenvolvimento.";
