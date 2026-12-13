# Mister Brasil — APK Android

**Criado por Everton Alves de Araujo**

Projeto Capacitor que empacota o Mister Brasil como app Android instalável. O jogo completo fica em `www/index.html`, em um único arquivo com os assets embutidos.

- Nome do app: **Mister Brasil**
- ID Android: `com.everton.misterbrasil`
- Lema: **Do estadual ao Mundial**

## Gerar o APK pelo GitHub Actions

1. Envie este projeto para a branch `main` do repositório.
2. A Action **Build APK** roda automaticamente. Também dá para iniciar manualmente em **Actions → Build APK → Run workflow**.
3. Quando terminar, abra a rodada em **Actions** e baixe o artefato **`mister-brasil-debug`**.
4. Dentro do ZIP baixado está o `app-debug.apk`.

A Action instala as dependências com `npm ci`, cria o projeto Android com o Capacitor, rasteriza o ícone SVG do jogo, sincroniza `www/` e compila com `./gradlew assembleDebug`.

## Instalar no Android

1. Transfira o `app-debug.apk` para o celular.
2. Toque no arquivo para instalar.
3. Se o Android pedir, permita a instalação de apps desconhecidos para o aplicativo usado para abrir o APK (Arquivos, navegador etc.).
4. Abra o **Mister Brasil** pela tela inicial ou pela gaveta de apps.

Este é um APK **debug**, adequado para instalação direta e testes. Para publicar em loja, será necessário gerar uma versão release assinada.

## Saves

Os saves ficam guardados localmente no aparelho. Para levar uma carreira de outro lugar para o app — ou fazer backup — use as opções de **exportar/importar save** dentro do próprio jogo.

## Build local opcional

Com Node.js, Java 21 e Android SDK instalados:

```bash
npm ci
rm -rf android
npx cap add android
bash scripts/generate-icons.sh
npx cap sync android
cd android
./gradlew assembleDebug
```

O APK local sai em `android/app/build/outputs/apk/debug/app-debug.apk`.
