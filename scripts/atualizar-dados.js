// Passo 4 (automático, todo dia):
// abre a página de cada produto que tem link e atualiza nome, foto, preço e nota.
// Se uma página não abrir, os dados anteriores ficam como estão.
//
// Uso: node scripts/atualizar-dados.js
const path = require("path");
const { DADOS, lerJson, salvarJson, baixar, esperar } = require("./comum");

const ARQ_RANKING = path.join(DADOS, "ranking.json");
const ARQ_LINKS = path.join(DADOS, "links.json");
const ARQ_PRODUTOS = path.join(DADOS, "produtos.json");

function meta(html, nome) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${nome}["'][^>]+content=["']([^"']+)`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${nome}["']`, "i");
  const m = html.match(re) || html.match(re2);
  return m ? decodificar(m[1]) : null;
}

function decodificar(t) {
  return t
    .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

// Lê os blocos de dados estruturados (JSON-LD) que a página traz para o Google.
function jsonLd(html) {
  const blocos = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const dado = JSON.parse(m[1]);
      blocos.push(...(Array.isArray(dado) ? dado : [dado]));
    } catch {}
  }
  return blocos.find((b) => b && /Product/i.test(b["@type"])) || null;
}

function extrairDados(html) {
  const ld = jsonLd(html);
  const oferta = ld && (Array.isArray(ld.offers) ? ld.offers[0] : ld.offers);
  let preco = oferta && Number(oferta.price || oferta.lowPrice);

  if (!preco) {
    const m = html.match(/<meta[^>]+itemprop=["']price["'][^>]+content=["']([\d.]+)/i);
    if (m) preco = Number(m[1]);
  }
  if (!preco) {
    // ignora o preço riscado ("de") e pega o preço atual
    const semRiscado = html.replace(/<s[^>]*andes-money-amount--previous[\s\S]*?<\/s>/g, "");
    const m = semRiscado.match(/andes-money-amount__fraction[^>]*>([\d.]+)<\/span>(?:[\s\S]{0,200}?andes-money-amount__cents[^>]*>(\d{2})<)?/);
    if (m) preco = Number(m[1].replace(/\./g, "") + "." + (m[2] || "00"));
  }

  // Preço "de" (riscado) do anúncio, quando existe
  let precoOriginal = null;
  let mo = html.match(/"original_price"\s*:\s*([\d.]+)/);
  if (mo) precoOriginal = Number(mo[1]);
  if (!precoOriginal) {
    mo = html.match(/andes-money-amount--previous[\s\S]{0,400}?andes-money-amount__fraction[^>]*>([\d.]+)<\/span>(?:[\s\S]{0,200}?andes-money-amount__cents[^>]*>(\d{2})<)?/);
    if (mo) precoOriginal = Number(mo[1].replace(/\./g, "") + "." + (mo[2] || "00"));
  }

  const nota = ld && ld.aggregateRating ? Number(ld.aggregateRating.ratingValue) : null;
  const avaliacoes = ld && ld.aggregateRating ? Number(ld.aggregateRating.reviewCount || ld.aggregateRating.ratingCount) : null;
  let imagem = (ld && (Array.isArray(ld.image) ? ld.image[0] : ld.image)) || meta(html, "og:image");
  let nome = (ld && ld.name) || meta(html, "og:title");
  if (nome) nome = nome.replace(/\s*\|\s*Mercado\s*Livre.*$/i, "").trim();

  return {
    nome: nome || null,
    imagem: imagem || null,
    preco: preco && preco > 0 ? preco : null,
    precoOriginal: precoOriginal && preco && precoOriginal > preco ? precoOriginal : null,
    nota: nota || null,
    avaliacoes: avaliacoes || null,
  };
}

async function main() {
  const ranking = lerJson(ARQ_RANKING, {});
  const links = lerJson(ARQ_LINKS, {});
  const produtos = lerJson(ARQ_PRODUTOS, {});
  let ok = 0, falhas = 0;

  const codigos = new Set();
  for (const cat of Object.values(ranking)) for (const p of cat.produtos || []) codigos.add(p.codigo);

  for (const codigo of codigos) {
    if (!links[codigo]) continue;
    const url = links[codigo].url;
    const r = await baixar(url);
    if (!r.ok) {
      console.log(`! ${codigo}: página não abriu (${r.status}). Mantive os dados anteriores.`);
      falhas++;
      await esperar(1500);
      continue;
    }
    const novo = extrairDados(r.html);
    const antigo = produtos[codigo] || {};
    produtos[codigo] = {
      codigo,
      url,
      link: links[codigo].link,
      nome: novo.nome || antigo.nome || codigo,
      imagem: novo.imagem || antigo.imagem || null,
      preco: novo.preco ?? antigo.preco ?? null,
      nota: novo.nota ?? antigo.nota ?? null,
      avaliacoes: novo.avaliacoes ?? antigo.avaliacoes ?? null,
      precoOriginal: novo.preco ? novo.precoOriginal : antigo.precoOriginal ?? null,
      precoConferidoEm: novo.preco ? new Date().toISOString() : antigo.precoConferidoEm || null,
      historico: antigo.historico || [],
    };
    // Guarda um preço por dia (últimos 120 dias) para o "antes e agora" dos vídeos
    if (novo.preco) {
      const dia = new Date().toISOString().slice(0, 10);
      const h = produtos[codigo].historico.filter((x) => x.d !== dia);
      h.push({ d: dia, p: novo.preco });
      produtos[codigo].historico = h.slice(-120);
    }
    if (antigo.preco && novo.preco && antigo.preco !== novo.preco) {
      console.log(`${codigo}: preço mudou de ${antigo.preco} para ${novo.preco}`);
    }
    ok++;
    await esperar(1500);
  }

  salvarJson(ARQ_PRODUTOS, produtos);
  console.log(`Dados atualizados: ${ok} produtos. Falhas: ${falhas}.`);
}

if (require.main === module) main();
module.exports = { extrairDados };
