import { parse } from "../cli-args";
import { withSpotifyText } from "../tool-wrapper";

export function registerDeviceTools(api: any) {
  api.registerCommand({
    name: "spotifydevices",
    description: "Lista dispositivos Spotify disponíveis.",
    handler: (_ctx: { args: string }) =>
      withSpotifyText(api, async (client) => {
        const data = await client.devices.list();
        if (!data?.devices?.length) return "Nenhum dispositivo encontrado.";
        return data.devices
          .map(
            (d: any) =>
              `${d.is_active ? "*" : " "} ${d.name} (${d.type}) — vol ${d.volume_percent ?? "?"}% [id: ${d.id}]`,
          )
          .join("\n");
      }),
  });

  api.registerCommand({
    name: "spotifytransfer",
    description:
      "Transfere reprodução para outro dispositivo. Uso: spotifytransfer --device-id <id> [--play]",
    handler: (ctx: { args: string }) => {
      const { deviceId, play } = parse(ctx.args);
      if (!deviceId) return Promise.resolve({ text: "Erro: --device-id é obrigatório." });
      return withSpotifyText(api, async (client) => {
        await client.devices.transfer(deviceId as string, play === true);
        return `Reprodução transferida para ${deviceId}.`;
      });
    },
  });

  api.registerCommand({
    name: "spotifyvolume",
    description: "Define o volume (0-100). Uso: spotifyvolume <0-100> [--device-id <id>]",
    handler: (ctx: { args: string }) => {
      const args = parse(ctx.args);
      const volumePercent = Number(args._[0] ?? args.volumePercent);
      if (isNaN(volumePercent)) return Promise.resolve({ text: "Erro: informe o volume (0-100)." });
      return withSpotifyText(api, async (client) => {
        await client.devices.setVolume(volumePercent, args.deviceId as string | undefined);
        return `Volume definido para ${volumePercent}%.`;
      });
    },
  });
}
