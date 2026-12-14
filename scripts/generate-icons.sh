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

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RES_DIR="$ROOT_DIR/android/app/src/main/res"
ICONS_DIR="$ROOT_DIR/assets/icons"

if [[ ! -d "$RES_DIR" ]]; then
  echo "Pasta de recursos Android não encontrada: $RES_DIR" >&2
  echo "Rode 'npx cap add android' antes de gerar os ícones." >&2
  exit 1
fi

for density in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  dir="$RES_DIR/mipmap-$density"
  mkdir -p "$dir"

  base64 --decode "$ICONS_DIR/ic_launcher-$density.png.b64" \
    > "$dir/ic_launcher.png"
  base64 --decode "$ICONS_DIR/ic_launcher-$density.png.b64" \
    > "$dir/ic_launcher_round.png"
  base64 --decode "$ICONS_DIR/ic_launcher_foreground-$density.png.b64" \
    > "$dir/ic_launcher_foreground.png"
done

mkdir -p "$RES_DIR/values"
cat > "$RES_DIR/values/ic_launcher_background.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0F0F0F</color>
</resources>
EOF

echo "Ícone oficial do Mister Brasil instalado em $RES_DIR"
