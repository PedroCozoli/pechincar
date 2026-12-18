# Pechincar: site e vídeos de afiliado no automático

O sistema roda sozinho: o seu computador lê o Mercado Livre, e o GitHub, de graça, monta o site, gera os vídeos e, quando você manda, posta no YouTube, Instagram e Facebook. Sua parte é colar os links uma vez por semana, uns 2 minutos.

## Antes de tudo: garantir o nome

Reserve o nome em todos os lugares no mesmo dia, antes de divulgar:

- **Domínio:** pechincar.com.br no [registro.br](https://registro.br) (cerca de R$ 40 por ano).
- **Redes:** @pechincar no Instagram, Facebook, YouTube e TikTok.
- **Marca:** consulte "Pechincar" na busca de marcas do [INPI](https://busca.inpi.gov.br). Se o site crescer, vale registrar.

Textos prontos para os perfis:

- **Nome:** Pechincar
- **Bio:** Os mais vendidos para o seu carro, com preço conferido todo dia. Som, multimídia e acessórios. Links de afiliado.
- **Frase de abertura dos vídeos:** "Antes de comprar, pechincar."

## Como funciona

| Quando | Quem | O que acontece |
| --- | --- | --- |
| Toda segunda, 7h | Seu computador | Pede o ranking de mais vendidos de cada categoria à API oficial do Mercado Livre e lista os produtos novos em `PRECISA-DE-LINK.txt`. O GitHub abre um aviso (issue) com a lista, e você recebe por e-mail. |
| Toda terça, 7h | Seu computador | Tenta de novo só as categorias que falharam na segunda. |
| Quando chegar o aviso | Você (2 min) | Copia a lista, cola no gerador de links do painel de afiliados do Mercado Livre, clica em Gerar e cola os links gerados em `LINKS-GERADOS.txt`. |
| Em até 30 min | Seu computador | Liga cada link ao produto **pela ordem**: o 1º link é do 1º produto da lista, o 2º do 2º, e assim por diante. Nenhum link é aberto pelo robô. Se a quantidade de links for diferente da de produtos, nada é importado e o aviso da semana explica. Nome, foto e preço vêm da API oficial. |
| Toda quarta | Robô | Gera um vídeo vertical por categoria com os 5 mais vendidos: produto entrando com animação, preço de antes riscado e o de agora, selo de desconto, narração com voz de IA e legenda. Abre com o produto que mais caiu de preço. Tudo com ferramentas grátis. |
| Quando você mandar | Você | Depois de assistir ao vídeo, rode à mão o workflow **4. Postar um vídeo (só manual)** na aba Actions. Ele posta um vídeo da fila em cada rede configurada. Nada é postado sozinho. |
| Todo dia, 7h | Seu computador | Tenta conferir os preços e envia os dados. O site é republicado. |

Produto sem link, nome, foto ou preço não aparece no site nem nos vídeos. Link de afiliado nunca é encurtado nem alterado, como o programa exige.

## Instalar (uma vez, uns 15 minutos)

1. Crie uma conta grátis no [GitHub](https://github.com) e um repositório novo chamado `pechincar`.
2. Envie todos os arquivos desta pasta para o repositório, mantendo as pastas. A pasta `.github` precisa ir junto (no Mac e no Windows ela pode estar oculta).
3. No repositório, vá em **Settings → Pages** e em "Source" escolha **GitHub Actions**.
4. Em **Settings → Actions → General → Workflow permissions**, marque **Read and write permissions** e salve.
5. Em `config.json`, troque `SEU-USUARIO` pelo seu usuário do GitHub.
6. No computador, rode `scripts\rodar-local.cmd ranking`. O primeiro aviso com a lista chega em seguida.

O site fica em `https://SEU-USUARIO.github.io/pechincar`. Dá para usar um domínio próprio depois, em Settings → Pages.

## Colar os links (toda semana)

1. Abra o aviso que chegou (aba **Issues**) e copie a lista de endereços.
2. No painel de afiliados do Mercado Livre, abra o **Gerador de links**, cole a lista inteira (uma por linha), escolha a etiqueta e clique em **Gerar**.
3. Copie todos os links gerados.
4. No GitHub, abra `LINKS-GERADOS.txt`, clique no lápis, cole e clique em **Commit changes**.

Cole **todos os links de uma vez, na mesma ordem da lista**. O robô liga cada link ao produto da mesma linha. Se faltar ou sobrar link, nada é importado e o aviso da semana pede para gerar de novo.

## Ajustes

- **Categorias:** em `config.json`, cada categoria usa o nome exato que ela tem no Mercado Livre (`nomeNoMercadoLivre`). O robô acha o código sozinho. Se ele avisar que não achou, confira o nome na página da categoria. Se preferir, coloque o código direto em `"mercadoLivreId": "MLB...."`.
- **Quantos produtos por categoria:** `produtosPorCategoria` em `config.json`.
- **Kits:** em `dados/kits.json`, liste os códigos dos produtos (aparecem em `dados/produtos.json`), por exemplo:

```json
[
  {
    "nome": "Kit som de entrada",
    "descricao": "Rádio Bluetooth e módulo para quem está começando.",
    "carros": ["HB20", "Onix", "Polo"],
    "itens": ["MLB12345678", "MLB87654321"]
  }
]
```

## A parte que roda no seu computador

Os pedidos à API do Mercado Livre rodam aqui, pelo Agendador de Tarefas do Windows (pelo lançador `scripts\sem-janela.vbs`, que não abre janela e devolve o código de erro):

- **Pechincar - rodada do dia:** todo dia às 7h. Acorda o computador se ele estiver em suspensão; se estiver desligado, roda assim que possível. Se o `git pull` falhar, tenta de novo 3 vezes, com 30 s entre elas.
- **Pechincar - links colados:** a cada 30 minutos, só trabalha se houver links novos. Se a rodada do dia estiver rodando, sai sem fazer nada (as duas nunca rodam juntas; veja `logs/trava.log`).

O computador precisa estar ligado e com a sua sessão do Windows aberta (pode estar bloqueada). O que aconteceu fica em `logs/rodar-local.log`. Quando falha, o Agendador mostra o resultado diferente de 0x0: 0x1 = não sincronizou com o GitHub, 0x2 = um script falhou, 0x3 = desistiu de esperar a outra tarefa. Para rodar na hora, abra `scripts\rodar-local.cmd`. Não mude esta pasta de lugar sem refazer as tarefas.

## Se algo der errado

- **Aba Actions com X vermelho:** clique no item para ver a mensagem. Os scripts escrevem em português o que aconteceu.
- **Ranking ou preço que não veio:** os dados só vêm da API oficial. Se ela recusar, o robô mantém os dados anteriores. Preço conferido há mais de 7 dias some do site (aparece "Ver preço no Mercado Livre"), e há mais de 3 dias não entra em vídeo nem é postado.
- **Categoria que falhou no ranking:** o aviso da semana diz qual falhou. A API só funciona com as variáveis de ambiente do Windows `ML_CLIENT_ID` e `ML_CLIENT_SECRET`, do aplicativo criado em [Mercado Livre Developers](https://developers.mercadolivre.com.br).
- **Links não importados:** quantidade de links diferente da lista. Os links ficam em `LINKS-GERADOS.txt`; gere de novo a partir da lista do aviso e cole todos no lugar deles.

## Cuidados

- O aviso de publicidade aparece no topo de toda página, como pede o Conar. Não tire.
- Não use Google Ads levando para estas páginas com o objetivo de empurrar o link de afiliado: o programa proíbe.
- O robô **não lê páginas** do Mercado Livre (o guia de boas práticas do DevCenter proíbe web crawling) e **nunca abre os links de afiliado** (contaria como clique artificial). A leitura antiga de páginas ficou no código, desligada por `LER_PAGINAS_ML=0` em `scripts/rodar-local.cmd`. Não ligue sem autorização por escrito do Mercado Livre.

## Testar no seu computador (opcional)

Com o Node.js 20 instalado, dá para testar a leitura antiga de páginas (desligada) com páginas falsas, sem acessar o Mercado Livre:

```
set LER_PAGINAS_ML=1 && node --require ./teste/simular-mercado-livre.js scripts/buscar-mais-vendidos.js
```

## Vídeos e postagem automática

O "antes e agora" do preço só aparece quando a queda é real: vem do registro diário de preços que o sistema guarda (comparando com uma semana antes) ou do preço riscado no próprio anúncio. Nas primeiras semanas, enquanto o histórico se forma, só o preço riscado é usado.

Os vídeos são gerados sem custo: as telas são desenhadas por código, a voz é a Kokoro (roda no próprio GitHub, licença livre para uso comercial) e o FFmpeg monta o vídeo. Cada vídeo leva o selo "Publicidade · link de afiliado · narração feita com IA" na tela, e a descrição repete os dois avisos, como pedem o Conar e o YouTube.

A voz pode ser trocada em `config.json`, com `"voz": "pm_alex"` (masculina) ou `"pf_dora"` (feminina, o padrão).

Para postar, cada rede precisa de chaves guardadas em **Settings → Secrets and variables → Actions → New repository secret**. Rede sem chave é pulada; o vídeo fica pronto em `videos/saida` para você postar à mão se quiser.

### YouTube (grátis, até 100 envios por dia)

1. No [Google Cloud Console](https://console.cloud.google.com), crie um projeto e ative a **YouTube Data API v3**.
2. Em **Tela de consentimento OAuth**, escolha "Externo", preencha o básico e clique em **Publicar app** (em produção). Se ficar em "Teste", a chave para de funcionar a cada 7 dias.
3. Em **Credenciais**, crie um **ID do cliente OAuth** do tipo "Aplicativo da Web", com o endereço de redirecionamento `https://developers.google.com/oauthplayground`. Guarde o ID e a chave secreta.
4. No [OAuth Playground](https://developers.google.com/oauthplayground), clique na engrenagem, marque "Use your own OAuth credentials" e cole o ID e a chave.
5. No campo de escopo, escreva `https://www.googleapis.com/auth/youtube.upload`, clique em **Authorize APIs**, entre com a conta do canal Pechincar e depois clique em **Exchange authorization code for tokens**.
6. Crie os três secrets: `YT_CLIENT_ID`, `YT_CLIENT_SECRET` e `YT_REFRESH_TOKEN` (o "Refresh token" que apareceu).

### Instagram e Facebook (grátis)

Precisa de: Instagram profissional (comercial ou criador) ligado à página Pechincar do Facebook.

1. Em [Meta for Developers](https://developers.facebook.com), crie um app do tipo **Empresa**.
2. No **Explorador da API do Graph**, escolha o app e gere um token de usuário com as permissões `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic` e `instagram_content_publish`.
3. Troque por um token de longa duração (botão de informações do token → "Abrir no depurador de token" → "Estender token de acesso").
4. Com esse token, consulte `me/accounts`: copie o `id` da página e o `access_token` dela (o token da página não expira).
5. Consulte `ID-DA-PAGINA?fields=instagram_business_account` e copie o `id` que aparecer.
6. Crie os secrets: `META_TOKEN` (token da página), `FB_PAGE_ID` e `IG_USER_ID`.

O Instagram e o Facebook buscam o vídeo no seu site, por isso o vídeo é postado lá um dia depois de gerado. No Instagram o link não é clicável: a legenda manda para a bio, onde fica o endereço do site.

### TikTok

A postagem automática no TikTok exige aprovação de app pela plataforma. Por enquanto, baixe o vídeo da pasta `videos/saida` e poste à mão.

### Para não ser punido pelas plataformas

- Um vídeo por dia por rede, no máximo. O YouTube derruba canais que postam em massa vídeos iguais.
- O roteiro varia a cada semana, mas vale gravar de vez em quando um vídeo seu, de dica ou comparação, para o canal não ser só automático.
