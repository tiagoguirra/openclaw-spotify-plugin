import { parse } from "../cli-args";
import { withSpotifyText } from "../tool-wrapper";

export function registerPlaylistTools(api: any) {
  api.registerCommand({
    name: "spotifyplaylists",
    description: "Lista playlists do usuário. Uso: spotifyplaylists [--limit <n>]",
    handler: (ctx: { args: string }) => {
      const { limit } = parse(ctx.args);
      return withSpotifyText(api, async (client) => {
        const data = await client.playlists.list(Number(limit) || 20);
        if (!data?.items?.length) return "Nenhuma playlist encontrada.";
        return data.items
          .map(
            (p: any, i: number) =>
              `${i + 1}. ${p.name} (${p.tracks?.total ?? "?"} faixas) [id: ${p.id}]`,
          )
          .join("\n");
      });
    },
  });

  api.registerCommand({
    name: "spotifycreateplaylist",
    description:
      "Cria uma playlist. Uso: spotifycreateplaylist <nome> [--description <desc>] [--public]",
    handler: (ctx: { args: string }) => {
      const args = parse(ctx.args);
      const name = args._.join(" ") || (args.name as string);
      if (!name) return Promise.resolve({ text: "Erro: informe o nome da playlist." });
      return withSpotifyText(api, async (client) => {
        const p = await client.playlists.create(
          name,
          args.description as string | undefined,
          args.public === true,
        );
        return `Playlist criada: "${p.name}" [id: ${p.id}]\nURL: ${p.external_urls?.spotify ?? "—"}`;
      });
    },
  });

  api.registerCommand({
    name: "spotifyupdateplaylist",
    description:
      "Atualiza nome/descrição de uma playlist. Uso: spotifyupdateplaylist --playlist-id <id> [--name <nome>] [--description <desc>]",
    handler: (ctx: { args: string }) => {
      const { playlistId, name, description } = parse(ctx.args);
      if (!playlistId) return Promise.resolve({ text: "Erro: --playlist-id é obrigatório." });
      return withSpotifyText(api, async (client) => {
        await client.playlists.updateDetails(
          playlistId as string,
          name as string | undefined,
          description as string | undefined,
        );
        return `Playlist ${playlistId} atualizada.`;
      });
    },
  });

  api.registerCommand({
    name: "spotifyplaylisttracks",
    description:
      "Lista faixas de uma playlist. Uso: spotifyplaylisttracks <playlist-id> [--limit <n>]",
    handler: (ctx: { args: string }) => {
      const args = parse(ctx.args);
      const playlistId = (args._[0] ?? args.playlistId) as string | undefined;
      if (!playlistId) return Promise.resolve({ text: "Erro: informe o playlist-id." });
      return withSpotifyText(api, async (client) => {
        const data = await client.playlists.getTracks(playlistId, Number(args.limit) || 50);
        if (!data?.items?.length) return "Playlist vazia.";
        return data.items
          .filter((item: any) => item.track)
          .map(
            (item: any, i: number) =>
              `${i + 1}. ${item.track.name} — ${item.track.artists?.map((a: any) => a.name).join(", ")} [${item.track.uri}]`,
          )
          .join("\n");
      });
    },
  });

  api.registerCommand({
    name: "spotifyaddtracks",
    description:
      "Adiciona faixas a uma playlist. Uso: spotifyaddtracks --playlist-id <id> --track-uri <uri> [--track-uri <uri>...] [--position <n>]",
    handler: (ctx: { args: string }) => {
      const args = parse(ctx.args);
      const { playlistId, position } = args;
      const trackUris = ([] as string[]).concat(args.trackUri ?? []).filter(Boolean);
      if (!playlistId) return Promise.resolve({ text: "Erro: --playlist-id é obrigatório." });
      if (!trackUris.length) return Promise.resolve({ text: "Erro: informe ao menos um --track-uri." });
      return withSpotifyText(api, async (client) => {
        await client.playlists.addTracks(
          playlistId as string,
          trackUris,
          position !== undefined ? Number(position) : undefined,
        );
        return `${trackUris.length} faixa(s) adicionada(s) à playlist ${playlistId}.`;
      });
    },
  });

  api.registerCommand({
    name: "spotifyremovetracks",
    description:
      "Remove faixas de uma playlist. Uso: spotifyremovetracks --playlist-id <id> --track-uri <uri> [--track-uri <uri>...]",
    handler: (ctx: { args: string }) => {
      const args = parse(ctx.args);
      const { playlistId } = args;
      const trackUris = ([] as string[]).concat(args.trackUri ?? []).filter(Boolean);
      if (!playlistId) return Promise.resolve({ text: "Erro: --playlist-id é obrigatório." });
      if (!trackUris.length) return Promise.resolve({ text: "Erro: informe ao menos um --track-uri." });
      return withSpotifyText(api, async (client) => {
        await client.playlists.removeTracks(playlistId as string, trackUris);
        return `${trackUris.length} faixa(s) removida(s) da playlist ${playlistId}.`;
      });
    },
  });

  api.registerCommand({
    name: "spotifyreordertracks",
    description:
      "Reordena faixas em uma playlist. Uso: spotifyreordertracks --playlist-id <id> --range-start <n> --insert-before <n> [--range-length <n>]",
    handler: (ctx: { args: string }) => {
      const { playlistId, rangeStart, insertBefore, rangeLength } = parse(ctx.args);
      if (!playlistId) return Promise.resolve({ text: "Erro: --playlist-id é obrigatório." });
      if (rangeStart === undefined || insertBefore === undefined)
        return Promise.resolve({ text: "Erro: --range-start e --insert-before são obrigatórios." });
      return withSpotifyText(api, async (client) => {
        await client.playlists.reorderTracks(
          playlistId as string,
          Number(rangeStart),
          Number(insertBefore),
          rangeLength !== undefined ? Number(rangeLength) : undefined,
        );
        return `Faixas reordenadas na playlist ${playlistId}.`;
      });
    },
  });
}
