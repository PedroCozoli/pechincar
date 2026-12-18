// Passo 5 (automático): monta o site na pasta "site".
// Só aparecem produtos com link de afiliado, nome, foto e preço.
//
// Uso: node scripts/gerar-site.js
const path = require("path");
const fs = require("fs");
const { RAIZ, DADOS, lerJson, escapar, reais, estaCompleto, precoRecente } = require("./comum");

const config = lerJson(path.join(RAIZ, "config.json"));
const ranking = lerJson(path.join(DADOS, "ranking.json"), {});
const produtos = lerJson(path.join(DADOS, "produtos.json"), {});
const kits = lerJson(path.join(DADOS, "kits.json"), []);
const SAIDA = path.join(RAIZ, "site");
const BASE = config.urlDoSite.replace(/\/$/, "");

const AVISO =
  "<strong>Publicidade.</strong> Os botões levam ao Mercado Livre por links de afiliado: " +
  "se você comprar por eles, este site recebe uma comissão, sem custo extra para você. " +
  "A lista segue o ranking de mais vendidos do Mercado Livre. Não testamos os produtos.";

function dataCurta(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
}

function mesAno() {
  return new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", month: "long", year: "numeric" });
}

function pagina({ titulo, descricao, caminho, corpo }) {
  const url = BASE + caminho;
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapar(titulo)}</title>
<meta name="description" content="${escapar(descricao)}">
<link rel="canonical" href="${escapar(url)}">
<meta property="og:title" content="${escapar(titulo)}">
<meta property="og:description" content="${escapar(descricao)}">
<meta property="og:locale" content="pt_BR">
<link rel="stylesheet" href="${BASE}/estilo.css">
</head>
<body>
<header class="topo"><div class="faixa">
<a class="marca" href="${BASE}/">${escapar(config.nomeDoSite)}</a>${config.slogan ? `<span class="slogan">${escapar(config.slogan)}</span>` : ""}
<nav>${config.categorias.map((c) => `<a href="${BASE}/${c.slug}/">${escapar(c.nome)}</a>`).join("")}${kits.length ? `<a href="${BASE}/kits/">Kits</a>` : ""}</nav>
</div></header>
<main class="faixa">
<p class="aviso">${AVISO}</p>
${corpo}
</main>
<footer class="faixa rodape">
<p>Preços conferidos automaticamente no Mercado Livre e sujeitos a mudança. O valor certo é o que aparece no Mercado Livre na hora da compra.</p>
<p>© ${new Date().getFullYear()} ${escapar(config.nomeDoSite)}</p>
</footer>
${SCRIPT_PRECO}
</body>
</html>
`;
}

// Preço só aparece se foi conferido há 7 dias ou menos. Mais velho: "Ver preço no Mercado Livre".
const DIAS_PRECO_SITE = 7;
const SEM_PRECO = "Ver preço no Mercado Livre";

// O site é estático: este script refaz a conferência na hora em que a página é aberta,
// para um preço não passar dos 7 dias entre uma montagem e outra.
const SCRIPT_PRECO = `<script>
(function(){var lim=${DIAS_PRECO_SITE}*864e5,agora=Date.now();
document.querySelectorAll("[data-conferido]").forEach(function(e){
var t=Date.parse(e.getAttribute("data-conferido"));if(!(agora-t<=lim)){
if(e.hasAttribute("data-total")){e.remove();return;}
e.className="preco sem";e.textContent=${JSON.stringify(SEM_PRECO)};}});})();
</script>`;

function cartao(p, posicao) {
  const preco = precoRecente(p, DIAS_PRECO_SITE)
    ? `<p class="preco" data-conferido="${escapar(p.precoConferidoEm)}">${reais(p.preco)}<span>conferido em ${dataCurta(p.precoConferidoEm)}</span></p>`
    : `<p class="preco sem">${SEM_PRECO}</p>`;
  const nota = p.nota ? `<p class="nota">Nota ${p.nota.toFixed(1).replace(".", ",")}${p.avaliacoes ? ` · ${p.avaliacoes.toLocaleString("pt-BR")} avaliações` : ""}</p>` : "";
  return `<article class="produto">
${posicao ? `<span class="posicao">${posicao}º</span>` : ""}
${p.imagem ? `<img src="${escapar(p.imagem)}" alt="${escapar(p.nome)}" loading="lazy" width="200" height="200">` : ""}
<h3>${escapar(p.nome)}</h3>
${nota}
${preco}
<a class="botao" href="${escapar(p.link)}" rel="sponsored nofollow noopener" target="_blank">Ver no Mercado Livre</a>
</article>`;
}

function listaDaCategoria(cat) {
  const r = ranking[cat.slug];
  if (!r) return [];
  return r.produtos.map((x) => ({ ...produtos[x.codigo], posicao: x.posicao })).filter(estaCompleto);
}

function escrever(caminho, html) {
  const arquivo = path.join(SAIDA, caminho, "index.html");
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, html);
}

function main() {
  fs.rmSync(SAIDA, { recursive: true, force: true });
  fs.mkdirSync(SAIDA, { recursive: true });
  fs.copyFileSync(path.join(RAIZ, "estilo.css"), path.join(SAIDA, "estilo.css"));
  const urls = ["/"];

  // Vídeos gerados: ficam públicos no site para o Instagram e o Facebook buscarem
  const pastaVideos = path.join(RAIZ, "videos", "saida");
  if (fs.existsSync(pastaVideos)) {
    fs.mkdirSync(path.join(SAIDA, "videos"), { recursive: true });
    for (const arq of fs.readdirSync(pastaVideos)) {
      if (/\.(mp4|jpg)$/.test(arq)) fs.copyFileSync(path.join(pastaVideos, arq), path.join(SAIDA, "videos", arq));
    }
  }

  // Página de cada categoria
  for (const cat of config.categorias) {
    const lista = listaDaCategoria(cat);
    const titulo = `${cat.nome}: os mais vendidos do Mercado Livre em ${mesAno()}`;
    const corpo = `<h1>${escapar(titulo)}</h1>
<p class="intro">${escapar(cat.descricao)} Ordem do ranking de mais vendidos do Mercado Livre.</p>
${lista.length ? `<div class="grade">${lista.map((p) => cartao(p, p.posicao)).join("\n")}</div>` : "<p>Lista em atualização.</p>"}`;
    escrever(cat.slug, pagina({ titulo, descricao: `${cat.descricao} Preço conferido e link direto.`, caminho: `/${cat.slug}/`, corpo }));
    urls.push(`/${cat.slug}/`);
  }

  // Kits montados (dados/kits.json)
  if (kits.length) {
    const blocos = kits.map((kit) => {
      const itens = (kit.itens || []).map((c) => produtos[c]).filter(estaCompleto);
      // Total só quando todos os preços do kit são recentes; a data do total é a do preço mais antigo.
      const todosRecentes = itens.length > 0 && itens.every((p) => precoRecente(p, DIAS_PRECO_SITE));
      const total = todosRecentes ? itens.reduce((s, p) => s + p.preco, 0) : 0;
      const maisAntigo = todosRecentes ? itens.map((p) => p.precoConferidoEm).sort()[0] : "";
      return `<section class="kit">
<h2>${escapar(kit.nome)}</h2>
${kit.descricao ? `<p>${escapar(kit.descricao)}</p>` : ""}
${kit.carros ? `<p class="carros">Para: ${escapar(kit.carros.join(", "))}</p>` : ""}
<div class="grade">${itens.map((p) => cartao(p)).join("\n")}</div>
${total && itens.length === (kit.itens || []).length ? `<p class="total" data-total data-conferido="${escapar(maisAntigo)}">Total do kit: <strong>${reais(total)}</strong> (soma dos preços conferidos)</p>` : ""}
</section>`;
    });
    const titulo = "Kits de som montados, peça por peça";
    escrever("kits", pagina({ titulo, descricao: "Kits de som automotivo com cada peça e o preço total.", caminho: "/kits/", corpo: `<h1>${titulo}</h1>\n${blocos.join("\n")}` }));
    urls.push("/kits/");
  }

  // Página inicial: os 4 primeiros de cada categoria
  const secoes = config.categorias.map((cat) => {
    const lista = listaDaCategoria(cat).slice(0, 4);
    if (!lista.length) return "";
    return `<section>
<h2><a href="${BASE}/${cat.slug}/">${escapar(cat.nome)}</a></h2>
<div class="grade">${lista.map((p) => cartao(p, p.posicao)).join("\n")}</div>
<p><a class="mais" href="${BASE}/${cat.slug}/">Ver o ranking completo de ${escapar(cat.nome.toLowerCase())}</a></p>
</section>`;
  });
  const tituloInicio = `Som, multimídia e acessórios para carro mais vendidos em ${mesAno()}`;
  escrever("", pagina({
    titulo: `${config.nomeDoSite}: ${tituloInicio.toLowerCase()}`,
    descricao: "Os produtos de som automotivo, multimídia e acessórios mais vendidos do Mercado Livre, com preço conferido.",
    caminho: "/",
    corpo: `<h1>${escapar(tituloInicio)}</h1>\n${secoes.join("\n")}`,
  }));

  // Mapa do site e robots
  const hojeIso = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(path.join(SAIDA, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>${BASE}${u}</loc><lastmod>${hojeIso}</lastmod></url>`).join("\n") +
    "\n</urlset>\n");
  fs.writeFileSync(path.join(SAIDA, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${BASE}/sitemap.xml\n`);
  fs.writeFileSync(path.join(SAIDA, ".nojekyll"), "");

  const total = config.categorias.reduce((s, c) => s + listaDaCategoria(c).length, 0);
  console.log(`Site gerado em /site: ${urls.length} páginas, ${total} produtos completos.`);
}

main();
