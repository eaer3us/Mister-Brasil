#!/usr/bin/env python3
"""Gera um patch de atualização dentro do jogo (estilo UFL).

Uso:
  python3 scripts/build-www.py            # monta www/ da versão nova
  python3 scripts/make-patch.py <ordemInterna> [label]
  ex.: python3 scripts/make-patch.py 53 "v2.0.1"
  (ordem interna monotona do loader: 52 = v2.0.0; o rotulo
  visivel e a versao v2.0.1, v2.0.2..., sem patch separado)

O que faz:
- copia www/index.html (e packs alterados, se passados com --pack N)
  pra patch/ e gera patch/manifest.json com SHA-256 e tamanho de
  cada arquivo, versão base mínima = RELEASE_VERSION do build-www.py.
- Publicar = commitar/pushar a pasta patch/ no repo oficial
  eaer3us/Mister-Brasil. Sem release nova, sem APK novo: quem abrir
  o jogo baixa o patch na tela de login e aplica sozinho.
- Só serve pra mudança de conteúdo/código web. Mudança nativa
  (ícone, permissão, plugin) continua exigindo APK novo — nesse
  caso suba RELEASE_VERSION e NÃO publique patch pra base antiga.
"""
import hashlib, json, os, re, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(ROOT, "www")
PATCH_DIR = os.path.join(ROOT, "patch")
RAW = "https://raw.githubusercontent.com/eaer3us/Mister-Brasil/main/patch/"

args = [a for a in sys.argv[1:] if not a.startswith("--")]
packs = [a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--pack=")]
# --min=vX.Y: base mínima que também recebe o patch (ex.: patch
# 47 da base v1.40 também chega no APK base v1.39, onde a parte
# nativa nova fica em silêncio e o aviso de APK novo aparece)
min_base = next((a.split("=", 1)[1] for a in sys.argv[1:]
                 if a.startswith("--min=")), None)
if not args or not args[0].isdigit():
    sys.exit(__doc__)
patch_version = int(args[0])
label = args[1] if len(args) > 1 else f"patch {patch_version}"

build = open(os.path.join(ROOT, "scripts", "build-www.py"), encoding="utf-8").read()
base = re.search(r'BASE_VERSION = "([^"]+)"', build).group(1)
release = re.search(r'RELEASE_VERSION = "([^"]+)"', build).group(1)

os.makedirs(PATCH_DIR, exist_ok=True)
files = []

def add(rel_path, src):
    raw = open(src, "rb").read()
    dest = os.path.join(PATCH_DIR, rel_path)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "wb") as f:
        f.write(raw)
    files.append({
        "path": rel_path,
        "url": RAW + rel_path,
        "sha256": hashlib.sha256(raw).hexdigest(),
        "size": len(raw),
    })
    print(f"{rel_path}: {len(raw)/1e6:.2f} MB sha256={files[-1]['sha256'][:16]}…")

add("index.html", os.path.join(WWW, "index.html"))
for n in packs:
    add(f"assets/pack-{n}.js", os.path.join(WWW, "assets", f"pack-{n}.js"))

manifest = {
    "patchVersion": patch_version,
    "label": label,
    "minBaseVersion": min_base or base,
    "maxBaseVersion": base,
    # base APK mais nova que existe de verdade: o jogo só mostra
    # "nova versão disponível" se isto for maior que a base
    # instalada. Ao lançar APK novo, este campo sobe junto (vem
    # do RELEASE_VERSION do build-www.py). Nunca derivar da tag
    # da release latest: commit só de patch/ gera release
    # espúria com o mesmo APK e o aviso virava falso.
    "latestBaseVersion": base,  # base do APK mais novo
    "files": files,
}
with open(os.path.join(PATCH_DIR, "manifest.json"), "w", encoding="utf-8") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)
    f.write("\n")
total = sum(f["size"] for f in files)
print(f"patch {patch_version} ({label}) pra base {base}: "
      f"{len(files)} arquivo(s), {total/1e6:.2f} MB no total")
print("Publicar: commitar/pushar a pasta patch/ no repo eaer3us/Mister-Brasil.")
