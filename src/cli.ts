import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as child_process from "child_process";
import { parse } from "./cli-args";
import {
  buildAuthUrl,
  deleteTokens,
  exchangeCode,
  generatePkce,
  loadTokens,
  saveTokens,
  SCOPES,
  SpotifyAuthError,
  SpotifyConfig,
  startOAuthServer,
} from "./auth";
import { SpotifyClient } from "./spotify-client";

// ---------------------------------------------------------------------------
// Config + state dir
// ---------------------------------------------------------------------------

const CONSOLE_LOGGER = {
  info: (msg: string) => process.stderr.write(msg + "\n"),
  error: (msg: string) => process.stderr.write(msg + "\n"),
};

function resolveStateDir(): string {
  return process.env.OPENCLAW_STATE_DIR ?? path.join(os.homedir(), ".openclaw");
}

function loadConfig(): SpotifyConfig {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;

  if (clientId && clientSecret) {
    return {
      clientId,
      clientSecret,
      redirectPort: Number(process.env.SPOTIFY_REDIRECT_PORT) || 8879,
    };
  }

  // Fallback: read from openclaw.json
  const candidates = [
    path.join(resolveStateDir(), "openclaw.json"),
    path.join(os.homedir(), ".openclaw", "openclaw.json"),
  ];
  for (const p of candidates) {
    try {
      const raw = fs.readFileSync(p, "utf-8");
      const cfg = JSON.parse(raw);
      const plug = cfg?.plugins?.entries?.["spotify-plugin"]?.config;
      if (plug?.clientId && plug?.clientSecret) {
        return {
          clientId: plug.clientId,
          clientSecret: plug.clientSecret,
          redirectPort: plug.redirectPort ?? 8879,
        };
      }
    } catch {
      // not found, try next
    }
  }

  console.error(
    "Erro: defina SPOTIFY_CLIENT_ID e SPOTIFY_CLIENT_SECRET (env vars ou openclaw.json).",
  );
  process.exit(1);
}

function makeClient(): SpotifyClient {
  return new SpotifyClient(loadConfig(), resolveStateDir(), CONSOLE_LOGGER);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function withClient(fn: (c: SpotifyClient) => Promise<string>): Promise<void> {
  try {
    console.log(await fn(makeClient()));
  } catch (err: any) {
    if (err instanceof SpotifyAuthError) {
      console.error("Não autenticado. Execute: spotify login");
    } else {
      console.error(`Erro: ${err?.message ?? err}`);
    }
    process.exit(1);
  }
}

function fmtMs(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function tryOpenUrl(url: string): void {
  const cmds: Record<string, string[]> = {
    linux: ["xdg-open"],
    darwin: ["open"],
    win32: ["cmd", "/c", "start"],
  };
  const [bin, ...extra] = cmds[process.platform] ?? [];
  if (!bin) return;
  try {
    child_process.spawn(bin, [...extra, url], { detached: true, stdio: "ignore" }).unref();
  } catch {
    // ignore — user will copy the URL manually
  }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

async function cmdLogin(): Promise<void> {
  const cfg = loadConfig();
  const stateDir = resolveStateDir();
  const redirectPort = cfg.redirectPort ?? 8879;
  const redirectUri = `http://127.0.0.1:${redirectPort}/callback`;

  const existing = await loadTokens(stateDir);
  if (existing) {
    const expiresIn = Math.floor((existing.expiresAt - Date.now()) / 1000);
    const status = expiresIn > 0 ? `válido (expira em ${expiresIn}s)` : "expirado";
    console.log(`Já autenticado — token ${status}`);
    return;
  }

  const { verifier, challenge } = generatePkce();
  const authUrl = buildAuthUrl(cfg.clientId, redirectUri, challenge, SCOPES);
  const { codePromise, stop } = startOAuthServer(redirectPort);

  console.log(`Abrindo URL de autenticação Spotify...`);
  console.log(`\n  ${authUrl}\n`);
  console.log(`(Se o browser não abrir, copie a URL acima.)`);
  tryOpenUrl(authUrl);

  try {
    const code = await codePromise;
    const tokens = await exchangeCode(cfg, redirectUri, code, verifier);
    await saveTokens(stateDir, tokens, CONSOLE_LOGGER);
    console.log("Autenticação concluída. Tokens salvos.");
  } catch (err: any) {
    stop();
    console.error(`Falha na autenticação: ${err?.message ?? err}`);
    process.exit(1);
  }
}

async function cmdLogout(): Promise<void> {
  await deleteTokens(resolveStateDir());
  console.log("Tokens removidos.");
}

async function cmdStatus(): Promise<void> {
  const tokens = await loadTokens(resolveStateDir());
  if (!tokens) {
    console.log("Não autenticado. Execute: spotify login");
    return;
  }
  const expiresIn = Math.floor((tokens.expiresAt - Date.now()) / 1000);
  const status =
    expiresIn > 0 ? `válido (expira em ${expiresIn}s)` : "expirado (será renovado automaticamente)";
  console.log(`Autenticado — token ${status}\nScopes: ${tokens.scope}`);
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

const HELP = `
Uso: spotify <comando> [opções]

Autenticação:
  login                            Autenticar via OAuth PKCE
  logout                           Remover tokens salvos
  status                           Ver status do token

Reprodução:
  play                             Iniciar reprodução
    --context-uri <uri>              URI de álbum/playlist/artista
    --track-uri <uri>                URI de faixa (repetível)
    --device-id <id>                 Dispositivo alvo (opcional)
    --position-ms <ms>               Posição inicial em ms (opcional)
  pause [--device-id <id>]         Pausar
  next  [--device-id <id>]         Próxima faixa
  prev  [--device-id <id>]         Faixa anterior
  stop                             Parar e voltar ao início
  track                            Faixa em reprodução

Biblioteca:
  like   [--track-id <id>]         Curtir (usa faixa atual se omitido)
  unlike [--track-id <id>]         Descurtir
  search <query>                   Buscar no Spotify
    --types track,album,artist,playlist  (default: track)
    --limit <n>                    (default: 5)

Dispositivos:
  devices                          Listar dispositivos
  transfer --device-id <id>        Transferir reprodução
           [--play]                  Iniciar imediatamente
  volume <0-100> [--device-id <id>]  Definir volume

Playlists:
  playlists [--limit <n>]          Listar playlists
  create-playlist <nome>           Criar playlist
    [--description <desc>]
    [--public]
  update-playlist --playlist-id <id>  Atualizar playlist
    [--name <nome>] [--description <desc>]
  playlist-tracks <playlist-id>    Listar faixas
    [--limit <n>]
  add-tracks --playlist-id <id>    Adicionar faixas
    --track-uri <uri> (repetível)
    [--position <n>]
  remove-tracks --playlist-id <id>  Remover faixas
    --track-uri <uri> (repetível)
  reorder-tracks --playlist-id <id>  Reordenar faixas
    --range-start <n> --insert-before <n> [--range-length <n>]

Histórico:
  history [--limit <n>]            Faixas recentes

Configuração (env vars):
  SPOTIFY_CLIENT_ID        Client ID do Spotify
  SPOTIFY_CLIENT_SECRET    Client Secret
  SPOTIFY_REDIRECT_PORT    Porta OAuth (default: 8879)
  OPENCLAW_STATE_DIR       Override do diretório de estado
`.trim();

export async function runCli(argv: string[]): Promise<void> {
  const [cmd, ...rest] = argv;
  const args = parse(rest.join(" "));

  switch (cmd) {
    case "login":
      return cmdLogin();

    case "logout":
      return cmdLogout();

    case "status":
      return cmdStatus();

    case "play":
      return withClient(async (c) => {
        const trackUris = ([] as string[]).concat(args.trackUri ?? []).filter(Boolean);
        await c.playback.play(
          args.deviceId as string | undefined,
          args.contextUri as string | undefined,
          trackUris.length ? trackUris : undefined,
          args.positionMs !== undefined ? Number(args.positionMs) : undefined,
        );
        return "Reprodução iniciada.";
      });

    case "pause":
      return withClient(async (c) => {
        await c.playback.pause(args.deviceId as string | undefined);
        return "Reprodução pausada.";
      });

    case "next":
      return withClient(async (c) => {
        await c.playback.next(args.deviceId as string | undefined);
        return "Avançou para a próxima faixa.";
      });

    case "prev":
      return withClient(async (c) => {
        await c.playback.prev(args.deviceId as string | undefined);
        return "Voltou para a faixa anterior.";
      });

    case "stop":
      return withClient(async (c) => {
        await c.playback.stop();
        return "Reprodução parada.";
      });

    case "track":
      return withClient(async (c) => {
        const data = await c.playback.getCurrentTrack();
        if (!data) return "Nenhuma faixa em reprodução.";
        const track = data.item;
        if (!track) return data.is_playing ? "Em reprodução (faixa desconhecida)." : "Pausado.";
        const device = data.device
          ? `${data.device.name} (${data.device.type}) — ${data.device.volume_percent ?? "?"}%`
          : "dispositivo desconhecido";
        return [
          `${data.is_playing ? "▶" : "⏸"} ${track.name}`,
          `Artistas: ${track.artists?.map((a: any) => a.name).join(", ") ?? "—"}`,
          `Álbum: ${track.album?.name ?? "—"}`,
          `Progresso: ${fmtMs(data.progress_ms ?? 0)} / ${fmtMs(track.duration_ms ?? 0)}`,
          `Dispositivo: ${device}`,
          `URI: ${track.uri}`,
        ].join("\n");
      });

    case "like":
      return withClient(async (c) => {
        let id = args.trackId as string | undefined;
        if (!id) {
          const cur = await c.playback.getCurrentTrack();
          if (!cur?.item?.id) throw new Error("Nenhuma faixa em reprodução.");
          id = cur.item.id;
        }
        await c.playback.like(id as string);
        return `Faixa ${id} curtida.`;
      });

    case "unlike":
      return withClient(async (c) => {
        let id = args.trackId as string | undefined;
        if (!id) {
          const cur = await c.playback.getCurrentTrack();
          if (!cur?.item?.id) throw new Error("Nenhuma faixa em reprodução.");
          id = cur.item.id;
        }
        await c.playback.unlike(id as string);
        return `Faixa ${id} descurtida.`;
      });

    case "search": {
      const query = args._.join(" ");
      if (!query) { console.error("Erro: informe o texto de busca."); process.exit(1); }
      return withClient(async (c) => {
        const types = args.types ? String(args.types).split(",") : ["track"];
        const data = await c.search.search(query, types, Number(args.limit) || 5);
        if (!data) return "Nenhum resultado.";
        const sections: string[] = [];
        if (data.tracks?.items?.length)
          sections.push("Faixas:\n" + data.tracks.items.map((t: any, i: number) =>
            `  ${i + 1}. ${t.name} — ${t.artists.map((a: any) => a.name).join(", ")} [${t.uri}]`).join("\n"));
        if (data.albums?.items?.length)
          sections.push("Álbuns:\n" + data.albums.items.map((a: any, i: number) =>
            `  ${i + 1}. ${a.name} — ${a.artists.map((ar: any) => ar.name).join(", ")} [${a.uri}]`).join("\n"));
        if (data.artists?.items?.length)
          sections.push("Artistas:\n" + data.artists.items.map((a: any, i: number) =>
            `  ${i + 1}. ${a.name} [${a.uri}]`).join("\n"));
        if (data.playlists?.items?.length)
          sections.push("Playlists:\n" + data.playlists.items.map((p: any, i: number) =>
            `  ${i + 1}. ${p.name} (por ${p.owner?.display_name ?? "?"}) [${p.uri}]`).join("\n"));
        return sections.length ? sections.join("\n\n") : "Nenhum resultado.";
      });
    }

    case "devices":
      return withClient(async (c) => {
        const data = await c.devices.list();
        if (!data?.devices?.length) return "Nenhum dispositivo encontrado.";
        return data.devices.map((d: any) =>
          `${d.is_active ? "*" : " "} ${d.name} (${d.type}) — vol ${d.volume_percent ?? "?"}% [id: ${d.id}]`
        ).join("\n");
      });

    case "transfer": {
      const { deviceId, play } = args;
      if (!deviceId) { console.error("Erro: --device-id é obrigatório."); process.exit(1); }
      return withClient(async (c) => {
        await c.devices.transfer(deviceId as string, play === true);
        return `Reprodução transferida para ${deviceId}.`;
      });
    }

    case "volume": {
      const volumePercent = Number(args._[0] ?? args.volumePercent);
      if (isNaN(volumePercent)) { console.error("Erro: informe o volume (0-100)."); process.exit(1); }
      return withClient(async (c) => {
        await c.devices.setVolume(volumePercent, args.deviceId as string | undefined);
        return `Volume definido para ${volumePercent}%.`;
      });
    }

    case "playlists":
      return withClient(async (c) => {
        const data = await c.playlists.list(Number(args.limit) || 20);
        if (!data?.items?.length) return "Nenhuma playlist encontrada.";
        return data.items.map((p: any, i: number) =>
          `${i + 1}. ${p.name} (${p.tracks?.total ?? "?"} faixas) [id: ${p.id}]`
        ).join("\n");
      });

    case "create-playlist": {
      const name = args._.join(" ") || (args.name as string);
      if (!name) { console.error("Erro: informe o nome da playlist."); process.exit(1); }
      return withClient(async (c) => {
        const p = await c.playlists.create(name, args.description as string | undefined, args.public === true);
        return `Playlist criada: "${p.name}" [id: ${p.id}]\nURL: ${p.external_urls?.spotify ?? "—"}`;
      });
    }

    case "update-playlist": {
      const { playlistId, name, description } = args;
      if (!playlistId) { console.error("Erro: --playlist-id é obrigatório."); process.exit(1); }
      return withClient(async (c) => {
        await c.playlists.updateDetails(playlistId as string, name as string | undefined, description as string | undefined);
        return `Playlist ${playlistId} atualizada.`;
      });
    }

    case "playlist-tracks": {
      const playlistId = (args._[0] ?? args.playlistId) as string | undefined;
      if (!playlistId) { console.error("Erro: informe o playlist-id."); process.exit(1); }
      return withClient(async (c) => {
        const data = await c.playlists.getTracks(playlistId, Number(args.limit) || 50);
        if (!data?.items?.length) return "Playlist vazia.";
        return data.items
          .filter((item: any) => item.track)
          .map((item: any, i: number) =>
            `${i + 1}. ${item.track.name} — ${item.track.artists?.map((a: any) => a.name).join(", ")} [${item.track.uri}]`
          ).join("\n");
      });
    }

    case "add-tracks": {
      const { playlistId, position } = args;
      const trackUris = ([] as string[]).concat(args.trackUri ?? []).filter(Boolean);
      if (!playlistId) { console.error("Erro: --playlist-id é obrigatório."); process.exit(1); }
      if (!trackUris.length) { console.error("Erro: informe ao menos um --track-uri."); process.exit(1); }
      return withClient(async (c) => {
        await c.playlists.addTracks(playlistId as string, trackUris, position !== undefined ? Number(position) : undefined);
        return `${trackUris.length} faixa(s) adicionada(s) à playlist ${playlistId}.`;
      });
    }

    case "remove-tracks": {
      const { playlistId } = args;
      const trackUris = ([] as string[]).concat(args.trackUri ?? []).filter(Boolean);
      if (!playlistId) { console.error("Erro: --playlist-id é obrigatório."); process.exit(1); }
      if (!trackUris.length) { console.error("Erro: informe ao menos um --track-uri."); process.exit(1); }
      return withClient(async (c) => {
        await c.playlists.removeTracks(playlistId as string, trackUris);
        return `${trackUris.length} faixa(s) removida(s) da playlist ${playlistId}.`;
      });
    }

    case "reorder-tracks": {
      const { playlistId, rangeStart, insertBefore, rangeLength } = args;
      if (!playlistId) { console.error("Erro: --playlist-id é obrigatório."); process.exit(1); }
      if (rangeStart === undefined || insertBefore === undefined) {
        console.error("Erro: --range-start e --insert-before são obrigatórios.");
        process.exit(1);
      }
      return withClient(async (c) => {
        await c.playlists.reorderTracks(
          playlistId as string,
          Number(rangeStart),
          Number(insertBefore),
          rangeLength !== undefined ? Number(rangeLength) : undefined,
        );
        return `Faixas reordenadas na playlist ${playlistId}.`;
      });
    }

    case "history":
      return withClient(async (c) => {
        const data = await c.history.recentlyPlayed(Number(args.limit) || 20);
        if (!data?.items?.length) return "Nenhum histórico encontrado.";
        return data.items.map((item: any, i: number) =>
          `${i + 1}. ${item.track?.name} — ${item.track?.artists?.map((a: any) => a.name).join(", ")} (${item.played_at})`
        ).join("\n");
      });

    case "help":
    case "--help":
    case "-h":
    case undefined:
      console.log(HELP);
      return;

    default:
      console.error(`Comando desconhecido: ${cmd}\n`);
      console.log(HELP);
      process.exit(1);
  }
}
