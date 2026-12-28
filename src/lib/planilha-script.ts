import "server-only";

// O programa que mora no Google (Apps Script) e liga a planilha ao site.
//
// Fica num projeto separado da planilha, na conta de quem instala: assim quem
// edita a planilha não vê a chave. O painel troca os três valores de CFG e
// entrega o texto pronto para colar (Painel > Planilha).

const PROGRAMA = String.raw`/**
 * ALBIZIA: liga a planilha ao site.
 * Para instalar: escolha a função "instalar" aqui em cima e toque em Executar.
 * Não compartilhe este projeto: a chave abaixo é secreta.
 */
var CFG = { planilha: '__PLANILHA__', site: '__SITE__', chave: '__CHAVE__' };

var TAMANHOS = ['P', 'M', 'G', 'GG', 'XG'];
var NOVAS = 'Peças novas';
// Colunas da guia Vendas: S = quantas foram buscadas, T = código da venda no site.
var COL_BUSCAR = 19, COL_CODIGO = 20, COL_NO_SITE = 19;

function instalar() {
  var ss = SpreadsheetApp.openById(CFG.planilha);
  var ve = ss.getSheetByName('Vendas');
  if (ve.getMaxColumns() < COL_CODIGO || String(ve.getRange(4, COL_CODIGO).getValue()) !== 'Código do site') {
    ss.copy('ALBIZIA (cópia de antes da ligação com o site)');
  }
  prepararVendas_(ss);
  prepararEstoque_(ss);
  prepararPecasNovas_(ss);
  atualizarTextos_(ss);
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('aoEditar').forSpreadsheet(CFG.planilha).onEdit().create();
  ScriptApp.newTrigger('aCadaCincoMinutos').timeBased().everyMinutes(5).create();
  sincronizar_('instalacao');
  console.log('Pronto: a planilha e o site estão ligados.');
}

/** Roda a cada edição, de qualquer pessoa. */
function aoEditar(e) {
  var guia = e && e.range ? e.range.getSheet().getName() : '';
  if (['Vendas', 'Estoque', 'Preços', 'Custos', NOVAS].indexOf(guia) < 0) return;
  // Várias células seguidas viram uma conversa só: a última edição manda.
  var props = PropertiesService.getScriptProperties();
  var senha = Utilities.getUuid();
  props.setProperty('edicao', senha);
  Utilities.sleep(1500);
  if (props.getProperty('edicao') !== senha) return;
  sincronizar_('edicao');
}

function aCadaCincoMinutos() { sincronizar_('relogio'); }

function sincronizar_(motivo) {
  var trava = LockService.getScriptLock();
  if (!trava.tryLock(40000)) return;
  try {
    var ss = SpreadsheetApp.openById(CFG.planilha);
    if (moverPecasNovas_(ss)) motivo = 'cadastro';
    // Se o site devolver vendas, lança e conversa de novo, para o estoque
    // que ele recebe já contar com elas.
    for (var volta = 0; volta < 3; volta++) {
      SpreadsheetApp.flush();
      var r = enviar_(retrato_(ss, motivo));
      var mexeu = lancarVendas_(ss, r.vendas || []);
      mexeu = zerarCanceladas_(ss, r.cancelar || []) || mexeu;
      pintarSituacao_(ss, r.situacao || []);
      if (!mexeu) break;
    }
    SpreadsheetApp.flush();
  } finally {
    trava.releaseLock();
  }
}

function enviar_(corpo) {
  var r = UrlFetchApp.fetch(CFG.site, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + CFG.chave },
    payload: JSON.stringify(corpo),
    muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) {
    throw new Error('O site respondeu ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  }
  return JSON.parse(r.getContentText());
}

function numero_(v) {
  if (v === '' || v === null) return null;
  return typeof v === 'number' && isFinite(v) ? v : null;
}
function texto_(v) { return String(v === null || v === undefined ? '' : v).trim().slice(0, 80); }
function igual_(a, b) { return limpo_(a) === limpo_(b); }
function limpo_(s) {
  return texto_(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Linhas de peça da guia Estoque: [{linha, peca, cor, nome, valores}]. */
function linhasDoEstoque_(ss) {
  var es = ss.getSheetByName('Estoque');
  var v = es.getDataRange().getValues();
  var topo = -1;
  for (var i = 0; i < v.length && topo < 0; i++) if (texto_(v[i][1]) === 'Peça' && texto_(v[i][2]) === 'Cor') topo = i;
  if (topo < 0) throw new Error('Não achei os títulos Peça e Cor na guia Estoque.');
  var linhas = [];
  for (var r = topo + 1; r < v.length; r++) {
    if (texto_(v[r][0]) === 'TOTAL') break;
    if (!texto_(v[r][1])) continue;
    linhas.push({ linha: r + 1, peca: texto_(v[r][1]), cor: texto_(v[r][2]), nome: texto_(v[r][3]), valores: v[r] });
  }
  return linhas;
}

function retrato_(ss, motivo) {
  var estoque = linhasDoEstoque_(ss).map(function (l) {
    var restou = {};
    // Colunas J a N: o que restou de cada tamanho.
    TAMANHOS.forEach(function (t, i) { restou[t] = numero_(l.valores[9 + i]); });
    return { peca: l.peca, cor: l.cor, nome: l.nome, restou: restou };
  });

  var precos = [];
  ss.getSheetByName('Preços').getDataRange().getValues().forEach(function (v) {
    // Só o preço de uma peça: os kits não estão no site.
    if (v[1] === 1 && texto_(v[0])) precos.push({ peca: texto_(v[0]), preco: numero_(v[5]), minimo: numero_(v[10]) });
  });

  var ve = ss.getSheetByName('Vendas');
  var n = ve.getLastRow() - 4;
  var vendas = [];
  if (n > 0) {
    ve.getRange(5, 7, n, COL_CODIGO - 6).getValues().forEach(function (v) {
      var id = texto_(v[COL_CODIGO - 7]);
      if (/^[0-9a-f-]{36}$/i.test(id)) vendas.push({ id: id, qtd: numero_(v[0]) || 0 });
    });
  }
  return { planilhaId: CFG.planilha, motivo: motivo, estoque: estoque, precos: precos, vendas: vendas };
}

function lancarVendas_(ss, vendas) {
  if (!vendas.length) return false;
  var ve = ss.getSheetByName('Vendas');
  var fuso = ss.getSpreadsheetTimeZone();
  var mexeu = false;
  vendas.forEach(function (x) {
    var ultima = ve.getLastRow();
    var v = ve.getRange(5, 1, ultima - 4, COL_CODIGO).getValues();
    var livre = -1;
    for (var i = 0; i < v.length; i++) {
      if (texto_(v[i][COL_CODIGO - 1]) === x.id) return; // já está lançada
      var vazia = [0, 1, 3, 4, 5, 6, 7].every(function (c) { return v[i][c] === ''; });
      if (vazia && !texto_(v[i][COL_CODIGO - 1])) { if (livre < 0) livre = i + 5; }
    }
    if (livre < 0) livre = abrirLinhas_(ve, ultima);
    ve.getRange(livre, 1, 1, 9).setValues([[
      Utilities.parseDate(x.data, fuso, 'yyyy-MM-dd'), x.pedido, 'Site', x.peca, x.cor, x.tamanho, x.qtd, x.preco, x.desconto || ''
    ]]);
    ve.getRange(livre, 15, 1, 2).setValues([['Empresa', 'Sim']]);
    ve.getRange(livre, 18).setValue('Lançada pelo site');
    ve.getRange(livre, COL_BUSCAR, 1, 2).setValues([[x.buscar || '', x.id]]);
    mexeu = true;
  });
  return mexeu;
}

/** Acabaram as linhas preparadas: abre mais 50, dentro dos intervalos das fórmulas. */
function abrirLinhas_(ve, ultima) {
  ve.insertRowsBefore(ultima, 50);
  var modelo = ve.getRange(ultima + 50, 1, 1, COL_CODIGO);
  modelo.copyTo(ve.getRange(ultima, 1, 50, COL_CODIGO));
  ve.getRange(ultima, 1, 50, 9).clearContent();
  ve.getRange(ultima, 15, 50, 6).clearContent();
  return ultima;
}

function zerarCanceladas_(ss, ids) {
  if (!ids.length) return false;
  var ve = ss.getSheetByName('Vendas');
  var v = ve.getRange(5, 1, ve.getLastRow() - 4, COL_CODIGO).getValues();
  var mexeu = false;
  v.forEach(function (l, i) {
    if (ids.indexOf(texto_(l[COL_CODIGO - 1])) < 0 || !l[6]) return;
    ve.getRange(i + 5, 7).setValue(0);
    ve.getRange(i + 5, 9).clearContent();
    ve.getRange(i + 5, 18, 1, 2).setValues([['Pedido cancelado', '']]);
    mexeu = true;
  });
  return mexeu;
}

/** Mostra na planilha como cada peça está no site. */
function pintarSituacao_(ss, situacao) {
  var es = ss.getSheetByName('Estoque');
  var de = {};
  situacao.forEach(function (s) { de[limpo_(s.peca) + '|' + limpo_(s.cor)] = s.texto; });
  linhasDoEstoque_(ss).forEach(function (l) {
    var t = de[limpo_(l.peca) + '|' + limpo_(l.cor)];
    if (t === undefined || texto_(l.valores[COL_NO_SITE - 1]) === t) return;
    es.getRange(l.linha, COL_NO_SITE).setValue(t).setBackground(corDa_(t));
  });
  var nv = ss.getSheetByName(NOVAS);
  if (!nv || nv.getLastRow() < 5) return;
  nv.getRange(5, 1, nv.getLastRow() - 4, 10).getValues().forEach(function (v, i) {
    if (texto_(v[9]).indexOf('Adicionada') !== 0) return;
    var t = de[limpo_(v[0]) + '|' + limpo_(v[1])];
    if (t === undefined) return;
    var novo = 'Adicionada. ' + t;
    if (texto_(v[9]) !== novo) nv.getRange(i + 5, 10).setValue(novo).setBackground(corDa_(t));
  });
}
function corDa_(t) { return t === 'No ar' ? '#E2EFDA' : t === 'Fora do site' ? '#F7F4EE' : '#FFF2CC'; }

/** Linhas marcadas em "Peças novas" viram linhas da guia Estoque. */
function moverPecasNovas_(ss) {
  var nv = ss.getSheetByName(NOVAS);
  if (!nv || nv.getLastRow() < 5) return false;
  var moveu = false;
  nv.getRange(5, 1, nv.getLastRow() - 4, 10).getValues().forEach(function (v, i) {
    if (v[8] !== true || texto_(v[9]).indexOf('Adicionada') === 0) return;
    var dizer = function (t) { if (texto_(v[9]) !== t) nv.getRange(i + 5, 10).setValue(t).setBackground('#FFF2CC'); };
    var peca = texto_(v[0]), cor = texto_(v[1]), nome = texto_(v[2]);
    if (!peca || !cor || !nome) return dizer('Preencha a peça, a cor e o nome no site');
    var grupo = linhasDoEstoque_(ss).filter(function (l) { return igual_(l.peca, peca); });
    if (!grupo.length) return dizer('Modelo novo: cadastre no painel do site');
    if (grupo.some(function (l) { return igual_(l.cor, cor); })) return dizer('Essa cor já está na guia Estoque');
    var es = ss.getSheetByName('Estoque');
    // Entra antes da última do grupo, para caber em todas as somas.
    var linha = grupo[grupo.length - 1].linha;
    es.insertRowBefore(linha);
    es.getRange(linha + 1, 1, 1, COL_NO_SITE).copyTo(es.getRange(linha, 1));
    es.setRowHeight(linha, 42);
    es.getRange(linha, 1).clearContent();
    es.getRange(linha, 2, 1, 8).setValues([[grupo[0].peca, cor, nome].concat(
      TAMANHOS.map(function (t, k) { return numero_(v[3 + k]) || 0; })
    )]);
    es.getRange(linha, COL_NO_SITE).setValue('Cadastrando no site').setBackground('#FFF2CC');
    nv.getRange(i + 5, 10).setValue('Adicionada. Cadastrando no site').setBackground('#FFF2CC');
    moveu = true;
  });
  if (moveu) listaDeCores_(ss);
  return moveu;
}

function listaDeCores_(ss) {
  var cores = {};
  linhasDoEstoque_(ss).forEach(function (l) { cores[l.cor] = true; });
  var ve = ss.getSheetByName('Vendas');
  var regra = SpreadsheetApp.newDataValidation().requireValueInList(Object.keys(cores).sort(), true).setAllowInvalid(true).build();
  ve.getRange(5, 5, ve.getLastRow() - 4, 1).setDataValidation(regra);
}

// ------------------------------------------------------------ preparação

function prepararVendas_(ss) {
  var ve = ss.getSheetByName('Vendas');
  if (ve.getMaxColumns() < COL_CODIGO) ve.insertColumnsAfter(ve.getMaxColumns(), COL_CODIGO - ve.getMaxColumns());
  ve.getRange(4, 18).copyTo(ve.getRange(4, COL_BUSCAR, 1, 2));
  ve.getRange(4, COL_BUSCAR, 1, 2).setValues([['Buscadas no fornecedor', 'Código do site']]).setBackground('#E4DCCB');
  var n = ve.getLastRow() - 4;
  ve.getRange(5, 18, n, 1).copyTo(ve.getRange(5, COL_BUSCAR, n, 2), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  ve.getRange(5, COL_BUSCAR, n, 2).setBackground(null);
  ve.setColumnWidth(COL_BUSCAR, 110);
  ve.hideColumns(COL_CODIGO);
}

function prepararEstoque_(ss) {
  var es = ss.getSheetByName('Estoque');
  if (es.getMaxColumns() < COL_NO_SITE) es.insertColumnsAfter(es.getMaxColumns(), COL_NO_SITE - es.getMaxColumns());
  es.getRange(5, 18).copyTo(es.getRange(5, COL_NO_SITE));
  es.getRange(5, COL_NO_SITE).setValue('No site');
  es.setColumnWidth(COL_NO_SITE, 170);
  linhasDoEstoque_(ss).forEach(function (l) {
    es.getRange(l.linha, 4).copyTo(es.getRange(l.linha, COL_NO_SITE), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    // Peça vendida no site e buscada no fornecedor nunca saiu do estoque:
    // a conta do que restou devolve essas.
    var faixa = es.getRange(l.linha, 10, 1, 5);
    var f = faixa.getFormulas()[0];
    var novas = f.map(function (x) {
      if (!x || x.indexOf('$S$') >= 0) return x;
      var i = x.indexOf('SUMIFS(');
      return i < 0 ? x : x + '+' + x.slice(i).replace(/\$G\$/g, '$S$$');
    });
    if (novas.join() !== f.join()) faixa.setFormulas([novas]);
  });
}

function prepararPecasNovas_(ss) {
  if (ss.getSheetByName(NOVAS)) return;
  var nv = ss.insertSheet(NOVAS, ss.getSheetByName('Estoque').getIndex());
  nv.setHiddenGridlines(true).setTabColor('#B8860B');
  var larguras = [150, 150, 170, 55, 55, 55, 55, 55, 110, 330];
  if (nv.getMaxColumns() > 10) nv.deleteColumns(11, nv.getMaxColumns() - 10);
  if (nv.getMaxRows() > 64) nv.deleteRows(65, nv.getMaxRows() - 64);
  larguras.forEach(function (l, i) { nv.setColumnWidth(i + 1, l); });
  nv.getRange(1, 1, 64, 10).setFontFamily('Montserrat').setFontSize(10).setVerticalAlignment('middle').setWrap(true);
  nv.getRange('A1:J1').merge().setValue('Peças novas').setBackground('#161514').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(16);
  nv.getRange('A2:J2').merge().setBackground('#F7F4EE').setValue(
    'Cor nova de um modelo que já existe: preencha a linha e marque a caixa. Ela vai para a guia Estoque, o site cadastra e avisa por e-mail que falta a foto.');
  nv.setRowHeight(1, 36).setRowHeight(2, 40).setRowHeight(3, 8).setRowHeight(4, 34);
  nv.getRange('A4:J4').setValues([['Peça', 'Cor', 'Nome no site', 'P', 'M', 'G', 'GG', 'XG', 'Pode cadastrar', 'Situação']])
    .setBackground('#FFF2CC').setFontWeight('bold').setHorizontalAlignment('center');
  nv.getRange('J4').setBackground('#E4DCCB');
  nv.getRange('A4:J64').setBorder(true, true, true, true, true, true, '#D9D3C7', SpreadsheetApp.BorderStyle.SOLID);
  nv.getRange('A5:I64').setBackground('#FFF2CC');
  nv.getRange('D5:I64').setHorizontalAlignment('center');
  nv.getRange('I5:I64').insertCheckboxes();
  var modelos = {};
  linhasDoEstoque_(ss).forEach(function (l) { modelos[l.peca] = true; });
  nv.getRange('A5:A64').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(Object.keys(modelos), true).setAllowInvalid(true).build());
  nv.setFrozenRows(4);
}

function atualizarTextos_(ss) {
  var trocas = {
    'Vendi uma peça': 'Guia Vendas: preencha uma linha na hora em que vender. O estoque baixa aqui e no site. A venda feita no site entra sozinha.',
    'Quero mudar o preço': 'Guia Preços: troque a coluna amarela PREÇO NO SITE. O site muda junto. Preço abaixo do mínimo ou com mudança grande espera confirmação no painel.',
    'Esta planilha e o site': 'São ligados. O que muda aqui em estoque e preço muda no site em segundos. A venda do site aparece aqui em até 5 minutos.',
    'Estoque': 'Quantas peças restam de cada cor e tamanho. A coluna No site mostra se a peça está no ar ou o que falta.'
  };
  var co = ss.getSheetByName('Como usar');
  co.getRange(1, 1, co.getLastRow(), 2).getValues().forEach(function (v, i) {
    var t = trocas[texto_(v[0])];
    if (t && v[1] !== t) co.getRange(i + 1, 2).setValue(t);
  });
  ss.getSheetByName('Vendas').getRange('A2').setValue(
    'Vendeu no boca a boca? Preencha uma linha, uma por peça, nas colunas amarelas. A venda do site entra sozinha. Total, custo, lucro e estoque saem sozinhos.');
}
`;

export function programaDaPlanilha(v: { planilhaId: string; site: string; chave: string }): string {
  return PROGRAMA.replace("__PLANILHA__", v.planilhaId).replace("__SITE__", v.site).replace("__CHAVE__", v.chave);
}
