// Passo 3 (automático, depois que você cola os links):
// lê os links de afiliado colados em LINKS-GERADOS.txt e liga cada um ao seu produto.
//
// Cada link é aberto para ver para qual produto ele leva, então a ordem não importa.
// Se algum link não abrir, e a quantidade bater com PRECISA-DE-LINK.txt,
// o script usa a ordem das linhas.
//
// Uso: node scripts/importar-links.js
const path = require("path");
const fs = require("fs");
const { RAIZ, DADOS, lerJson, salvarJson, baixar, esperar, codigoDoLink } = require("./comum");

const ARQ_COLADOS = path.join(RAIZ, "LINKS-GERADOS.txt");
const ARQ_PRECISA = path.join(RAIZ, "PRECISA-DE-LINK.txt");
const ARQ_LINKS = path.join(DADOS, "links.json");

const RE_AFILIADO = /https?:\/\/(?:meli\.la\/[A-Za-z0-9]+|(?:www\.)?mercadolivre\.com\/sec\/[A-Za-z0-9]+)/g;

function lerLinhas(arquivo) {
  if (!fs.existsSync(arquivo)) return [];
  return fs.readFileSync(arquivo, "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

async function main() {
  const texto = fs.existsSync(ARQ_COLADOS) ? fs.readFileSync(ARQ_COLADOS, "utf8") : "";
  const afiliados = [...new Set(texto.match(RE_AFILIADO) || [])];
  const pendentes = lerLinhas(ARQ_PRECISA);
  const links = lerJson(ARQ_LINKS, {});

  if (!afiliados.length) {
    console.log("Nenhum link de afiliado em LINKS-GERADOS.txt. Nada a fazer.");
    return;
  }
  console.log(`${afiliados.length} links colados, ${pendentes.length} produtos esperando link.`);

  const codigosPendentes = new Map(pendentes.map((u) => [codigoDoLink(u), u]));
  const semDestino = [];
  let ligados = 0;

  for (const link of afiliados) {
    const r = await baixar(link);
    const destino = r.url && r.url !== link ? r.url : null;
    // O destino pode trazer o código no caminho ou num parâmetro.
    const codigo = codigoDoLink(destino) || codigoDoLink(r.html.slice(0, 20000));
    if (codigo) {
      links[codigo] = { link, url: codigosPendentes.get(codigo) || destino, em: new Date().toISOString() };
      codigosPendentes.delete(codigo);
      ligados++;
    } else {
      semDestino.push(link);
    }
    await esperar(800);
  }

  // Plano B: link que não abriu é ligado pela ordem, se a conta fechar.
  if (semDestino.length) {
    if (afiliados.length === pendentes.length) {
      afiliados.forEach((link, i) => {
        if (!semDestino.includes(link)) return;
        const url = pendentes[i];
        const codigo = codigoDoLink(url);
        links[codigo] = { link, url, em: new Date().toISOString(), pelaOrdem: true };
        codigosPendentes.delete(codigo);
        ligados++;
      });
      console.log(`${semDestino.length} links não abriram e foram ligados pela ordem das linhas.`);
    } else {
      console.log(
        `! ${semDestino.length} links não abriram e a quantidade não bate com a lista. ` +
          "Eles ficaram em LINKS-GERADOS.txt para a próxima tentativa."
      );
    }
  }

  salvarJson(ARQ_LINKS, links);

  const sobraram = afiliados.filter((l) => !Object.values(links).some((v) => v.link === l));
  fs.writeFileSync(ARQ_COLADOS, sobraram.join("\n") + (sobraram.length ? "\n" : ""));
  const restantes = [...codigosPendentes.values()];
  fs.writeFileSync(ARQ_PRECISA, restantes.join("\n") + (restantes.length ? "\n" : ""));

  console.log(`${ligados} produtos ganharam link. ${restantes.length} ainda sem link.`);
}

main();
