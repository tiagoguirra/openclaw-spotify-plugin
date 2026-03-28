import { parse } from "../cli-args";
import { withSpotifyText } from "../tool-wrapper";

export function registerHistoryTools(api: any) {
  api.registerCommand({
    name: "spotifyhistory",
    description: "Faixas ouvidas recentemente. Uso: spotifyhistory [--limit <n>]",
    handler: (ctx: { args: string }) => {
      const { limit } = parse(ctx.args);
      return withSpotifyText(api, async (client) => {
        const data = await client.history.recentlyPlayed(Number(limit) || 20);
        if (!data?.items?.length) return "Nenhum histórico encontrado.";
        return data.items
          .map(
            (item: any, i: number) =>
              `${i + 1}. ${item.track?.name} — ${item.track?.artists?.map((a: any) => a.name).join(", ")} (${item.played_at})`,
          )
          .join("\n");
      });
    },
  });
}
