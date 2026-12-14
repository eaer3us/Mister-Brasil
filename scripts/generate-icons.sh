#!/usr/bin/env bash
set -euo pipefail

# Instala o ícone oficial do Mister Brasil (logo MB) substituindo os ícones
# padrão que o `npx cap add android` gera. Deve rodar depois do cap add e
# antes do build.
#
# Os PNGs do logo oficial, já nos tamanhos de cada densidade, ficam em
# assets/icons/*.png.b64 (base64, pra viajarem como texto no repositório).
# Aqui é só decodificar pra pasta de recursos do Android — sem depender de
# rasterizador nem de imagem embutida em SVG.
#
# Nome de recurso NOVO (ic_launcher_mb): na v1.10 os PNGs oficiais já iam
# dentro do APK, mas com o mesmo nome de recurso de antes o Android/launcher
# serviu o ícone antigo do cache na tela de instalação e na tela inicial
# (update por cima). Recurso com nome novo força o sistema a ler o ícone
# novo. O manifesto gerado pelo cap add é apontado pra ele aqui embaixo.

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
    > "$dir/ic_launcher_mb.png"
  base64 --decode "$ICONS_DIR/ic_launcher-$density.png.b64" \
    > "$dir/ic_launcher_mb_round.png"
  base64 --decode "$ICONS_DIR/ic_launcher_foreground-$density.png.b64" \
    > "$dir/ic_launcher_mb_foreground.png"

  # Remove os ícones padrão/velhos pra nada antigo sobrar no APK.
  rm -f "$dir/ic_launcher.png" \
        "$dir/ic_launcher_round.png" \
        "$dir/ic_launcher_foreground.png"
done

# Ícone adaptativo explícito apontando pro foreground novo e fundo grafite.
mkdir -p "$RES_DIR/mipmap-anydpi-v26" "$RES_DIR/values"
for name in ic_launcher_mb ic_launcher_mb_round; do
  cat > "$RES_DIR/mipmap-anydpi-v26/$name.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_mb_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_mb_foreground"/>
</adaptive-icon>
EOF
done
rm -f "$RES_DIR/mipmap-anydpi-v26/ic_launcher.xml" \
      "$RES_DIR/mipmap-anydpi-v26/ic_launcher_round.xml"

cat > "$RES_DIR/values/ic_launcher_mb_background.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_mb_background">#0F0F0F</color>
</resources>
EOF
rm -f "$RES_DIR/values/ic_launcher_background.xml"

# Vetores padrão do template do Capacitor (robô/grade) fora do APK, pra
# nenhum caminho de ícone cair neles.
rm -f "$RES_DIR/drawable-v24/ic_launcher_foreground.xml" \
      "$RES_DIR/drawable-anydpi-v24/ic_launcher_foreground.xml" \
      "$RES_DIR/drawable/ic_launcher_background.xml"

# Manifesto gerado pelo cap add apontando pro ícone novo.
if [[ -f "$MANIFEST" ]]; then
  sed -i \
    -e 's#@mipmap/ic_launcher_round"#@mipmap/ic_launcher_mb_round"#g' \
    -e 's#@mipmap/ic_launcher"#@mipmap/ic_launcher_mb"#g' \
    "$MANIFEST"
  grep -q '@mipmap/ic_launcher_mb"' "$MANIFEST" || {
    echo "Manifesto não aponta pro ícone novo: $MANIFEST" >&2
    exit 1
  }
fi

echo "Ícone oficial do Mister Brasil (ic_launcher_mb) instalado em $RES_DIR"
