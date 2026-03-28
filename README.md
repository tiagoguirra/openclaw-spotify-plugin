# spotify-plugin

Plugin para [OpenClaw](https://docs.openclaw.ai) que integra o Spotify ao Gateway, permitindo controlar reprodução, gerenciar playlists e buscar músicas diretamente via comandos.

## Instalação

### A partir do código-fonte

```bash
git clone <repo>
cd spotify-plugin
npm install
npm run build
```

Adicione o caminho local ao OpenClaw:

```bash
claw plugin install /caminho/para/spotify-plugin
```

## Configuração

Crie um app no [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) e anote o **Client ID** e o **Client Secret**.

No app do Spotify, adicione como Redirect URI: `http://127.0.0.1:8080/callback` (ou a porta que você configurar).

Configure o plugin no OpenClaw (`~/.openclaw/config.json` ou via interface):

```json
{
  "plugins": {
    "spotify-plugin": {
      "enabled": true,
      "clientId": "SEU_CLIENT_ID",
      "clientSecret": "SEU_CLIENT_SECRET",
      "redirectPort": 8080,
      "redirectUri": "http://127.0.0.1:8080/callback"
    }
  }
}
```

| Campo          | Obrigatório | Descrição                                                                          |
| -------------- | ----------- | ---------------------------------------------------------------------------------- |
| `clientId`     | Sim         | Client ID do app Spotify                                                           |
| `clientSecret` | Sim         | Client Secret do app Spotify                                                       |
| `redirectPort` | Não         | Porta do servidor OAuth local (padrão: `8080`)                                     |
| `redirectUri`  | Não         | URI de redirecionamento OAuth (padrão: `http://127.0.0.1:{redirectPort}/callback`) |

## Autenticação

O plugin usa OAuth 2.0 com PKCE. Na primeira inicialização, o servidor de callback já é iniciado automaticamente.

```
spotifylogin      — gera a URL de autorização para abrir no browser
spotifystatus     — exibe status do token atual (validade e scopes)
spotifylogout     — remove os tokens salvos e reinicia o fluxo
```

## Comandos

### Reprodução

| Comando         | Descrição                                                                                |
| --------------- | ---------------------------------------------------------------------------------------- |
| `spotifyplay`   | Inicia reprodução. Flags: `--context-uri`, `--track-uri`, `--device-id`, `--position-ms` |
| `spotifypause`  | Pausa a reprodução. Flag: `--device-id`                                                  |
| `spotifynext`   | Avança para a próxima faixa                                                              |
| `spotifyprev`   | Volta para a faixa anterior                                                              |
| `spotifystop`   | Para a reprodução e volta ao início da faixa                                             |
| `spotifytrack`  | Exibe informações da faixa em reprodução (artista, álbum, progresso, dispositivo)        |
| `spotifylike`   | Curte a faixa atual ou uma específica via `--track-id`                                   |
| `spotifyunlike` | Descurte a faixa atual ou uma específica via `--track-id`                                |
| `spotifysearch` | Busca faixas, álbuns, artistas ou playlists. Flags: `--types`, `--limit`                 |

### Dispositivos

| Comando           | Descrição                                                                   |
| ----------------- | --------------------------------------------------------------------------- |
| `spotifydevices`  | Lista dispositivos disponíveis com volume e status ativo                    |
| `spotifytransfer` | Transfere reprodução para outro dispositivo. Flags: `--device-id`, `--play` |
| `spotifyvolume`   | Define o volume (0–100). Uso: `spotifyvolume 50`                            |

### Playlists

| Comando                 | Descrição                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `spotifyplaylists`      | Lista playlists do usuário. Flag: `--limit`                                                   |
| `spotifycreateplaylist` | Cria uma playlist. Flags: `--description`, `--public`                                         |
| `spotifyupdateplaylist` | Atualiza nome/descrição. Flags: `--playlist-id`, `--name`, `--description`                    |
| `spotifyplaylisttracks` | Lista faixas de uma playlist. Uso: `spotifyplaylisttracks <id>`                               |
| `spotifyaddtracks`      | Adiciona faixas. Flags: `--playlist-id`, `--track-uri` (repetível), `--position`              |
| `spotifyremovetracks`   | Remove faixas. Flags: `--playlist-id`, `--track-uri` (repetível)                              |
| `spotifyreordertracks`  | Reordena faixas. Flags: `--playlist-id`, `--range-start`, `--insert-before`, `--range-length` |

### Histórico

| Comando          | Descrição                                                       |
| ---------------- | --------------------------------------------------------------- |
| `spotifyhistory` | Lista faixas ouvidas recentemente. Flag: `--limit` (padrão: 20) |

## Exemplos

```bash
# Buscar uma música e tocar
spotify search Bohemian Rhapsody --types track --limit 3
spotify play --track-uri spotify:track:7tFiyTwD0nx5a1eklYtX2J

# Tocar um álbum completo
spotify play --context-uri spotify:album:5mIGnKkO8SNRDngm5VeFeo

# Transferir para a TV e aumentar o volume
spotify devices
spotify transfer --device-id <id> --play
spotify volume 70

# Criar playlist e adicionar músicas
spotify createplaylist Minha Playlist --description "Criada via OpenClaw" --public
spotify playlists
spotify addtracks --playlist-id <id> --track-uri spotify:track:AAA --track-uri spotify:track:BBB
```

## Desenvolvimento

```bash
npm run dev    # compilação contínua (watch)
npm run build  # build único
```

Os tokens OAuth são salvos no diretório de estado do plugin gerenciado pelo OpenClaw.
