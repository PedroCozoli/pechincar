// Troca o acesso à internet por páginas falsas, para testar o fluxo sem o Mercado Livre.
// Uso: node --require ./teste/simular-mercado-livre.js scripts/<script>.js
const produtos = {
  MLB111111: { nome: "Módulo Amplificador Teste 400W 4 Canais", preco: 154.52, nota: 4.8, n: 12034 },
  MLB222222: { nome: "Rádio Bluetooth Teste USB 1 Din", preco: 346.0, nota: 4.7, n: 5310 },
  MLB333333: { nome: "Central Multimídia Teste 7 Polegadas CarPlay", preco: 262.2, nota: 4.5, n: 880 },
  MLB444444: { nome: "Compressor de Ar Portátil Teste Digital", preco: 189.9, nota: 4.6, n: 22011 },
};
const daCategoria = {
  "Som Automotivo": ["MLB111111", "MLB222222"],
  "Centrais Multimídia": ["MLB333333"],
  "Ferramentas para Veículos": ["MLB444444"],
};
const ids = { "Som Automotivo": "MLB900001", "Centrais Multimídia": "MLB900002", "Ferramentas para Veículos": "MLB900003" };
const porId = Object.fromEntries(Object.entries(ids).map(([n, i]) => [i, n]));
// links curtos falsos: meli.la/AAA -> produto
const curtos = { "meli.la/AAA111": "MLB111111", "meli.la/BBB222": "MLB222222", "meli.la/CCC333": "MLB333333", "meli.la/DDD444": "MLB444444" };

function resposta(url, corpo, status = 200, final = url) {
  return { ok: status < 400, status, url: final, text: async () => corpo };
}

global.fetch = async (url) => {
  if (url.startsWith("https://api.mercadolibre.com/categories/MLB1747")) {
    return resposta(url, JSON.stringify({ children_categories: Object.entries(ids).map(([name, id]) => ({ id, name })) }));
  }
  if (url.startsWith("https://api.mercadolibre.com/categories/")) {
    return resposta(url, JSON.stringify({ children_categories: [] }));
  }
  let m = url.match(/mais-vendidos\/(MLB\d+)/);
  if (m) {
    const lista = daCategoria[porId[m[1]]] || [];
    const html = lista.map((c) => `<a href="https://www.mercadolivre.com.br/produto-${c}/p/${c}?pdp_filters=x">x</a>` +
      `<a href="https://click1.mercadolivre.com.br/ad?${c}">ad</a>`).join("") +
      `<script>{"url":"https:\\u002F\\u002Fwww.mercadolivre.com.br\\u002Foutro\\u002Fp\\u002F${lista[0]}"}</script>`;
    return resposta(url, `<html>${html}</html>`);
  }
  for (const [curto, codigo] of Object.entries(curtos)) {
    if (url.includes(curto)) return resposta(url, "<html></html>", 200, `https://www.mercadolivre.com.br/produto-${codigo}/p/${codigo}?matt_tool=1`);
  }
  m = url.match(/\/p\/(MLB\d+)/);
  if (m && produtos[m[1]]) {
    const p = produtos[m[1]];
    const ld = { "@type": "Product", name: p.nome, image: `https://http2.mlstatic.com/${m[1]}.webp`,
      offers: { "@type": "Offer", price: p.preco, priceCurrency: "BRL" },
      aggregateRating: { ratingValue: p.nota, reviewCount: p.n } };
    return resposta(url, `<html><head><meta property="og:title" content="${p.nome} | Mercado Livre"><script type="application/ld+json">${JSON.stringify(ld)}</script></head></html>`);
  }
  return resposta(url, "", 404);
};
global.setTimeout = ((orig) => (fn, ms, ...a) => orig(fn, 0, ...a))(global.setTimeout);
