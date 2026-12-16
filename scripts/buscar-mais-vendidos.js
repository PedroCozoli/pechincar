// Passo 1 (automático, toda semana):
// lê o ranking de mais vendidos de cada categoria do config.json
// e escreve em PRECISA-DE-LINK.txt os produtos que ainda não têm link de afiliado.
//
// Uso: node scripts/buscar-mais-vendidos.js
const path = require("path");
const fs = require("fs");
const {
  RAIZ, DADOS, lerJson, salvarJson, baixar, esperar, codigoDoLink, linkLimpo,
} = require("./comum");

const config = lerJson(path.join(RAIZ, "config.json"));
const ARQ_RANKING = path.join(DADOS, "ranking.json");
const ARQ_LINKS = path.join(DADOS, "links.json");
const ARQ_PRECISA = path.join(RAIZ, "PRECISA-DE-LINK.txt");

// Descobre o código da categoria pelo nome, olhando as subcategorias da raiz.
// Usa a API pública de categorias, que funciona sem login.
async function acharCategoria(nome) {
  const alvo = nome.toLowerCase();
  const fila = [config.categoriaRaiz];
  const vistos = new Set();
  while (fila.length) {
    const id = fila.shift();
    if (vistos.has(id) || vistos.size > 60) continue;
    vistos.add(id);
    const r = await baixar(`https://api.mercadolibre.com/categories/${id}`);
    if (!r.ok) continue;
    const cat = JSON.parse(r.html);
    for (const filha of cat.children_categories || []) {
      if (filha.name.toLowerCase() === alvo) return filha.id;
    }
    for (const filha of cat.children_categories || []) fila.push(filha.id);
  }
  return null;
}

// Tira os links de produto da página de mais vendidos, na ordem em que aparecem.
function extrairProdutos(html) {
  const achados = [];
  const vistos = new Set();
  const re = /https:\/\/(?:www|produto)\.mercadolivre\.com\.br\/[^"'\s<>\\]+/g;
  for (const m of html.matchAll(re)) {
    const url = linkLimpo(m[0].replace(/\\u002F/g, "/"));
    if (/click1|\/mais-vendidos|\/ofertas|lista\./.test(url)) continue;
    const codigo = codigoDoLink(url);
    if (!codigo || vistos.has(codigo)) continue;
    vistos.add(codigo);
    achados.push({ codigo, url });
  }
  return achados;
}

async function main() {
  const ranking = lerJson(ARQ_RANKING, {});
  const links = lerJson(ARQ_LINKS, {});
  const precisa = [];

  for (const cat of config.categorias) {
    let id = cat.mercadoLivreId || (ranking[cat.slug] && ranking[cat.slug].mercadoLivreId);
    if (!id) id = await acharCategoria(cat.nomeNoMercadoLivre);
    if (!id) {
      console.log(`! Não achei a categoria "${cat.nomeNoMercadoLivre}". Confira o nome no config.json.`);
      continue;
    }

    const url = `https://www.mercadolivre.com.br/mais-vendidos/${id}`;
    const r = await baixar(url);
    if (!r.ok) {
      console.log(`! Não consegui abrir ${url} (status ${r.status}). Mantive o ranking anterior.`);
      continue;
    }
    const produtos = extrairProdutos(r.html).slice(0, config.produtosPorCategoria);
    if (!produtos.length) {
      console.log(`! A página de ${cat.nome} veio sem produtos. Mantive o ranking anterior.`);
      continue;
    }

    ranking[cat.slug] = {
      mercadoLivreId: id,
      atualizadoEm: new Date().toISOString(),
      produtos: produtos.map((p, i) => ({ posicao: i + 1, ...p })),
    };
    console.log(`${cat.nome}: ${produtos.length} produtos no ranking.`);

    for (const p of produtos) if (!links[p.codigo]) precisa.push(p.url);
    await esperar(2000);
  }

  salvarJson(ARQ_RANKING, ranking);

  const unicos = [...new Set(precisa)];
  fs.writeFileSync(ARQ_PRECISA, unicos.join("\n") + (unicos.length ? "\n" : ""));
  console.log(
    unicos.length
      ? `\n${unicos.length} produtos precisam de link. Lista em PRECISA-DE-LINK.txt.`
      : "\nTodos os produtos do ranking já têm link."
  );
}

if (require.main === module) main();
module.exports = { extrairProdutos };
