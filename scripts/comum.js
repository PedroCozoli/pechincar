// Funções usadas por todos os scripts.
const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..");
const DADOS = path.join(RAIZ, "dados");

const CABECALHOS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "pt-BR,pt;q=0.9",
};

function lerJson(arquivo, padrao) {
  try {
    return JSON.parse(fs.readFileSync(arquivo, "utf8"));
  } catch {
    return padrao;
  }
}

function salvarJson(arquivo, dados) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, JSON.stringify(dados, null, 2) + "\n");
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Ler o HTML das páginas do Mercado Livre (ranking e produtos) fica DESLIGADO.
// O guia de boas práticas do DevCenter proíbe web crawling: os dados vêm só da API oficial.
// O código da leitura continua aqui, mas só roda com LER_PAGINAS_ML=1.
const LER_PAGINAS = process.env.LER_PAGINAS_ML === "1";

// Status devolvido quando o Mercado Livre troca a página por uma verificação de conta.
const BLOQUEIO = "verificação de conta";

// Baixa uma página seguindo redirecionamentos. Devolve { ok, status, url, html }.
async function baixar(url, tentativas = 2) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(url, { headers: CABECALHOS, redirect: "follow" });
      const html = await r.text();
      if (r.url.includes("/account-verification")) return { ok: false, status: BLOQUEIO, url: r.url, html: "" };
      if (r.ok) return { ok: true, status: r.status, url: r.url, html };
      if (i === tentativas - 1) return { ok: false, status: r.status, url: r.url, html: "" };
    } catch (e) {
      if (i === tentativas - 1) return { ok: false, status: String(e.message || e), url, html: "" };
    }
    await esperar(3000);
  }
}

// Tira o código do produto de qualquer link do Mercado Livre.
// "/p/MLB12345" é um produto de catálogo; "MLB-12345" é um anúncio.
function codigoDoLink(url) {
  if (!url) return null;
  let m = url.match(/\/p\/(MLB\d+)/i);
  if (m) return m[1].toUpperCase();
  m = url.match(/(MLB)-?(\d{6,})/i);
  if (m) return (m[1] + m[2]).toUpperCase();
  return null;
}

// Copia do texto o objeto JSON que começa na posição dada.
function objetoEm(texto, inicio) {
  let nivel = 0, emTexto = false;
  for (let i = inicio; i < texto.length; i++) {
    const c = texto[i];
    if (emTexto) {
      if (c === "\\") i++;
      else if (c === '"') emTexto = false;
    } else if (c === '"') emTexto = true;
    else if (c === "{") nivel++;
    else if (c === "}" && --nivel === 0) return JSON.parse(texto.slice(inicio, i + 1));
  }
  return null;
}

// O link de afiliado abre uma página com o produto dele em destaque, seguido de outros parecidos.
// Devolve { codigos, dados } do produto em destaque, ou null se não der para ter certeza.
function produtoEmDestaque(html) {
  try {
    const marca = '"polycards":[';
    const i = html.indexOf(marca + "{");
    if (i < 0) return null;
    const cartao = objetoEm(html, i + marca.length);
    const foto = cartao.pictures.pictures[0].id;
    // A foto de compartilhamento da página é a do destaque: se não bater, não arrisca.
    const capa = html.match(/<meta property="og:image" content="([^"]+)"/);
    if (!capa || !capa[1].includes(foto)) return null;

    const parte = (tipo) => ((cartao.components || []).find((c) => c.type === tipo) || {})[tipo];
    const preco = parte("price") || {};
    const atual = preco.current_price && preco.current_price.value;
    const antes = preco.previous_price && preco.previous_price.value;
    const nota = ((parte("review_compacted") || {}).alt_text || "").match(/([\d.,]+) de 5/);
    return {
      codigos: [cartao.metadata.product_id, cartao.metadata.id].filter(Boolean),
      dados: {
        nome: (parte("title") || {}).text || null,
        imagem: `https://http2.mlstatic.com/D_NQ_NP_2X_${foto}-F.webp`,
        preco: atual || null,
        precoOriginal: atual && antes > atual ? antes : null,
        nota: nota ? Number(nota[1].replace(",", ".")) : null,
        avaliacoes: null,
      },
    };
  } catch {
    return null;
  }
}

// Produto pronto para aparecer: nome de verdade, foto, preço e link.
function estaCompleto(p) {
  return Boolean(p && p.link && p.nome && p.nome !== p.codigo && p.imagem && p.preco);
}

// O preço foi conferido há no máximo `dias` dias? Sem data de conferência, não conta como recente.
function precoRecente(p, dias, agora = Date.now()) {
  if (!p || !p.preco || !p.precoConferidoEm) return false;
  const quando = Date.parse(p.precoConferidoEm);
  return !isNaN(quando) && agora - quando <= dias * 24 * 3600 * 1000;
}

// Link limpo do produto, sem rastreio.
function linkLimpo(url) {
  return url.split("#")[0].split("?")[0];
}

function slug(texto) {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

function escapar(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function reais(valor) {
  if (valor == null || isNaN(valor)) return "";
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function hoje() {
  return new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

module.exports = {
  RAIZ, DADOS, lerJson, salvarJson, baixar, esperar, LER_PAGINAS,
  BLOQUEIO, produtoEmDestaque, estaCompleto, precoRecente,
  codigoDoLink, linkLimpo, slug, escapar, reais, hoje,
};
