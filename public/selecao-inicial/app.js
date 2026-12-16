// Seleção inicial: só as posições escolhidas para começar, em 5, 6 e 7 cm,
// com sugestões para as costas. Lê fotos.json: tamanho > coleção > cor > posição > fotos.
// As fotos ficam no Cloudflare R2 (dados.base): mini/ para a grade,
// fotos/ no tamanho original para o visor e o download, zip/ com a cor inteira.
(function () {
  "use strict";

  var VISTAS = [["todas", "Todas"], ["frente", "Frente"], ["ambiente", "Ambiente"], ["dobrada", "Dobrada"], ["costas", "Costas"]];
  var MOVIMENTO = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var dados = null;
  var estado = { tamanho: null, colecao: null, cor: null, vista: "todas" };
  var lista = [];
  var atual = 0;
  var espiao = null;
  var revelar = null;

  var $ = function (id) { return document.getElementById(id); };

  function mb(bytes) {
    return (bytes / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: bytes < 1e7 ? 1 : 0 }) + " MB";
  }

  function url(tipo, arq) { return dados.base + tipo + "/" + arq; }

  function nomeArquivo(f) {
    return "albizia-" + f.v.arq.replace(/^selecao\//, "").replace(/\//g, "-");
  }

  // Cria um elemento: el("p", {class: "x", texto: "oi"}, [filhos])
  function el(tag, attrs, filhos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "texto") n.textContent = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (filhos || []).forEach(function (f) { if (f) n.appendChild(typeof f === "string" ? document.createTextNode(f) : f); });
    return n;
  }

  function icone(caminho) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = caminho;
    return svg;
  }
  var LUPA = '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6"/>';

  function tamanho() { return dados.tamanhos.filter(function (t) { return t.id === estado.tamanho; })[0] || dados.tamanhos[0]; }
  function colecoes() { return tamanho().colecoes; }
  function colecao() { return colecoes().filter(function (c) { return c.id === estado.colecao; })[0]; }
  function cor() { return colecao().cores.filter(function (c) { return c.id === estado.cor; })[0]; }

  // Mostra a imagem com um fade quando ela termina de carregar
  function aparecer(img, alvo) {
    var pronto = function () { img.classList.add("pronta"); if (alvo) alvo.classList.add("carregada"); };
    if (img.complete && img.naturalWidth) pronto();
    else img.addEventListener("load", pronto, { once: true });
  }

  // ---------- Endereço: #7cm/oversized/taupe/frente, para mandar o link de uma cor ----------
  // Sem nada depois do #, abre a capa.
  function lerEndereco() {
    var p = decodeURIComponent(location.hash.replace(/^#\/?/, "")).split("/");
    var novo = { tamanho: null };
    if (dados.tamanhos.some(function (t) { return t.id === p[0]; })) novo.tamanho = p.shift();
    estado = novo;
    var cols = colecoes();
    var col = cols.filter(function (c) { return c.id === p[0]; })[0] || cols[0];
    var c = col.cores.filter(function (x) { return x.id === p[1]; })[0] || col.cores[0];
    estado.colecao = col.id;
    estado.cor = c.id;
    estado.vista = VISTAS.some(function (v) { return v[0] === p[2]; }) ? p[2] : "todas";
  }

  function gravarEndereco() {
    if (!estado.tamanho) return;
    var h = "#" + [estado.tamanho, estado.colecao, estado.cor].join("/") + (estado.vista !== "todas" ? "/" + estado.vista : "");
    if (location.hash !== h) history.replaceState(null, "", h);
  }

  function ir(mudanca, rolarParaTopo) {
    Object.keys(mudanca).forEach(function (k) { estado[k] = mudanca[k]; });
    if (mudanca.colecao && !mudanca.cor) estado.cor = colecao().cores[0].id;
    gravarEndereco();
    desenhar();
    if (rolarParaTopo) window.scrollTo({ top: 0, behavior: MOVIMENTO ? "smooth" : "auto" });
  }

  // ---------- Páginas por tamanho ----------
  function rotuloTamanho(t) { return t.cm + " cm"; }

  // Capa: um cartão por tamanho, com a mesma foto e o nome naquele tamanho
  function desenharCapa() {
    var box = $("capa-cartoes");
    if (box.children.length) return;
    dados.tamanhos.forEach(function (t) {
      var col = t.colecoes.filter(function (c) { return c.id === "oversized"; })[0] || t.colecoes[0];
      var v = col.cores[0].estampas[0].vistas[0];
      var img = el("img", { src: url("mini", v.arq), alt: "Camiseta com o nome de " + rotuloTamanho(t) });
      var grande = new Image();
      grande.onload = function () { img.src = grande.src; };
      grande.src = url("fotos", v.arq);
      box.appendChild(el("a", { class: "capa-cartao", href: "#" + t.id + "/oversized/" + col.cores[0].id }, [
        el("span", { class: "capa-foto" }, [img]),
        el("span", { class: "capa-nome" }, [el("b", { texto: rotuloTamanho(t) }), el("span", { texto: "Abrir a página" })]),
      ]));
    });
  }

  function botoesTamanho(box, aoEscolher) {
    box.textContent = "";
    dados.tamanhos.forEach(function (t) {
      var b = el("button", { type: "button", "aria-pressed": String(t.id === estado.tamanho), "aria-label": "Nome de " + rotuloTamanho(t), texto: rotuloTamanho(t) });
      b.addEventListener("click", function () { if (t.id !== estado.tamanho) aoEscolher(t.id); });
      box.appendChild(b);
    });
  }

  // Dentro da foto ampliada: troca só o tamanho do nome e mantém o zoom no mesmo ponto
  function desenharTamanhosVisor() {
    var box = $("visor-tamanhos");
    botoesTamanho(box, function (id) {
      var antes = { s: Z.s, tx: Z.tx, ty: Z.ty };
      ir({ tamanho: id });
      desenharTira();
      mostrar(atual);
      Z.s = antes.s; Z.tx = antes.tx; Z.ty = antes.ty;
      aplicar(false);
      var ativo = box.querySelector('[aria-pressed="true"]');
      if (ativo) ativo.focus();
    });
  }

  // ---------- Abertura ----------
  function desenharColecoes() {
    var nav = $("colecoes");
    nav.textContent = "";
    colecoes().forEach(function (c) {
      var b = el("button", { type: "button", role: "tab", "aria-selected": String(c.id === estado.colecao) }, [
        c.nome,
        el("small", { texto: c.cores.length + " cores" }),
      ]);
      b.addEventListener("click", function () { if (c.id !== estado.colecao) ir({ colecao: c.id }, true); });
      nav.appendChild(b);
    });
  }

  function desenharCores() {
    var box = $("cores");
    box.textContent = "";
    colecao().cores.forEach(function (c) {
      var b = el("button", { type: "button", role: "tab", "aria-selected": String(c.id === estado.cor) }, [
        el("span", { class: "bolinha", style: "background:" + c.hex }),
        c.nome,
      ]);
      b.addEventListener("click", function () { if (c.id !== estado.cor) ir({ cor: c.id }); });
      box.appendChild(b);
    });
  }

  function desenharVistas() {
    var box = $("vistas");
    box.textContent = "";
    VISTAS.forEach(function (v) {
      var b = el("button", { type: "button", "aria-pressed": String(v[0] === estado.vista), texto: v[1] });
      b.addEventListener("click", function () { if (v[0] !== estado.vista) ir({ vista: v[0] }); });
      box.appendChild(b);
    });
  }

  // Foto grande da abertura: o ambiente da estampa Essencial da cor escolhida
  var fotoHero = null;
  function desenharHero() {
    var col = colecao(), c = cor();
    var est = c.estampas[0];
    var v = est.vistas.filter(function (x) { return x.id === "ambiente"; })[0] || est.vistas[0];
    fotoHero = { col: col, cor: c, est: est, v: v };
    var img = $("hero-img");
    img.classList.remove("pronta");
    img.alt = col.nome + " " + c.nome + " em ambiente";
    img.src = url("mini", v.arq);
    aparecer(img);
    // depois da miniatura, a original deixa a foto nítida em telas grandes
    var grande = new Image();
    grande.onload = function () { if (fotoHero && fotoHero.v === v) img.src = grande.src; };
    grande.src = url("fotos", v.arq);
    var leg = $("hero-legenda");
    leg.textContent = "";
    leg.appendChild(icone(LUPA));
    leg.appendChild(document.createTextNode(col.nome + " · " + c.nome));
  }

  // ---------- Estampas ----------
  function desenharGrade() {
    var col = colecao(), c = cor();
    var grade = $("grade"), atalhos = $("atalhos");
    grade.textContent = "";
    atalhos.textContent = "";
    grade.className = "grade grupo-time" + (estado.vista !== "todas" ? " uma-vista" : "");
    lista = [];
    var frag = document.createDocumentFragment();

    c.estampas.forEach(function (est) {
      var vistas = est.vistas.filter(function (v) { return estado.vista === "todas" || v.id.split("-")[0] === estado.vista; });
      if (!vistas.length) return;
      var ancora = "estampa-" + est.id;
      var fotos = el("div", { class: "fotos" + (est.id === "costas" ? " costas" : "") });
      vistas.forEach(function (v) {
        var i = lista.length;
        lista.push({ col: col, cor: c, est: est, v: v });
        var img = el("img", { src: url("mini", v.arq), alt: est.nome + ", " + v.nome, loading: "lazy", decoding: "async", width: "640", height: "853" });
        var b = el("button", { type: "button", class: "foto", "aria-label": "Ampliar " + est.nome + ", " + v.nome }, [
          img,
          estado.vista === "todas" || vistas.length > 1 ? el("span", { class: "rotulo", texto: v.nome }) : null,
          el("span", { class: "ampliar" }, [icone(LUPA)]),
        ]);
        aparecer(img, b);
        b.addEventListener("click", function () { abrir(i); });
        fotos.appendChild(b);
      });

      frag.appendChild(el("article", { class: "estampa", id: ancora, "aria-labelledby": ancora + "-nome" }, [
        el("header", { class: "estampa-topo" }, [
          el("span", { class: "estampa-num", texto: est.selo }),
          el("div", {}, [
            el("h2", { class: "estampa-nome", id: ancora + "-nome", texto: est.nome }),
            el("p", { class: "estampa-conta", texto: est.nota || vistas.length + (vistas.length === 1 ? " foto" : " fotos") }),
          ]),
        ]),
        fotos,
      ]));

      var a = el("a", { href: "#" + ancora, "data-alvo": ancora, texto: est.nome });
      a.addEventListener("click", function (e) {
        e.preventDefault();
        $(ancora).scrollIntoView({ behavior: MOVIMENTO ? "smooth" : "auto", block: "start" });
      });
      atalhos.appendChild(a);
    });
    grade.appendChild(frag);

    $("resumo").textContent = c.estampas.filter(function (e) { return e.id !== "costas"; }).map(function (e) { return e.nome; }).join(" ou ") + " · " + lista.length + " fotos";
    $("baixar-zip").href = url("zip", c.zip);
    var t = $("baixar-zip-texto");
    t.textContent = "Baixar todas da cor " + c.nome + " ";
    t.appendChild(el("small", { texto: "(ZIP, " + mb(c.bytes) + ")" }));
    vigiarEstampas();
    tiraDesenhada = false;
  }

  function vigiarEstampas() {
    var cartoes = Array.prototype.slice.call($("grade").children);

    // Cada cartão entra suave quando chega na tela
    if (revelar) revelar.disconnect();
    if (MOVIMENTO && "IntersectionObserver" in window) {
      revelar = new IntersectionObserver(function (entradas) {
        entradas.forEach(function (e) {
          if (e.isIntersecting) { e.target.classList.add("visivel"); revelar.unobserve(e.target); }
        });
      }, { rootMargin: "0px 0px -8% 0px" });
      cartoes.forEach(function (n) { revelar.observe(n); });
    } else {
      document.body.classList.add("sem-animacao");
    }

    // Marca no atalho a estampa que está na tela
    if (espiao) espiao.disconnect();
    if (!("IntersectionObserver" in window)) return;
    var links = {};
    Array.prototype.forEach.call($("atalhos").children, function (a) { links[a.getAttribute("data-alvo")] = a; });
    var marcado = null;
    espiao = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) {
        if (!e.isIntersecting) return;
        if (marcado) marcado.classList.remove("ativo");
        marcado = links[e.target.id];
        if (!marcado) return;
        marcado.classList.add("ativo");
        var barra = $("atalhos");
        barra.scrollTo({ left: marcado.offsetLeft - barra.clientWidth / 2 + marcado.clientWidth / 2, behavior: MOVIMENTO ? "smooth" : "auto" });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    cartoes.forEach(function (n) { espiao.observe(n); });
  }

  function desenhar() {
    var naCapa = !estado.tamanho;
    $("capa").hidden = !naCapa;
    $("conteudo").hidden = naCapa;
    $("colecoes").hidden = naCapa;
    $("tamanhos").hidden = naCapa;
    document.body.classList.toggle("na-capa", naCapa);
    if (naCapa) {
      document.title = "ALBIZIA · Seleção inicial";
      desenharCapa();
      return;
    }
    var col = colecao(), c = cor();
    $("rotulo-pagina").textContent = "Nome de " + rotuloTamanho(tamanho());
    botoesTamanho($("tamanhos"), function (id) { ir({ tamanho: id }); });
    document.title = "ALBIZIA · " + rotuloTamanho(tamanho()) + " · " + col.nome + " " + c.nome + " · Seleção inicial";
    var h1 = $("titulo-colecao");
    h1.textContent = col.nome;
    h1.appendChild(el("span", { texto: c.nome }));
    desenharColecoes();
    desenharCores();
    desenharVistas();
    desenharHero();
    desenharGrade();
  }

  // A barra de atalhos gruda logo abaixo do topo, que muda de altura conforme a tela
  function medirTopo() {
    var topo = document.querySelector(".topo").offsetHeight;
    document.documentElement.style.setProperty("--altura-topo", topo + "px");
    document.documentElement.style.scrollPaddingTop = (topo + $("atalhos").offsetHeight + 12) + "px";
  }

  // ---------- Visor com zoom ----------
  // A imagem ocupa o palco inteiro (object-fit: contain) e recebe
  // translate(tx, ty) scale(s) com origem no canto. O zoom mantém parado o
  // ponto sob o cursor ou entre os dedos, e a foto nunca sai da tela.
  // O limite é o dobro do tamanho real da foto (cada pixel vira 2 × 2 na tela).
  var Z = { s: 1, tx: 0, ty: 0, max: 8 };
  var ponteiros = {};
  var gesto = null;
  var embalo = null;

  function palco() { return $("palco"); }
  function ampliado() { return Z.s > 1.01; }

  // Retângulo da foto dentro do palco quando s = 1
  function caixaFoto() {
    var p = palco(), img = $("visor-img");
    var W = p.clientWidth, H = p.clientHeight;
    var f = lista[atual];
    var iw = (f && f.v.w) || img.naturalWidth || 1752, ih = (f && f.v.h) || img.naturalHeight || 2336;
    var k = Math.min(W / iw, H / ih);
    var w = iw * k, h = ih * k;
    return { W: W, H: H, w: w, h: h, x: (W - w) / 2, y: (H - h) / 2, real: 1 / k };
  }

  function limitar(c) {
    [["tx", c.W, c.w, c.x], ["ty", c.H, c.h, c.y]].forEach(function (d) {
      var tela = d[1], tam = d[2] * Z.s, inicio = d[3] * Z.s;
      if (tam <= tela) Z[d[0]] = (tela - tam) / 2 - inicio;
      else Z[d[0]] = Math.min(-inicio, Math.max(tela - tam - inicio, Z[d[0]]));
    });
  }

  function aplicar(animar) {
    var c = caixaFoto();
    Z.max = Math.max(3, c.real * 2);
    Z.s = Math.min(Z.s, Z.max);
    limitar(c);
    var p = palco();
    p.classList.toggle("animar", !!animar);
    $("visor-img").style.transform = "translate3d(" + Z.tx + "px," + Z.ty + "px,0) scale(" + Z.s + ")";
    var amp = ampliado();
    p.classList.toggle("ampliado", amp);
    var lupa = $("zoom-lupa");
    lupa.setAttribute("aria-pressed", String(amp));
    lupa.setAttribute("aria-label", amp ? "Voltar ao tamanho da tela" : "Ampliar a foto");
    $("zoom-nivel").textContent = amp ? Math.round(Z.s * 100) + "%" : "Ampliar";
    $("lupa-mais").setAttribute("d", amp ? "M15.5 15.5L21 21M7.5 10.5h6" : "M15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6");
    $("zoom-menos").disabled = !amp;
    $("zoom-mais").disabled = Z.s >= Z.max - 0.01;
    atualizarMapa(c);
  }

  // Janela do mapinha: a parte da foto que está aparecendo
  function atualizarMapa(c) {
    if (!ampliado()) return;
    var esq = (-Z.tx - c.x * Z.s) / (c.w * Z.s), topo = (-Z.ty - c.y * Z.s) / (c.h * Z.s);
    var larg = c.W / (c.w * Z.s), alt = c.H / (c.h * Z.s);
    var j = $("mapa-janela").style;
    j.left = Math.max(0, esq) * 100 + "%";
    j.top = Math.max(0, topo) * 100 + "%";
    j.width = Math.min(1, larg) * 100 + "%";
    j.height = Math.min(1, alt) * 100 + "%";
  }

  // Zoom para a escala s mantendo o ponto (px, py) do palco no mesmo lugar
  function zoomEm(s, px, py, animar) {
    pararEmbalo();
    var c = caixaFoto();
    s = Math.max(1, Math.min(Math.max(3, c.real * 2), s));
    if (px === undefined) { px = c.W / 2; py = c.H / 2; }
    Z.tx = px - (px - Z.tx) * (s / Z.s);
    Z.ty = py - (py - Z.ty) * (s / Z.s);
    Z.s = s;
    aplicar(animar);
    esconderDica();
  }

  function zerarZoom(animar) { pararEmbalo(); Z.s = 1; Z.tx = 0; Z.ty = 0; aplicar(animar); }

  // Centraliza a vista num ponto da foto (fração 0..1), usado pelo mapinha
  function centrarEm(fx, fy) {
    var c = caixaFoto();
    Z.tx = c.W / 2 - (c.x + fx * c.w) * Z.s;
    Z.ty = c.H / 2 - (c.y + fy * c.h) * Z.s;
    aplicar(false);
  }

  function pontoNoPalco(e) {
    var r = palco().getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // Ao soltar um arrasto rápido, a foto continua deslizando e para devagar
  function pararEmbalo() { if (embalo) { cancelAnimationFrame(embalo); embalo = null; } }
  function soltarComEmbalo(vx, vy) {
    if (!MOVIMENTO || Math.hypot(vx, vy) < 0.15) return;
    var ultimo = performance.now();
    var passo = function (agora) {
      var dt = Math.min(32, agora - ultimo);
      ultimo = agora;
      Z.tx += vx * dt;
      Z.ty += vy * dt;
      vx *= Math.pow(0.92, dt / 16);
      vy *= Math.pow(0.92, dt / 16);
      aplicar(false);
      embalo = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(passo) : null;
    };
    embalo = requestAnimationFrame(passo);
  }

  var tempoDica = null;
  function mostrarDica() {
    var toque = window.matchMedia("(hover: none)").matches;
    $("dica").textContent = toque
      ? "Toque duas vezes ou abra com dois dedos para ampliar"
      : "Clique na foto ou gire a rodinha do mouse para ampliar";
    $("dica").classList.remove("some");
    clearTimeout(tempoDica);
    tempoDica = setTimeout(esconderDica, 3800);
  }
  function esconderDica() { $("dica").classList.add("some"); }

  function ligarZoom() {
    var p = palco();

    p.addEventListener("wheel", function (e) {
      if (e.target.closest(".mapa")) return;
      e.preventDefault();
      var pt = pontoNoPalco(e);
      var fator = e.deltaMode === 1 ? 0.06 : 0.0022;
      zoomEm(Z.s * Math.exp(-e.deltaY * (e.ctrlKey ? fator * 4 : fator)), pt.x, pt.y, false);
    }, { passive: false });

    p.addEventListener("pointerdown", function (e) {
      if (e.target.closest(".visor-seta, .mapa")) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pararEmbalo();
      p.setPointerCapture(e.pointerId);
      var pt = pontoNoPalco(e);
      ponteiros[e.pointerId] = pt;
      var ids = Object.keys(ponteiros);
      if (ids.length === 1) {
        gesto = { tipo: "um", inicio: pt, tx: Z.tx, ty: Z.ty, moveu: false, rastro: [{ x: pt.x, y: pt.y, t: performance.now() }] };
      } else if (ids.length === 2) {
        var a = ponteiros[ids[0]], b = ponteiros[ids[1]];
        gesto = { tipo: "pinca", dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: Z.s, meio: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, tx: Z.tx, ty: Z.ty };
      }
    });

    p.addEventListener("pointermove", function (e) {
      if (!ponteiros[e.pointerId] || !gesto) return;
      var pt = pontoNoPalco(e);
      ponteiros[e.pointerId] = pt;
      var ids = Object.keys(ponteiros);
      if (gesto.tipo === "pinca" && ids.length >= 2) {
        var a = ponteiros[ids[0]], b = ponteiros[ids[1]];
        var c = caixaFoto();
        var s = Math.max(1, Math.min(Math.max(3, c.real * 2), gesto.s * Math.hypot(a.x - b.x, a.y - b.y) / gesto.dist));
        var meio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        Z.tx = meio.x - (gesto.meio.x - gesto.tx) * (s / gesto.s);
        Z.ty = meio.y - (gesto.meio.y - gesto.ty) * (s / gesto.s);
        Z.s = s;
        aplicar(false);
        esconderDica();
      } else if (gesto.tipo === "um") {
        var dx = pt.x - gesto.inicio.x, dy = pt.y - gesto.inicio.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) gesto.moveu = true;
        gesto.rastro.push({ x: pt.x, y: pt.y, t: performance.now() });
        if (gesto.rastro.length > 6) gesto.rastro.shift();
        if (ampliado() && gesto.moveu) {
          p.classList.add("arrastando");
          Z.tx = gesto.tx + dx;
          Z.ty = gesto.ty + dy;
          aplicar(false);
        }
      }
    });

    var ultimoToque = { t: 0, x: 0, y: 0 };
    function soltar(e) {
      if (!ponteiros[e.pointerId]) return;
      var fim = ponteiros[e.pointerId];
      delete ponteiros[e.pointerId];
      p.classList.remove("arrastando");
      if (!gesto) return;
      if (gesto.tipo === "um" && e.type === "pointerup") {
        var dx = fim.x - gesto.inicio.x, dy = fim.y - gesto.inicio.y;
        if (!ampliado() && gesto.moveu && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          mostrar(atual + (dx < 0 ? 1 : -1)); // arrastar para o lado troca a foto
        } else if (ampliado() && gesto.moveu) {
          var r = gesto.rastro, ini = r[0], ult = r[r.length - 1], dt = ult.t - ini.t;
          if (dt > 0 && performance.now() - ult.t < 80) soltarComEmbalo((ult.x - ini.x) / dt, (ult.y - ini.y) / dt);
        } else if (!gesto.moveu) {
          var agora = performance.now();
          if (e.pointerType === "mouse") {
            if (!ampliado()) zoomEm(3, fim.x, fim.y, true); // clique amplia exatamente onde clicou
          } else if (agora - ultimoToque.t < 320 && Math.hypot(fim.x - ultimoToque.x, fim.y - ultimoToque.y) < 40) {
            if (ampliado()) zerarZoom(true); else zoomEm(3, fim.x, fim.y, true); // toque duplo
            agora = 0;
          }
          ultimoToque = { t: agora, x: fim.x, y: fim.y };
        }
      }
      var resto = Object.keys(ponteiros);
      gesto = resto.length === 1
        ? { tipo: "um", inicio: ponteiros[resto[0]], tx: Z.tx, ty: Z.ty, moveu: true, rastro: [] }
        : null;
    }
    p.addEventListener("pointerup", soltar);
    p.addEventListener("pointercancel", soltar);
    p.addEventListener("dblclick", function (e) {
      if (e.target.closest(".visor-seta, .mapa") || !ampliado()) return;
      var pt = pontoNoPalco(e);
      zoomEm(Z.s >= Z.max - 0.01 ? 1 : Z.s * 2, pt.x, pt.y, true);
    });

    // Mapinha: clicar ou arrastar leva a vista para aquele ponto
    var mapa = $("mapa");
    var noMapa = false;
    function irPeloMapa(e) {
      var r = mapa.getBoundingClientRect();
      centrarEm(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)));
    }
    mapa.addEventListener("pointerdown", function (e) { e.stopPropagation(); noMapa = true; mapa.setPointerCapture(e.pointerId); pararEmbalo(); irPeloMapa(e); });
    mapa.addEventListener("pointermove", function (e) { if (noMapa) irPeloMapa(e); });
    mapa.addEventListener("pointerup", function () { noMapa = false; });
    mapa.addEventListener("pointercancel", function () { noMapa = false; });

    $("zoom-mais").addEventListener("click", function () { zoomEm(Z.s * 1.6, undefined, undefined, true); });
    $("zoom-menos").addEventListener("click", function () { zoomEm(Z.s / 1.6, undefined, undefined, true); });
    $("zoom-real").addEventListener("click", function () { zoomEm(caixaFoto().real, undefined, undefined, true); });
    $("zoom-lupa").addEventListener("click", function () {
      if (ampliado()) zerarZoom(true); else zoomEm(3, undefined, undefined, true);
    });
    window.addEventListener("resize", function () { if (!$("visor").hidden) aplicar(false); });
  }

  // ---------- Fotos do visor ----------
  var tiraDesenhada = false;
  function desenharTira() {
    var tira = $("tira");
    tira.textContent = "";
    lista.forEach(function (f, i) {
      var b = el("button", { type: "button", "aria-label": "Foto " + (i + 1) + ": " + f.est.nome + ", " + f.v.nome }, [
        el("img", { src: url("mini", f.v.arq), alt: "", loading: "lazy", decoding: "async" }),
      ]);
      b.addEventListener("click", function () { mostrar(i); });
      tira.appendChild(b);
    });
    tiraDesenhada = true;
  }

  function marcarTira() {
    var tira = $("tira");
    Array.prototype.forEach.call(tira.children, function (b, i) { b.setAttribute("aria-current", String(i === atual)); });
    var ativo = tira.children[atual];
    if (ativo) tira.scrollTo({ left: ativo.offsetLeft - tira.clientWidth / 2 + ativo.clientWidth / 2, behavior: MOVIMENTO ? "smooth" : "auto" });
  }

  var tempoHd = null;
  function selo(texto, classe) {
    var hd = $("hd");
    clearTimeout(tempoHd);
    hd.className = "hd " + (classe || "");
    hd.textContent = texto;
    if (classe === "ok") tempoHd = setTimeout(function () { hd.classList.add("some"); }, 1800);
  }

  function mostrar(i) {
    atual = (i + lista.length) % lista.length;
    var f = lista[atual];
    var img = $("visor-img");
    zerarZoom(false);
    img.classList.remove("surgir");
    void img.offsetWidth;
    if (MOVIMENTO) img.classList.add("surgir");
    img.src = url("mini", f.v.arq);
    $("mapa-img").src = url("mini", f.v.arq);
    img.alt = f.col.nome + " " + f.cor.nome + ", " + f.est.nome + ", " + f.v.nome;

    // Troca pela original (1752 × 2336) assim que ela chega, para o zoom ter todo o detalhe
    selo("Carregando a foto em alta…", "carregando");
    var grande = new Image();
    grande.decoding = "async";
    grande.onload = function () {
      if (lista[atual] !== f) return;
      img.src = grande.src;
      selo("Alta qualidade · " + f.v.w + " × " + f.v.h, "ok");
    };
    grande.src = url("fotos", f.v.arq);

    var leg = $("visor-legenda");
    leg.textContent = "";
    leg.appendChild(el("b", { texto: rotuloTamanho(tamanho()) + " · " + f.est.nome }));
    leg.appendChild(document.createTextNode(" · " + f.v.nome));
    $("visor-info").textContent = f.col.nome + " " + f.cor.nome + " · foto " + (atual + 1) + " de " + lista.length + " · " + mb(f.v.bytes);
    var baixar = $("visor-baixar");
    baixar.href = url("fotos", f.v.arq);
    baixar.setAttribute("download", nomeArquivo(f));
    marcarTira();
    desenharTamanhosVisor();
    // já busca as vizinhas, para a troca ser instantânea
    [atual - 1, atual + 1].forEach(function (j) {
      new Image().src = url("fotos", lista[(j + lista.length) % lista.length].v.arq);
    });
  }

  var focoAntes = null;
  function abrir(i) {
    focoAntes = document.activeElement;
    if (!tiraDesenhada) desenharTira();
    $("visor").hidden = false;
    document.body.style.overflow = "hidden";
    mostrar(i);
    mostrarDica();
    $("visor-fechar").focus();
  }

  function fechar() {
    $("visor").hidden = true;
    document.body.style.overflow = "";
    $("visor-img").removeAttribute("src");
    pararEmbalo();
    ponteiros = {};
    gesto = null;
    if (focoAntes && focoAntes.focus) focoAntes.focus();
  }

  function ligarVisor() {
    $("visor-fechar").addEventListener("click", fechar);
    $("visor-ant").addEventListener("click", function () { mostrar(atual - 1); });
    $("visor-prox").addEventListener("click", function () { mostrar(atual + 1); });
    $("hero-foto").addEventListener("click", function () {
      var i = lista.findIndex(function (f) { return f.v === fotoHero.v; });
      if (i < 0) { ir({ vista: "todas" }); i = lista.findIndex(function (f) { return f.v === fotoHero.v; }); }
      abrir(Math.max(0, i));
    });
    document.addEventListener("keydown", function (e) {
      if ($("visor").hidden) return;
      var passo = 80;
      if (e.key === "Escape") { if (ampliado()) zerarZoom(true); else fechar(); }
      else if (e.key === "ArrowLeft") { if (ampliado()) { Z.tx += passo; aplicar(true); } else mostrar(atual - 1); }
      else if (e.key === "ArrowRight") { if (ampliado()) { Z.tx -= passo; aplicar(true); } else mostrar(atual + 1); }
      else if (e.key === "ArrowUp" && ampliado()) { e.preventDefault(); Z.ty += passo; aplicar(true); }
      else if (e.key === "ArrowDown" && ampliado()) { e.preventDefault(); Z.ty -= passo; aplicar(true); }
      else if (e.key === "+" || e.key === "=") zoomEm(Z.s * 1.6, undefined, undefined, true);
      else if (e.key === "-") zoomEm(Z.s / 1.6, undefined, undefined, true);
      else if (e.key === "0") zerarZoom(true);
      else if (e.key === "Tab") {
        // o foco fica dentro do visor enquanto ele está aberto
        var focaveis = $("visor").querySelectorAll("button:not([disabled]), a[href]");
        var primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
        if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
        else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
      }
    });
    ligarZoom();
  }

  fetch("/selecao-inicial/fotos.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      dados = d;
      $("carregando").remove();
      lerEndereco();
      gravarEndereco();
      ligarVisor();
      desenhar();
      medirTopo();
      if ("ResizeObserver" in window) new ResizeObserver(medirTopo).observe(document.querySelector(".topo"));
      window.addEventListener("hashchange", function () {
        if (!$("visor").hidden) fechar();
        lerEndereco();
        gravarEndereco();
        desenhar();
        medirTopo();
        window.scrollTo(0, 0);
      });
    })
    .catch(function () {
      $("carregando").textContent = "Não foi possível carregar o catálogo. Recarregue a página.";
    });
})();
