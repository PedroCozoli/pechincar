"""
Gera um vídeo vertical (9:16) por categoria com os 5 mais vendidos da semana.

Tudo grátis: as camadas são desenhadas com Pillow, a narração sai da voz Kokoro
(roda no próprio servidor, sem API paga) e o FFmpeg anima e junta tudo.

O vídeo abre com o produto que mais baixou de preço (quando houver), mostra cada
produto entrando com animação, o preço de antes riscado e o de agora subindo,
e um selo com o desconto.

Uso: python videos/gerar_videos.py [slug-da-categoria]
Saída: videos/saida/<semana>-<categoria>.mp4 e um .json com título, descrição e links.
"""
import hashlib
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

RAIZ = Path(__file__).resolve().parent.parent
DADOS = RAIZ / "dados"
SAIDA = RAIZ / "videos" / "saida"
FONTES = RAIZ / "fontes"
MODELO = Path(os.environ.get("KOKORO_MODELO", RAIZ / "videos" / "modelo" / "kokoro-v1.0.int8.onnx"))
VOZES = Path(os.environ.get("KOKORO_VOZES", RAIZ / "videos" / "modelo" / "voices-v1.0.bin"))

L, A = 1080, 1920
FPS = 30
TOP = 5
TRANS = 0.3  # duração da transição entre telas
BRASILIA = timezone(timedelta(hours=-3))

FUNDO = (14, 16, 22)
AMARELO = (255, 214, 0)
VERDE = (0, 184, 100)
VERMELHO = (235, 64, 52)
BRANCO = (247, 248, 250)
CINZA = (176, 182, 194)
ESCURO = (14, 16, 22)

CARD = 700          # lado do cartão com a foto
CARD_Y = 575        # centro vertical do cartão
Y_PRECO = 1200      # linha do preço riscado
Y_LEGENDA = 1470    # topo da legenda


def fonte(peso, tamanho):
    nomes = {"r": "Inter-Regular.otf", "s": "Inter-SemiBold.otf", "b": "Inter-Bold.otf", "x": "Inter-ExtraBold.otf"}
    return ImageFont.truetype(str(FONTES / nomes[peso]), tamanho)


def ler(arquivo, padrao):
    try:
        return json.loads(Path(arquivo).read_text(encoding="utf-8"))
    except Exception:
        return padrao


def reais(v):
    s = f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"R$ {s}"


def reais_falado(v):
    return f"{int(round(v))} reais"


def ddmm(iso_dia):
    return f"{iso_dia[8:10]}/{iso_dia[5:7]}"


def quebrar(texto, f, largura, max_linhas=None):
    palavras, linhas, atual = texto.split(), [], ""
    for p in palavras:
        teste = (atual + " " + p).strip()
        if f.getlength(teste) <= largura:
            atual = teste
        else:
            if atual:
                linhas.append(atual)
            atual = p
    if atual:
        linhas.append(atual)
    if max_linhas and len(linhas) > max_linhas:
        linhas = linhas[:max_linhas]
        while f.getlength(linhas[-1] + "…") > largura and " " in linhas[-1]:
            linhas[-1] = linhas[-1].rsplit(" ", 1)[0]
        linhas[-1] += "…"
    return linhas


def nome_curto(nome, palavras=7):
    """Título do anúncio enxuto para a narração (sem repetições, poucas palavras)."""
    vistas, saida = set(), []
    for p in re.sub(r"\s+", " ", nome).split():
        k = p.lower().strip(",.-")
        if k in vistas and len(k) > 2:
            continue
        vistas.add(k)
        saida.append(p)
    return " ".join(saida[:palavras]).rstrip(",.-")


def baixar_imagem(url):
    if not url:
        return None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20) as r:
            return Image.open(BytesIO(r.read())).convert("RGBA")
    except Exception as e:
        print(f"  imagem não baixou ({e}); sigo sem foto")
        return None


# ---------- preço: antes e agora ----------

DIAS_PRECO_VIDEO = 3  # só entra produto com preço conferido há 3 dias ou menos


def preco_recente(p, agora, dias=DIAS_PRECO_VIDEO):
    """O preço foi conferido há no máximo `dias` dias? Sem data, não conta."""
    data = p.get("precoConferidoEm")
    if not p.get("preco") or not data:
        return False
    try:
        quando = datetime.fromisoformat(data.replace("Z", "+00:00"))
    except ValueError:
        return False
    return timedelta(0) <= agora - quando <= timedelta(days=dias)


def comparacao(p, hoje):
    """Devolve {'antes','rotulo','fala','pct'} quando há queda real e comprovável de preço.
    O "antes" só vem do histórico registrado (com a data do registro) ou do preço riscado
    do anúncio (com a data em que foi conferido). Sempre com data no rótulo da tela."""
    preco = p.get("preco")
    if not preco:
        return None
    hist = sorted(p.get("historico") or [], key=lambda x: x["d"])
    limite = (hoje - timedelta(days=7)).strftime("%Y-%m-%d")
    antigos = [x for x in hist if x["d"] <= limite]
    if antigos and antigos[-1]["p"] > preco * 1.03:
        antes = antigos[-1]["p"]
        return {"antes": antes, "rotulo": f"preço em {ddmm(antigos[-1]['d'])}", "fala": f"no dia {ddmm(antigos[-1]['d'])}",
                "pct": round((antes - preco) / antes * 100)}
    original = p.get("precoOriginal")
    if original and original > preco * 1.05:
        return {"antes": original, "rotulo": f"preço riscado no anúncio em {p['data_preco']}", "fala": "no anúncio",
                "pct": round((original - preco) / original * 100)}
    return None


def menor_em_30(p, hoje):
    hist = p.get("historico") or []
    inicio = (hoje - timedelta(days=30)).strftime("%Y-%m-%d")
    janela = [x["p"] for x in hist if x["d"] >= inicio]
    return bool(len(janela) >= 14 and p.get("preco") and p["preco"] <= min(janela))


# ---------- camadas (desenhadas uma vez, animadas pelo FFmpeg) ----------

def nova_camada():
    return Image.new("RGBA", (L, A), (0, 0, 0, 0))


def fundo(foto, rotulo_topo):
    """Fundo: a própria foto ampliada e desfocada, escurecida, com a marca e o selo de publicidade."""
    img = Image.new("RGB", (L, A), FUNDO)
    if foto:
        base = Image.new("RGB", foto.size, (255, 255, 255))
        base.paste(foto, mask=foto.split()[3])
        pequena = ImageOps.fit(base, (L // 4, A // 4))
        borrada = pequena.filter(ImageFilter.GaussianBlur(10)).resize((L, A))
        img = Image.blend(img, borrada, 0.5)
    sombra = Image.new("L", (1, A))
    for y in range(A):
        topo = max(0.0, 1 - y / 520) * 210
        base_ = max(0.0, (y - 1000) / 920) * 240
        sombra.putpixel((0, y), int(max(topo, base_, 130)))
    img = Image.composite(Image.new("RGB", (L, A), FUNDO), img, sombra.resize((L, A)))
    # brilho amarelo atrás do produto (desenhado pequeno e ampliado, para ficar suave)
    brilho = Image.new("L", (L // 4, A // 4), 0)
    cx, cy, r = L // 8, CARD_Y // 4, CARD // 5
    ImageDraw.Draw(brilho).ellipse((cx - r, cy - r, cx + r, cy + r), fill=85)
    brilho = brilho.filter(ImageFilter.GaussianBlur(28)).resize((L, A))
    img = Image.composite(Image.new("RGB", (L, A), AMARELO), img, brilho)
    d = ImageDraw.Draw(img)
    d.text((64, 84), "PECHINCAR", font=fonte("x", 46), fill=AMARELO)
    d.text((64, 142), rotulo_topo, font=fonte("s", 30), fill=CINZA)
    aviso = "Publicidade · link de afiliado · narração feita com IA"
    f = fonte("s", 27)
    w = f.getlength(aviso)
    d.rounded_rectangle((64, A - 128, 64 + w + 36, A - 74), radius=14, fill=(36, 40, 50))
    d.text((82, A - 117), aviso, font=f, fill=BRANCO)
    return img


def cartao(foto):
    """Cartão branco com a foto e sombra suave."""
    m = 40
    img = Image.new("RGBA", (CARD + 2 * m, CARD + 2 * m), (0, 0, 0, 0))
    sombra = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sombra).rounded_rectangle((m, m + 14, m + CARD, m + CARD + 14), radius=44, fill=(0, 0, 0, 150))
    img = Image.alpha_composite(img, sombra.filter(ImageFilter.GaussianBlur(18)))
    ImageDraw.Draw(img).rounded_rectangle((m, m, m + CARD, m + CARD), radius=44, fill=(255, 255, 255, 255))
    if foto:
        f = ImageOps.contain(foto, (CARD - 110, CARD - 110))
        img.alpha_composite(f, (m + (CARD - f.width) // 2, m + (CARD - f.height) // 2))
    return img


def camada_posicao(pos):
    c = nova_camada()
    d = ImageDraw.Draw(c)
    x0, y0 = 64, CARD_Y - CARD // 2 - 30
    d.rounded_rectangle((x0, y0, x0 + 196, y0 + 136), radius=30, fill=AMARELO)
    f = fonte("x", 96)
    t = f"{pos}º"
    d.text((x0 + 98 - f.getlength(t) / 2, y0 + 8), t, font=f, fill=ESCURO)
    return c


def camada_info(p):
    c = nova_camada()
    d = ImageDraw.Draw(c)
    y = CARD_Y + CARD // 2 + 34
    for ln in quebrar(p["nome"], fonte("b", 44), L - 128, max_linhas=2):
        d.text((64, y), ln, font=fonte("b", 44), fill=BRANCO)
        y += 56
    if p.get("nota"):
        nota = f"★ {p['nota']:.1f}".replace(".", ",")
        if p.get("avaliacoes"):
            nota += f"   {int(p['avaliacoes']):,} avaliações".replace(",", ".")
        d.text((64, y + 8), nota, font=fonte("s", 36), fill=CINZA)
    return c


def camada_antes(comp):
    c = nova_camada()
    d = ImageDraw.Draw(c)
    f = fonte("b", 50)
    t = reais(comp["antes"])
    d.text((64, Y_PRECO - 64), comp["rotulo"], font=fonte("s", 30), fill=CINZA)
    d.text((64, Y_PRECO - 26), t, font=f, fill=CINZA)
    w = f.getlength(t)
    d.line((60, Y_PRECO + 6, 68 + w, Y_PRECO + 2), fill=VERMELHO, width=7)
    return c


def camada_agora(p, comp):
    c = nova_camada()
    d = ImageDraw.Draw(c)
    y = Y_PRECO + 40 if comp else Y_PRECO - 30
    if comp:
        d.text((64, y - 2), "agora", font=fonte("s", 30), fill=AMARELO)
        y += 34
    d.text((64, y), reais(p["preco"]), font=fonte("x", 112), fill=AMARELO, stroke_width=2, stroke_fill=ESCURO)
    d.text((64, y + 128), f"conferido em {p['data_preco']} · pode mudar", font=fonte("r", 28), fill=CINZA)
    return c


def selo(texto, cor, cor_texto=ESCURO, tamanho=64):
    f = fonte("x", tamanho)
    w = int(f.getlength(texto)) + 64
    h = int(tamanho * 1.55)
    img = Image.new("RGBA", (w + 20, h + 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((10, 10, 10 + w, 10 + h), radius=h // 2, fill=cor)
    d.text((10 + 32, 10 + (h - tamanho * 1.2) / 2), texto, font=f, fill=cor_texto)
    return img


def camada_legenda(texto):
    c = nova_camada()
    d = ImageDraw.Draw(c)
    f = fonte("b", 42)
    linhas = quebrar(texto, f, L - 140, max_linhas=4)
    y = Y_LEGENDA
    for ln in linhas:
        w = f.getlength(ln)
        d.text(((L - w) / 2, y), ln, font=f, fill=BRANCO, stroke_width=5, stroke_fill=ESCURO)
        y += 54
    return c


def camada_titulo(linhas, y=CARD_Y + CARD // 2 + 50):
    """Linhas: lista de (texto, peso, tamanho, cor)."""
    c = nova_camada()
    d = ImageDraw.Draw(c)
    for texto, peso, tam, cor in linhas:
        for ln in quebrar(texto, fonte(peso, tam), L - 128):
            d.text((64, y), ln, font=fonte(peso, tam), fill=cor, stroke_width=2, stroke_fill=ESCURO)
            y += int(tam * 1.14)
        y += 10
    return c


# ---------- animação ----------

def entrada(t0, dist=260, dur=0.38):
    """Deslocamento que vai de 'dist' a 0 com desaceleração, começando em t0."""
    return f"{dist}*pow(max(0\\,1-max(0\\,t-{t0})/{dur})\\,3)"


def ffmpeg(*args):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-1500:])


def segmento(pasta, nome, dur, fundo_img, cartao_img, camadas, audio):
    """
    Um trecho do vídeo. camadas: lista de (imagem, tipo, t0, extra).
    Tipos: 'sobe' (desliza de baixo), 'esquerda' (desliza da esquerda), 'aparece', 'pulsa' (selo que salta).
    """
    fundo_img.save(pasta / f"{nome}-fundo.png")
    entradas = ["-loop", "1", "-framerate", str(FPS), "-t", f"{dur:.2f}", "-i", str(pasta / f"{nome}-fundo.png")]
    filtros, atual, idx = [], "[0:v]", 1

    cartao_img.save(pasta / f"{nome}-cartao.png")
    entradas += ["-loop", "1", "-framerate", str(FPS), "-t", f"{dur:.2f}", "-i", str(pasta / f"{nome}-cartao.png")]
    cw = cartao_img.width
    # salta de 62% para 104%, assenta em 100% e depois aproxima devagar
    escala = (f"if(lt(t\\,0.3)\\,0.62+0.42*sin(t/0.3*PI/2)\\,"
              f"if(lt(t\\,0.45)\\,1.04-0.04*(t-0.3)/0.15\\,1+0.05*(t-0.45)/{dur:.2f}))")
    filtros.append(f"[1:v]format=rgba,scale=w='trunc({cw}*{escala}/2)*2':h=-2:eval=frame[c1]")
    filtros.append(f"{atual}[c1]overlay=x='(W-w)/2':y='{CARD_Y}-h/2':eval=frame[v1]")
    atual, idx = "[v1]", 2

    for img, tipo, t0, extra in camadas:
        arq = pasta / f"{nome}-c{idx}.png"
        img.save(arq)
        entradas += ["-loop", "1", "-framerate", str(FPS), "-t", f"{dur:.2f}", "-i", str(arq)]
        alfa = f"fade=in:st={t0}:d=0.22:alpha=1"
        if tipo == "pulsa":
            cx, cy = extra
            w = img.width
            esc = (f"if(lt(t\\,{t0})\\,0.02\\,if(lt(t\\,{t0}+0.22)\\,0.3+0.92*(t-{t0})/0.22\\,"
                   f"1.22-0.22*min(1\\,(t-{t0}-0.22)/0.14)+0.035*sin((t-{t0})*7)))")
            filtros.append(f"[{idx}:v]format=rgba,scale=w='max(2\\,trunc({w}*{esc}/2)*2)':h=-2:eval=frame,{alfa}[c{idx}]")
            pos = f"x='{cx}-w/2':y='{cy}-h/2'"
        else:
            filtros.append(f"[{idx}:v]format=rgba,{alfa}[c{idx}]")
            pos = {"sobe": f"x=0:y='{entrada(t0)}'", "esquerda": f"x='-{entrada(t0, 420)}':y=0"}.get(tipo, "x=0:y=0")
        filtros.append(f"{atual}[c{idx}]overlay={pos}:eval=frame[v{idx}]")
        atual = f"[v{idx}]"
        idx += 1
    filtros.append(f"{atual}format=yuv420p[vout]")

    if audio and Path(audio).exists():
        entradas += ["-i", str(audio)]
    else:
        entradas += ["-f", "lavfi", "-t", f"{dur:.2f}", "-i", "anullsrc=r=24000:cl=mono"]
    filtros.append(f"[{idx}:a]adelay=150:all=1,apad,atrim=0:{dur:.2f},aresample=48000,aformat=channel_layouts=stereo[aout]")

    destino = pasta / f"{nome}.mp4"
    ffmpeg(*entradas, "-filter_complex", ";".join(filtros), "-map", "[vout]", "-map", "[aout]",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-r", str(FPS),
           "-c:a", "aac", "-b:a", "160k", "-t", f"{dur:.2f}", str(destino))
    return destino


def juntar(partes, duracoes, destino):
    """Junta os trechos com transição deslizando para cima e áudio cruzado."""
    entradas = []
    for p in partes:
        entradas += ["-i", str(p)]
    fv, fa = [], []
    v, a = "[0:v]", "[0:a]"
    acumulado = duracoes[0]
    for i in range(1, len(partes)):
        off = acumulado - TRANS
        efeito = "slideup" if i % 2 else "smoothup"
        fv.append(f"{v}[{i}:v]xfade=transition={efeito}:duration={TRANS}:offset={off:.3f}[x{i}]")
        fa.append(f"{a}[{i}:a]acrossfade=d={TRANS}[y{i}]")
        v, a = f"[x{i}]", f"[y{i}]"
        acumulado += duracoes[i] - TRANS
    ffmpeg(*entradas, "-filter_complex", ";".join(fv + fa), "-map", v, "-map", a,
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(destino))
    return acumulado


# ---------- roteiro ----------

ABERTURAS = [
    "Antes de comprar, pechincar. Esses são os mais vendidos de {cat} no Mercado Livre nesta semana.",
    "Vai comprar {cat}? Olha o que mais está vendendo no Mercado Livre esta semana.",
    "Top cinco de {cat} no Mercado Livre agora, do quinto ao primeiro.",
]
GANCHOS = [
    "Esse aqui caiu {pct} por cento. E ele está no top cinco de {cat} da semana. Vem ver.",
    "{pct} por cento mais barato. Esse é um dos mais vendidos de {cat} agora.",
]
ITENS = ["Em {pos} lugar, {nome}.", "{pos} lugar: {nome}.", "No {pos} lugar vem {nome}."]
PRECO_SIMPLES = [" Sai por uns {preco}.", " Custa cerca de {preco}.", " Em torno de {preco}."]
PRECO_CAIU = [" Estava {antes} {quando}, agora sai por {preco}.", " Caiu de {antes} para {preco}."]
FINAIS = [
    "Os links de todos estão na descrição. Confira o preço na hora, porque muda todo dia.",
    "Quer o link? Está na descrição, e o ranking completo está no site Pechincar.",
]
ORDINAIS = {1: "primeiro", 2: "segundo", 3: "terceiro", 4: "quarto", 5: "quinto"}


def falas_do_video(cat_nome, itens, gancho, semente):
    rnd = random.Random(semente)
    cat = cat_nome.lower()
    abertura = (rnd.choice(GANCHOS).format(pct=gancho["comp"]["pct"], cat=cat) if gancho
                else rnd.choice(ABERTURAS).format(cat=cat))
    falas = [abertura[0].upper() + abertura[1:]]
    for pos, p in reversed(list(enumerate(itens, start=1))):
        t = rnd.choice(ITENS).format(pos=ORDINAIS[pos], nome=nome_curto(p["nome"]))
        t = t[0].upper() + t[1:]
        if p.get("comp"):
            t += rnd.choice(PRECO_CAIU).format(antes=reais_falado(p["comp"]["antes"]), quando=p["comp"]["fala"],
                                               preco=reais_falado(p["preco"]))
        elif p.get("preco"):
            t += rnd.choice(PRECO_SIMPLES).format(preco=reais_falado(p["preco"]))
        if p.get("menor30") and not p.get("comp"):
            t += " É o menor preço dos últimos trinta dias."
        elif p.get("nota") and rnd.random() < 0.5:
            t += f" Nota {p['nota']:.1f}.".replace(".", ",", 1)
        falas.append(t)
    falas.append(rnd.choice(FINAIS))
    return falas


# ---------- voz ----------

class Voz:
    def __init__(self, voz):
        self.voz = voz
        self.k = None
        if MODELO.exists() and VOZES.exists():
            from kokoro_onnx import Kokoro
            self.k = Kokoro(str(MODELO), str(VOZES))
        else:
            print("! Modelo de voz não encontrado: o vídeo sai só com legenda.")

    def falar(self, texto, arquivo):
        if not self.k:
            return max(2.5, len(texto.split()) / 2.6)
        import soundfile as sf
        amostras, taxa = self.k.create(texto, voice=self.voz, speed=1.15, lang="pt-br")
        sf.write(arquivo, amostras, taxa)
        return len(amostras) / taxa


# ---------- vídeo ----------

def montar_video(cat, itens, gancho, falas, voz, semana, site, destino):
    pasta = Path(tempfile.mkdtemp(prefix="pechincar-"))
    try:
        fotos = {p["codigo"]: baixar_imagem(p.get("imagem")) for p in itens}
        partes, duracoes = [], []

        def com_voz(i):
            dur = voz.falar(falas[i], pasta / f"a{i}.wav")
            return pasta / f"a{i}.wav", max(dur + 0.55, 2.6)

        # 1. Abertura: o produto que mais caiu, ou o título do top 5
        audio, dur = com_voz(0)
        if gancho:
            p = gancho
            titulo = camada_titulo([(f"CAIU {p['comp']['pct']}%", "x", 150, AMARELO),
                                    (f"{reais(p['comp']['antes'])}  →  {reais(p['preco'])}", "b", 58, BRANCO),
                                    (f"antes: {p['comp']['rotulo']} · agora: conferido em {p['data_preco']}", "s", 30, CINZA)])
        else:
            p = itens[0]
            titulo = camada_titulo([("TOP 5", "x", 150, AMARELO), (cat["nome"].upper(), "x", 76, BRANCO),
                                    ("mais vendidos do Mercado Livre", "s", 44, CINZA)])
        foto = fotos[p["codigo"]]
        camadas = [(titulo, "sobe", 0.25, None), (camada_legenda(falas[0]), "aparece", 0.1, None)]
        partes.append(segmento(pasta, "s0", dur, fundo(foto, f"Semana de {semana}"), cartao(foto), camadas, audio))
        duracoes.append(dur)

        # 2. Contagem do 5º ao 1º
        for n, (pos, p) in enumerate(reversed(list(enumerate(itens, start=1))), start=1):
            audio, dur = com_voz(n)
            foto = fotos[p["codigo"]]
            comp = p.get("comp")
            camadas = [(camada_posicao(pos), "esquerda", 0.12, None), (camada_info(p), "sobe", 0.3, None)]
            t_preco = 0.7
            if comp:
                camadas.append((camada_antes(comp), "aparece", 0.65, None))
                t_preco = 1.25
            if p.get("preco"):
                camadas.append((camada_agora(p, comp), "sobe", t_preco, None))
            if comp:
                camadas.append((selo(f"-{comp['pct']}%", VERDE, BRANCO, 72), "pulsa", t_preco + 0.35,
                                (L - 200, CARD_Y + CARD // 2 - 30)))
            elif p.get("menor30"):
                camadas.append((selo("MENOR PREÇO EM 30 DIAS", AMARELO, ESCURO, 34), "pulsa", t_preco + 0.35,
                                (L - 310, CARD_Y + CARD // 2 - 20)))
            camadas.append((camada_legenda(falas[n]), "aparece", 0.05, None))
            partes.append(segmento(pasta, f"s{n}", dur, fundo(foto, f"Semana de {semana}"), cartao(foto), camadas, audio))
            duracoes.append(dur)

        # 3. Final
        n = len(falas) - 1
        audio, dur = com_voz(n)
        foto = fotos[itens[0]["codigo"]]
        camadas = [
            (camada_titulo([("Os links estão na descrição", "x", 82, BRANCO), (site, "b", 50, AMARELO),
                            ("Ranking toda semana. Não testamos os produtos: usamos o ranking, a nota e o preço do Mercado Livre.",
                             "r", 34, CINZA)]), "sobe", 0.2, None),
            (camada_legenda(falas[n]), "aparece", 0.05, None),
        ]
        partes.append(segmento(pasta, "sf", dur, fundo(foto, "Antes de comprar, pechincar"), cartao(foto), camadas, audio))
        duracoes.append(dur)

        total = juntar(partes, duracoes, destino)
        ffmpeg("-ss", "1.3", "-i", str(partes[0]), "-frames:v", "1", "-vf", "scale=540:960",
               str(destino.with_name(destino.stem + "-capa.jpg")))
        return total
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def main():
    config = ler(RAIZ / "config.json", {})
    ranking = ler(DADOS / "ranking.json", {})
    produtos = ler(DADOS / "produtos.json", {})
    SAIDA.mkdir(parents=True, exist_ok=True)

    agora = datetime.now(BRASILIA)
    semana = agora.strftime("%d/%m")
    codigo_semana = agora.strftime("%G-S%V")
    site = config.get("dominio") or config.get("urlDoSite", "").replace("https://", "")
    voz = Voz(config.get("voz", "pf_dora"))
    feitos = 0

    so_categoria = sys.argv[1] if len(sys.argv) > 1 else None
    for cat in config.get("categorias", []):
        if so_categoria and cat["slug"] != so_categoria:
            continue
        nome_arquivo = f"{codigo_semana}-{cat['slug']}"
        if (SAIDA / f"{nome_arquivo}.mp4").exists():
            print(f"{cat['nome']}: vídeo desta semana já existe.")
            continue
        itens = []
        for r in ranking.get(cat["slug"], {}).get("produtos", []):
            p = produtos.get(r["codigo"])
            # Só entra produto completo: link, nome de verdade (não o código), foto e
            # preço conferido há no máximo DIAS_PRECO_VIDEO dias
            if (p and p.get("link") and p.get("nome") and p["nome"] != p.get("codigo")
                    and p.get("imagem") and preco_recente(p, agora)):
                data = p["precoConferidoEm"]
                quando = datetime.fromisoformat(data.replace("Z", "+00:00")).astimezone(BRASILIA).strftime("%d/%m")
                p = {**p, "data_preco": quando}
                p["comp"] = comparacao(p, agora)
                p["menor30"] = menor_em_30(p, agora)
                itens.append(p)
            if len(itens) == TOP:
                break
        if len(itens) < 3:
            print(f"{cat['nome']}: só {len(itens)} produtos completos com preço de até {DIAS_PRECO_VIDEO} dias; "
                  "preciso de 3 ou mais. Pulei.")
            continue

        com_queda = [p for p in itens if p.get("comp")]
        gancho = max(com_queda, key=lambda p: p["comp"]["pct"]) if com_queda else None
        semente = int(hashlib.sha1(nome_arquivo.encode()).hexdigest()[:8], 16)
        falas = falas_do_video(cat["nome"], itens, gancho, semente)
        print(f"{cat['nome']}: gerando vídeo com {len(itens)} produtos ({len(com_queda)} com queda de preço)...")

        destino = SAIDA / f"{nome_arquivo}.mp4"
        total = montar_video(cat, itens, gancho, falas, voz, semana, site, destino)

        nome_cat = cat["nome"].lower()
        if gancho:
            titulo = f"Caiu {gancho['comp']['pct']}%! Top {len(itens)} mais vendidos de {nome_cat} ({semana}) #shorts"
        else:
            titulo = f"Top {len(itens)} mais vendidos de {nome_cat} no Mercado Livre ({semana}) #shorts"
        linhas = [f"Os mais vendidos de {nome_cat} no Mercado Livre na semana de {semana}.", ""]
        for pos, p in enumerate(itens, start=1):
            preco = f" ({reais(p['preco'])} em {p['data_preco']})" if p.get("preco") else ""
            if p.get("comp"):
                preco += f", antes {reais(p['comp']['antes'])} ({p['comp']['rotulo']})"
            linhas.append(f"{pos}º {p['nome']}{preco}")
            linhas.append(f"   {p['link']}")
        linhas += [
            "",
            f"Ranking completo: {config.get('urlDoSite', '')}/{cat['slug']}/",
            "",
            "Publicidade: os links são de afiliado do Mercado Livre. Se você comprar por eles, o Pechincar recebe uma comissão, sem custo extra para você.",
            "Vídeo e narração feitos com inteligência artificial. Não testamos os produtos: a lista segue o ranking de mais vendidos, a nota dos compradores e o preço do Mercado Livre. O preço de antes vem do nosso registro diário ou do preço riscado no anúncio.",
            "",
            "#somautomotivo #carro #mercadolivre #pechincar",
        ]
        info = {
            "arquivo": f"{nome_arquivo}.mp4",
            "capa": f"{nome_arquivo}-capa.jpg",
            "categoria": cat["slug"],
            "titulo": titulo[:100],
            "descricao": "\n".join(linhas),
            "legenda_curta": f"Top {len(itens)} mais vendidos de {nome_cat} da semana. Links na bio e em {site}. #publi #feitocomIA",
            "duracao": round(total, 1),
            "criadoEm": agora.isoformat(),
            # Data do preço mais antigo do vídeo: o publicar.py não posta depois de 3 dias dela.
            "precoMaisAntigoEm": min(p["precoConferidoEm"] for p in itens),
            "publicado": {},
        }
        (SAIDA / f"{nome_arquivo}.json").write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"  pronto: videos/saida/{nome_arquivo}.mp4 ({info['duracao']} s)")
        feitos += 1

    print(f"\n{feitos} vídeos novos.")


if __name__ == "__main__":
    main()
