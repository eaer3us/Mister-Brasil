/* ============================================================
   MISTER BRASIL — PATCH DE ATUALIZAÇÃO DENTRO DO JOGO (estilo UFL)

   Como funciona:
   - Este loader é injetado pelo build-www.py como PRIMEIRO script
     do www/index.html do APK (não entra no Space).
   - Na abertura, se existe patch guardado no aparelho (IndexedDB),
     ele é aplicado por cima do jogo base. Se a abertura anterior
     com esse patch não confirmou "boot ok", o patch é descartado
     e o jogo base abre normal (fallback — nunca tela preta).
   - Na tela de login, consulta o manifesto oficial no GitHub
     (eaer3us/Mister-Brasil, patch/manifest.json). Se há patch mais
     novo compatível com a versão base instalada, baixa só os
     arquivos alterados com barra de progresso, confere o SHA-256
     de cada um, guarda no aparelho e aplica (recarrega na tela de
     login; se o jogador já entrou, aplica na próxima abertura).
   - Offline, erro ou timeout: silêncio total, jogo abre normal.
     A verificação nunca trava a abertura (timeout duro em tudo).
   - Mudança nativa (ícone, permissão, plugin) continua sendo APK:
     o manifesto declara a versão base mínima/máxima e patch
     incompatível é ignorado (o aviso de APK novo cuida do resto).

   Publicar um patch: ver patch/README.md (scripts/make-patch.py).
   ============================================================ */
(function () {
  "use strict";

  var BASE_VERSION = "__MB_BASE_VERSION__"; /* build-www.py substitui */
  var MANIFEST_URL =
    "https://raw.githubusercontent.com/eaer3us/Mister-Brasil/main/patch/manifest.json";
  var ALLOWED_PREFIX =
    "https://raw.githubusercontent.com/eaer3us/Mister-Brasil/";
  var STATE_KEY = "mb-patch-state-v1";
  var BOOT_FLAG = "mb-patch-booted"; /* sessionStorage: evita loop */
  var CHECK_TIMEOUT_MS = 5000;
  var BOOT_DECISION_MS = 900; /* nunca segurar a abertura além disso */

  /* ---------- estado (localStorage, pequeno) ---------- */
  function loadState() {
    try {
      return JSON.parse(localStorage.getItem(STATE_KEY) || "{}") || {};
    } catch (e) { return {}; }
  }
  function saveState(st) {
    try { localStorage.setItem(STATE_KEY, JSON.stringify(st)); } catch (e) {}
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
  function idbClear() {
    return idb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction("files", "readwrite");
        tx.objectStore("files").clear();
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
  function fetchTimeout(url, ms) {
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal, cache: "no-store" }
                           : { cache: "no-store" })
      .then(function (r) { if (timer) clearTimeout(timer); return r; },
            function (e) { if (timer) clearTimeout(timer); throw e; });
  }
  /* manifesto válido e compatível com esta base? */
  function manifestOk(m, state) {
    if (!m || typeof m.patchVersion !== "number" || !Array.isArray(m.files)) return false;
    if (m.patchVersion <= (state.appliedVersion || 0)) return false;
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
      ui.querySelector(".mb-patch-text").textContent = text;
      ui.querySelector("i").style.width = Math.max(0, Math.min(100, pct || 0)) + "%";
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

  /* ---------- baixar + verificar + guardar ---------- */
  function downloadFile(file, onProgress) {
    return fetchTimeout(file.url, 120000).then(function (res) {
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

  var checking = false;
  function checkForPatch(manual) {
    if (checking) return Promise.resolve(false);
    checking = true;
    var state = loadState();
    return fetchTimeout(MANIFEST_URL + "?t=" + Date.now(), CHECK_TIMEOUT_MS)
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .then(function (m) {
        if (!manifestOk(m, state)) {
          if (manual) {
            /* baixado mas ainda não aplicado/confirmado: não é
               "versão mais recente" — aplica agora recarregando */
            if (state.appliedVersion && state.okVersion !== state.appliedVersion &&
                m.patchVersion <= state.appliedVersion) {
              showUi("Atualização já baixada — aplicando…", 100);
              setTimeout(function () { location.reload(); }, 700);
            } else if (m.patchVersion === state.badVersion) {
              showUi("A última atualização foi descartada por segurança.", 100);
              hideUi(2600);
            } else {
              showUi("Você já está na versão mais recente.", 100);
              hideUi(2200);
            }
          }
          return false;
        }
        var total = m.files.reduce(function (s, f) { return s + (f.size || 0); }, 0) || 1;
        var doneBytes = 0, texts = {};
        showUi("Baixando atualização…", 0);
        return m.files.reduce(function (chain, file) {
          return chain.then(function () {
            var base = doneBytes;
            return downloadFile(file, function (got) {
              showUi("Baixando atualização… " +
                Math.round(((base + got) / total) * 100) + "%",
                ((base + got) / total) * 100);
            }).then(function (text) {
              texts[file.path] = text;
              doneBytes += file.size || text.length;
            });
          });
        }, Promise.resolve()).then(function () {
          /* só grava depois de TODOS os arquivos íntegros */
          return idbClear().then(function () {
            return Promise.all(Object.keys(texts).map(function (p) {
              return idbPut(p, texts[p]);
            }));
          });
        }).then(function () {
          state = loadState();
          state.appliedVersion = m.patchVersion;
          state.label = m.label || ("patch " + m.patchVersion);
          state.pendingVersion = 0; state.okVersion = 0;
          saveState(state);
          if (enteredGame()) {
            showUi("Atualização baixada — feche e abra o jogo pra aplicar.", 100);
            hideUi(6000);
          } else {
            showUi("Atualização pronta — aplicando…", 100);
            setTimeout(function () { location.reload(); }, 700);
          }
          return true;
        });
      })
      .catch(function () {
        /* offline/erro/hash: silêncio, jogo normal, tenta de novo depois */
        if (manual) { showUi("Não deu pra verificar agora. Tente de novo com internet.", 0); hideUi(2600); }
        else hideUi(0);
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
      /* abertura anterior com esse patch não confirmou: descarta */
      state.badVersion = state.appliedVersion;
      state.appliedVersion = 0; state.pendingVersion = 0;
      saveState(state);
      return idbClear().then(function () { return false; });
    }
    return idbGet("index.html").then(function (html) {
      if (!html || html.indexOf("Mister Brasil") < 0) return false;
      /* packs alterados entram inline no lugar das tags locais */
      var packPaths = [];
      html.replace(/assets\/(pack-\d+\.js)/g, function (all, name) {
        if (packPaths.indexOf(name) < 0) packPaths.push(name);
        return all;
      });
      return Promise.all(packPaths.map(function (name) {
        return idbGet("assets/" + name).then(function (text) {
          if (text) {
            html = html.replace(
              new RegExp('<script src="assets/' + name.replace(".", "\\.") + '"><\\/script>'),
              "<script>" + text.replace(/<\/script>/g, "<\\/script>") + "<\/script>");
          }
        });
      })).then(function () {
        state.pendingVersion = state.appliedVersion;
        saveState(state);
        try { sessionStorage.setItem(BOOT_FLAG, String(state.appliedVersion)); } catch (e) {}
        document.open();
        document.write(html);
        document.close();
        return true;
      });
    }).catch(function () { return false; });
  }

  function markBootOk() {
    var state = loadState();
    if (state.appliedVersion && state.okVersion !== state.appliedVersion) {
      state.okVersion = state.appliedVersion;
      saveState(state);
    }
    /* versão visível discreta na tela de login */
    try {
      var el = document.querySelector(".intro-version");
      if (el && state.appliedVersion) {
        el.textContent = BASE_VERSION + " · " + (state.label || ("patch " + state.appliedVersion));
      }
    } catch (e) {}
  }

  /* ---------- boot ---------- */
  var alreadyPatched = false;
  try { alreadyPatched = !!sessionStorage.getItem(BOOT_FLAG); } catch (e) {}

  window.MBPatch = {
    baseVersion: BASE_VERSION,
    check: function () { return checkForPatch(true); },
    state: loadState,
    /* só pra teste simulado */
    _internals: { manifestOk: manifestOk, versionCmp: versionCmp,
                  sha256Hex: sha256Hex, applyStoredPatch: applyStoredPatch }
  };

  function startCheckWhenLogin() {
    var tries = 0;
    (function wait() {
      if (document.querySelector(".intro-login") || enteredGame() || ++tries > 40) {
        checkForPatch(false);
      } else setTimeout(wait, 500);
    })();
  }

  if (alreadyPatched) {
    /* já estamos rodando o patch: confirma boot e segue o jogo */
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        setTimeout(markBootOk, 400); startCheckWhenLogin();
      });
    } else { setTimeout(markBootOk, 400); startCheckWhenLogin(); }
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
