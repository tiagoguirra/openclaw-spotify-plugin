import { parse } from "../cli-args";
import { withSpotifyText } from "../tool-wrapper";

export function registerPlaybackTools(api: any) {
  api.registerCommand({
    name: "spotifyplay",
    description:
      "Inicia reprodução. Uso: spotifyplay [--context-uri <uri>] [--track-uri <uri> ...] [--device-id <id>] [--position-ms <ms>]",
    handler: (ctx: { args: string }) => {
      const args = parse(ctx.args);
      const trackUris = ([] as string[]).concat(args.trackUri ?? []).filter(Boolean);
      return withSpotifyText(api, async (client) => {
        await client.playback.play(
          args.deviceId as string | undefined,
          args.contextUri as string | undefined,
          trackUris.length ? trackUris : undefined,
          args.positionMs !== undefined ? Number(args.positionMs) : undefined,
        );
        return "Reprodução iniciada.";
      });
    },
  });

  api.registerCommand({
    name: "spotifypause",
    description: "Pausa a reprodução. Uso: spotifypause [--device-id <id>]",
    handler: (ctx: { args: string }) => {
      const { deviceId } = parse(ctx.args);
      return withSpotifyText(api, async (client) => {
        await client.playback.pause(deviceId as string | undefined);
        return "Reprodução pausada.";
      });
    },
  });

  api.registerCommand({
    name: "spotifynext",
    description: "Avança para a próxima faixa. Uso: spotifynext [--device-id <id>]",
    handler: (ctx: { args: string }) => {
      const { deviceId } = parse(ctx.args);
      return withSpotifyText(api, async (client) => {
        await client.playback.next(deviceId as string | undefined);
        return "Avançou para a próxima faixa.";
      });
    },
  });

  api.registerCommand({
    name: "spotifyprev",
    description: "Volta para a faixa anterior. Uso: spotifyprev [--device-id <id>]",
    handler: (ctx: { args: string }) => {
      const { deviceId } = parse(ctx.args);
      return withSpotifyText(api, async (client) => {
        await client.playback.prev(deviceId as string | undefined);
        return "Voltou para a faixa anterior.";
      });
    },
  });

  api.registerCommand({
    name: "spotifystop",
    description: "Para a reprodução e volta ao início da faixa.",
    handler: (_ctx: { args: string }) =>
      withSpotifyText(api, async (client) => {
        await client.playback.stop();
        return "Reprodução parada.";
      }),
  });

  api.registerCommand({
    name: "spotifytrack",
    description: "Informações da faixa em reprodução.",
    handler: (_ctx: { args: string }) =>
      withSpotifyText(api, async (client) => {
        const data = await client.playback.getCurrentTrack();
        if (!data) return "Nenhuma faixa em reprodução.";
        const track = data.item;
        if (!track) return data.is_playing ? "Em reprodução (faixa desconhecida)." : "Pausado.";
        const progress = fmtMs(data.progress_ms ?? 0);
        const duration = fmtMs(track.duration_ms ?? 0);
        const device = data.device
          ? `${data.device.name} (${data.device.type}) — ${data.device.volume_percent ?? "?"}%`
          : "dispositivo desconhecido";
        return [
          `${data.is_playing ? "▶" : "⏸"} ${track.name}`,
          `Artistas: ${track.artists?.map((a: any) => a.name).join(", ") ?? "—"}`,
          `Álbum: ${track.album?.name ?? "—"}`,
          `Progresso: ${progress} / ${duration}`,
          `Dispositivo: ${device}`,
          `URI: ${track.uri}`,
        ].join("\n");
      }),
  });

  api.registerCommand({
    name: "spotifylike",
    description: "Curte uma faixa. Uso: spotifylike [--track-id <id>]",
    handler: (ctx: { args: string }) => {
      const { trackId } = parse(ctx.args);
      return withSpotifyText(api, async (client) => {
        let id = trackId as string | undefined;
        if (!id) {
          const current = await client.playback.getCurrentTrack();
          if (!current?.item?.id) throw new Error("Nenhuma faixa em reprodução.");
          id = current.item.id;
        }
        await client.playback.like(id as string);
        return `Faixa ${id} curtida.`;
      });
    },
  });

  api.registerCommand({
    name: "spotifyunlike",
    description: "Descurte uma faixa. Uso: spotifyunlike [--track-id <id>]",
    handler: (ctx: { args: string }) => {
      const { trackId } = parse(ctx.args);
      return withSpotifyText(api, async (client) => {
        let id = trackId as string | undefined;
        if (!id) {
          const current = await client.playback.getCurrentTrack();
          if (!current?.item?.id) throw new Error("Nenhuma faixa em reprodução.");
          id = current.item.id;
        }
        await client.playback.unlike(id as string);
        return `Faixa ${id} descurtida.`;
      });
    },
  });

  api.registerCommand({
    name: "spotifysearch",
    description:
      "Busca no Spotify. Uso: spotifysearch <query> [--types track,album,artist,playlist] [--limit <n>]",
    handler: (ctx: { args: string }) => {
      const args = parse(ctx.args);
      const query = args._.join(" ");
      if (!query) return Promise.resolve({ text: "Erro: informe o texto de busca." });
      const types = args.types ? String(args.types).split(",") : ["track"];
      return withSpotifyText(api, async (client) => {
        const data = await client.search.search(query, types, Number(args.limit) || 5);
        if (!data) return "Nenhum resultado.";
        const sections: string[] = [];
        if (data.tracks?.items?.length) {
          sections.push(
            "Faixas:\n" +
              data.tracks.items
                .map(
                  (t: any, i: number) =>
                    `  ${i + 1}. ${t.name} — ${t.artists.map((a: any) => a.name).join(", ")} [${t.uri}]`,
                )
                .join("\n"),
          );
        }
        if (data.albums?.items?.length) {
          sections.push(
            "Álbuns:\n" +
              data.albums.items
                .map(
                  (a: any, i: number) =>
                    `  ${i + 1}. ${a.name} — ${a.artists.map((ar: any) => ar.name).join(", ")} [${a.uri}]`,
                )
                .join("\n"),
          );
        }
        if (data.artists?.items?.length) {
          sections.push(
            "Artistas:\n" +
              data.artists.items
                .map((a: any, i: number) => `  ${i + 1}. ${a.name} [${a.uri}]`)
                .join("\n"),
          );
        }
        if (data.playlists?.items?.length) {
          sections.push(
            "Playlists:\n" +
              data.playlists.items
                .map(
                  (p: any, i: number) =>
                    `  ${i + 1}. ${p.name} (por ${p.owner?.display_name ?? "?"}) [${p.uri}]`,
                )
                .join("\n"),
          );
        }
        return sections.length ? sections.join("\n\n") : "Nenhum resultado.";
      });
    },
  });
}

function fmtMs(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
