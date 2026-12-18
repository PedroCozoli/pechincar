"""
Posta um vídeo por vez em cada rede configurada: YouTube, Instagram (Reels) e página do Facebook.
Roda todo dia: pega o vídeo mais antigo que ainda não foi postado em cada rede.

Cada rede só é usada se as chaves dela estiverem nos "Secrets" do GitHub:
  YouTube:   YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN
  Instagram: META_TOKEN, IG_USER_ID
  Facebook:  META_TOKEN, FB_PAGE_ID

Uso: python videos/publicar.py
"""
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "videos" / "saida"
GRAPH = "https://graph.facebook.com/v22.0"


def config():
    return json.loads((RAIZ / "config.json").read_text(encoding="utf-8"))


DIAS_PRECO_VIDEO = 3  # não posta vídeo cujo preço mais antigo foi conferido há mais de 3 dias


def preco_ainda_recente(info):
    data = info.get("precoMaisAntigoEm")
    if not data:
        return False
    quando = datetime.fromisoformat(data.replace("Z", "+00:00"))
    return datetime.now(timezone.utc) - quando <= timedelta(days=DIAS_PRECO_VIDEO)


def pendentes(rede):
    itens = []
    for arq in sorted(SAIDA.glob("*.json")):
        info = json.loads(arq.read_text(encoding="utf-8"))
        if rede not in info.get("publicado", {}) and (SAIDA / info["arquivo"]).exists():
            if not preco_ainda_recente(info):
                print(f"{rede}: pulei {info['arquivo']}: preço conferido há mais de {DIAS_PRECO_VIDEO} dias.")
                continue
            itens.append((arq, info))
    return itens


def marcar(arq, rede, dado):
    info = json.loads(arq.read_text(encoding="utf-8"))
    info.setdefault("publicado", {})[rede] = {"em": datetime.now(timezone.utc).isoformat(), **dado}
    arq.write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


# ---------- YouTube ----------

def youtube(arq, info):
    token = requests.post("https://oauth2.googleapis.com/token", data={
        "client_id": os.environ["YT_CLIENT_ID"],
        "client_secret": os.environ["YT_CLIENT_SECRET"],
        "refresh_token": os.environ["YT_REFRESH_TOKEN"],
        "grant_type": "refresh_token",
    }, timeout=30)
    if token.status_code != 200:
        raise RuntimeError(f"login do YouTube falhou: {token.text[:300]}")
    acesso = token.json()["access_token"]
    metadados = {
        "snippet": {
            "title": info["titulo"][:100],
            "description": info["descricao"][:4900],
            "categoryId": "2",  # Autos e veículos
            "defaultLanguage": "pt-BR",
            "defaultAudioLanguage": "pt-BR",
        },
        "status": {
            "privacyStatus": "public",
            "selfDeclaredMadeForKids": False,
            "containsSyntheticMedia": True,  # declara uso de IA
        },
    }
    inicio = requests.post(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
        headers={"Authorization": f"Bearer {acesso}", "Content-Type": "application/json; charset=UTF-8",
                 "X-Upload-Content-Type": "video/mp4"},
        data=json.dumps(metadados), timeout=60)
    if inicio.status_code != 200:
        raise RuntimeError(f"YouTube recusou: {inicio.text[:300]}")
    with open(SAIDA / info["arquivo"], "rb") as f:
        envio = requests.put(inicio.headers["Location"], data=f,
                             headers={"Authorization": f"Bearer {acesso}", "Content-Type": "video/mp4"}, timeout=600)
    if envio.status_code not in (200, 201):
        raise RuntimeError(f"envio ao YouTube falhou: {envio.text[:300]}")
    vid = envio.json()["id"]
    status = envio.json().get("status", {}).get("privacyStatus")
    if status and status != "public":
        print(f"  ! o YouTube deixou o vídeo como '{status}'. Confira no YouTube Studio.")
    return {"id": vid, "url": f"https://youtube.com/shorts/{vid}"}


# ---------- Instagram e Facebook ----------

def url_publica(info):
    url = f"{config()['urlDoSite'].rstrip('/')}/videos/{info['arquivo']}"
    r = requests.head(url, timeout=30, allow_redirects=True)
    if r.status_code != 200:
        raise RuntimeError(f"o vídeo ainda não está no site ({url} respondeu {r.status_code}); tento amanhã")
    return url


def instagram(arq, info):
    token, conta = os.environ["META_TOKEN"], os.environ["IG_USER_ID"]
    r = requests.post(f"{GRAPH}/{conta}/media", data={
        "media_type": "REELS", "video_url": url_publica(info),
        "caption": info["legenda_curta"], "share_to_feed": "true", "access_token": token,
    }, timeout=60)
    if r.status_code != 200:
        raise RuntimeError(f"Instagram recusou: {r.text[:300]}")
    container = r.json()["id"]
    for _ in range(40):  # até ~10 minutos processando
        s = requests.get(f"{GRAPH}/{container}", params={"fields": "status_code,status", "access_token": token}, timeout=30).json()
        if s.get("status_code") == "FINISHED":
            break
        if s.get("status_code") == "ERROR":
            raise RuntimeError(f"Instagram não processou o vídeo: {s.get('status')}")
        time.sleep(15)
    else:
        raise RuntimeError("Instagram demorou demais para processar; tento amanhã")
    p = requests.post(f"{GRAPH}/{conta}/media_publish", data={"creation_id": container, "access_token": token}, timeout=60)
    if p.status_code != 200:
        raise RuntimeError(f"Instagram não publicou: {p.text[:300]}")
    return {"id": p.json()["id"]}


def facebook(arq, info):
    token, pagina = os.environ["META_TOKEN"], os.environ["FB_PAGE_ID"]
    r = requests.post(f"{GRAPH}/{pagina}/videos", data={
        "file_url": url_publica(info), "title": info["titulo"].replace(" #shorts", ""),
        "description": info["descricao"], "access_token": token,
    }, timeout=120)
    if r.status_code != 200:
        raise RuntimeError(f"Facebook recusou: {r.text[:300]}")
    return {"id": r.json()["id"]}


REDES = {
    "youtube": (youtube, ["YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_REFRESH_TOKEN"]),
    "instagram": (instagram, ["META_TOKEN", "IG_USER_ID"]),
    "facebook": (facebook, ["META_TOKEN", "FB_PAGE_ID"]),
}


def limpar_antigos():
    """Apaga do repositório o mp4 de vídeos com mais de 8 semanas (o .json fica)."""
    limite = datetime.now(timezone.utc) - timedelta(weeks=8)
    for arq in SAIDA.glob("*.json"):
        info = json.loads(arq.read_text(encoding="utf-8"))
        if datetime.fromisoformat(info["criadoEm"]) < limite:
            for nome in (info["arquivo"], info.get("capa", "")):
                if nome and (SAIDA / nome).exists():
                    (SAIDA / nome).unlink()


def main():
    erros = 0
    for rede, (funcao, chaves) in REDES.items():
        if not all(os.environ.get(c) for c in chaves):
            print(f"{rede}: sem chaves configuradas, pulei.")
            continue
        fila = pendentes(rede)
        if not fila:
            print(f"{rede}: nenhum vídeo novo.")
            continue
        arq, info = fila[0]
        print(f"{rede}: postando {info['arquivo']} ({len(fila) - 1} na fila depois dele)")
        try:
            dado = funcao(arq, info)
            marcar(arq, rede, dado)
            print(f"  postado: {dado}")
        except Exception as e:
            erros += 1
            print(f"  ! {e}")
    limpar_antigos()
    sys.exit(1 if erros else 0)


if __name__ == "__main__":
    main()
