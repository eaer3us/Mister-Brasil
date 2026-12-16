#!/usr/bin/env python3
"""Monta www/ do Mister Brasil a partir do espaço (qualidade total).

Uso: python3 scripts/build-www.py [index.html do espaço] [www_destino]

Fonte da verdade: ~/workspace/ts-spaces/manager-de-futebol/
(index.html + assets/). O pacote pro APK:
- GAME_VERSION sobe pra RELEASE_VERSION abaixo (atualizar a cada
  subida em lote; as patch notes da versão já têm que estar no jogo)
- fotos únicas: só as referenciadas em FAMOUS_AVATARS, copiadas sem
  recompressão dos assets do espaço; se faltar arquivo de qualquer
  entrada, ABORTA (bug do Vitinho na v1.21: cartinha vazia no APK).
  Atenção aos nomes versionados (…-transparente-v6.webp): o filtro
  antigo *-transparente.webp deixava essas fotos de fora.
- INTRO INTOCADA: os vídeos entram com os bytes que já estão no APK
  (www/assets/intro-desenho.mp4 e intro-logo.mp4 atuais; na falta,
  intro-mister-original-verde-amarelo-torcida.mp4 e o vídeo do logo do espaço),
  só renomeados pra assets/intro-*.mp4 no index. Ordem do Everton:
  não mexer na intro.
- demais assets estáticos (cartões, logo, pôsteres, estádio) viram
  emb-<hash>.<ext>, como nas versões anteriores.
- www/assets é reconstruído do zero a cada rodada: arquivo velho
  (foto substituída) não vaza pros pacotes.

O conector do GitHub só sobe texto (UTF-8), então os assets vão em
www/assets/pack-N.js (data URI, qualidade total) e um shim no index
troca cada referência assets/... pelo data URI. Pro repo sobem só
www/index.html + www/assets/pack-*.js, em pushes de até ~5 MB.
"""
import base64, hashlib, os, re, shutil, sys

RELEASE_VERSION = "v1.32"

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ESPACO = os.path.expanduser("~/workspace/ts-spaces/manager-de-futebol")
SOURCE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ESPACO, "index.html")
WWW = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "www")
ASSETS_SRC = os.path.join(os.path.dirname(os.path.abspath(SOURCE)), "assets")
INTRO_ORIGINAL = os.path.expanduser(
    "~/workspace/your_files/mister-brasil-logo/intro-mister-original-verde-amarelo-torcida.mp4")

html = open(SOURCE, encoding="utf-8").read()

# --- versão + patch notes da release têm que existir no jogo ---
html, n = re.subn(r'var GAME_VERSION = "[^"]+";',
                  f'var GAME_VERSION = "{RELEASE_VERSION}";', html, count=1)
if n != 1:
    sys.exit("ERRO: GAME_VERSION não encontrada no index do espaço")
if f'"{RELEASE_VERSION}": {{' not in html:
    sys.exit(f"ERRO: patch notes de {RELEASE_VERSION} não estão no jogo")

# --- preserva os bytes da intro que já está no APK ---
assets_dir = os.path.join(WWW, "assets")
intro_bytes = {}
for nome, fallback in (
        ("intro-mister.mp4", INTRO_ORIGINAL),):
    origem = fallback  # v1.31: sempre o vídeo novo aprovado
    if not os.path.exists(origem):
        sys.exit(f"ERRO: intro {nome} não encontrada ({origem})")
    intro_bytes[nome] = open(origem, "rb").read()

# --- www/assets do zero ---
if os.path.isdir(assets_dir):
    shutil.rmtree(assets_dir)
os.makedirs(assets_dir)

def gravar(nome, raw):
    with open(os.path.join(assets_dir, nome), "wb") as f:
        f.write(raw)

# --- fotos únicas referenciadas (auditoria dura) ---
bloco = re.search(r"var FAMOUS_AVATARS = \[(.*?)\n\s*\];", html, re.S)
if not bloco:
    sys.exit("ERRO: FAMOUS_AVATARS não encontrado")
slugs = re.findall(r'\["([^"]+)",', bloco.group(1))
faltando = []
for slug in slugs:
    fn = f"avatar-famoso-{slug}.webp"
    src = os.path.join(ASSETS_SRC, fn)
    if not os.path.exists(src):
        faltando.append(fn)
    else:
        shutil.copy(src, os.path.join(assets_dir, fn))
if faltando:
    sys.exit("ERRO: fotos únicas sem arquivo (cartinha vazia no APK): "
             + ", ".join(faltando))
print(f"fotos únicas auditadas: {len(slugs)}/{len(slugs)} presentes")

# --- assets estáticos referenciados no index ---
# intro: renomeia a referência, mantém os bytes do APK
RENOMEAR = {
    "intro-mister-verde-amarelo-v131.mp4": "intro-mister.mp4",
}
refs = sorted(set(re.findall(
    r"assets/([\w.-]+\.(?:mp4|mp3|jpg|jpeg|png|webp))", html)))
for ref in refs:
    if ref in RENOMEAR:
        gravar(RENOMEAR[ref], intro_bytes[RENOMEAR[ref]])
        html = html.replace(f"assets/{ref}", f"assets/{RENOMEAR[ref]}")
        continue
    src = os.path.join(ASSETS_SRC, ref)
    if not os.path.exists(src):
        sys.exit(f"ERRO: asset referenciado sem arquivo: assets/{ref}")
    raw = open(src, "rb").read()
    if ref.endswith(".mp3"):
        # música toca via new Audio() fora do DOM: o shim não alcança,
        # então a referência vira leitura direta do pack (nome original)
        gravar(ref, raw)
        html = html.replace(f'"assets/{ref}"',
                            f'(window.__MB_PACK||{{}})["{ref}"]')
        continue
    nome = f"emb-{hashlib.sha256(raw).hexdigest()[:12]}.{ref.rsplit('.', 1)[-1]}"
    gravar(nome, raw)
    html = html.replace(f"assets/{ref}", f"assets/{nome}")
print(f"assets estáticos: {len(refs)} referências resolvidas")

# PLANO LIMPO v1.31: no APK o vídeo é ARQUIVO REAL na raiz do www
# (www/intro-mister.mp4, extraído do pack pela Action antes do
# cap sync). Fora de assets/: o shim nunca troca por data URI
# (foi o que travou a v1.29). Watchdog no jogo cobre o resto.
html = html.replace('"assets/intro-mister.mp4"', '"intro-mister.mp4"')
html = html.replace("'assets/intro-mister.mp4'", "'intro-mister.mp4'")

# --- maquetes da Estrutura (referência dinâmica assets/<key>-<lvl>.webp) ---
modelos = 0
for key in ("ct", "base", "medico", "loja", "analise"):
    for lvl in range(1, 6):
        fn = f"{key}-{lvl}.webp"
        src = os.path.join(ASSETS_SRC, fn)
        if not os.path.exists(src):
            sys.exit(f"ERRO: maquete da Estrutura sem arquivo: assets/{fn}")
        shutil.copy(src, os.path.join(assets_dir, fn))
        modelos += 1
print(f"maquetes da Estrutura: {modelos}/{modelos} presentes")
for nome, raw in intro_bytes.items():
    print(f"intro preservada: {nome} sha256="
          f"{hashlib.sha256(raw).hexdigest()[:16]}… {len(raw)} bytes")

# --- pacotes de texto (qualidade total, sem recompressão) ---
MIME = {"webp": "image/webp", "jpg": "image/jpeg", "jpeg": "image/jpeg",
        "png": "image/png", "mp4": "video/mp4", "mp3": "audio/mpeg"}
entries = []
for fn in sorted(os.listdir(assets_dir)):
    ext = fn.rsplit(".", 1)[-1]
    if ext not in MIME:
        sys.exit(f"ERRO: arquivo inesperado em www/assets: {fn}")
    raw = open(os.path.join(assets_dir, fn), "rb").read()
    entries.append((fn, f"data:{MIME[ext]};base64,"
                        + base64.b64encode(raw).decode()))
packs, cur, cur_len = [], [], 0
for fn, uri in entries:
    item = f'"{fn}":"{uri}"'
    if cur and cur_len + len(item) > 1_600_000:
        packs.append(cur); cur, cur_len = [], 0
    cur.append(item); cur_len += len(item)
if cur:
    packs.append(cur)
for i, items in enumerate(packs, 1):
    conteudo = ("window.__MB_PACK=Object.assign(window.__MB_PACK||{},{"
                + ",".join(items) + "});\n")
    if len(conteudo) > 4_000_000:
        # pack grande demais pro upload via conector (413): viaja em
        # duas partes e o prepare do npm remonta antes da extração
        meio = len(conteudo) // 2
        for n, parte in enumerate((conteudo[:meio], conteudo[meio:]), 1):
            with open(os.path.join(assets_dir, f"pack-{i}.js.part{n}"), "w") as f:
                f.write(parte)
        print(f"pack-{i}.js dividido em 2 partes ({len(conteudo)} bytes)")
    else:
        with open(os.path.join(assets_dir, f"pack-{i}.js"), "w") as f:
            f.write(conteudo)
print(f"pacotes de texto: {len(packs)} ({len(entries)} assets)")

SHIM = """
<script>
/* assets em pacotes de texto (qualidade total): troca assets/... pelo
   data URI correspondente em CSS, img, video e poster */
(function(){
  var P = window.__MB_PACK || {};
  function uri(v){
    if(!v) return null;
    /* NÃO aceitar ?v= aqui: ligar o vídeo da intro em data URI
       travou a abertura na tela preta no WebView (v1.29). Sem o
       ?v=, a intro cai na cena estática do logo e o jogo abre
       normal (comportamento v1.28). Plano B: mp4 arquivo real. */
    var m = String(v).match(/assets\\/([\\w.-]+)$/);
    return (m && P[m[1]]) ? P[m[1]] : null;
  }
  document.querySelectorAll("style").forEach(function(s){
    s.textContent = s.textContent.replace(/url\\(["']?assets\\/([\\w.-]+)["']?\\)/g,
      function(all, name){ return P[name] ? 'url("' + P[name] + '")' : all; });
  });
  function fix(el){
    if(!el || el.nodeType !== 1) return;
    ["src","poster"].forEach(function(a){
      var u = uri(el.getAttribute && el.getAttribute(a));
      if(u) el.setAttribute(a, u);
    });
    var st = el.getAttribute && el.getAttribute("style");
    if(st && st.indexOf("assets/") >= 0){
      el.setAttribute("style", st.replace(/url\\(["']?assets\\/([\\w.-]+)["']?\\)/g,
        function(all, name){ return P[name] ? 'url("' + P[name] + '")' : all; }));
    }
    if(el.querySelectorAll) el.querySelectorAll("[src],[poster],[style]").forEach(fix);
  }
  new MutationObserver(function(muts){
    muts.forEach(function(mu){
      if(mu.type === "attributes") fix(mu.target);
      mu.addedNodes && mu.addedNodes.forEach(fix);
    });
  }).observe(document.documentElement,
    {childList:true, subtree:true, attributes:true,
     attributeFilter:["src","poster","style"]});
})();
</script>
"""
tags = "".join(f'<script src="assets/pack-{i}.js"></script>\n'
               for i in range(1, len(packs) + 1))
if "</head>" not in html:
    sys.exit("ERRO: </head> não encontrado")
html = html.replace("</head>", tags + SHIM + "</head>", 1)

# --- patch de atualização dentro do jogo (estilo UFL) ---
# loader como PRIMEIRO script do head: aplica patch guardado no
# aparelho e, na tela de login, baixa patch novo do manifesto
# oficial no GitHub. Ver scripts/patch-loader.js e patch/README.md.
loader = open(os.path.join(ROOT, "scripts", "patch-loader.js"),
              encoding="utf-8").read()
loader = loader.replace("__MB_BASE_VERSION__", RELEASE_VERSION)
if "<head>" not in html:
    sys.exit("ERRO: <head> não encontrado")
html = html.replace("<head>", "<head>\n<script>\n" + loader + "\n</script>", 1)
print(f"patch loader injetado (base {RELEASE_VERSION})")

with open(os.path.join(WWW, "index.html"), "w", encoding="utf-8") as f:
    f.write(html)

print(f"GAME_VERSION do pacote: {RELEASE_VERSION}")
print(f"index.html: {len(html)/1e6:.2f} MB")
total = sum(os.path.getsize(os.path.join(assets_dir, x))
            for x in os.listdir(assets_dir))
print(f"www/assets total: {total/1e6:.2f} MB em "
      f"{len(os.listdir(assets_dir))} arquivos")
