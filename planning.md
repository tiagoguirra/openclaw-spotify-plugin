# PLANNING — spotify-plugin: Integração Spotify via OAuth para OpenClaw

## Visão geral

Plugin TypeScript para OpenClaw que autentica com o Spotify via OAuth 2.0 PKCE,
persiste o token, e expõe tools para o agente controlar playback, dispositivos
e playlists via Spotify Web API.

O OAuth precisa do plugin porque:

- Requer abrir URL no browser do usuário
- Requer receber o callback com o code
- O Gateway já tem infraestrutura HTTP para receber webhooks/callbacks

---

## Estrutura do projeto

```
spotify-plugin/
├── openclaw.plugin.json
├── package.json
├── index.ts                  ← register(api): registra tudo
└── src/
    ├── auth.ts               ← OAuth PKCE flow, token store, refresh
    ├── spotify-client.ts     ← wrapper fetch para Spotify Web API
    ├── tools/
    │   ├── playback.ts       ← play, pause, next, prev, stop, like
    │   ├── devices.ts        ← listar, trocar dispositivo, volume
    │   ├── playlists.ts      ← listar, criar, editar, reordenar, remover faixas
    │   └── history.ts        ← últimas músicas ouvidas
    └── skill.md              ← instruções para o agente usar as tools
```

---

## Fase 1 — Manifest e config

**`openclaw.plugin.json`:**

```json
{
  "id": "spotify-plugin",
  "name": "Spotify",
  "configSchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "clientId": { "type": "string" },
      "clientSecret": { "type": "string" },
      "redirectPort": { "type": "number", "default": 18799 }
    },
    "required": ["clientId", "clientSecret"]
  },
  "uiHints": {
    "clientId": { "label": "Spotify Client ID" },
    "clientSecret": { "label": "Spotify Client Secret", "sensitive": true },
    "redirectPort": { "label": "OAuth callback port", "placeholder": "18799" }
  },
  "skills": ["./src/skill.md"]
}
```

**`package.json`:**

```json
{
  "name": "spotify-plugin",
  "type": "module",
  "dependencies": {}
}
```

Sem dependências externas — usar apenas `fetch` nativo (Node 22) e `crypto` builtin.

**Config no `openclaw.json`:**

```json
{
  "plugins": {
    "allow": ["spotify-plugin"],
    "load": { "paths": ["/home/gaymer/spotify-plugin"] },
    "entries": {
      "spotify-plugin": {
        "enabled": true,
        "config": {
          "clientId": "SEU_CLIENT_ID",
          "clientSecret": "SEU_CLIENT_SECRET",
          "redirectPort": 18799
        }
      }
    }
  }
}
```

---

## Fase 2 — OAuth PKCE + token store

**Arquivo:** `src/auth.ts`

### Fluxo OAuth 2.0 PKCE

```
1. Gerar code_verifier (random 64 bytes base64url)
2. Gerar code_challenge = SHA-256(code_verifier) base64url
3. Montar URL: https://accounts.spotify.com/authorize?
     client_id=...&response_type=code&redirect_uri=...
     &scope=...&code_challenge_method=S256&code_challenge=...
4. Abrir URL no browser do usuário (via ctx.openUrl)
5. Subir servidor HTTP temporário na redirectPort para receber o callback
6. Receber GET /?code=...
7. Trocar code por tokens:
     POST https://accounts.spotify.com/api/token
     grant_type=authorization_code&code=...&redirect_uri=...
     &client_id=...&code_verifier=...
8. Persistir access_token + refresh_token + expires_at
9. Fechar servidor HTTP temporário
```

### Scopes necessários

```
user-read-playback-state
user-modify-playback-state
user-read-currently-playing
user-library-modify
user-library-read
user-read-recently-played
playlist-read-private
playlist-read-collaborative
playlist-modify-public
playlist-modify-private
```

### Token store

Persistir em arquivo JSON no path resolvido via `api.runtime.state.resolveStateDir()`:

```typescript
// caminho: <stateDir>/spotify-plugin/tokens.json
interface TokenStore {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // timestamp ms
  scope: string;
}

async function loadTokens(stateDir: string): Promise<TokenStore | null>;
async function saveTokens(stateDir: string, tokens: TokenStore): Promise<void>;
```

### Refresh automático

Antes de cada chamada à API, verificar se `expiresAt - Date.now() < 60_000`.
Se sim, fazer refresh:

```
POST https://accounts.spotify.com/api/token
grant_type=refresh_token&refresh_token=...&client_id=...&client_secret=...
```

Exportar função principal:

```typescript
export async function getValidToken(
  cfg: SpotifyConfig,
  stateDir: string,
): Promise<string>;
// lança SpotifyAuthError se não autenticado
```

---

## Fase 3 — Registro do provider OAuth (fluxo de login)

**Arquivo:** `index.ts`

Usar `api.registerProvider` para expor o fluxo OAuth via
`openclaw models auth login --provider spotify`:

```typescript
api.registerProvider({
  id: "spotify",
  label: "Spotify",
  auth: [
    {
      id: "oauth",
      label: "OAuth PKCE",
      kind: "oauth",
      run: async (ctx) => {
        const cfg = api.pluginConfig as SpotifyConfig;
        const stateDir = api.runtime.state.resolveStateDir();
        const redirectUri = `http://localhost:${cfg.redirectPort ?? 18799}/callback`;

        // 1. gerar PKCE
        const { verifier, challenge } = generatePkce();

        // 2. montar URL e abrir no browser
        const authUrl = buildAuthUrl(
          cfg.clientId,
          redirectUri,
          challenge,
          SCOPES,
        );
        await ctx.openUrl(authUrl);

        // 3. subir servidor HTTP temporário e aguardar callback
        const code = await waitForOAuthCallback(cfg.redirectPort ?? 18799);

        // 4. trocar code por tokens
        const tokens = await exchangeCode(cfg, redirectUri, code, verifier);

        // 5. persistir tokens
        await saveTokens(stateDir, tokens);

        return { profiles: [] }; // não é provider de LLM, não retorna profiles
      },
    },
  ],
});
```

Também registrar um CLI command para login direto:

```typescript
api.registerCli({
  name: "spotify",
  description: "Gerenciar autenticação Spotify",
  subcommands: [
    {
      name: "login",
      description: "Autenticar com Spotify via OAuth",
      handler: async () => {
        /* mesmo fluxo do registerProvider */
      },
    },
    {
      name: "status",
      description: "Ver status da autenticação",
      handler: async () => {
        /* carregar tokens e mostrar expiresAt */
      },
    },
    {
      name: "logout",
      description: "Remover tokens salvos",
      handler: async () => {
        /* deletar arquivo de tokens */
      },
    },
  ],
});
```

---

## Fase 4 — SpotifyClient (wrapper da API)

**Arquivo:** `src/spotify-client.ts`

```typescript
export class SpotifyClient {
  constructor(private cfg: SpotifyConfig, private stateDir: string) {}

  private async fetch(path: string, options: RequestInit = {}): Promise<any> {
    const token = await getValidToken(this.cfg, this.stateDir);
    const res = await fetch(`https://api.spotify.com/v1${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (res.status === 401) throw new SpotifyAuthError('Token inválido ou expirado');
    if (res.status === 403) throw new Error('Permissão negada — verifique os scopes');
    if (res.status === 404) return null;
    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get('Retry-After') ?? '1');
      throw new Error(`Rate limited — tente novamente em ${retryAfter}s`);
    }
    if (!res.ok) throw new Error(`Spotify API error ${res.status}: ${await res.text()}`);
    if (res.status === 204) return null;  // No Content
    return res.json();
  }

  // Métodos públicos agrupados por domínio
  readonly playback = {
    play: (deviceId?: string, contextUri?: string, uris?: string[], positionMs?: number) => ...,
    pause: (deviceId?: string) => ...,
    next: (deviceId?: string) => ...,
    prev: (deviceId?: string) => ...,
    stop: () => ...,  // pause + seek to 0
    getCurrentTrack: () => ...,
    like: (trackId: string) => ...,
    unlike: (trackId: string) => ...,
    isLiked: (trackIds: string[]) => ...,
    seek: (positionMs: number, deviceId?: string) => ...,
    setRepeat: (state: 'track' | 'context' | 'off', deviceId?: string) => ...,
    setShuffle: (state: boolean, deviceId?: string) => ...,
  }

  readonly devices = {
    list: () => ...,
    transfer: (deviceId: string, play?: boolean) => ...,
    setVolume: (percent: number, deviceId?: string) => ...,
  }

  readonly playlists = {
    list: (limit?: number) => ...,
    get: (playlistId: string) => ...,
    create: (name: string, description?: string, isPublic?: boolean) => ...,
    updateDetails: (playlistId: string, name?: string, description?: string) => ...,
    addTracks: (playlistId: string, uris: string[], position?: number) => ...,
    removeTracks: (playlistId: string, uris: string[]) => ...,
    reorderTracks: (playlistId: string, rangeStart: number, insertBefore: number, rangeLength?: number) => ...,
  }

  readonly history = {
    recentlyPlayed: (limit?: number) => ...,
  }

  readonly search = {
    search: (query: string, types: string[], limit?: number) => ...,
  }
}
```

---

## Fase 5 — Tools do agente

Cada tool é registrada via `api.registerTool()` no `register(api)` do `index.ts`.
Todas as tools devem:

1. Chamar `getValidToken` — se não autenticado, retornar mensagem clara pedindo para
   rodar `openclaw spotify login`
2. Usar o `SpotifyClient` para chamar a API
3. Retornar resposta limpa e legível para o agente

### 5.1 — Tools de playback

```typescript
// spotify_play
// Parâmetros: contextUri? (album/playlist/artist URI), trackUris? (lista de track URIs),
//             deviceId?, positionMs?
// Exemplos de uso: "toca o album X", "toca essa música", "continua"

// spotify_pause
// Parâmetros: deviceId?

// spotify_next
// Parâmetros: deviceId?

// spotify_prev
// Parâmetros: deviceId?

// spotify_stop
// Sem parâmetros — pausa e volta ao início da faixa

// spotify_current_track
// Retorna: nome, artistas, álbum, duração, progresso, dispositivo ativo, is_playing

// spotify_like
// Parâmetros: trackId (opcional — se omitido, usa a faixa atual)

// spotify_unlike
// Parâmetros: trackId (opcional — se omitido, usa a faixa atual)

// spotify_search
// Parâmetros: query (string), types? (track|album|artist|playlist, default: track)
// Retorna: lista com nome, uri, artistas (para tracks), para o agente poder usar o URI
```

### 5.2 — Tools de dispositivos

```typescript
// spotify_list_devices
// Retorna: id, name, type (computer/smartphone/speaker), is_active, volume_percent

// spotify_transfer_playback
// Parâmetros: deviceId, play? (bool — continuar tocando no novo dispositivo)

// spotify_set_volume
// Parâmetros: volumePercent (0-100), deviceId?
```

### 5.3 — Tools de playlists

```typescript
// spotify_list_playlists
// Parâmetros: limit? (default 20)
// Retorna: id, name, trackCount, isPublic, uri

// spotify_create_playlist
// Parâmetros: name, description?, isPublic? (default false)
// Retorna: id, uri, url

// spotify_update_playlist
// Parâmetros: playlistId, name?, description?

// spotify_add_tracks
// Parâmetros: playlistId, trackUris (array), position? (inserir em posição específica)

// spotify_remove_tracks
// Parâmetros: playlistId, trackUris (array)

// spotify_reorder_tracks
// Parâmetros: playlistId, rangeStart, insertBefore, rangeLength? (default 1)

// spotify_playlist_tracks
// Parâmetros: playlistId, limit? (default 50)
// Retorna: lista de tracks com nome, artistas, uri, posição
```

### 5.4 — Tool de histórico

```typescript
// spotify_recently_played
// Parâmetros: limit? (default 20)
// Retorna: lista com track name, artistas, played_at
```

---

## Fase 6 — Skill (instruções para o agente)

**Arquivo:** `src/skill.md`

```markdown
# Spotify

Você tem acesso às seguintes tools do Spotify:

## Autenticação

Se qualquer tool retornar erro de autenticação, instrua o usuário a rodar:
`openclaw spotify login`

## Fluxo para tocar música

1. Use `spotify_search` para encontrar o URI da música/album/playlist
2. Use `spotify_play` com o URI encontrado
3. Se nenhum dispositivo estiver ativo, use `spotify_list_devices` e `spotify_transfer_playback`

## URIs do Spotify

- Track: `spotify:track:<id>`
- Album: `spotify:album:<id>`
- Playlist: `spotify:playlist:<id>`
- Artist: `spotify:artist:<id>`

## Controle de volume

Verifique se o dispositivo suporta volume antes de usar `spotify_set_volume`
(campo `supports_volume` em `spotify_list_devices`).

## Playlists

Para adicionar uma música a uma playlist:

1. `spotify_search` para encontrar o track URI
2. `spotify_list_playlists` para encontrar o playlist ID
3. `spotify_add_tracks` com ambos
```

---

## Fase 7 — Tratar erros de auth nas tools

Criar helper compartilhado para todas as tools:

```typescript
// src/tool-wrapper.ts
export async function withSpotifyAuth<T>(
  api: any,
  fn: (client: SpotifyClient) => Promise<T>,
): Promise<T | { error: string; action: string }> {
  try {
    const stateDir = api.runtime.state.resolveStateDir();
    const cfg = api.pluginConfig as SpotifyConfig;
    const client = new SpotifyClient(cfg, stateDir);
    return await fn(client);
  } catch (err: any) {
    if (err instanceof SpotifyAuthError) {
      return {
        error: "Não autenticado no Spotify",
        action: "Peça ao usuário para rodar: openclaw spotify login",
      };
    }
    return { error: err.message };
  }
}
```

---

## Fase 8 — index.ts (orquestração)

```typescript
import { registerPlaybackTools } from "./src/tools/playback";
import { registerDeviceTools } from "./src/tools/devices";
import { registerPlaylistTools } from "./src/tools/playlists";
import { registerHistoryTools } from "./src/tools/history";

export default function register(api: any) {
  const cfg = api.pluginConfig;
  const stateDir = api.runtime.state.resolveStateDir();

  // OAuth provider (openclaw models auth login --provider spotify)
  api.registerProvider({
    /* Fase 3 */
  });

  // CLI commands (openclaw spotify login/status/logout)
  api.registerCli({
    /* Fase 3 */
  });

  // Agent tools
  registerPlaybackTools(api);
  registerDeviceTools(api);
  registerPlaylistTools(api);
  registerHistoryTools(api);
}
```

---

## Ordem de implementação recomendada

1. **Fase 1** — manifest + package.json
2. **Fase 2** — auth.ts (PKCE, token store, refresh)
3. **Fase 3** — registerProvider + CLI `openclaw spotify login`
4. **Fase 4** — SpotifyClient base com `fetch` wrapper
5. **Fase 5.1** — tools de playback (testar com agente)
6. **Fase 5.4** — recently played (simples, boa smoke test)
7. **Fase 5.2** — tools de dispositivos
8. **Fase 5.3** — tools de playlists
9. **Fase 6** — skill.md
10. **Fase 7** — error wrapper
11. **Fase 8** — index.ts final

---

## Teste por fase

**Após Fase 3:**

```bash
openclaw spotify login     # deve abrir browser e receber callback
openclaw spotify status    # deve mostrar token válido
```

**Após Fase 5.1:**
Pedir ao agente: "toca uma música do Radiohead"
→ deve usar `spotify_search` + `spotify_play`

**Após Fase 5.3:**
Pedir ao agente: "cria uma playlist chamada Testes e adiciona a música X"
→ deve usar `spotify_create_playlist` + `spotify_search` + `spotify_add_tracks`

---

## Notas importantes

- **`redirectPort: 18799`** — fora do range 18800-18899 usado pelo browser do OpenClaw
- **PKCE sem client_secret** é o recomendado para apps locais, mas o Spotify ainda
  aceita `client_secret` em flows server-side. Usar PKCE + secret para máxima
  compatibilidade com o Spotify Developer Dashboard
- **Token file path**: usar `api.runtime.state.resolveStateDir()` para garantir que
  fica em `~/.openclaw/state/spotify-plugin/tokens.json` — não hardcodar paths
- **Scopes**: declarar todos upfront no login para não precisar re-autenticar
- O servidor HTTP do callback deve ter timeout de 5 minutos e fechar automaticamente
  após receber o code (ou no timeout)
