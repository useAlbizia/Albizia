// Catálogo dos sócios: lê fotos.json e monta coleção > cor > estampa > fotos.
// As fotos ficam no Cloudflare R2 (dados.base): mini/ para a grade,
// fotos/ no tamanho original para o visor e o download, zip/ com a cor inteira.
(function () {
  "use strict";

  var dados = null;
  var estado = { colecao: null, cor: null, vista: "todas" };
  var lista = [];
  var atual = 0;

  var $ = function (id) { return document.getElementById(id); };

  function mb(bytes) {
    return (bytes / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: bytes < 1e7 ? 1 : 0 }) + " MB";
  }

  function url(tipo, arq) { return dados.base + tipo + "/" + arq; }

  function nomeArquivo(col, cor, est, v) {
    return "albizia-" + col.id + "-" + cor.id + "-" + est.id + "-" + v.id + ".jpg";
  }

  function el(tag, attrs, filhos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "texto") n.textContent = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (filhos || []).forEach(function (f) { if (f) n.appendChild(f); });
    return n;
  }

  function colecao() {
    return dados.colecoes.filter(function (c) { return c.id === estado.colecao; })[0];
  }

  function cor() {
    return colecao().cores.filter(function (c) { return c.id === estado.cor; })[0];
  }

  // Estado no endereço (#oversized/taupe/frente) para dar para mandar o link de uma cor
  function lerEndereco() {
    var p = decodeURIComponent(location.hash.replace(/^#\/?/, "")).split("/");
    var col = dados.colecoes.filter(function (c) { return c.id === p[0]; })[0] || dados.colecoes[0];
    var c = col.cores.filter(function (x) { return x.id === p[1]; })[0] || col.cores[0];
    var vistas = ["frente", "costas", "ambiente", "dobrada"];
    estado = { colecao: col.id, cor: c.id, vista: vistas.indexOf(p[2]) >= 0 ? p[2] : "todas" };
  }

  function gravarEndereco() {
    var h = "#" + estado.colecao + "/" + estado.cor + (estado.vista !== "todas" ? "/" + estado.vista : "");
    if (location.hash !== h) history.replaceState(null, "", h);
  }

  function ir(mudanca) {
    Object.keys(mudanca).forEach(function (k) { estado[k] = mudanca[k]; });
    if (mudanca.colecao && !mudanca.cor) estado.cor = colecao().cores[0].id;
    gravarEndereco();
    desenhar();
  }

  function desenharColecoes() {
    var nav = $("colecoes");
    nav.textContent = "";
    dados.colecoes.forEach(function (c) {
      var b = el("button", { type: "button", role: "tab", "aria-selected": String(c.id === estado.colecao), texto: c.nome });
      b.addEventListener("click", function () { if (c.id !== estado.colecao) { ir({ colecao: c.id }); window.scrollTo(0, 0); } });
      nav.appendChild(b);
    });
  }

  function desenharCores() {
    var box = $("cores");
    box.textContent = "";
    colecao().cores.forEach(function (c) {
      var b = el("button", { type: "button", role: "tab", "aria-selected": String(c.id === estado.cor) }, [
        el("span", { class: "bolinha", style: "background:" + c.hex }),
        el("span", { texto: c.nome }),
      ]);
      b.addEventListener("click", function () { ir({ cor: c.id }); });
      box.appendChild(b);
    });
  }

  function desenharVistas() {
    var box = $("vistas");
    box.textContent = "";
    [["todas", "Todas"], ["frente", "Frente"], ["costas", "Costas"], ["ambiente", "Ambiente"], ["dobrada", "Dobrada"]].forEach(function (v) {
      var b = el("button", { type: "button", "aria-pressed": String(v[0] === estado.vista), texto: v[1] });
      b.addEventListener("click", function () { ir({ vista: v[0] }); });
      box.appendChild(b);
    });
  }

  function desenharGrade() {
    var col = colecao(), c = cor();
    var grade = $("grade");
    grade.textContent = "";
    grade.className = "grade" + (estado.vista !== "todas" ? " uma-vista" : "");
    lista = [];
    var frag = document.createDocumentFragment();
    c.estampas.forEach(function (est) {
      var vistas = est.vistas.filter(function (v) { return estado.vista === "todas" || v.id === estado.vista; });
      if (!vistas.length) return;
      var fotos = el("div", { class: "fotos" });
      vistas.forEach(function (v) {
        var i = lista.length;
        lista.push({ col: col, cor: c, est: est, v: v });
        var b = el("button", { type: "button", class: "foto", "aria-label": est.nome + ", " + v.nome }, [
          el("img", { src: url("mini", v.arq), alt: "", loading: "lazy", decoding: "async", width: "640", height: "853" }),
          estado.vista === "todas" ? el("span", { class: "rotulo", texto: v.nome }) : null,
        ]);
        b.addEventListener("click", function () { abrir(i); });
        fotos.appendChild(b);
      });
      frag.appendChild(el("article", { class: "estampa" }, [
        el("h2", {}, [document.createTextNode(est.id.toUpperCase()), el("span", { texto: est.nome })]),
        fotos,
      ]));
    });
    grade.appendChild(frag);

    var total = c.estampas.length;
    $("resumo").textContent = total + " estampas · " + lista.length + " fotos · cada foto em 1752 × 2336 px, qualidade máxima";
    var zip = $("baixar-zip");
    zip.href = url("zip", col.id + "-" + c.id + ".zip");
    zip.textContent = "";
    zip.appendChild(document.createTextNode("Baixar todas desta cor "));
    zip.appendChild(el("small", { texto: "(ZIP, " + mb(c.bytes) + ")" }));
  }

  function desenhar() {
    document.title = "ALBIZIA · " + colecao().nome + " " + cor().nome + " · Catálogo dos sócios";
    $("titulo-colecao").textContent = colecao().nome;
    desenharColecoes();
    desenharCores();
    desenharVistas();
    desenharGrade();
  }

  // Visor
  function mostrar(i) {
    atual = (i + lista.length) % lista.length;
    var f = lista[atual];
    var img = $("visor-img");
    img.src = url("mini", f.v.arq);
    var grande = new Image();
    grande.onload = function () { if (lista[atual] === f) img.src = grande.src; };
    grande.src = url("fotos", f.v.arq);
    img.alt = f.col.nome + " " + f.cor.nome + ", " + f.est.nome + ", " + f.v.nome;
    $("visor-legenda").textContent = f.col.nome + " · " + f.cor.nome + " · " + f.est.id.toUpperCase() + " " + f.est.nome + " · " + f.v.nome;
    $("visor-info").textContent = (atual + 1) + " de " + lista.length + " · " + f.v.w + " × " + f.v.h + " px · " + mb(f.v.bytes);
    var baixar = $("visor-baixar");
    baixar.href = url("fotos", f.v.arq);
    baixar.setAttribute("download", nomeArquivo(f.col, f.cor, f.est, f.v));
    [atual - 1, atual + 1].forEach(function (j) {
      var g = lista[(j + lista.length) % lista.length];
      new Image().src = url("fotos", g.v.arq);
    });
  }

  function abrir(i) {
    $("visor").hidden = false;
    document.body.style.overflow = "hidden";
    mostrar(i);
    $("visor-fechar").focus();
  }

  function fechar() {
    $("visor").hidden = true;
    document.body.style.overflow = "";
    $("visor-img").removeAttribute("src");
  }

  function ligarVisor() {
    $("visor-fechar").addEventListener("click", fechar);
    $("visor-ant").addEventListener("click", function () { mostrar(atual - 1); });
    $("visor-prox").addEventListener("click", function () { mostrar(atual + 1); });
    document.addEventListener("keydown", function (e) {
      if ($("visor").hidden) return;
      if (e.key === "Escape") fechar();
      else if (e.key === "ArrowLeft") mostrar(atual - 1);
      else if (e.key === "ArrowRight") mostrar(atual + 1);
    });
    // Arrastar para o lado no celular troca a foto
    var x0 = null, y0 = null;
    var palco = document.querySelector(".visor-palco");
    palco.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    palco.addEventListener("touchend", function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) mostrar(atual + (dx < 0 ? 1 : -1));
      x0 = null;
    });
  }

  fetch("/catalogo-socios/fotos.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      dados = d;
      $("carregando").remove();
      lerEndereco();
      gravarEndereco();
      ligarVisor();
      desenhar();
      window.addEventListener("hashchange", function () {
        if (!$("visor").hidden) fechar();
        lerEndereco();
        desenhar();
      });
    })
    .catch(function () {
      $("carregando").textContent = "Não foi possível carregar o catálogo. Recarregue a página.";
    });
})();
