#!/usr/bin/env bash
set -euo pipefail

# Rasteriza os SVGs do Mister Brasil e substitui os ícones padrão que o
# `npx cap add android` gera. Deve rodar depois do cap add e antes do build.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RES_DIR="$ROOT_DIR/android/app/src/main/res"
ICON_SVG="$ROOT_DIR/assets/icon.svg"
FOREGROUND_SVG="$ROOT_DIR/assets/icon-foreground.svg"

if ! command -v rsvg-convert >/dev/null 2>&1; then
  echo "rsvg-convert não encontrado. Instale o pacote librsvg2-bin." >&2
  exit 1
fi

if [[ ! -d "$RES_DIR" ]]; then
  echo "Pasta de recursos Android não encontrada: $RES_DIR" >&2
  echo "Rode 'npx cap add android' antes de gerar os ícones." >&2
  exit 1
fi

# densidade:tamanho do ícone legado:tamanho da camada foreground adaptativa
while IFS=: read -r density legacy_size foreground_size; do
  dir="$RES_DIR/mipmap-$density"
  mkdir -p "$dir"

  rsvg-convert --width "$legacy_size" --height "$legacy_size" \
    --output "$dir/ic_launcher.png" "$ICON_SVG"
  rsvg-convert --width "$legacy_size" --height "$legacy_size" \
    --output "$dir/ic_launcher_round.png" "$ICON_SVG"
  rsvg-convert --width "$foreground_size" --height "$foreground_size" \
    --output "$dir/ic_launcher_foreground.png" "$FOREGROUND_SVG"
done <<'EOF'
mdpi:48:108
hdpi:72:162
xhdpi:96:216
xxhdpi:144:324
xxxhdpi:192:432
EOF

mkdir -p "$RES_DIR/values"
cat > "$RES_DIR/values/ic_launcher_background.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#10161C</color>
</resources>
EOF

echo "Ícones do Mister Brasil gerados em $RES_DIR"
