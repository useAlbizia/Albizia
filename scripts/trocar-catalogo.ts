/**
 * Troca o catálogo do site pelas coleções de scripts/catalogo-novo.json.
 *
 *   npx tsx scripts/trocar-catalogo.ts preparar   cria coleções e peças DESATIVADAS, envia as fotos e cria os tamanhos
 *   npx tsx scripts/trocar-catalogo.ts conferir   mostra o que está pronto e o que falta, sem mudar nada
 *   npx tsx scripts/trocar-catalogo.ts ativar     numa transação: liga o novo, desliga o antigo, troca o menu
 *   npx tsx scripts/trocar-catalogo.ts dados      numa transação: preço, custo, tecido, tamanhos, pacote e guia de medidas
 *   npx tsx scripts/trocar-catalogo.ts banners    troca só as fotos dos banners da coleção
 *   npx tsx scripts/trocar-catalogo.ts voltar     desfaz o ativar (religa o antigo e devolve o menu)
 *
 * Pode rodar de novo sem duplicar nada: peça e coleção são achadas pelo
 * slug, foto vai sempre para o mesmo caminho e tamanho é achado pelo nome.
 * Nada é apagado do catálogo antigo: tirar do site é só desativar.
 * "ativar --em-breve" liga mesmo sem preço, tecido ou estoque: a peça sem preço
 * aparece como "Em breve" e não pode ser comprada.
 * "dados --estoque" também grava o estoque do arquivo. Só use para abrir as vendas
 * ou depois de recontar tudo: ele apaga as baixas que as vendas já deram.
 * Opção: "preparar --fotos" reenvia as fotos mesmo das peças que já têm.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { loadEnvConfig } from "@next/env";
import { Pool, type PoolClient } from "pg";
import sharp from "sharp";

loadEnvConfig(process.cwd());

type Cor = { slug: string; nome: string; hex: string; pasta: string; estoque: Record<string, number> };
type Colecao = {
  slug: string;
  nome: string;
  ordem: number;
  pasta: string;
  tagline: string;
  descricao: string;
  frente: string;
  tecido: string | null;
  preco: number | null;
  tamanhos: string[];
  medidas: string[][];
  cores: Cor[];
};
type Dados = {
  pastaFotos: string;
  pacote: { comprimento: number; largura: number; altura: number };
  colecoes: Colecao[];
};

const DADOS: Dados = JSON.parse(readFileSync(join(process.cwd(), "scripts", "catalogo-novo.json"), "utf8"));

// Onde fica guardado o que estava no ar antes do "ativar", para o "voltar".
const PASTA_ESTADO = "N:\\DadosAplicativos\\albizia-site-backup";
const ARQ_ESTADO = join(PASTA_ESTADO, "antes-de-ativar.json");

// Custo por peça em reais, por coleção ({"egipcia": 0}). Fica fora do projeto de
// propósito: não pode ir para o GitHub. Sem o arquivo, o custo não é mexido.
const ARQ_CUSTOS = join(PASTA_ESTADO, "custos.json");

const FOTOS: { n: number; vista: string; role: string }[] = [
  { n: 1, vista: "frente", role: "studio" },
  { n: 2, vista: "costas", role: "gallery" },
  { n: 3, vista: "dobrada", role: "detail" },
  { n: 4, vista: "ambiente", role: "lifestyle" },
  { n: 5, vista: "ambiente-2", role: "lifestyle" },
];

const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });

const slugPeca = (c: Colecao, cor: Cor) => `${c.slug}-${cor.slug}`;
/** Tamanhos da coleção mais os que só existem nesta cor (ex.: XG só na branca). */
const tamanhosDaCor = (c: Colecao, cor: Cor) => [...new Set([...c.tamanhos, ...Object.keys(cor.estoque)])];
const skuDe = (c: Colecao, cor: Cor, t: string) => `${slugPeca(c, cor)}-${t}`.toUpperCase();
const nomePeca = (c: Colecao, cor: Cor) => `${c.nome} ${cor.nome}`;
const descPeca = (c: Colecao, cor: Cor) =>
  `${c.nome} na cor ${cor.nome.toLowerCase()}, com ${c.frente} e a árvore da marca nas costas, logo abaixo da gola.`;
const arquivoFoto = (c: Colecao, cor: Cor, f: (typeof FOTOS)[number]) =>
  join(DADOS.pastaFotos, c.pasta, cor.pasta, `albizia-${c.slug}-${cor.slug}-${f.n}-${f.vista}.jpg`);
const urlPublica = (caminho: string) => `${SUPA}/storage/v1/object/public/product-images/${caminho}`;

/** O que ainda falta preencher em catalogo-novo.json para poder ativar. */
function pendencias(): string[] {
  const falta: string[] = [];
  for (const c of DADOS.colecoes) {
    if (!c.preco || c.preco <= 0) falta.push(`${c.nome}: preço`);
    if (!c.tecido?.trim()) falta.push(`${c.nome}: tecido`);
    for (const cor of c.cores) {
      const semEstoque = c.tamanhos.filter((t) => !Number.isInteger(cor.estoque[t]));
      if (semEstoque.length) falta.push(`${nomePeca(c, cor)}: estoque de ${semEstoque.join(", ")}`);
    }
  }
  return falta;
}

async function enviarFoto(caminhoLocal: string, destino: string): Promise<void> {
  // Mesmo padrão do painel: só reduz (até 1600 px) e grava em JPEG 84.
  // Não corta, não recolore.
  const jpeg = await sharp(readFileSync(caminhoLocal))
    .rotate()
    .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 84 })
    .toBuffer();
  const res = await fetch(`${SUPA}/storage/v1/object/product-images/${destino}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, "Content-Type": "image/jpeg", "x-upsert": "true" },
    body: new Uint8Array(jpeg),
  });
  if (!res.ok) throw new Error(`armazenamento recusou ${destino}: ${res.status} ${await res.text()}`);
}

async function preparar(reenviarFotos: boolean) {
  // Confere antes de mexer: todas as 105 fotos existem?
  const faltando = DADOS.colecoes.flatMap((c) =>
    c.cores.flatMap((cor) => FOTOS.map((f) => arquivoFoto(c, cor, f)).filter((a) => !existsSync(a))),
  );
  if (faltando.length) throw new Error(`Fotos não encontradas:\n${faltando.join("\n")}`);

  for (const c of DADOS.colecoes) {
    // Coleção: cria desativada; se já existe, só atualiza os textos (não liga nem desliga).
    const { rows: [col] } = await pool.query(
      `insert into collections (slug, name, tagline, description, fabric, sort_order, active)
       values ($1,$2,$3,$4,$5,$6,false)
       on conflict (slug) do update set name=excluded.name, tagline=excluded.tagline,
         description=excluded.description, fabric=excluded.fabric, sort_order=excluded.sort_order
       returning id`,
      [c.slug, c.nome, c.tagline, c.descricao, c.tecido ?? "", c.ordem],
    );
    console.log(`\n${c.nome}`);

    for (const [i, cor] of c.cores.entries()) {
      const slug = slugPeca(c, cor);
      // created_at escalonado: as cores aparecem na ordem da lista.
      const criado = new Date(Date.UTC(2026, 11, 1, c.ordem, i));
      const { rows: [p] } = await pool.query(
        `insert into products (slug, name, collection_id, category, price_cents, fabric, description,
            active, color_group, color_name, color_hex, created_at)
         values ($1,$2,$3,'camiseta',$4,$5,$6,false,$7,$8,$9,$10)
         on conflict (slug) do update set name=excluded.name, collection_id=excluded.collection_id,
           price_cents=excluded.price_cents, fabric=excluded.fabric, description=excluded.description,
           color_group=excluded.color_group, color_name=excluded.color_name, color_hex=excluded.color_hex,
           updated_at=now()
         returning id`,
        [slug, nomePeca(c, cor), col.id, Math.round((c.preco ?? 0) * 100), c.tecido ?? "", descPeca(c, cor), c.slug, cor.nome, cor.hex, criado],
      );

      // Fotos: 5 por cor, na ordem certa, a frente como capa.
      const { rows: [{ n }] } = await pool.query(`select count(*)::int n from product_images where product_id=$1`, [p.id]);
      if (n !== FOTOS.length || reenviarFotos) {
        const linhas: [string, string, number][] = [];
        for (const f of FOTOS) {
          const destino = `catalogo/${slug}/${f.n}-${f.vista}.jpg`;
          await enviarFoto(arquivoFoto(c, cor, f), destino);
          linhas.push([urlPublica(destino), f.role, f.n]);
        }
        await pool.query(`delete from product_images where product_id=$1`, [p.id]);
        for (const [url, role, ordem] of linhas) {
          await pool.query(`insert into product_images (product_id, url, role, sort_order) values ($1,$2,$3,$4)`, [p.id, url, role, ordem]);
        }
      }

      // Tamanhos: só cria o que falta. Estoque de tamanho que já existe não muda aqui.
      for (const tam of tamanhosDaCor(c, cor)) {
        await pool.query(
          `insert into product_variants (product_id, size, stock, sku) values ($1,$2,$3,$4) on conflict (sku) do nothing`,
          [p.id, tam, cor.estoque[tam] ?? 0, skuDe(c, cor, tam)],
        );
      }
      console.log(`  ${slug}: ok`);
    }
  }
  const falta = pendencias();
  console.log(falta.length ? `\nPreparado. Falta preencher antes de ativar:\n- ${falta.join("\n- ")}` : "\nPreparado e completo. Pode ativar.");
}

/** Grava os dados de venda nas peças que já existem. Tudo ou nada. */
async function dados(comEstoque: boolean) {
  const falta = pendencias();
  if (falta.length) throw new Error(`Falta preencher em scripts/catalogo-novo.json:\n- ${falta.join("\n- ")}`);
  const custos: Record<string, number> = existsSync(ARQ_CUSTOS) ? JSON.parse(readFileSync(ARQ_CUSTOS, "utf8")) : {};
  const db = await pool.connect();
  try {
    await db.query("begin");
    for (const c of DADOS.colecoes) {
      const custo = custos[c.slug];
      const nomeGuia = `Medidas ${c.nome}`;
      const guia = [
        nomeGuia,
        JSON.stringify(["Tamanho", "Largura (axila a axila)", "Comprimento (ombro à barra)"]),
        JSON.stringify(c.medidas),
        "Medidas da peça (não do corpo), esticada na mesa, com variação de até 2 cm.",
      ];
      const achado = await db.query(`select id from guias_tamanho where nome=$1 limit 1`, [nomeGuia]);
      let guiaId: string = achado.rows[0]?.id;
      if (guiaId) {
        await db.query(`update guias_tamanho set nome=$1, colunas=$2, linhas=$3, observacao=$4 where id=$5`, [...guia, guiaId]);
      } else {
        const novo = await db.query(`insert into guias_tamanho (nome, colunas, linhas, observacao) values ($1,$2,$3,$4) returning id`, guia);
        guiaId = novo.rows[0].id;
      }
      await db.query(`update collections set fabric=$2 where slug=$1`, [c.slug, c.tecido]);

      for (const cor of c.cores) {
        const slug = slugPeca(c, cor);
        const { rows: [p] } = await db.query(
          `update products set price_cents=$2, custo_cents=coalesce($3, custo_cents), fabric=$4, length_cm=$5, width_cm=$6, height_cm=$7, updated_at=now()
           where slug=$1 returning id`,
          [slug, Math.round(c.preco! * 100), custo ? Math.round(custo * 100) : null, c.tecido, DADOS.pacote.comprimento, DADOS.pacote.largura, DADOS.pacote.altura],
        );
        if (!p) throw new Error(`Peça não encontrada: ${slug}. Rode "preparar" antes.`);
        await db.query(
          `insert into produto_guia (product_id, guia_id) values ($1,$2) on conflict (product_id) do update set guia_id=excluded.guia_id`,
          [p.id, guiaId],
        );
        const tamanhos = tamanhosDaCor(c, cor);
        for (const tam of tamanhos) {
          await db.query(
            `insert into product_variants (product_id, size, stock, sku) values ($1,$2,$3,$4)
             on conflict (sku) do update set stock = case when $5 then excluded.stock else product_variants.stock end, updated_at=now()`,
            [p.id, tam, cor.estoque[tam] ?? 0, skuDe(c, cor, tam), comEstoque],
          );
        }
        // Tamanho que a peça não tem (ex.: GG na Regata) sai da página, desde
        // que esteja zerado e nunca tenha entrado em pedido.
        const { rows: tirados } = await db.query(
          `delete from product_variants v where v.product_id=$1 and v.size <> all($2) and v.stock=0
             and not exists (select 1 from order_items o where o.product_variant_id=v.id) returning v.size`,
          [p.id, tamanhos],
        );
        console.log(`  ${slug}: ok${tirados.length ? ` (sem ${tirados.map((x) => x.size).join(", ")})` : ""}`);
      }
    }
    await db.query("commit");
    console.log(`\nDados gravados${comEstoque ? ", com estoque" : ", sem mexer no estoque"}. O site atualiza em até 1 minuto.`);
  } catch (err) {
    await db.query("rollback");
    throw err;
  } finally {
    db.release();
  }
}

async function conferir() {
  const slugs = DADOS.colecoes.flatMap((c) => c.cores.map((cor) => slugPeca(c, cor)));
  const { rows } = await pool.query(
    `select p.slug, p.active, p.price_cents, c.active as col_ativa,
       (select count(*)::int from product_images i where i.product_id=p.id) fotos,
       (select string_agg(v.size || ':' || v.stock, ' ' order by v.size) from product_variants v where v.product_id=p.id) tamanhos
     from products p join collections c on c.id=p.collection_id where p.slug = any($1) order by c.sort_order, p.created_at`,
    [slugs],
  );
  for (const r of rows) {
    console.log(`${r.slug.padEnd(24)} fotos ${r.fotos}  R$ ${(r.price_cents / 100).toFixed(2)}  ${r.tamanhos ?? "-"}  ${r.active && r.col_ativa ? "NO AR" : "fora do ar"}`);
  }
  console.log(`\n${rows.length} de ${slugs.length} peças criadas.`);
  const falta = pendencias();
  if (falta.length) console.log(`Falta preencher:\n- ${falta.join("\n- ")}`);
}

/** Primeira foto de ambiente de uma peça, para o destaque do menu. */
async function fotoDestaque(db: PoolClient): Promise<string | null> {
  const { rows } = await db.query(
    `select i.url from product_images i join products p on p.id=i.product_id
     where p.slug=$1 and i.sort_order=4`,
    [`${DADOS.colecoes[1].slug}-${DADOS.colecoes[1].cores[0].slug}`],
  );
  return rows[0]?.url ?? null;
}

/** Banners da home, com as fotos das coleções (2560 x 1000, e 1080 x 1440 no celular). */
const PASTA_BANNERS = "N:\\DadosAplicativos\\albizia-banners";
const BANNERS = [
  { arq: "v2-1-abertura.jpg", titulo: "Silence becomes style", sub: "Nova coleção", href: "/colecoes" },
  { arq: "v2-2-egipcia.jpg", titulo: "Corte reto", sub: "Egípcia", href: "/colecoes/egipcia" },
  { arq: "v2-3-oversized.jpg", titulo: "Mais espaço", sub: "Oversized", href: "/colecoes/oversized" },
  { arq: "v2-4-manga-over.jpg", titulo: "Manga ampla", sub: "Peruana Manga Over", href: "/colecoes/manga-over" },
  { arq: "v2-5-regata.jpg", titulo: "Sem mangas", sub: "Regata", href: "/colecoes/regata" },
];
const urlBanner = (arq: string) => urlPublica(`banners/colecao-2026/${arq}`);

const celular = (arq: string) => arq.replace(".jpg", "-celular.jpg");

async function enviarBanners() {
  for (const arq of BANNERS.flatMap((b) => [b.arq, celular(b.arq)])) {
    const res = await fetch(`${SUPA}/storage/v1/object/product-images/banners/colecao-2026/${arq}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, "Content-Type": "image/jpeg", "x-upsert": "true" },
      body: new Uint8Array(readFileSync(join(PASTA_BANNERS, arq))),
    });
    if (!res.ok) throw new Error(`armazenamento recusou ${arq}: ${res.status} ${await res.text()}`);
  }
}

/** Troca só as fotos dos banners da coleção já criados; textos e ordem ficam. */
async function trocarBanners() {
  await enviarBanners();
  for (const b of BANNERS) {
    const { rowCount } = await pool.query(
      `update banners set image_url=$1, mobile_image_url=$2 where cta_href=$3 and image_url like '%/banners/colecao-2026/%'`,
      [urlBanner(b.arq), urlBanner(celular(b.arq)), b.href],
    );
    console.log(`${b.sub}: ${rowCount} banner(s) com foto nova`);
  }
}

async function ativar(emBreve: boolean) {
  const falta = pendencias();
  if (falta.length && !emBreve) throw new Error(`Não dá para ativar. Falta preencher em scripts/catalogo-novo.json:\n- ${falta.join("\n- ")}`);
  if (existsSync(ARQ_ESTADO)) throw new Error(`Já existe ${ARQ_ESTADO}: parece que já foi ativado. Rode "voltar" antes de ativar de novo.`);

  const colSlugs = DADOS.colecoes.map((c) => c.slug);
  const prodSlugs = DADOS.colecoes.flatMap((c) => c.cores.map((cor) => slugPeca(c, cor)));
  await enviarBanners();
  const db = await pool.connect();
  try {
    await db.query("begin");
    const { rows: novos } = await db.query(
      `select p.slug, (select count(*)::int from product_images i where i.product_id=p.id) fotos
       from products p where p.slug = any($1)`,
      [prodSlugs],
    );
    const incompletos = prodSlugs.filter((s) => novos.find((n) => n.slug === s)?.fotos !== FOTOS.length);
    if (incompletos.length) throw new Error(`Peças sem as 5 fotos (rode "preparar"): ${incompletos.join(", ")}`);

    // Guarda o que estava no ar, para o "voltar".
    const estado = {
      quando: new Date().toISOString(),
      produtosAtivos: (await db.query(`select id from products where active and slug <> all($1)`, [prodSlugs])).rows.map((r) => r.id),
      colecoesAtivas: (await db.query(`select id from collections where active and slug <> all($1)`, [colSlugs])).rows.map((r) => r.id),
      bannersAtivos: (await db.query(`select id from banners where active and image_url <> all($1)`, [BANNERS.map((b) => urlBanner(b.arq))])).rows.map((r) => r.id),
      menuItems: (await db.query(`select * from menu_items`)).rows,
      menuLinks: (await db.query(`select * from menu_links`)).rows,
    };

    await db.query(`update products set active=false, updated_at=now() where slug <> all($1) and active`, [prodSlugs]);
    await db.query(`update collections set active=false where slug <> all($1)`, [colSlugs]);
    await db.query(`update products set active=true, updated_at=now() where slug = any($1)`, [prodSlugs]);
    await db.query(`update collections set active=true where slug = any($1)`, [colSlugs]);

    // Menu: todo item que listava coleção ou peça antiga passa a listar as
    // coleções novas; a foto de destaque antiga dá lugar a uma foto nova.
    const destaque = await fotoDestaque(db);
    const comCatalogo = estado.menuItems.filter((m) =>
      estado.menuLinks.some((l) => l.menu_item_id === m.id && /^\/(colecoes|produto)\//.test(l.href)),
    );
    for (const m of comCatalogo) {
      await db.query(`delete from menu_links where menu_item_id=$1 and href ~ '^/(colecoes|produto)/'`, [m.id]);
      for (const [i, c] of DADOS.colecoes.entries()) {
        await db.query(
          `insert into menu_links (menu_item_id, column_title, label, href, sort_order) values ($1,'Coleções',$2,$3,$4)`,
          [m.id, c.nome, `/colecoes/${c.slug}`, i],
        );
      }
      if (m.featured_image_url && destaque) {
        await db.query(`update menu_items set featured_image_url=$2 where id=$1`, [m.id, destaque]);
      }
    }

    // Banners: desliga os antigos e liga os novos, sem duplicar.
    await db.query(`update banners set active=false where active`);
    for (const [i, b] of BANNERS.entries()) {
      const url = urlBanner(b.arq);
      const { rowCount } = await db.query(`update banners set active=true where image_url=$1`, [url]);
      if (!rowCount) {
        await db.query(
          `insert into banners (image_url, title, subtitle, cta_label, cta_href, align, sort_order, active, mobile_image_url) values ($1,$2,$3,'Ver coleção',$4,'left',$5,true,$6)`,
          [url, b.titulo, b.sub, b.href, i, urlBanner(celular(b.arq))],
        );
      }
    }

    if (!existsSync(PASTA_ESTADO)) mkdirSync(PASTA_ESTADO, { recursive: true });
    writeFileSync(ARQ_ESTADO, JSON.stringify(estado, null, 2));
    await db.query("commit");
    console.log(`Ativado: ${colSlugs.length} coleções e ${prodSlugs.length} peças no ar; ${estado.produtosAtivos.length} peças antigas desativadas; menu trocado em ${comCatalogo.length} item(ns).`);
    console.log("O site atualiza em até 1 minuto.");
  } catch (err) {
    await db.query("rollback");
    throw err;
  } finally {
    db.release();
  }
}

async function voltar() {
  if (!existsSync(ARQ_ESTADO)) throw new Error(`Não achei ${ARQ_ESTADO}: não há ativação para desfazer.`);
  const estado = JSON.parse(readFileSync(ARQ_ESTADO, "utf8"));
  const colSlugs = DADOS.colecoes.map((c) => c.slug);
  const prodSlugs = DADOS.colecoes.flatMap((c) => c.cores.map((cor) => slugPeca(c, cor)));
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query(`update products set active=false, updated_at=now() where slug = any($1)`, [prodSlugs]);
    await db.query(`update collections set active=false where slug = any($1)`, [colSlugs]);
    await db.query(`update products set active=true, updated_at=now() where id = any($1)`, [estado.produtosAtivos]);
    await db.query(`update collections set active=true where id = any($1)`, [estado.colecoesAtivas]);

    await db.query(`update banners set active=false where image_url = any($1)`, [BANNERS.map((b) => urlBanner(b.arq))]);
    await db.query(`update banners set active=true where id = any($1)`, [estado.bannersAtivos ?? []]);

    // Menu exatamente como estava.
    await db.query(`delete from menu_links`);
    for (const m of estado.menuItems) {
      await db.query(
        `update menu_items set label=$2, href=$3, sort_order=$4, active=$5, featured_image_url=$6, featured_href=$7, featured_label=$8 where id=$1`,
        [m.id, m.label, m.href, m.sort_order, m.active, m.featured_image_url, m.featured_href, m.featured_label],
      );
    }
    for (const l of estado.menuLinks) {
      await db.query(
        `insert into menu_links (id, menu_item_id, column_title, label, href, sort_order) values ($1,$2,$3,$4,$5,$6)`,
        [l.id, l.menu_item_id, l.column_title, l.label, l.href, l.sort_order],
      );
    }
    await db.query("commit");
    // Renomeia o arquivo de estado (fica guardado) e libera um novo "ativar".
    renameSync(ARQ_ESTADO, ARQ_ESTADO.replace(".json", `-desfeito-${Date.now()}.json`));
    console.log("Voltou: catálogo e menu de antes estão no ar de novo. O site atualiza em até 1 minuto.");
  } catch (err) {
    await db.query("rollback");
    throw err;
  } finally {
    db.release();
  }
}

(async () => {
  const modo = process.argv[2];
  if (modo === "preparar") await preparar(process.argv.includes("--fotos"));
  else if (modo === "dados") await dados(process.argv.includes("--estoque"));
  else if (modo === "conferir") await conferir();
  else if (modo === "ativar") await ativar(process.argv.includes("--em-breve"));
  else if (modo === "banners") await trocarBanners();
  else if (modo === "voltar") await voltar();
  else console.log("Use: preparar | dados | conferir | ativar | banners | voltar");
  await pool.end();
})().catch(async (err) => {
  console.error(`\nERRO: ${err instanceof Error ? err.message : String(err)}`);
  await pool.end().catch(() => {});
  process.exit(1);
});
