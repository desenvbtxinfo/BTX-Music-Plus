# BTX Music +

Player de MP3 para Android, com biblioteca, playlists e download por link.

## Recursos

- Biblioteca por músicas, artistas, álbuns, playlists, favoritas e offline
- Busca por música, artista ou álbum
- Ordem aleatória, repetição, fila e avanço ou retorno de 15 s
- Importação de arquivos do celular e do Google Drive (pelo seletor de arquivos)
- Conexão com o Dropbox (requer uma App key)
- Links de músicas ou playlists (até 100 itens), para ouvir pela internet ou baixar em MP3
- Importação de lista no formato `Artista - Música`
- Modo economia: apaga, depois de ouvidas, músicas sem estrela baixadas pelo app e guarda o link

**Requisitos:** Android 10 ou mais novo (ARM de 32 ou 64 bits).

## Baixar o APK

1. Entre na sua conta do GitHub e abra a aba [Actions](https://github.com/desenvbtxinfo/BTX-Music-Plus/actions).
2. Abra a execução concluída mais recente da branch `main`.
3. Em **Artifacts**, baixe `BTX-Music-Plus-apk`, extraia o ZIP e abra o APK no celular.

Os artefatos do GitHub Actions expiram. Se não houver nenhum disponível, é preciso gerar o APK novamente.

É um APK de teste (debug), compilado pelo GitHub Actions. A assinatura pode mudar entre compilações; se o Android recusar a atualização, será preciso desinstalar a versão anterior, o que apaga os dados do app.

## Configurar a nuvem (opcional)

A App key do Dropbox pode ser digitada na aba **Fontes** ou definida em `app/src/main/assets/config.js`.
No console do Dropbox, cadastre `btxmusic://dropbox-auth` como endereço de redirecionamento.
Nunca coloque no código um *client secret* ou *app secret*.

## Tecnologias

Interface em HTML, CSS e JavaScript dentro de um app em Kotlin.
Downloads com [youtubedl-android](https://github.com/yausername/youtubedl-android) (yt-dlp e FFmpeg).

## Uso responsável

Baixe apenas conteúdo seu, de licença livre ou autorizado.
