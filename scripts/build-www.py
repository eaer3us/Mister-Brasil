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
- demais assets estáticos (cartões, logo, pôsteres) viram
  emb-<hash>.<ext>. EXCEÇÃO: as 31 maquetes da Estrutura
  (estádio 6 faixas + Médico/CT/Base/Loja/Análise 1–5) entram
  com o NOME ORIGINAL e são auditadas no PACK_INDEX gerado —
  virar emb- ou depender de pack antigo de outra numeração
  deixou só o estádio aparecendo no aparelho (2026-12-17).
- www/assets é reconstruído do zero a cada rodada: arquivo velho
  (foto substituída) não vaza pros pacotes.

O conector do GitHub só sobe texto (UTF-8), então os assets vão em
www/assets/pack-N.js (data URI, qualidade total) e um shim no index
troca cada referência assets/... pelo data URI. Pro repo sobem só
www/index.html + www/assets/pack-*.js, em pushes de até ~5 MB.
"""
import base64, hashlib, json, os, re, shutil, sys

RELEASE_VERSION = "v2.0.0"   # conteudo visivel (v2.0.1, v2.0.2...)
BASE_VERSION = "v2.0.0"      # base do APK; so sobe em APK novo
EMBEDDED_PATCH = 52          # ordem interna monotona do loader
EMBEDDED_LABEL = RELEASE_VERSION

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

# abertura quadros HQ sem video: nenhum mp4 entra no pacote
intro_bytes = {}

# --- www/assets do zero ---
assets_dir = os.path.join(WWW, "assets")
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
RENOMEAR = {}
MAQUETES = sorted([f"estadio-{n}.webp" for n in (15, 20, 30, 40, 50, 60)] +
                  [f"{k}-{i}.webp" for k in ("ct", "base", "medico", "loja", "analise")
                   for i in range(1, 6)])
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
        # música sob demanda: o shim preguiçoso resolve o mp3 do
        # pack só quando for tocar (nada de pack inteiro no boot)
        html = html.replace(
            f'var MUSIC_TRACKS = ["assets/{ref}"',
            f'var MUSIC_TRACKS = [null')
        html = html.replace(
            f', "assets/{ref}"];',
            ', null];\n    if (window.__MB_ASSET) {\n'
            '      window.__MB_ASSET("one-team-one-dream.mp3").then(function (u) { if (u) MUSIC_TRACKS[0] = u; });\n'
            '      window.__MB_ASSET("run-it-up.mp3").then(function (u) { if (u) MUSIC_TRACKS[1] = u; });\n'
            '    }')
        continue
    if ref in MAQUETES or ref in ("fundo-lousa-giz.webp",
                                  "intro-mister-quadros-hq.webp"):
        continue  # nome original / partes HQ, copiados abaixo
    nome = f"emb-{hashlib.sha256(raw).hexdigest()[:12]}.{ref.rsplit('.', 1)[-1]}"
    gravar(nome, raw)
    html = html.replace(f"assets/{ref}", f"assets/{nome}")
print(f"assets estáticos: {len(refs)} referências resolvidas")


# --- maquetes da Estrutura: TODAS com nome original ---
# estádio é referência estática por faixa; as outras áreas são
# dinâmicas assets/<key>-<lvl>.webp. As 31 entram nos packs e
# o PACK_INDEX gerado é auditado logo abaixo.
for fn in MAQUETES:
    src = os.path.join(ASSETS_SRC, fn)
    if not os.path.exists(src):
        sys.exit(f"ERRO: maquete da Estrutura sem arquivo: assets/{fn}")
    shutil.copy(src, os.path.join(assets_dir, fn))
print(f"maquetes da Estrutura: {len(MAQUETES)}/{len(MAQUETES)} presentes")
# lousa oficial com nome original (o jogo busca via __MB_ASSET)
shutil.copy(os.path.join(ASSETS_SRC, "fundo-lousa-giz.webp"),
            os.path.join(assets_dir, "fundo-lousa-giz.webp"))
# portfolio da base: 100 rostos com nome original (busca dinamica)
for _i in range(1, 235):
    _fn = f"avatar-base-{_i:03d}.webp"
    _src = os.path.join(ASSETS_SRC, _fn)
    if not os.path.exists(_src):
        sys.exit(f"ERRO: foto da base sem arquivo: assets/{_fn}")
    shutil.copy(_src, os.path.join(assets_dir, _fn))
print("fotos da base: 234/234 presentes")
# arbitros ficticios: foto e nome solto em REFEREES.photo (sem
# referencia assets/... literal no index), entao sem esta copia
# eles ficavam fora dos packs e do PACK_INDEX — no Espaco a foto
# abria, no instalado caia no pixel/desenho (corrigido patch 44,
# pack-297 publicado; aqui entra na numeracao normal do build)
ARBITROS = ["arbitro-rafael-tavares-amarelo-transparente.webp",
  "arbitro-diego-fontoura-amarelo-transparente.webp",
  "arbitro-marcelo-quintela-amarelo-transparente.webp",
  "arbitro-andre-salgado-amarelo-transparente.webp",
  "arbitro-bruno-castello-amarelo-transparente.webp",
  "arbitro-felipe-noronha-amarelo-transparente.webp",
  "arbitro-gustavo-peixoto-amarelo-transparente.webp",
  "arbitro-leonardo-braga-amarelo-transparente.webp",
  "arbitro-thiago-ferraz-amarelo-transparente.webp",
  "arbitro-vinicius-prado-amarelo-transparente.webp"]
for _fn in ARBITROS:
    _src = os.path.join(ASSETS_SRC, _fn)
    if not os.path.exists(_src):
        sys.exit(f"ERRO: foto de arbitro sem arquivo: assets/{_fn}")
    shutil.copy(_src, os.path.join(assets_dir, _fn))
print("fotos dos arbitros: 10/10 presentes")
# sons da partida Caldeirao Organizado: 10 gravacoes reais com
# nome original (o jogo busca som-caldeirao-<evento>.mp3 via
# __MB_ASSET; no APK publicado v2.0.0 eles viajam no pack-298,
# sem renumerar os packs de fotos 1-297)
for _ev in ("ambiente", "apito", "chute", "chance", "defesa",
            "gol", "comemoracao", "vaia", "cartao", "fim"):
    _fn = f"som-caldeirao-{_ev}.mp3"
    _src = os.path.join(ASSETS_SRC, _fn)
    if not os.path.exists(_src):
        sys.exit(f"ERRO: som da partida sem arquivo: assets/{_fn}")
    shutil.copy(_src, os.path.join(assets_dir, _fn))
print("sons Caldeirao Organizado: 10/10 presentes")
# abertura HQ em 14 partes .bin nos packs (sequencia, sem video)
_hq = open(os.path.join(ASSETS_SRC, "intro-mister-quadros-hq.webp"), "rb").read()
HQ_PARTS = []
for _i in range(14):
    _ini = len(_hq) * _i // 14
    _fim = len(_hq) * (_i + 1) // 14
    _nome = f"intro-hq-part-{_i + 1:02d}.bin"
    gravar(_nome, _hq[_ini:_fim])
    HQ_PARTS.append(_nome)
print(f"abertura HQ: {len(_hq)} bytes em {len(HQ_PARTS)} partes")
for nome, raw in intro_bytes.items():
    print(f"intro preservada: {nome} sha256="
          f"{hashlib.sha256(raw).hexdigest()[:16]}… {len(raw)} bytes")

# --- pacotes de texto (qualidade total, sem recompressão) ---
MIME = {"webp": "image/webp", "jpg": "image/jpeg", "jpeg": "image/jpeg",
        "png": "image/png", "mp3": "audio/mpeg",
        "bin": "application/octet-stream"}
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

# shim preguiçoso: nenhum pack entra no boot (162 packs / ~250 MB
# de data URI travavam a abertura e estouraram a memória do
# WebView no patch 24). Cada asset é extraído do pack certo sob
# demanda, com o mapa arquivo -> pack embutido no index.
pack_index = {}
for i, items in enumerate(packs, 1):
    for item in items:
        pack_index[item.split('"')[1]] = i
SHIM = '<script>\n/* ============================================================\n   ASSETS SOB DEMANDA (qualidade total, sem carregar tudo)\n\n   Antes, 162 packs de fotos (~250 MB de data URI) eram\n   parseados na abertura: tela preta por segundos e, no\n   patch 24, memória estourada no WebView — foto estrangeira\n   caía no avatar desenhado. Agora nenhum pack entra no boot:\n   cada imagem é resolvida quando aparece na tela, extraindo\n   só o data URI dela do pack certo (IndexedDB pros packs de\n   patch, fetch/script pros packs dentro do APK). Cache curto\n   de fotos e de packs; o resto é descartado.\n   ============================================================ */\n(function () {\n  var PACK_INDEX = __MB_PACK_INDEX__;\n  var PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";\n  var uriCache = {}, uriOrder = [];\n  var packCache = {}, packOrder = [], packPending = {};\n\n  function rememberUri(file, uri) {\n    if (!uri) return uri;\n    if (!uriCache[file]) uriOrder.push(file);\n    uriCache[file] = uri;\n    if (uriOrder.length > 400) delete uriCache[uriOrder.shift()];\n    return uri;\n  }\n  function rememberPack(n, text) {\n    if (!text) return text;\n    if (!packCache[n]) packOrder.push(n);\n    packCache[n] = text;\n    if (packOrder.length > 8) delete packCache[packOrder.shift()];\n    return text;\n  }\n  function idbGet(key) {\n    try {\n      if (window.MBPatch && window.MBPatch.idbGet)\n        return window.MBPatch.idbGet(key);\n    } catch (e) {}\n    return Promise.resolve(null);\n  }\n  function fetchPack(n) {\n    return fetch("assets/pack-" + n + ".js").then(function (r) {\n      if (!r.ok) throw new Error("http " + r.status);\n      return r.text();\n    });\n  }\n  /* APK leve: packs de fotos de jogadores nao vao embutidos;\n     baixam sob demanda do repositorio oficial (mesma numeracao\n     de www/assets) e ficam guardados no IndexedDB pra sempre.\n     Packs essenciais (abertura HQ, lousa, maquetes, base,\n     musica) continuam dentro do APK. */\n  function fetchRemotePack(n) {\n    return fetch("https://raw.githubusercontent.com/eaer3us/" +\n      "Mister-Brasil/main/patch/assets/pack-" + n + ".js")\n      .then(function (r) {\n        if (r.ok) return r;\n        return fetch("https://raw.githubusercontent.com/eaer3us/" +\n          "Mister-Brasil/main/www/assets/pack-" + n + ".js");\n      }).then(function (r) {\n        if (!r.ok) throw new Error("http " + r.status);\n        return r.text();\n      }).then(function (t) {\n        try {\n          if (window.MBPatch && window.MBPatch.idbPut)\n            window.MBPatch.idbPut("assets/pack-" + n + ".js", t);\n        } catch (e) {}\n        return t;\n      });\n  }\n  function packText(n) {\n    if (packCache[n]) return Promise.resolve(packCache[n]);\n    if (packPending[n]) return packPending[n];\n    packPending[n] = idbGet("assets/pack-" + n + ".js")\n      .then(function (t) { return t || fetchPack(n); })\n      .catch(function () { return fetchPack(n); })\n      .catch(function () { return fetchRemotePack(n); })\n      .then(function (t) {\n        delete packPending[n];\n        return rememberPack(n, t);\n      }, function (e) {\n        delete packPending[n];\n        throw e;\n      });\n    return packPending[n];\n  }\n  /* último recurso: carregar o pack como script (caminho que\n     sempre funcionou no APK) e ler a foto do registro */\n  function scriptPackUri(n, file) {\n    return new Promise(function (resolve) {\n      window.__MB_PACK = window.__MB_PACK || {};\n      var s = document.createElement("script");\n      s.src = "assets/pack-" + n + ".js";\n      s.onload = function () {\n        var uri = (window.__MB_PACK || {})[file] || null;\n        try { delete window.__MB_PACK; } catch (e) { window.__MB_PACK = null; }\n        s.remove();\n        resolve(uri);\n      };\n      s.onerror = function () { s.remove(); resolve(null); };\n      document.head.appendChild(s);\n    });\n  }\n  function extractUri(text, file) {\n    if (!text) return null;\n    var needle = \'"\' + file + \'":"\';\n    var i = text.indexOf(needle);\n    if (i < 0) return null;\n    var start = i + needle.length;\n    var end = text.indexOf(\'"\', start);\n    return end < 0 ? null : text.slice(start, end);\n  }\n  var scriptQueue = Promise.resolve();\n  function scriptPackUriQueued(n, file) {\n    var run = function () { return scriptPackUri(n, file); };\n    scriptQueue = scriptQueue.then(run, run);\n    return scriptQueue;\n  }\n  /* pack de patch que ainda não baixou pro aparelho (reparo em\n     andamento): busca direto do repositório oficial */\n  function remotePackUri(n, file) {\n    return fetch("https://raw.githubusercontent.com/eaer3us/" +\n      "Mister-Brasil/main/patch/assets/pack-" + n + ".js")\n      .then(function (r) { return r.ok ? r.text() : null; })\n      .then(function (t) {\n        if (extractUri(t, file)) return t;\n        return fetch("https://raw.githubusercontent.com/eaer3us/" +\n          "Mister-Brasil/main/www/assets/pack-" + n + ".js")\n          .then(function (r) { return r.ok ? r.text() : t; });\n      }).then(function (t) {\n        return extractUri(t, file) || scriptPackUriQueued(n, file);\n      }, function () { return scriptPackUriQueued(n, file); });\n  }\n  function assetUri(file) {\n    if (uriCache[file]) return Promise.resolve(uriCache[file]);\n    var n = PACK_INDEX[file];\n    if (!n) return Promise.resolve(null);\n    return packText(n).then(function (text) {\n      var uri = extractUri(text, file);\n      if (uri) return uri;\n      /* IndexedDB pode guardar pack de outra numeração com o mesmo\n         número (packs realista 88-105 x packs da base 88-103, onde\n         moram logo, fundos, maquetes e música): sem a agulha no\n         texto guardado, busca o pack dentro do APK. */\n      return fetchPack(n).then(function (t2) {\n        return extractUri(t2, file) || remotePackUri(n, file);\n      }, function () { return remotePackUri(n, file); });\n    }).catch(function () {\n      return scriptPackUriQueued(n, file);\n    }).then(function (uri) {\n      return rememberUri(file, uri);\n    });\n  }\n  window.__MB_ASSET = assetUri;\n\n  function fixAttr(el, attr) {\n    var v = el.getAttribute && el.getAttribute(attr);\n    /* data-mb-file: cartinha nasce com pixel e o arquivo aqui, sem\n       o navegador tentar assets/... e disparar onerror (fallback\n       desenhado) antes da foto sob demanda chegar */\n    var direct = attr === "src" && el.getAttribute &&\n      el.getAttribute("data-mb-file");\n    if (!v && !direct) return;\n    var m = direct ? [null, direct]\n      : String(v).match(/assets\\/([\\w.-]+)$/);\n    if (!m || !PACK_INDEX[m[1]]) return;\n    var file = m[1];\n    if (el.getAttribute("data-mb-asset") === file) return;\n    el.setAttribute("data-mb-asset", file);\n    el.setAttribute("data-mb-pending", "1");\n    if (el.tagName === "IMG") el.loading = "eager";\n    /* pixel transparente na hora: sem isso o navegador tenta\n       carregar assets/... (não existe como arquivo), dispara\n       onerror e a cartinha cai no avatar desenhado antes da\n       foto chegar */\n    if (attr === "src") el.setAttribute(attr, PIXEL);\n    assetUri(file).then(function (uri) {\n      el.removeAttribute("data-mb-pending");\n      if (el.getAttribute("data-mb-asset") !== file) return;\n      /* sem foto: volta pro caminho original e o onerror da\n         cartinha faz o fallback desenhado, como antes.\n         NÃO aceitar ?v= aqui (intro em data URI travou a\n         abertura na v1.29): vídeo da intro é arquivo real e\n         não passa por este shim. */\n      el.setAttribute(attr, uri || ("assets/" + file));\n    });\n  }\n  function fixStyleText(text, apply) {\n    var files = [];\n    text.replace(/url\\(["\']?assets\\/([\\w.-]+)["\']?\\)/g, function (all, name) {\n      if (PACK_INDEX[name] && files.indexOf(name) < 0) files.push(name);\n      return all;\n    });\n    if (!files.length) return;\n    Promise.all(files.map(assetUri)).then(function (uris) {\n      var out = text;\n      files.forEach(function (name, i) {\n        if (!uris[i]) return;\n        out = out.split(\'url("assets/\' + name + \'")\').join(\'url("\' + uris[i] + \'")\');\n        out = out.split("url(\'assets/" + name + "\')").join(\'url("\' + uris[i] + \'")\');\n        out = out.split("url(assets/" + name + ")").join(\'url("\' + uris[i] + \'")\');\n      });\n      if (out !== text) apply(out);\n    });\n  }\n  function fix(el) {\n    if (!el || el.nodeType !== 1) return;\n    fixAttr(el, "src");\n    fixAttr(el, "poster");\n    var st = el.getAttribute && el.getAttribute("style");\n    if (st && st.indexOf("assets/") >= 0 && !el.getAttribute("data-mb-style")) {\n      el.setAttribute("data-mb-style", "1");\n      fixStyleText(st, function (out) { el.setAttribute("style", out); });\n    }\n    if (el.querySelectorAll)\n      el.querySelectorAll("[src],[poster],[style]").forEach(fix);\n  }\n  document.querySelectorAll("style").forEach(function (s) {\n    fixStyleText(s.textContent, function (out) { s.textContent = out; });\n  });\n  new MutationObserver(function (muts) {\n    muts.forEach(function (mu) {\n      if (mu.type === "attributes") fix(mu.target);\n      mu.addedNodes && mu.addedNodes.forEach(fix);\n    });\n  }).observe(document.documentElement,\n    { childList: true, subtree: true, attributes: true,\n      attributeFilter: ["src", "poster", "style", "data-mb-file"] });\n})();\n</script>\n'
faltando_maq = [fn for fn in MAQUETES if fn not in pack_index]
if faltando_maq:
    sys.exit(f"ERRO: maquetes fora do PACK_INDEX gerado: {faltando_maq}")
print("maquetes no PACK_INDEX: " +
      ", ".join(f"{fn}->pack-{pack_index[fn]}" for fn in
                ("estadio-15.webp", "ct-1.webp", "medico-1.webp",
                 "base-1.webp", "loja-1.webp", "analise-1.webp")))
SHIM = SHIM.replace("__MB_PACK_INDEX__",
                    json.dumps(pack_index, ensure_ascii=False,
                               separators=(",", ":"), sort_keys=True))
if "</head>" not in html:
    sys.exit("ERRO: </head> não encontrado")

# logo MB Fonte C e vetor em codigo (mbLogo): nada de arquivo.
# partes da abertura HQ pro jogo montar o Blob em sequencia.
html = html.replace("</head>",
    "<script>window.__MB_INTRO_HQ_PARTS="
    + json.dumps(HQ_PARTS) + ";</script>\n" + SHIM + "</head>", 1)

# --- patch de atualização dentro do jogo (estilo UFL) ---
# loader como PRIMEIRO script do head: aplica patch guardado no
# aparelho e, na tela de login, baixa patch novo do manifesto
# oficial no GitHub. Ver scripts/patch-loader.js e patch/README.md.
loader = open(os.path.join(ROOT, "scripts", "patch-loader.js"),
              encoding="utf-8").read()
loader = loader.replace("__MB_BASE_VERSION__", BASE_VERSION)
loader = loader.replace("__MB_EMBEDDED_PATCH__", str(EMBEDDED_PATCH))
loader = loader.replace("__MB_EMBEDDED_LABEL__", EMBEDDED_LABEL)
# APK leve: essenciais embutidos; fotos baixam sob demanda (shim)
loader = loader.replace("__MB_PACK_FILES__", "[]")
if "<head>" not in html:
    sys.exit("ERRO: <head> não encontrado")
html = html.replace("<head>", "<head>\n<script>\n" + loader + "\n</script>", 1)
print(f"patch loader injetado (base {BASE_VERSION}, rotulo {EMBEDDED_LABEL})")

with open(os.path.join(WWW, "index.html"), "w", encoding="utf-8") as f:
    f.write(html)

print(f"GAME_VERSION do pacote: {RELEASE_VERSION}")
print(f"index.html: {len(html)/1e6:.2f} MB")
total = sum(os.path.getsize(os.path.join(assets_dir, x))
            for x in os.listdir(assets_dir))
print(f"www/assets total: {total/1e6:.2f} MB em "
      f"{len(os.listdir(assets_dir))} arquivos")
