import * as crypto from "crypto";
import * as http from "http";
import * as fs from "fs";
import * as path from "path";


export interface Logger {
  info(message: string): void;
  error(message: string): void;
}

export interface SpotifyConfig {
  clientId: string;
  clientSecret: string;
  redirectPort?: number;
  redirectUri?: string;
}

export interface TokenStore {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // timestamp ms
  scope: string;
}

export class SpotifyAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpotifyAuthError";
  }
}

export const SCOPES = [
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
  "user-library-modify",
  "user-library-read",
  "user-read-recently-played",
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-public",
  "playlist-modify-private",
].join(" ");

// --- PKCE ---

export function generatePkce(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(64).toString("base64url");
  const challenge = crypto
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");
  return { verifier, challenge };
}

export function buildAuthUrl(
  clientId: string,
  redirectUri: string,
  challenge: string,
  scopes: string,
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: scopes,
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}

// --- Token exchange ---

export async function exchangeCode(
  cfg: SpotifyConfig,
  redirectUri: string,
  code: string,
  verifier: string,
): Promise<TokenStore> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code_verifier: verifier,
  });

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    scope: string;
  };

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
    scope: data.scope,
  };
}

// --- Token refresh ---

async function refreshTokens(
  cfg: SpotifyConfig,
  refreshToken: string,
): Promise<TokenStore> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new SpotifyAuthError(`Token refresh failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope: string;
  };

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
    scope: data.scope,
  };
}

// --- Token store ---

function tokensPath(stateDir: string): string {
  return path.join(stateDir, "credentials", "spotify", "tokens.json");
}

export async function loadTokens(stateDir: string): Promise<TokenStore | null> {
  try {
    const raw = await fs.promises.readFile(tokensPath(stateDir), "utf-8");
    return JSON.parse(raw) as TokenStore;
  } catch {
    return null;
  }
}

export async function saveTokens(
  stateDir: string,
  tokens: TokenStore,
  logger: Logger,
): Promise<void> {
  const p = tokensPath(stateDir);
  const dir = path.dirname(p);
  try {
    await fs.promises.mkdir(dir, { recursive: true });
  } catch (err) {
    logger.error(`[spotify-auth] Falha ao criar diretório ${dir}: ${err}`);
    throw err;
  }
  try {
    await fs.promises.writeFile(p, JSON.stringify(tokens, null, 2), "utf-8");
    logger.info(`[spotify-auth] Tokens salvos em ${p}`);
  } catch (err) {
    logger.error(`[spotify-auth] Falha ao salvar tokens em ${p}: ${err}`);
    throw err;
  }
}

export async function deleteTokens(stateDir: string): Promise<void> {
  try {
    await fs.promises.unlink(tokensPath(stateDir));
  } catch {
    // already gone
  }
}

// --- Main: get valid token ---

export async function getValidToken(
  cfg: SpotifyConfig,
  stateDir: string,
  logger: Logger,
): Promise<string> {
  let tokens = await loadTokens(stateDir);
  if (!tokens) {
    throw new SpotifyAuthError("Não autenticado no Spotify");
  }

  if (tokens.expiresAt - Date.now() < 60_000) {
    tokens = await refreshTokens(cfg, tokens.refreshToken);
    await saveTokens(stateDir, tokens, logger);
  }

  return tokens.accessToken;
}

// --- OAuth callback server ---

export interface OAuthServer {
  codePromise: Promise<string>;
  stop: () => void;
}

export function startOAuthServer(port: number): OAuthServer {
  let resolveCode!: (code: string) => void;
  let rejectCode!: (err: Error) => void;

  const codePromise = new Promise<string>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    const code = url.searchParams.get("code");
    const error = url.searchParams.get("error");

    if (error) {
      res.writeHead(400, { "Content-Type": "text/html" });
      res.end(
        `<html><body><h2>Autenticação cancelada: ${error}</h2><p>Pode fechar esta aba.</p></body></html>`,
      );
      server.close();
      rejectCode(new Error(`OAuth error: ${error}`));
      return;
    }

    if (code) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(
        `<html><body><h2>Autenticação com Spotify concluída!</h2><p>Pode fechar esta aba.</p></body></html>`,
      );
      server.close();
      resolveCode(code);
      return;
    }

    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end("Bad request");
  });

  const timeout = setTimeout(() => {
    server.close();
    rejectCode(new Error("OAuth callback timeout (5 minutos)"));
  }, 5 * 60 * 1000);

  server.on("error", (err) => {
    clearTimeout(timeout);
    rejectCode(err as Error);
  });

  server.on("close", () => {
    clearTimeout(timeout);
  });

  server.listen(port, "0.0.0.0");

  const stop = () => {
    server.close();
    rejectCode(new Error("Server stopped"));
  };

  return { codePromise, stop };
}
