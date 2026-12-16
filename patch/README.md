# Patch de atualização dentro do jogo (estilo UFL)

Ao abrir o jogo, na tela de login, o app consulta
`patch/manifest.json` neste repositório. Se houver patch mais novo
compatível com a versão instalada, ele baixa só os arquivos
alterados (com barra de progresso), confere o SHA-256 de cada um,
guarda no aparelho e aplica sozinho. Offline ou erro: o jogo abre
normal, sem travar. Se um patch quebrar a abertura, ele é
descartado automaticamente na abertura seguinte e o jogo volta pra
versão do APK — a carreira nunca é tocada.

## Como publicar um patch (correção/conteúdo, sem APK novo)

1. Acumular e testar a mudança no Space, como sempre.
2. `python3 scripts/build-www.py` — monta o `www/` novo.
3. `python3 scripts/make-patch.py <número> "<rótulo>"`
   (ex.: `python3 scripts/make-patch.py 1 "v1.31 · patch 1"`).
   Se algum pack de assets mudou, incluir com `--pack=N`.
4. Commitar/pushar a pasta `patch/` no repo. Pronto — quem abrir o
   jogo recebe o patch na tela de login.

O número do patch é crescente e nunca reaproveitado. Cada patch
vale só pra versão base declarada no manifesto
(`minBaseVersion`/`maxBaseVersion`).

## Quando NÃO usar patch

Mudança nativa — ícone do app, permissão, plugin, vídeo de abertura
como arquivo real — continua exigindo APK novo pelo processo
normal de release. Nesse caso, suba a `RELEASE_VERSION`, publique
o APK e zere a contagem de patches pra nova base.
