import {
  buildAuthUrl,
  deleteTokens,
  exchangeCode,
  generatePkce,
  loadTokens,
  saveTokens,
  SCOPES,
  SpotifyConfig,
  startOAuthServer,
} from "./src/auth";
import { registerDeviceTools } from "./src/tools/devices";
import { registerHistoryTools } from "./src/tools/history";
import { registerPlaybackTools } from "./src/tools/playback";
import { registerPlaylistTools } from "./src/tools/playlists";

export function register(api: any) {
  const cfg = api.pluginConfig as SpotifyConfig;
  const stateDir: string = api.runtime.state.resolveStateDir();

  const redirectPort = cfg.redirectPort ?? 8879;
  const redirectUri =
    cfg.redirectUri ?? `http://127.0.0.1:${redirectPort}/callback`;

  interface AuthSession {
    authUrl: string;
    verifier: string;
    stop: () => void;
  }

  let session: AuthSession | null = null;

  function beginSession(): void {
    if (session) return;

    const { verifier, challenge } = generatePkce();
    const authUrl = buildAuthUrl(cfg.clientId, redirectUri, challenge, SCOPES);
    const { codePromise, stop } = startOAuthServer(redirectPort);

    session = { authUrl, verifier, stop };

    codePromise
      .then(async (code) => {
        session = null;
        const tokens = await exchangeCode(cfg, redirectUri, code, verifier);
        await saveTokens(stateDir, tokens, api.logger);
      })
      .catch((_err: Error) => {
        // Only clear if this session is still the active one (guard against
        // stale rejections after endSession + beginSession).
        if (session?.stop === stop) session = null;
      });
  }

  function endSession(): void {
    const s = session;
    session = null;
    s?.stop();
  }

  // Start callback server on plugin load if not yet authenticated.
  loadTokens(stateDir).then((tokens) => {
    if (!tokens) beginSession();
  });

  api.registerCommand({
    name: "spotifylogin",
    description: "Autenticar com Spotify via OAuth PKCE",
    handler: async () => {
      const tokens = await loadTokens(stateDir);
      if (tokens) {
        const expiresIn = Math.floor((tokens.expiresAt - Date.now()) / 1000);
        const status =
          expiresIn > 0 ? `válido (expira em ${expiresIn}s)` : "expirado";
        return { text: `Spotify já autenticado — token ${status}` };
      }

      if (!session) beginSession();
      return {
        text: `Abra a URL abaixo no browser para autenticar:\n${session!.authUrl}`,
      };
    },
  });

  api.registerCommand({
    name: "spotifystatus",
    description: "Ver status da autenticação Spotify",
    handler: async () => {
      const tokens = await loadTokens(stateDir);
      if (!tokens) {
        return { text: "Não autenticado. Execute: spotifylogin" };
      }
      const expiresIn = Math.floor((tokens.expiresAt - Date.now()) / 1000);
      const status =
        expiresIn > 0
          ? `válido (expira em ${expiresIn}s)`
          : "expirado (será renovado automaticamente)";
      return {
        text: `Spotify autenticado — token ${status}\nScopes: ${tokens.scope}`,
      };
    },
  });

  api.registerCommand({
    name: "spotifylogout",
    description: "Remover tokens Spotify salvos",
    handler: async () => {
      await deleteTokens(stateDir);
      endSession();
      beginSession();
      return {
        text: "Tokens Spotify removidos. Execute spotifylogin para obter a URL de autenticação.",
      };
    },
  });

  api.registerCommand({
    name: 'spotifytest',
    description: 'test stateDir',
    handler: () => {
      const stateDir = api.runtime.state.resolveStateDir();
      return { text: `stateDir: ${stateDir}` };
    },
  });

  // CLI tools
  registerPlaybackTools(api);
  registerDeviceTools(api);
  registerPlaylistTools(api);
  registerHistoryTools(api);
}
