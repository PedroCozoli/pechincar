// Passo 1 (automático, toda semana):
// lê o ranking de mais vendidos de cada categoria do config.json
// e escreve em PRECISA-DE-LINK.txt os produtos que ainda não têm link de afiliado.
//
// Uso: node scripts/buscar-mais-vendidos.js
const path = require("path");
const fs = require("fs");
const {
  RAIZ, DADOS, lerJson, salvarJson, baixar, esperar, codigoDoLink, linkLimpo, LER_PAGINAS,
} = require("./comum");

const config = lerJson(path.join(RAIZ, "config.json"));
const ARQ_RANKING = path.join(DADOS, "ranking.json");
const ARQ_LINKS = path.join(DADOS, "links.json");
const ARQ_RODADA = path.join(DADOS, "rodada-ranking.json");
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

// Lê a página de mais vendidos. O Mercado Livre às vezes bloqueia a leitura ou
// responde com uma tela de verificação (sem produtos), por isso as novas tentativas.
const ESPERAS = [20, 60, 120]; // segundos entre as 4 tentativas

async function lerDaPagina(nome, id) {
  const url = `https://www.mercadolivre.com.br/mais-vendidos/${id}`;
  for (let i = 0; i <= ESPERAS.length; i++) {
    const r = await baixar(url, 1);
    const produtos = r.ok ? extrairProdutos(r.html) : [];
    if (produtos.length) return produtos;
    const motivo = r.ok ? "veio sem produtos" : `não abriu (${r.status})`;
    const proxima = i < ESPERAS.length ? ` Nova tentativa em ${ESPERAS[i]}s.` : "";
    console.log(`  ${nome}: a página ${motivo}, tentativa ${i + 1} de ${ESPERAS.length + 1}.${proxima}`);
    if (proxima) await esperar(ESPERAS[i] * 1000);
  }
  return [];
}

// Pede um token da API oficial, uma vez por execução. Devolve null se não der.
let tokenPedido;
function obterToken() {
  if (!tokenPedido) tokenPedido = pedirToken();
  return tokenPedido;
}

async function pedirToken() {
  const { ML_CLIENT_ID, ML_CLIENT_SECRET } = process.env;
  if (!ML_CLIENT_ID || !ML_CLIENT_SECRET) {
    console.log("  API oficial: faltam ML_CLIENT_ID e ML_CLIENT_SECRET.");
    return null;
  }
  try {
    const r = await fetch("https://api.mercadolibre.com/oauth/token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: ML_CLIENT_ID,
        client_secret: ML_CLIENT_SECRET,
      }).toString(),
    });
    const d = JSON.parse(await r.text());
    if (r.ok && d.access_token) return d.access_token;
    console.log(`  API oficial: não deu o token (${r.status} ${d.error || ""} ${d.message || ""}).`);
  } catch (e) {
    console.log(`  API oficial: erro ao pedir o token (${e.message}).`);
  }
  return null;
}

// Transforma a resposta da API em produtos, na ordem do ranking.
function produtosDaApi(resposta) {
  const achados = [];
  for (const { id, type } of resposta.content || []) {
    if (!/^MLB\d+$/.test(id)) continue; // USER_PRODUCT (MLBU...) não tem um link que o sistema reconheça
    if (type === "PRODUCT") achados.push({ codigo: id, url: `https://www.mercadolivre.com.br/p/${id}` });
    else if (type === "ITEM") {
      achados.push({ codigo: id, url: `https://produto.mercadolivre.com.br/${id.replace("MLB", "MLB-")}-_JM` });
    }
  }
  return achados;
}

async function lerDaApi(nome, id) {
  const token = await obterToken();
  if (!token) return [];
  try {
    const r = await fetch(`https://api.mercadolibre.com/highlights/MLB/category/${id}`, {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    });
    const d = JSON.parse(await r.text());
    if (!r.ok) {
      console.log(`  ${nome}: a API oficial respondeu ${r.status} ${d.error || ""} ${d.message || ""}.`);
      return [];
    }
    const produtos = produtosDaApi(d);
    if (!produtos.length) console.log(`  ${nome}: a API oficial não trouxe produtos que dê para usar.`);
    return produtos;
  } catch (e) {
    console.log(`  ${nome}: erro na API oficial (${e.message}).`);
    return [];
  }
}

async function main() {
  const ranking = lerJson(ARQ_RANKING, {});
  const links = lerJson(ARQ_LINKS, {});
  // Na rodada de terça, só tenta as categorias que falharam na segunda.
  const soFalhas = process.env.SO_O_QUE_FALHOU === "1";
  const vieram = [];
  const falharam = [];

  for (const cat of config.categorias) {
    const anterior = ranking[cat.slug];
    if (soFalhas && anterior && Date.now() - Date.parse(anterior.atualizadoEm) < 48 * 3600 * 1000) {
      console.log(`${cat.nome}: já veio nesta semana.`);
      continue;
    }

    let id = cat.mercadoLivreId || (anterior && anterior.mercadoLivreId);
    if (!id) id = await acharCategoria(cat.nomeNoMercadoLivre);
    if (!id) {
      console.log(`! Não achei a categoria "${cat.nomeNoMercadoLivre}". Confira o nome no config.json.`);
      falharam.push(cat.nome);
      continue;
    }

    // Só a API oficial. A leitura da página fica atrás de LER_PAGINAS_ML=1 (desligada).
    let origem = "API oficial";
    let produtos = await lerDaApi(cat.nome, id);
    if (!produtos.length && LER_PAGINAS) {
      origem = "página";
      produtos = await lerDaPagina(cat.nome, id);
    }
    produtos = produtos.slice(0, config.produtosPorCategoria);
    if (!produtos.length) {
      console.log(`! ${cat.nome}: não consegui ler o ranking. Mantive o anterior.`);
      falharam.push(cat.nome);
      continue;
    }

    ranking[cat.slug] = {
      mercadoLivreId: id,
      atualizadoEm: new Date().toISOString(),
      produtos: produtos.map((p, i) => ({ posicao: i + 1, ...p })),
    };
    vieram.push(cat.nome);
    console.log(`${cat.nome}: ${produtos.length} produtos no ranking (${origem}).`);
    await esperar(2000);
  }

  salvarJson(ARQ_RANKING, ranking);

  // A lista sai do ranking inteiro: categoria que falhou continua com os pendentes dela.
  const precisa = new Map();
  for (const cat of config.categorias) {
    for (const p of (ranking[cat.slug] && ranking[cat.slug].produtos) || []) {
      if (!links[p.codigo]) precisa.set(p.codigo, p.url);
    }
  }
  const unicos = [...precisa.values()];
  fs.writeFileSync(ARQ_PRECISA, unicos.join("\n") + (unicos.length ? "\n" : ""));

  // Quando este arquivo muda no GitHub, o workflow de aviso abre a issue da semana.
  // Na terça só vale um aviso novo se alguma categoria tiver vindo.
  if (!soFalhas || vieram.length) salvarJson(ARQ_RODADA, { em: new Date().toISOString(), vieram, falharam });

  console.log(`\nVieram: ${vieram.join(", ") || "nenhuma"}. Falharam: ${falharam.join(", ") || "nenhuma"}.`);
  console.log(
    unicos.length
      ? `${unicos.length} produtos precisam de link. Lista em PRECISA-DE-LINK.txt.`
      : "Nenhum produto do ranking está esperando link."
  );
}

if (require.main === module) main();
module.exports = { extrairProdutos, produtosDaApi };
