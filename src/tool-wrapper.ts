import { SpotifyAuthError, SpotifyConfig } from "./auth";
import { SpotifyClient } from "./spotify-client";

export async function withSpotifyAuth<T>(
  api: any,
  fn: (client: SpotifyClient) => Promise<T>,
): Promise<T | { error: string; action?: string }> {
  try {
    const stateDir: string = api.runtime.state.resolveStateDir();
    const cfg = api.pluginConfig as SpotifyConfig;
    const client = new SpotifyClient(cfg, stateDir, api.logger);
    return await fn(client);
  } catch (err: any) {
    if (err instanceof SpotifyAuthError) {
      return {
        error: "Não autenticado no Spotify.",
        action: "Peça ao usuário para rodar: openclaw spotify login",
      };
    }
    return { error: err?.message ?? String(err) };
  }
}

/** Wrapper para comandos CLI: converte o retorno em { text: string }. */
export async function withSpotifyText(
  api: any,
  fn: (client: SpotifyClient) => Promise<string>,
): Promise<{ text: string }> {
  const result = await withSpotifyAuth(api, fn);
  if (result !== null && typeof result === "object" && "error" in result) {
    const { error, action } = result as { error: string; action?: string };
    return { text: action ? `${error}\n${action}` : error };
  }
  return { text: result as string };
}
