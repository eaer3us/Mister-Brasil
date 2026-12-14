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

# ---------------------------------------------------------------------------
# Anti-cache nativo do WebView (correção definitiva da intro antiga).
#
# Diagnóstico: os bytes da intro em desenho já iam corretos no APK, mas o
# cache HTTP do WebView do Android (Capacitor servindo https://localhost)
# guardava o index.html da versão anterior entre atualizações por cima —
# o ícone nativo atualizava, o HTML não, e o jogo abria com a intro velha.
# Trava anti-cache dentro do HTML não resolve se o WebView serve o HTML
# velho, então a limpeza tem que ser nativa, antes do Capacitor carregar.
#
# Este script já roda no build depois do `cap add android`, então ele
# reescreve a MainActivity gerada com:
#   1. limpeza do cache do WebView quando o versionCode muda (antes do
#      super.onCreate, ou seja, antes de qualquer página carregar);
#   2. WebSettings.LOAD_NO_CACHE — arquivos são locais, custo zero, e o
#      WebView nunca mais serve HTML velho.
# O save do jogo (localStorage) fica fora da pasta de cache e não é tocado.
MAIN_ACTIVITY="$(find "$ROOT_DIR/android/app/src/main/java" -name 'MainActivity.java' | head -n 1)"
if [[ -z "$MAIN_ACTIVITY" || ! -f "$MAIN_ACTIVITY" ]]; then
  echo "MainActivity.java não encontrada no projeto Android gerado" >&2
  exit 1
fi
PKG_LINE="$(grep -m1 '^package ' "$MAIN_ACTIVITY" || true)"
if [[ -z "$PKG_LINE" ]]; then
  echo "Package não encontrado em $MAIN_ACTIVITY" >&2
  exit 1
fi

cat > "$MAIN_ACTIVITY" <<EOF
$PKG_LINE

import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

import java.io.File;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Antes do super: o Capacitor ainda não criou o WebView nem
        // carregou página nenhuma, então limpar agora garante que a
        // primeira carga já venha dos arquivos novos do APK.
        limparCacheSeVersaoMudou();
        super.onCreate(savedInstanceState);
        try {
            WebView webView = getBridge().getWebView();
            if (webView != null) {
                webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
            }
        } catch (Exception ignored) {
            // Sem WebView acessível, a limpeza por versão já resolveu.
        }
    }

    private void limparCacheSeVersaoMudou() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? info.getLongVersionCode()
                    : info.versionCode;
            SharedPreferences prefs =
                    getSharedPreferences("mister_brasil_cache", MODE_PRIVATE);
            if (prefs.getLong("versionCode", -1L) != versionCode) {
                apagarConteudo(getCacheDir());
                try {
                    new WebView(this).clearCache(true);
                } catch (Exception ignored) {
                }
                prefs.edit().putLong("versionCode", versionCode).apply();
            }
        } catch (Exception e) {
            // Na dúvida, limpa: cache de arquivo local não faz falta.
            try {
                apagarConteudo(getCacheDir());
            } catch (Exception ignored) {
            }
        }
    }

    private void apagarConteudo(File dir) {
        if (dir == null) {
            return;
        }
        File[] filhos = dir.listFiles();
        if (filhos == null) {
            return;
        }
        for (File filho : filhos) {
            apagarRecursivo(filho);
        }
    }

    private void apagarRecursivo(File arquivo) {
        if (arquivo.isDirectory()) {
            File[] filhos = arquivo.listFiles();
            if (filhos != null) {
                for (File filho : filhos) {
                    apagarRecursivo(filho);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        arquivo.delete();
    }
}
EOF

grep -q 'LOAD_NO_CACHE' "$MAIN_ACTIVITY" || {
  echo "Anti-cache nativo não entrou na MainActivity" >&2
  exit 1
}
grep -q 'clearCache(true)' "$MAIN_ACTIVITY" || {
  echo "Limpeza de cache não entrou na MainActivity" >&2
  exit 1
}
echo "Anti-cache nativo do WebView instalado em $MAIN_ACTIVITY"

# ---------------------------------------------------------------------------
# Splash/tema nativos grafite (correção da faixa branca na abertura).
#
# Diagnóstico: o projeto Android é recriado no CI a cada build
# (`cap add android`) sem splash/tema customizados, então valia o padrão
# do Capacitor — fundo branco com logo azul — que aparecia como faixa
# branca no topo antes do HTML carregar. Aqui, depois do cap add:
#   1. apaga todos os splash.png padrão (todas as densidades/orientações,
#      inclusive night) pra nenhum caminho cair neles;
#   2. grava drawable/splash.xml: fundo grafite #0F1114 com o logo
#      oficial MB (ic_launcher_mb) centralizado;
#   3. grava values/styles.xml com windowBackground, statusBarColor e
#      navigationBarColor grafite nos temas do template.

find "$RES_DIR" -name 'splash.png' -delete
mkdir -p "$RES_DIR/drawable" "$RES_DIR/values"

cat > "$RES_DIR/drawable/splash.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item>
        <shape android:shape="rectangle">
            <solid android:color="#0F1114"/>
        </shape>
    </item>
    <item
        android:width="220dp"
        android:height="220dp"
        android:gravity="center">
        <bitmap
            android:src="@mipmap/ic_launcher_mb"
            android:gravity="center"/>
    </item>
</layer-list>
EOF

cat > "$RES_DIR/values/styles.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>

    <!-- Tema base do app: grafite desde o primeiro frame nativo. -->
    <style name="AppTheme" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:windowBackground">@drawable/splash</item>
        <item name="android:statusBarColor">#0F1114</item>
        <item name="android:navigationBarColor">#0F1114</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:windowLightNavigationBar">false</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.SplashScreen">
        <item name="android:windowActionBar">false</item>
        <item name="android:windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:windowBackground">#0F1114</item>
        <item name="android:statusBarColor">#0F1114</item>
        <item name="android:navigationBarColor">#0F1114</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:windowLightNavigationBar">false</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:windowBackground">@drawable/splash</item>
        <item name="android:statusBarColor">#0F1114</item>
        <item name="android:navigationBarColor">#0F1114</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:windowLightNavigationBar">false</item>
    </style>

</resources>
EOF

# Tema night também grafite, se o template tiver gerado a pasta.
if [[ -d "$RES_DIR/values-night" ]]; then
  cp "$RES_DIR/values/styles.xml" "$RES_DIR/values-night/styles.xml"
fi

grep -q '#0F1114' "$RES_DIR/values/styles.xml" || {
  echo "Tema grafite não entrou em values/styles.xml" >&2
  exit 1
}
grep -q 'ic_launcher_mb' "$RES_DIR/drawable/splash.xml" || {
  echo "Splash grafite com logo oficial não foi gravado" >&2
  exit 1
}
if find "$RES_DIR" -name 'splash.png' | grep -q .; then
  echo "Ainda resta splash.png padrão do Capacitor" >&2
  exit 1
fi
echo "Splash e tema nativos grafite instalados em $RES_DIR"
