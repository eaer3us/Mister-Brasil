#!/usr/bin/env bash
set -euo pipefail

# Mister Brasil — casca Android limpa.
#
# Este script instala o ícone oficial do jogo (A Capa Mister,
# recurso ic_launcher_capa) e o splash grafite no projeto Android
# que o `npx cap add android` acabou de gerar. Deve rodar depois
# do cap add e antes do build (o workflow já chama nessa ordem).
#
# Todo o resto do template padrão do Capacitor fica INTOCADO de
# propósito: MainActivity, tema, styles.xml e manifesto (além do
# apontamento do ícone) são exatamente os que o Capacitor gera.
# Os remendos nativos anteriores (anti-cache reescrevendo a
# MainActivity, esconder action bar, tema customizado) foram
# removidos na reconstrução limpa — a tarja branca no topo
# nasceu deles.
#
# Os PNGs do ícone oficial, já nos tamanhos de cada densidade,
# ficam em assets/icons/*.png.b64 (base64, pra viajarem como
# texto no repositório), gerados do master A Capa Mister. Aqui é
# só decodificar pra pasta de recursos do Android — sem depender
# de rasterizador nem de imagem em SVG.
#
# Nome de recurso ic_launcher_capa (não ic_launcher nem
# ic_launcher_mb): gerenciador de arquivos/launcher serviam o
# ícone antigo (escudo) do cache preso ao nome de recurso
# anterior, mesmo com todos os PNGs já sendo A Capa Mister.
# Nome novo força todo mundo a ler o ícone novo: legado, round
# e adaptativo apontam pra mesma arte.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RES_DIR="$ROOT_DIR/android/app/src/main/res"
ICONS_DIR="$ROOT_DIR/assets/icons"
MANIFEST="$ROOT_DIR/android/app/src/main/AndroidManifest.xml"

if [[ ! -d "$RES_DIR" ]]; then
  echo "Pasta de recursos Android não encontrada: $RES_DIR" >&2
  echo "Rode 'npx cap add android' antes de gerar os ícones." >&2
  exit 1
fi

for density in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  dir="$RES_DIR/mipmap-$density"
  mkdir -p "$dir"

  base64 --decode "$ICONS_DIR/ic_launcher-$density.png.b64" \
    > "$dir/ic_launcher_capa.png"
  base64 --decode "$ICONS_DIR/ic_launcher-$density.png.b64" \
    > "$dir/ic_launcher_capa_round.png"
  base64 --decode "$ICONS_DIR/ic_launcher_foreground-$density.png.b64" \
    > "$dir/ic_launcher_capa_foreground.png"

  # Remove os ícones padrão do template e os nomes de recurso
  # anteriores pra nada antigo sobrar no APK.
  rm -f "$dir/ic_launcher.png" \
        "$dir/ic_launcher_round.png" \
        "$dir/ic_launcher_foreground.png" \
        "$dir/ic_launcher_mb.png" \
        "$dir/ic_launcher_mb_round.png" \
        "$dir/ic_launcher_mb_foreground.png"
done

# Ícone adaptativo explícito apontando pro foreground novo e fundo grafite.
mkdir -p "$RES_DIR/mipmap-anydpi-v26" "$RES_DIR/values"
for name in ic_launcher_capa ic_launcher_capa_round; do
  cat > "$RES_DIR/mipmap-anydpi-v26/$name.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_capa_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_capa_foreground"/>
</adaptive-icon>
EOF
done
rm -f "$RES_DIR/mipmap-anydpi-v26/ic_launcher.xml" \
      "$RES_DIR/mipmap-anydpi-v26/ic_launcher_round.xml" \
      "$RES_DIR/mipmap-anydpi-v26/ic_launcher_mb.xml" \
      "$RES_DIR/mipmap-anydpi-v26/ic_launcher_mb_round.xml"

cat > "$RES_DIR/values/ic_launcher_capa_background.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_capa_background">#0F0F0F</color>
</resources>
EOF
rm -f "$RES_DIR/values/ic_launcher_background.xml" \
      "$RES_DIR/values/ic_launcher_mb_background.xml"

# Vetores padrão do template do Capacitor (robô/grade) fora do APK, pra
# nenhum caminho de ícone cair neles.
rm -f "$RES_DIR/drawable-v24/ic_launcher_foreground.xml" \
      "$RES_DIR/drawable-anydpi-v24/ic_launcher_foreground.xml" \
      "$RES_DIR/drawable/ic_launcher_background.xml"

# Splash do template (logo do Capacitor em fundo branco) trocado
# por véu grafite sólido, mesma cor do fundo do ícone: nenhum
# resquício de marca antiga antes da abertura do jogo.
for density in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  for orient in port land; do
    dir="$RES_DIR/drawable-$orient-$density"
    mkdir -p "$dir"
    base64 --decode "$ROOT_DIR/assets/splash/splash-$orient-$density.png.b64" \
      > "$dir/splash.png"
  done
done
mkdir -p "$RES_DIR/drawable"
base64 --decode "$ROOT_DIR/assets/splash/splash-land-mdpi.png.b64" \
  > "$RES_DIR/drawable/splash.png"

# Manifesto gerado pelo cap add apontando pro ícone novo (só o ícone;
# o resto do manifesto fica como o template gerou).
if [[ -f "$MANIFEST" ]]; then
  sed -i \
    -e 's#@mipmap/ic_launcher_mb_round"#@mipmap/ic_launcher_capa_round"#g' \
    -e 's#@mipmap/ic_launcher_mb"#@mipmap/ic_launcher_capa"#g' \
    -e 's#@mipmap/ic_launcher_round"#@mipmap/ic_launcher_capa_round"#g' \
    -e 's#@mipmap/ic_launcher"#@mipmap/ic_launcher_capa"#g' \
    "$MANIFEST"
  grep -q '@mipmap/ic_launcher_capa"' "$MANIFEST" || {
    echo "Manifesto não aponta pro ícone novo: $MANIFEST" >&2
    exit 1
  }
  grep -q '@mipmap/ic_launcher_capa_round"' "$MANIFEST" || {
    echo "Manifesto não aponta pro ícone round novo: $MANIFEST" >&2
    exit 1
  }
fi

echo "Ícone oficial do Mister Brasil (ic_launcher_capa) instalado em $RES_DIR"

# Base v1.39 leve: www tem 221 packs (~353 MB de texto base64) e
# embutir tudo gerou APK de ~339 MiB (rodada 42). Agora só os
# packs essenciais vão dentro do APK — 1-4 (maquetes de análise +
# 100 fotos da base) e 203-221 (maquetes, lousa, abertura HQ em
# 14 partes, música). Os packs 5-202 (fotos únicas de jogadores)
# baixam sob demanda do repositório oficial e ficam no
# IndexedDB (ver shim em scripts/build-www.py). Os arquivos
# continuam no repositório em www/assets: aqui só saem da cópia
# local que o cap sync empacota. Sem noCompress: index e packs
# essenciais comprimem normalmente no APK.
GP="$ROOT_DIR/android/gradle.properties"
if [[ -f "$GP" ]]; then
  sed -i 's/org.gradle.jvmargs=-Xmx1536m/org.gradle.jvmargs=-Xmx4096m/' "$GP"
  grep -q 'org.gradle.jvmargs=-Xmx4096m' "$GP" || echo 'org.gradle.jvmargs=-Xmx4096m' >> "$GP"
fi
# Árbitros (pack-297) moram em patch/assets: embutir no APK
# pra foto do árbitro nunca depender de rede na conferência.
if [[ -s "$ROOT_DIR/patch/assets/pack-297.js" ]]; then
  cp "$ROOT_DIR/patch/assets/pack-297.js" "$ROOT_DIR/www/assets/pack-297.js"
fi
# Remove TODO pack não essencial que estiver em www/assets
# (fotos de jogadores 5-202 e packs de patch 222+ que por
# acaso estejam na cópia): eles baixam sob demanda do
# repositório e ficam no IndexedDB. Essenciais embutidos:
# 1-4 (análise + base 1-100), 203-221 (maquetes, lousa,
# abertura HQ, música) e 297 (árbitros).
for f in "$ROOT_DIR"/www/assets/pack-*.js; do
  n="$(basename "$f" .js)"; n="${n#pack-}"
  case "$n" in
    1|2|3|4|203|204|205|206|207|208|209|210|211|212|213|214|215|216|217|218|219|220|221|297) ;;
    *) rm -f "$f" ;;
  esac
done
for n in 1 2 3 4 $(seq 203 221) 297; do
  if [[ ! -s "$ROOT_DIR/www/assets/pack-$n.js" ]]; then
    echo "Pack essencial ausente: www/assets/pack-$n.js" >&2
    exit 1
  fi
done
echo "APK leve: packs essenciais embutidos (1-4, 203-221, 297 arbitros), fotos sob demanda"
df -h . | tail -1
du -sh "$ROOT_DIR/www" || true
