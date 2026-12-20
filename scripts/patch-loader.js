/* ============================================================
   MISTER BRASIL — PATCH DE ATUALIZAÇÃO DENTRO DO JOGO (estilo UFL)

   Como funciona:
   - Este loader é injetado pelo build-www.py como PRIMEIRO script
     do www/index.html do APK (não entra no Space). Ao montar um
     patch, o mesmo template entra no index do patch — é ele que
     confere/baixa o patch seguinte e confirma o boot do atual.
   - Na abertura, se existe patch guardado no aparelho (IndexedDB),
     ele é aplicado por cima do jogo base. Se a abertura anterior
     com esse patch não confirmou "boot ok", ele ganha uma segunda
     chance; só após DUAS aberturas seguidas sem confirmação o
     patch é descartado — e o descarte apaga SÓ o index.html do
     IndexedDB, nunca os packs de fotos (rebaixar centenas de MB
     por um boot interrompido era o pior caminho). Patch
     descartado não fica bloqueado pra sempre: a verificação
     manual (Configurações → Verificar atualização) limpa o
     bloqueio e tenta de novo, inclusive corretivo de mesmo número.
   - Na tela de login, consulta o manifesto oficial no GitHub
     (eaer3us/Mister-Brasil, patch/manifest.json). Se há patch mais
     novo compatível com a versão base instalada, baixa só os
     arquivos alterados com barra de progresso, confere o SHA-256
     de cada um, guarda no aparelho e aplica reiniciando o jogo
     sozinho — inclusive se o jogador já entrou (só espera sair
     de uma partida ao vivo, pra não cortar o jogo no meio).
     Nunca pede pra fechar/abrir manualmente.
   - Download confiável (correção do "play não sumiu", patch 33):
     cada arquivo baixa com cache-bust (?v=<patch>-<hash>) pra
     furar o cache de borda do CDN, com UMA nova tentativa de
     bust diferente em falha de hash/HTTP/rede; os packs baixam
     primeiro e o index.html por ÚLTIMO, então download parcial
     nunca deixa index novo com packs faltando; arquivo já no
     aparelho só é pulado se o SHA-256 dele conferir (tamanho
     igual não basta — as partes da abertura HQ têm todas o
     mesmo tamanho); e o index guardado só é aplicado se o hash
     dele for o do patch aplicado registrado no estado.
   - Abertura sem play gigante (causa raiz patch 33): o index
     guardado NÃO pode conter referência literal a pack — o
     loader velho da base v1.32 lê todos os packs do
     IndexedDB antes de trocar o documento e revela o vídeo
     da base (play nativo) enquanto isso. PACK_FILES vai em
     tuplas compactas e é expandido aqui (ver abaixo).
   - Falha depois que o download começou (barra na tela) NÃO é
     mais silêncio: aviso discreto "Atualização não baixou —
     tentando de novo" e nova tentativa automática em 30s, na
     mesma sessão. Offline sem nunca ter começado continua
     silencioso e o jogo abre normal. A verificação nunca trava
     a abertura (timeout duro em tudo).
   - Mudança nativa (ícone, permissão, plugin) continua sendo APK:
     o manifesto declara a versão base mínima/máxima e patch
     incompatível é ignorado (o aviso de APK novo cuida do resto).

   Publicar um patch: ver patch/README.md (scripts/make-patch.py).
   ============================================================ */
(function () {
  "use strict";

  var BASE_VERSION = "__MB_BASE_VERSION__"; /* build-www.py substitui */
  var EMBEDDED_PATCH = __MB_EMBEDDED_PATCH__; /* ordem interna monotona (52 = v2.0.0) */
  var EMBEDDED_LABEL = "__MB_EMBEDDED_LABEL__"; /* rotulo visivel: v2.0.0, depois v2.0.1... */
  var MANIFEST_URL =
    "https://raw.githubusercontent.com/eaer3us/Mister-Brasil/main/patch/manifest.json";
  var ALLOWED_PREFIX =
    "https://raw.githubusercontent.com/eaer3us/Mister-Brasil/";
  var STATE_KEY = "mb-patch-state-v1";
  var BOOT_FLAG = "mb-patch-booted"; /* sessionStorage: evita loop */
  var CHECK_TIMEOUT_MS = 5000;
  var BOOT_DECISION_MS = 900; /* nunca segurar a abertura além disso */
  var RETRY_DELAY_MS = 30000; /* nova tentativa após falha visível */
  var MAX_AUTO_RETRIES = 5;
  /* packs de fotos que este patch espera no aparelho. O
     manifesto de um patch corretivo pode trazer só o
     index.html; esta lista permite conferir/reparar packs que
     faltaram num download grande anterior (patch 24: 142 MB de
     uma vez estouraram memória/IndexedDB no aparelho e as
     fotos estrangeiras caíram no avatar desenhado). No APK novo
     a lista vai vazia: os packs já estão dentro do aplicativo.
     FORMATO COMPACTO OBRIGATÓRIO no patch: tuplas
     [numero, sha256, size] — NUNCA objetos com path/url
     literais. Motivo (causa raiz do "play gigante" com rótulo
     patch 33, 2026-12-17): quem aplica o patch a cada abertura
     é o loader VELHO embutido na base v1.32, e ele varre o
     index guardado procurando referências literais a packs
     para embutir inline — com a lista literal do patch 33 ele
     lia TODOS os packs do IndexedDB (centenas de MB, inútil:
     o index novo não tem tag de pack) antes do document.write,
     estourava os 900 ms de decisão, revelava o documento da
     base e o vídeo embutido da base pintava com o play gigante
     nativo, já com o rótulo do patch aplicado. Sem nenhum
     literal desse padrão no index guardado, o loader da base
     só lê o index e troca o documento antes de revelar a
     base. Ao montar patch: emitir tuplas e validar ZERO
     ocorrências do padrão literal no index final. */
  var PACK_FILES = (function (list) {
    return (list || []).map(function (f) {
      if (Array.isArray(f)) {
        var name = "pack-" + f[0] + ".js";
        return { path: "assets/" + name,
                 url: ALLOWED_PREFIX + "main/patch/assets/" + name,
                 sha256: f[1], size: f[2] };
      }
      return f; /* formato legado, só por segurança */
    });
  })(__MB_PACK_FILES__);

  /* ---------- estado (localStorage, pequeno) ----------
     appliedVersion/label: patch aplicado no aparelho.
     pendingVersion/okVersion/bootFailures: confirmação de boot
       (descarta só após 2 aberturas seguidas sem boot-ok).
     badVersion: patch descartado (verificação manual limpa).
     indexVersion/indexSha256: identidade do index guardado —
       só aplica se o index do IndexedDB for exatamente esse.
     downloadingVersion/downloadingIndexSha256: download em
       andamento/interrompido — index parcial dele nunca aplica.
     fileHashes: sha256 de cada arquivo gravado (skip por hash).
     packsVerifiedFor: repairPacks já conferiu pra este patch. */
  function loadState() {
    try {
      return JSON.parse(localStorage.getItem(STATE_KEY) || "{}") || {};
    } catch (e) { return {}; }
  }
  function saveState(st) {
    try { localStorage.setItem(STATE_KEY, JSON.stringify(st)); } catch (e) {}
  }
  function recordFileHash(path, sha256) {
    var st = loadState();
    if (!st.fileHashes || typeof st.fileHashes !== "object")
      st.fileHashes = {};
    st.fileHashes[path] = String(sha256 || "").toLowerCase();
    saveState(st);
  }

  /* ---------- IndexedDB: arquivos do patch ---------- */
  function idb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open("mb-patch", 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore("files");
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbGet(key) {
    return idb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var r = db.transaction("files").objectStore("files").get(key);
        r.onsuccess = function () { resolve(r.result || null); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }
  function idbPut(key, val) {
    return idb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("files", "readwrite");
        tx.objectStore("files").put(val, key);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  /* apaga UM arquivo (o index, no descarte). NUNCA limpar o
     banco inteiro: os packs de fotos de patches anteriores
     continuam valendo e rebaixar tudo era o castigo do boot
     interrompido (patch 33). */
  function idbDelete(key) {
    return idb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction("files", "readwrite");
        tx.objectStore("files").delete(key);
        tx.oncomplete = resolve; tx.onerror = resolve;
      });
    }).catch(function () {});
  }

  /* ---------- utilidades ---------- */
  function versionParts(v) {
    var m = String(v == null ? "" : v).trim().match(/^v?(\d+(?:\.\d+)*)/i);
    return m ? m[1].split(".").map(function (n) { return parseInt(n, 10); }) : null;
  }
  function versionCmp(a, b) {
    var x = versionParts(a), y = versionParts(b);
    if (!x || !y) return 0;
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
    }
    return 0;
  }
  function sha256Hex(buf) {
    return crypto.subtle.digest("SHA-256", buf).then(function (h) {
      return Array.from(new Uint8Array(h)).map(function (b) {
        return b.toString(16).padStart(2, "0");
      }).join("");
    });
  }
  function encodeUtf8(text) {
    if (typeof TextEncoder !== "undefined")
      return new TextEncoder().encode(text);
    var bin = unescape(encodeURIComponent(text));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function fetchTimeout(url, ms) {
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal, cache: "no-store" }
                           : { cache: "no-store" })
      .then(function (r) { if (timer) clearTimeout(timer); return r; },
            function (e) { if (timer) clearTimeout(timer); throw e; });
  }
  /* URL de download com cache-bust: o caminho no CDN é sempre o
     mesmo (patch/index.html), então cache:"no-store" não fura o
     cache de borda — nos primeiros minutos após publicar, o CDN
     pode servir o index ANTIGO, o hash não bate e (antes) o patch
     morria em silêncio. O ?v=<patch>-<hash> muda a chave do
     cache a cada patch/arquivo; a nova tentativa usa bust
     diferente de novo. */
  function bustUrl(file, version, attempt) {
    var sep = file.url.indexOf("?") >= 0 ? "&" : "?";
    var v = String(version == null ? "patch" : version) + "-" +
      String(file.sha256 || "").slice(0, 12);
    if (attempt) v += "-r" + attempt + "-" + Date.now().toString(36);
    return file.url + sep + "v=" + encodeURIComponent(v);
  }
  /* packs primeiro, index.html por ÚLTIMO — independente da
     ordem do manifesto. Download parcial (fechar o app, timeout,
     hash) nunca deixa index novo gravado com packs faltando. */
  function orderFiles(files) {
    return files.filter(function (f) { return f.path !== "index.html"; })
      .concat(files.filter(function (f) { return f.path === "index.html"; }));
  }
  function manifestIndexSha(m) {
    var f = (m.files || []).filter(function (x) {
      return x.path === "index.html";
    })[0];
    return f ? String(f.sha256 || "").toLowerCase() : "";
  }
  /* APK novo instalado por cima: patch guardado de uma base
     ANTERIOR nunca pode ser aplicado sobre a base nova (ele
     reverteria ficha/logo/ícone embutidos). Descarta só o
     index/estado do patch antigo — packs de fotos e a
     carreira ficam intactos. A base do patch guardado vem de
     state.baseVersion (registrada no download) ou do rótulo
     ("v1.32 · patch 40"). */
  function discardOldBasePatch() {
    var state = loadState();
    if ((state.appliedVersion || 0) >= EMBEDDED_PATCH &&
        state.baseVersion === BASE_VERSION) return;
    /* patch baixado MAIS NOVO que o embutido nesta base (ex.:
       patch 47 baixado no APK base v1.39 e depois o APK base
       v1.40 instalado por cima, ou o contrário): o conteúdo
       dele é o mais recente e continua valendo — descartar
       aqui apagava o index e o jogo voltava pra base velha
       sem baixar de novo. Só descarta patch de base antiga
       que não passa do embutido. */
    if ((state.appliedVersion || 0) > EMBEDDED_PATCH &&
        state.indexVersion === state.appliedVersion) return;
    if ((state.appliedVersion || 0) === EMBEDDED_PATCH &&
        state.indexVersion === state.appliedVersion &&
        state.baseVersion && versionCmp(state.baseVersion, BASE_VERSION) < 0) {
      /* mesmo patch, baixado na base anterior: o embutido desta
         base é o mesmo conteúdo — marca a base nova e segue
         com o index guardado, sem apagar nada */
      state.baseVersion = BASE_VERSION;
      saveState(state);
      return;
    }
    var storedBase = state.baseVersion || "";
    if (!storedBase && state.label) {
      var m = String(state.label).match(/^(v\d+(?:\.\d+)*)/);
      if (m) storedBase = m[1];
    }
    if (storedBase && versionCmp(storedBase, BASE_VERSION) >= 0 &&
        (state.appliedVersion || 0) >= EMBEDDED_PATCH) return;
    /* base nova ja traz o patch EMBEDDED_PATCH dentro do APK:
       marca como aplicado pra nao baixar o mesmo index de novo */
    state.appliedVersion = EMBEDDED_PATCH; state.pendingVersion = 0;
    state.okVersion = EMBEDDED_PATCH; state.bootFailures = 0;
    state.label = EMBEDDED_LABEL;
    state.packsVerifiedFor = EMBEDDED_PATCH;
    state.indexVersion = 0; state.indexSha256 = "";
    state.downloadingVersion = 0; state.downloadingIndexSha256 = "";
    state.badVersion = 0; state.baseVersion = BASE_VERSION;
    if (state.fileHashes) delete state.fileHashes["index.html"];
    saveState(state);
    idbDelete("index.html");
  }
  /* manifesto válido e compatível com esta base? Na verificação
     MANUAL, corretivo de mesmo número republicado (index com
     hash diferente do aplicado) também baixa — o bloqueio por
     badVersion já foi limpo antes de chegar aqui. */
  function manifestOk(m, state, manual) {
    if (!m || typeof m.patchVersion !== "number" || !Array.isArray(m.files)) return false;
    if (m.patchVersion < (state.appliedVersion || 0)) return false;
    if (m.patchVersion === (state.appliedVersion || 0)) {
      var idxSha = manifestIndexSha(m);
      if (!manual || !idxSha || !state.indexSha256 ||
          idxSha === String(state.indexSha256).toLowerCase())
        return false;
    }
    if (m.patchVersion === state.badVersion) return false;
    if (m.minBaseVersion && versionCmp(BASE_VERSION, m.minBaseVersion) < 0) return false;
    if (m.maxBaseVersion && versionCmp(BASE_VERSION, m.maxBaseVersion) > 0) return false;
    return m.files.length > 0 && m.files.every(function (f) {
      return f && typeof f.path === "string" && typeof f.sha256 === "string" &&
        typeof f.url === "string" && f.url.indexOf(ALLOWED_PREFIX) === 0 &&
        /^(index\.html|assets\/pack-\d+\.js)$/.test(f.path);
    });
  }

  /* ---------- UI discreta na tela de login ---------- */
  var ui = null;
  var lastUiPct = 0;
  function showUi(text, pct) {
    try {
      if (!ui) {
        ui = document.createElement("div");
        ui.setAttribute("style",
          "position:fixed;left:50%;bottom:calc(28px + env(safe-area-inset-bottom));" +
          "transform:translateX(-50%);z-index:99999;width:min(82vw,340px);" +
          "background:rgba(16,20,18,.92);border:1px solid rgba(255,255,255,.14);" +
          "border-radius:14px;padding:12px 14px;color:#e8f0ea;" +
          "font:600 13px/1.35 system-ui,sans-serif;text-align:center;" +
          "box-shadow:0 10px 30px rgba(0,0,0,.45)");
        ui.innerHTML =
          '<div class="mb-patch-text"></div>' +
          '<div style="height:6px;border-radius:99px;background:rgba(255,255,255,.14);' +
          'margin-top:9px;overflow:hidden"><i style="display:block;height:100%;width:0%;' +
          'border-radius:99px;background:#2fbf71;transition:width .25s"></i></div>';
        document.body.appendChild(ui);
      }
      lastUiPct = Math.max(0, Math.min(100, pct || 0));
      ui.querySelector(".mb-patch-text").textContent = text;
      ui.querySelector("i").style.width = lastUiPct + "%";
      ui.style.display = "block";
    } catch (e) {}
  }
  function hideUi(delay) {
    setTimeout(function () { if (ui) ui.style.display = "none"; }, delay || 0);
  }
  function enteredGame() {
    var intro = document.querySelector(".intro");
    return !intro || intro.hidden || intro.classList.contains("leaving");
  }
  /* rótulo de versão visível (véu da abertura, login e menu):
     sempre o patch realmente aplicado, atualizado já antes do
     boot-ok — é assim que dá pra confirmar no aparelho qual
     patch está rodando de verdade. */
  function paintVersionLabel() {
    try {
      var state = loadState();
      if (!state.appliedVersion) return;
      var label = state.label || ("patch " + state.appliedVersion);
      /* label já traz a base ("v1.32 · patch 5"): não duplicar */
      var text = /^v\d+\.\d+\.\d+$/.test(label) ||
          label.indexOf(BASE_VERSION) === 0
        ? label : BASE_VERSION + " · " + label;
      document.querySelectorAll(".intro-version").forEach(function (el) {
        el.textContent = text;
      });
    } catch (e) {}
  }

  /* Reinício automático pra aplicar o patch baixado. Antes, se o
     download terminava depois que o jogador já tinha entrado, o
     loader só avisava "feche e abra o jogo" — e às vezes ele tinha
     que fechar na mão mesmo. Agora reinicia sozinho em qualquer
     tela; o único adiamento é partida ao vivo (o gancho do jogo
     devolve false enquanto ui.match existe), e mesmo aí ele fica
     vigiando e reinicia sozinho assim que a partida fecha. */
  var restartScheduled = false;
  function restartToApplyPatch() {
    if (restartScheduled) return Promise.resolve(true);
    restartScheduled = true;
    function attempt() {
      var hookResult;
      try {
        hookResult = typeof window.__MB_BEFORE_PATCH_RESTART__ === "function"
          ? window.__MB_BEFORE_PATCH_RESTART__() : true;
      } catch (e) { hookResult = true; }
      if (hookResult === false) {
        showUi("Atualização pronta — aplica sozinha ao sair da partida.", 100);
        setTimeout(attempt, 1000);
        return;
      }
      /* gancho pode devolver Promise (gravar o autosave antes);
         espera no máximo 1,5s — reiniciar não pode travar */
      Promise.race([
        Promise.resolve(hookResult).catch(function () {}),
        new Promise(function (r) { setTimeout(r, 1500); })
      ]).then(function () {
        showUi("Atualização pronta — reiniciando pra aplicar…", 100);
        try { sessionStorage.removeItem(BOOT_FLAG); } catch (e) {}
        setTimeout(function () { location.reload(); }, 450);
        /* se o reload for ignorado pelo WebView, força navegação */
        setTimeout(function () {
          try { location.replace(location.href); } catch (e) {}
        }, 2200);
      });
    }
    attempt();
    return Promise.resolve(true);
  }

  /* nova tentativa automática na mesma sessão após falha de um
     download que já tinha começado (barra na tela). Offline sem
     nunca ter começado não agenda nada e segue silencioso. */
  var retryTimer = null;
  var retryCount = 0;
  function scheduleRetry() {
    if (retryTimer || retryCount >= MAX_AUTO_RETRIES) return;
    retryCount++;
    retryTimer = setTimeout(function () {
      retryTimer = null;
      checkForPatch(false);
    }, RETRY_DELAY_MS);
  }

  /* ---------- baixar + verificar + guardar ---------- */
  function downloadOnce(file, onProgress, version, attempt) {
    return fetchTimeout(bustUrl(file, version, attempt), 120000)
      .then(function (res) {
        if (!res.ok) throw new Error("http " + res.status);
        if (!res.body || !res.body.getReader) {
          return res.arrayBuffer().then(function (buf) {
            onProgress(buf.byteLength); return buf;
          });
        }
        var reader = res.body.getReader(), chunks = [], got = 0;
        function step() {
          return reader.read().then(function (r) {
            if (r.done) {
              var buf = new Uint8Array(got), off = 0;
              chunks.forEach(function (c) { buf.set(c, off); off += c.length; });
              return buf.buffer;
            }
            chunks.push(r.value); got += r.value.length; onProgress(got);
            return step();
          });
        }
        return step();
      }).then(function (buf) {
        return sha256Hex(buf).then(function (hash) {
          if (hash !== file.sha256.toLowerCase()) throw new Error("hash");
          return new TextDecoder("utf-8").decode(buf);
        });
      });
  }
  /* uma nova tentativa com bust diferente antes de desistir:
     index velho servido pelo cache de borda (hash errado) ou
     HTTP passageiro não matam mais o patch em silêncio. O
     progresso reportado nunca anda pra trás na barra. */
  function downloadFile(file, onProgress, version) {
    var maxGot = 0;
    function progress(got) {
      if (got > maxGot) maxGot = got;
      onProgress(maxGot);
    }
    return downloadOnce(file, progress, version, 0)
      .catch(function () {
        return downloadOnce(file, progress, version, 1);
      });
  }

  /* grava UM arquivo por vez, logo após baixar e conferir o
     hash — nunca segurar o patch inteiro na memória (foi o que
     quebrou o patch 24 no aparelho). Arquivo já no aparelho só
     é pulado se o SHA-256 dele conferir com o esperado: tamanho
     igual NÃO basta (as partes da abertura HQ têm todas o mesmo
     tamanho e um arquivo errado/corrompido nunca era corrigido).
     O hash de cada arquivo gravado fica registrado no estado. */
  function storeFile(file, onProgress, version) {
    function downloadAndStore() {
      return downloadFile(file, onProgress, version).then(function (text) {
        return idbPut(file.path, text).then(function () {
          recordFileHash(file.path, file.sha256);
          return true;
        });
      });
    }
    return idbGet(file.path).then(function (existing) {
      if (typeof existing !== "string" || !existing)
        return downloadAndStore();
      return sha256Hex(encodeUtf8(existing)).then(function (hash) {
        if (hash === String(file.sha256 || "").toLowerCase()) {
          recordFileHash(file.path, file.sha256);
          onProgress(file.size);
          return false;
        }
        return downloadAndStore();
      }, function () { return downloadAndStore(); });
    });
  }

  /* confere os packs de fotos esperados e baixa só os que
     faltam/estão truncados, um por vez. Roda em segundo plano
     na tela de login; a abertura não espera por ela. */
  function repairPacks(manual) {
    var state = loadState();
    if (!PACK_FILES.length) return Promise.resolve(true);
    if (!manual && state.packsVerifiedFor === state.appliedVersion &&
        state.appliedVersion) return Promise.resolve(true);
    var total = PACK_FILES.reduce(function (sum, f) {
      return sum + (f.size || 0);
    }, 0) || 1;
    var doneBytes = 0, downloaded = 0, shown = false;
    var version = state.appliedVersion || "repair";
    return PACK_FILES.reduce(function (chain, file) {
      return chain.then(function () {
        var base = doneBytes;
        return storeFile(file, function (got) {
          if (got < file.size) {
            shown = true;
            showUi("Baixando fotos… " +
              Math.round(((base + got) / total) * 100) + "%",
              ((base + got) / total) * 100);
          }
        }, version).then(function (didDownload) {
          if (didDownload) downloaded++;
          doneBytes += file.size || 0;
        });
      });
    }, Promise.resolve()).then(function () {
      state = loadState();
      state.packsVerifiedFor = state.appliedVersion || 0;
      saveState(state);
      retryCount = 0;
      if (downloaded) {
        showUi("Fotos atualizadas.", 100);
        hideUi(2200);
      } else if (manual) {
        showUi("Você já está na versão mais recente.", 100);
        hideUi(2200);
      }
      return true;
    }).catch(function () {
      /* sem internet ou sem espaço: foto que faltar cai no
         avatar desenhado, nunca trava o jogo. Mas se a barra já
         tinha aparecido, a falha é visível e tenta de novo na
         mesma sessão — nada de silêncio com download começado. */
      if (shown || manual) {
        showUi("Fotos não baixaram — tentando de novo.", lastUiPct);
        hideUi(6000);
        scheduleRetry();
      } else hideUi(0);
      return false;
    });
  }

  var checking = false;
  function checkForPatch(manual) {
    if (checking) return Promise.resolve(false);
    checking = true;
    var state = loadState();
    if (manual && state.badVersion) {
      /* verificação manual limpa o bloqueio do patch descartado:
         ele (ou um corretivo de mesmo número) pode baixar de
         novo — descartado não é bloqueado pra sempre */
      state.badVersion = 0;
      saveState(state);
    }
    var downloadStarted = false;
    return fetchTimeout(MANIFEST_URL + "?t=" + Date.now(), CHECK_TIMEOUT_MS)
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .then(function (m) {
        state = loadState();
        if (!manifestOk(m, state, manual)) {
          /* sem patch novo, ainda pode faltar pack de foto de um
             download grande anterior: confere/repara em segundo
             plano (uma vez por patch aplicado; manual força) */
          if (state.appliedVersion && m.patchVersion <= state.appliedVersion &&
              m.patchVersion !== state.badVersion &&
              (manual || state.packsVerifiedFor !== state.appliedVersion)) {
            return repairPacks(manual).then(function () { return false; });
          }
          if (manual) {
            /* baixado mas ainda não aplicado/confirmado: não é
               "versão mais recente" — aplica agora recarregando */
            if (state.appliedVersion && state.okVersion !== state.appliedVersion &&
                m.patchVersion <= state.appliedVersion) {
              restartToApplyPatch();
            } else {
              showUi("Você já está na versão mais recente.", 100);
              hideUi(2200);
            }
          }
          return false;
        }
        var files = orderFiles(m.files);
        var total = files.reduce(function (s, f) { return s + (f.size || 0); }, 0) || 1;
        var doneBytes = 0;
        downloadStarted = true;
        /* marca o download em andamento ANTES de baixar: se ele
           parar no meio, o index parcial deste patch nunca é
           aplicado por cima do estado antigo */
        state.downloadingVersion = m.patchVersion;
        state.downloadingIndexSha256 = manifestIndexSha(m);
        saveState(state);
        showUi("Baixando atualização…", 0);
        /* um arquivo por vez, gravado no aparelho logo após o
           download: segurar o patch inteiro na memória (142 MB
           no patch 24) estourou o WebView e as fotos não
           entraram. Packs primeiro e index por último; arquivo
           já presente só é pulado com o hash conferido. NÃO
           limpar o IndexedDB: packs de patches anteriores
           continuam valendo. */
        return files.reduce(function (chain, file) {
          return chain.then(function () {
            var base = doneBytes;
            return storeFile(file, function (got) {
              showUi("Baixando atualização… " +
                Math.round(((base + got) / total) * 100) + "%",
                ((base + got) / total) * 100);
            }, m.patchVersion).then(function () {
              doneBytes += file.size || 0;
            });
          });
        }, Promise.resolve()).then(function () {
          state = loadState();
          state.appliedVersion = m.patchVersion;
          state.baseVersion = BASE_VERSION;
          state.label = m.label || ("patch " + m.patchVersion);
          state.pendingVersion = 0; state.okVersion = 0;
          state.bootFailures = 0;
          state.packsVerifiedFor = 0;
          state.indexVersion = m.patchVersion;
          state.indexSha256 = manifestIndexSha(m);
          state.downloadingVersion = 0;
          state.downloadingIndexSha256 = "";
          if (state.badVersion === m.patchVersion) state.badVersion = 0;
          saveState(state);
          retryCount = 0;
          paintVersionLabel();
          /* reinicia sozinho mesmo se já entrou no jogo — nada de
             pedir pra fechar/abrir manualmente */
          restartToApplyPatch();
          return true;
        });
      })
      .catch(function () {
        /* falha com download começado (barra na tela): aviso
           visível + nova tentativa na mesma sessão. Offline sem
           nunca ter começado: silêncio, jogo normal. */
        if (downloadStarted) {
          showUi("Atualização não baixou — tentando de novo.", lastUiPct);
          hideUi(6000);
          scheduleRetry();
        } else if (manual) {
          showUi("Não deu pra verificar agora. Tente de novo com internet.", 0);
          hideUi(2600);
        } else hideUi(0);
        return false;
      })
      .then(function (r) { checking = false; return r; });
  }

  /* ---------- aplicar patch guardado na abertura ---------- */
  function applyStoredPatch() {
    var state = loadState();
    if (!state.appliedVersion) return Promise.resolve(false);
    if (state.pendingVersion === state.appliedVersion &&
        state.okVersion !== state.appliedVersion) {
      /* abertura anterior com esse patch não confirmou o boot.
         Uma vez pode ser só o jogador fechando o app durante a
         primeira abertura (véu com logo enquanto monta a
         abertura HQ): ganha a segunda chance. Só após DUAS
         aberturas seguidas sem confirmação descarta — e apaga
         SÓ o index, nunca os packs de fotos. */
      var failures = (state.bootFailures || 0) + 1;
      if (failures >= 2) {
        state.badVersion = state.appliedVersion;
        state.appliedVersion = 0; state.pendingVersion = 0;
        state.okVersion = 0; state.bootFailures = 0;
        state.label = ""; state.packsVerifiedFor = 0;
        state.indexVersion = 0; state.indexSha256 = "";
        if (state.fileHashes) delete state.fileHashes["index.html"];
        saveState(state);
        return idbDelete("index.html").then(function () { return false; });
      }
      state.bootFailures = failures;
      saveState(state);
      /* segunda chance: aplica de novo logo abaixo */
    }
    return idbGet("index.html").then(function (html) {
      if (!html || html.indexOf("Mister Brasil") < 0) return false;
      /* o index guardado tem que ser o do patch aplicado: index
         de download parcial (mais novo, packs faltando) ou de
         outra versão nunca entra por cima do estado */
      if (state.indexVersion &&
          state.indexVersion !== state.appliedVersion)
        return false;
      return sha256Hex(encodeUtf8(html)).then(function (hash) {
        if (state.indexSha256 &&
            hash !== String(state.indexSha256).toLowerCase())
          return false;
        if (state.downloadingVersion &&
            state.downloadingVersion !== state.appliedVersion &&
            state.downloadingIndexSha256 &&
            hash === String(state.downloadingIndexSha256).toLowerCase())
          return false;
        if (!state.indexSha256) {
          /* estado legado (patch aplicado pelo loader antigo, sem
             hash registrado): adota o index guardado como o do
             patch aplicado e passa a conferir daqui pra frente */
          state = loadState();
          state.indexSha256 = hash;
          state.indexVersion = state.appliedVersion;
          saveState(state);
        }
        /* NADA de embutir packs no HTML: injetar ~140 MB de fotos
           no document.write travava a abertura por segundos e
           estourava a memória do WebView (patch 24). As tags de
           pack saem e o shim do próprio index carrega cada foto
           sob demanda, direto do IndexedDB ou do APK. */
        var patched = html.replace(
          /<script src="assets\/pack-\d+\.js"><\/script>\n?/g, "");
        state = loadState();
        state.pendingVersion = state.appliedVersion;
        saveState(state);
        try { sessionStorage.setItem(BOOT_FLAG, String(state.appliedVersion)); } catch (e) {}
        document.open();
        document.write(patched);
        document.close();
        return true;
      }, function () { return false; });
    }).catch(function () { return false; });
  }

  function markBootOk() {
    var state = loadState();
    if (state.appliedVersion &&
        (state.okVersion !== state.appliedVersion || state.bootFailures)) {
      state.okVersion = state.appliedVersion;
      state.bootFailures = 0;
      saveState(state);
    }
    paintVersionLabel();
  }

  /* ---------- boot ---------- */
  discardOldBasePatch();
  var alreadyPatched = false;
  try {
    /* a flag guarda a VERSÃO aplicada nesta sessão: se um patch
       novo foi baixado e a página recarregou, a flag antiga não
       pode fazer o loader pular a aplicação do patch novo
       (bug do patch 26: baixou, recarregou e seguiu na base) */
    var bootFlag = sessionStorage.getItem(BOOT_FLAG);
    alreadyPatched = !!bootFlag &&
      Number(bootFlag) === (loadState().appliedVersion || 0);
  } catch (e) {}

  window.MBPatch = {
    baseVersion: BASE_VERSION,
    check: function () { return checkForPatch(true); },
    restart: restartToApplyPatch,
    state: loadState,
    idbGet: idbGet,
    idbPut: idbPut,
    /* só pra teste simulado */
    _internals: { manifestOk: manifestOk, versionCmp: versionCmp,
                  sha256Hex: sha256Hex, applyStoredPatch: applyStoredPatch,
                  restartToApplyPatch: restartToApplyPatch,
                  orderFiles: orderFiles, bustUrl: bustUrl,
                  downloadFile: downloadFile, storeFile: storeFile,
                  checkForPatch: checkForPatch, repairPacks: repairPacks,
                  markBootOk: markBootOk, paintVersionLabel: paintVersionLabel,
                  idbPut: idbPut, idbDelete: idbDelete,
                  loadState: loadState, saveState: saveState,
                  discardOldBasePatch: discardOldBasePatch }
  };

  function startCheckWhenLogin() {
    var tries = 0;
    (function wait() {
      /* começa já na abertura (vídeo/login), não só no login:
         quanto antes baixar, maior a chance de aplicar antes de
         o jogador entrar — e se entrar, reinicia sozinho igual */
      paintVersionLabel();
      if (document.querySelector(".intro, .intro-login") ||
          enteredGame() || ++tries > 40) {
        checkForPatch(false);
      } else setTimeout(wait, 500);
    })();
  }

  if (alreadyPatched) {
    /* já estamos rodando o patch: confirma boot quando a
       abertura/login ou o jogo renderizar de verdade — marcar
       ok no DOMContentLoaded deixou o patch 14 quebrado
       (tela preta listrada) passar como bom e nunca descartar.
       A casca inicial (early-intro) também marca boot-ok ela
       mesma ao pintar, então fechar o app durante a primeira
       abertura não derruba mais o patch. Sem render em ~8s, não
       marca: a próxima abertura tenta de novo e só a segunda
       falha seguida descarta (só o index). A checagem de patch
       novo roda de qualquer jeito, então um corretivo baixa
       mesmo com a tela travada. */
    paintVersionLabel();
    var bootTries = 0;
    (function waitRender() {
      var app = document.getElementById("app");
      if (document.querySelector(".intro-login, .intro") ||
          (app && app.children.length)) {
        markBootOk();
      } else if (++bootTries <= 16) {
        setTimeout(waitRender, 500);
      }
    })();
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", startCheckWhenLogin);
    } else startCheckWhenLogin();
    return;
  }

  /* segura a pintura por no máximo BOOT_DECISION_MS enquanto decide
     se aplica o patch — timeout duro revela o jogo base */
  var hideStyle = document.createElement("style");
  hideStyle.textContent = "html{visibility:hidden!important}";
  (document.head || document.documentElement).appendChild(hideStyle);
  var revealed = false;
  function reveal() {
    if (revealed) return; revealed = true;
    hideStyle.remove();
    startCheckWhenLogin();
  }
  setTimeout(reveal, BOOT_DECISION_MS);
  applyStoredPatch().then(function (applied) {
    if (!applied) reveal();
    /* se aplicou, o document.write substituiu a página inteira */
  }, reveal);
})();
