// Passo 3 (automático, depois que você cola os links):
// lê os links de afiliado colados em LINKS-GERADOS.txt e liga cada um ao seu produto
// PELA ORDEM: o 1º link é do 1º produto de PRECISA-DE-LINK.txt, o 2º do 2º, e assim por diante.
// (O gerador de links do painel de afiliados devolve os links na mesma ordem da lista colada.)
//
// Nenhum link é aberto: abrir o link de afiliado pelo robô contaria como clique artificial.
// Nome, foto e preço vêm depois, pela API oficial (atualizar-dados.js).
//
// Se a quantidade de links for diferente da de produtos, NADA é importado:
// os links ficam em LINKS-GERADOS.txt e o problema vai para dados/problema-links.json,
// que faz o GitHub reabrir o aviso da semana com a explicação.
//
// Uso: node scripts/importar-links.js
const path = require("path");
const fs = require("fs");
const { RAIZ, DADOS, lerJson, salvarJson, codigoDoLink } = require("./comum");
const { guardarDados } = require("./atualizar-dados");

const ARQ_COLADOS = path.join(RAIZ, "LINKS-GERADOS.txt");
const ARQ_PRECISA = path.join(RAIZ, "PRECISA-DE-LINK.txt");
const ARQ_LINKS = path.join(DADOS, "links.json");
const ARQ_PRODUTOS = path.join(DADOS, "produtos.json");
const ARQ_PROBLEMA = path.join(DADOS, "problema-links.json");

const RE_AFILIADO = /https?:\/\/(?:meli\.la\/[A-Za-z0-9]+|(?:www\.)?mercadolivre\.com\/sec\/[A-Za-z0-9]+)/g;

function lerLinhas(arquivo) {
  if (!fs.existsSync(arquivo)) return [];
  return fs.readFileSync(arquivo, "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

function avisarProblema(mensagem, afiliados, produtos) {
  salvarJson(ARQ_PROBLEMA, {
    em: new Date().toISOString(),
    mensagem,
    linksColados: afiliados.length,
    produtosNaLista: produtos.length,
  });
  console.log(`! ${mensagem}`);
}

// Liga links a produtos pela ordem. Devolve { ok, mensagem?, pares? } sem mexer em arquivos.
function parear(afiliados, linhasPrecisa) {
  const produtos = linhasPrecisa.map((url) => ({ url, codigo: codigoDoLink(url) }));
  const semCodigo = produtos.filter((p) => !p.codigo);
  if (semCodigo.length) {
    return { ok: false, mensagem: `PRECISA-DE-LINK.txt tem ${semCodigo.length} linha(s) sem código de produto (ex.: ${semCodigo[0].url}). Nenhum link foi importado.` };
  }
  if (afiliados.length !== produtos.length) {
    return {
      ok: false,
      mensagem:
        `Foram colados ${afiliados.length} links em LINKS-GERADOS.txt, mas a lista PRECISA-DE-LINK.txt tem ${produtos.length} produtos. ` +
        "Como os links são ligados pela ordem, nenhum foi importado. Gere os links de novo a partir da lista abaixo, " +
        "na mesma ordem, e cole todos de uma vez no lugar dos que estão em LINKS-GERADOS.txt.",
    };
  }
  return { ok: true, pares: produtos.map((p, i) => ({ ...p, link: afiliados[i] })) };
}

function main() {
  const texto = fs.existsSync(ARQ_COLADOS) ? fs.readFileSync(ARQ_COLADOS, "utf8") : "";
  // Sem tirar repetidos: a posição de cada link é o que diz de qual produto ele é.
  const afiliados = texto.match(RE_AFILIADO) || [];
  const linhasPrecisa = lerLinhas(ARQ_PRECISA);

  if (!afiliados.length) {
    console.log("Nenhum link de afiliado em LINKS-GERADOS.txt. Nada a fazer.");
    return;
  }
  console.log(`${afiliados.length} links colados, ${linhasPrecisa.length} produtos esperando link.`);

  const r = parear(afiliados, linhasPrecisa);
  if (!r.ok) {
    avisarProblema(r.mensagem, afiliados, linhasPrecisa);
    return; // não importa nada; LINKS-GERADOS.txt e PRECISA-DE-LINK.txt ficam como estão
  }

  const links = lerJson(ARQ_LINKS, {});
  const produtos = lerJson(ARQ_PRODUTOS, {});
  const agora = new Date().toISOString();
  for (const { codigo, url, link } of r.pares) {
    links[codigo] = { link, url, em: agora };
    guardarDados(produtos, codigo, links[codigo], {});
  }

  salvarJson(ARQ_LINKS, links);
  salvarJson(ARQ_PRODUTOS, produtos);
  fs.writeFileSync(ARQ_COLADOS, "");
  fs.writeFileSync(ARQ_PRECISA, "");
  if (fs.existsSync(ARQ_PROBLEMA)) fs.unlinkSync(ARQ_PROBLEMA);
  console.log(`${r.pares.length} links ligados pela ordem. Nenhum produto ainda sem link.`);
}

if (require.main === module) main();
module.exports = { parear };
