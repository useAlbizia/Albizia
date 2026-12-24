/**
 * Bloqueio temporário da aba Lançamentos do painel.
 *
 * Com `true`, a aba mostra só o aviso de manutenção e nenhum lançamento pode
 * ser criado, pago, aprovado, alterado ou excluído. Nada é apagado: para
 * liberar, troque para `false` e tudo volta como estava.
 */
export const LANCAMENTOS_EM_MANUTENCAO: boolean = true;

export const AVISO_MANUTENCAO = "Funcionalidade em manutenção. Aguarde.";
