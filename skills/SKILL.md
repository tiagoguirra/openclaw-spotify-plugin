---
name: spotify
description: Controle completo do Spotify — reprodução, dispositivos, playlists e histórico.
metadata: {"clawdbot":{"emoji":"🎵"}}
---

# Spotify

Controle o Spotify via CLI usando o comando `spotify`. O CLI foi instalado via link, use no formato `spotify` command [--options]

## Autenticação

Se um comando retornar "Não autenticado", instrua o usuário a rodar:

```bash
node dist/index.js login
```

## Referência de comandos

### Autenticação

```bash
spotify login               # OAuth PKCE — abre browser e aguarda callback
spotify logout              # Remove tokens salvos
spotify status              # Mostra validade do token atual
```

### Reprodução

```bash
spotify play [--context-uri <uri>] [--track-uri <uri>...] [--device-id <id>] [--position-ms <ms>]
spotify pause  [--device-id <id>]
spotify next   [--device-id <id>]
spotify prev   [--device-id <id>]
spotify stop
spotify track                          # faixa em reprodução (nome, artistas, álbum, progresso, URI)
```

### Biblioteca

```bash
spotify like   [--track-id <id>]       # usa faixa atual se omitido
spotify unlike [--track-id <id>]
spotify search <query> [--types track,album,artist,playlist] [--limit <n>]
```

### Dispositivos

```bash
spotify devices
spotify transfer --device-id <id> [--play]
spotify volume <0-100> [--device-id <id>]
```

### Playlists

```bash
spotify playlists [--limit <n>]
spotify create-playlist <nome> [--description <desc>] [--public]
spotify update-playlist --playlist-id <id> [--name <nome>] [--description <desc>]
spotify playlist-tracks <playlist-id> [--limit <n>]
spotify add-tracks    --playlist-id <id> --track-uri <uri> [--track-uri <uri>...] [--position <n>]
spotify remove-tracks --playlist-id <id> --track-uri <uri> [--track-uri <uri>...]
spotify reorder-tracks --playlist-id <id> --range-start <n> --insert-before <n> [--range-length <n>]
```

### Histórico

```bash
spotify history [--limit <n>]
```

## Receitas

### Tocar uma música
```bash
spotify search "nome da música"                        # pega o URI da faixa
spotify play --track-uri spotify:track:<id>
```

### Tocar álbum ou playlist
```bash
spotify search "nome do álbum" --types album           # pega o URI
spotify play --context-uri spotify:album:<id>
```

### Adicionar música a uma playlist
```bash
spotify search "nome da música"                        # pega o URI
spotify playlists                                      # pega o id da playlist
spotify add-tracks --playlist-id <id> --track-uri spotify:track:<id>
```

### Verificar o que está tocando
```bash
spotify track
```

### Controlar volume
```bash
spotify devices                  # verifica se o dispositivo suporta volume
spotify volume 80
```

### Transferir para outro dispositivo e já tocar
```bash
spotify devices                  # pega o id do dispositivo alvo
spotify transfer --device-id <id> --play
```

## Troubleshooting

- **"Não autenticado"**: rodar `spotify login`.
- **Nenhum dispositivo ativo**: usar `spotify devices` + `spotify transfer` antes de `spotify play`.
- **Volume não funciona**: verificar na saída de `spotify devices` se o campo `vol` está disponível (alguns dispositivos não suportam).
