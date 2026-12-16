// Passo 3 (automático, depois que você cola os links):
// lê os links de afiliado colados em LINKS-GERADOS.txt e liga cada um ao seu produto.
//
// Cada link é aberto para ver para qual produto ele leva, então a ordem não importa.
// A mesma página já traz nome, foto e preço, que são guardados em dados/produtos.json.
// Link que não dá para identificar fica em LINKS-GERADOS.txt para a próxima rodada.
//
// Uso: node scripts/importar-links.js
const path = require("path");
const fs = require("fs");
const { RAIZ, DADOS, lerJson, salvarJson, baixar, esperar, codigoDoLink, produtoEmDestaque } = require("./comum");
const { extrairDados, guardarDados } = require("./atualizar-dados");

const ARQ_COLADOS = path.join(RAIZ, "LINKS-GERADOS.txt");
const ARQ_PRECISA = path.join(RAIZ, "PRECISA-DE-LINK.txt");
const ARQ_LINKS = path.join(DADOS, "links.json");
const ARQ_PRODUTOS = path.join(DADOS, "produtos.json");
const ARQ_RANKING = path.join(DADOS, "ranking.json");

const RE_AFILIADO = /https?:\/\/(?:meli\.la\/[A-Za-z0-9]+|(?:www\.)?mercadolivre\.com\/sec\/[A-Za-z0-9]+)/g;

function lerLinhas(arquivo) {
  if (!fs.existsSync(arquivo)) return [];
  return fs.readFileSync(arquivo, "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

// Descobre de qual produto é o link. Devolve { codigo, dados } ou null.
function identificar(r, conhecidos) {
  if (!r.ok) return null;
  const destaque = produtoEmDestaque(r.html);
  if (destaque) {
    const codigo = destaque.codigos.find((c) => conhecidos.has(c)) || destaque.codigos[0];
    return { codigo, dados: destaque.dados };
  }
  // Alguns links levam direto para a página do produto.
  const codigo = codigoDoLink(new URL(r.url).pathname);
  return codigo ? { codigo, dados: extrairDados(r.html) } : null;
}

async function main() {
  const texto = fs.existsSync(ARQ_COLADOS) ? fs.readFileSync(ARQ_COLADOS, "utf8") : "";
  const afiliados = [...new Set(texto.match(RE_AFILIADO) || [])];
  const pendentes = new Map(lerLinhas(ARQ_PRECISA).map((u) => [codigoDoLink(u), u]));
  const links = lerJson(ARQ_LINKS, {});
  const produtos = lerJson(ARQ_PRODUTOS, {});
  const ranking = lerJson(ARQ_RANKING, {});

  if (!afiliados.length) {
    console.log("Nenhum link de afiliado em LINKS-GERADOS.txt. Nada a fazer.");
    return;
  }
  console.log(`${afiliados.length} links colados, ${pendentes.size} produtos esperando link.`);

  const conhecidos = new Set(pendentes.keys());
  for (const cat of Object.values(ranking)) for (const p of cat.produtos || []) conhecidos.add(p.codigo);

  const sobraram = [];
  for (const link of afiliados) {
    const achado = identificar(await baixar(link), conhecidos);
    if (achado) {
      const { codigo, dados } = achado;
      const url = pendentes.get(codigo) || `https://www.mercadolivre.com.br/p/${codigo}`;
      links[codigo] = { link, url, em: new Date().toISOString() };
      guardarDados(produtos, codigo, links[codigo], dados);
      pendentes.delete(codigo);
      if (!conhecidos.has(codigo)) console.log(`! ${link} é do produto ${codigo}, que não está no ranking.`);
    } else {
      console.log(`! Não consegui saber de qual produto é ${link}. Ficou em LINKS-GERADOS.txt.`);
      sobraram.push(link);
    }
    await esperar(1500);
  }

  salvarJson(ARQ_LINKS, links);
  salvarJson(ARQ_PRODUTOS, produtos);
  fs.writeFileSync(ARQ_COLADOS, sobraram.join("\n") + (sobraram.length ? "\n" : ""));
  const restantes = [...pendentes.values()];
  fs.writeFileSync(ARQ_PRECISA, restantes.join("\n") + (restantes.length ? "\n" : ""));

  console.log(`${afiliados.length - sobraram.length} links ligados. ${restantes.length} produtos ainda sem link.`);
}

main();
