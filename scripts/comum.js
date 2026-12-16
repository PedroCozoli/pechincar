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

// Baixa uma página seguindo redirecionamentos. Devolve { ok, status, url, html }.
async function baixar(url, tentativas = 2) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(url, { headers: CABECALHOS, redirect: "follow" });
      const html = await r.text();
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
  RAIZ, DADOS, lerJson, salvarJson, baixar, esperar,
  codigoDoLink, linkLimpo, slug, escapar, reais, hoje,
};
