import { getValidToken, Logger, SpotifyAuthError, SpotifyConfig } from "./auth";

export { SpotifyAuthError };

export class SpotifyClient {
  constructor(
    private cfg: SpotifyConfig,
    private stateDir: string,
    private logger: Logger,
  ) { }

  private async fetch(path: string, options: RequestInit = {}): Promise<any> {
    const token = await getValidToken(this.cfg, this.stateDir, this.logger);
    const res = await fetch(`https://api.spotify.com/v1${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(options.headers as Record<string, string> | undefined),
      },
    });

    if (res.status === 401)
      throw new SpotifyAuthError("Token inválido ou expirado");
    if (res.status === 403)
      throw new Error("Permissão negada — verifique os scopes do app Spotify");
    if (res.status === 404) return null;
    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get("Retry-After") ?? "1");
      throw new Error(`Rate limited — tente novamente em ${retryAfter}s`);
    }
    if (res.status === 204) return null; // No Content
    if (!res.ok)
      throw new Error(`Spotify API error ${res.status}: ${await res.text()}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  readonly playback = {
    play: (
      deviceId?: string,
      contextUri?: string,
      uris?: string[],
      positionMs?: number,
    ) => {
      const body: Record<string, unknown> = {};
      if (contextUri) body.context_uri = contextUri;
      if (uris?.length) body.uris = uris;
      if (positionMs !== undefined)
        body.position_ms = positionMs;
      const qs = deviceId ? `?device_id=${deviceId}` : "";
      return this.fetch(`/me/player/play${qs}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
    },

    pause: (deviceId?: string) => {
      const qs = deviceId ? `?device_id=${deviceId}` : "";
      return this.fetch(`/me/player/pause${qs}`, { method: "PUT" });
    },

    next: (deviceId?: string) => {
      const qs = deviceId ? `?device_id=${deviceId}` : "";
      return this.fetch(`/me/player/next${qs}`, { method: "POST" });
    },

    prev: (deviceId?: string) => {
      const qs = deviceId ? `?device_id=${deviceId}` : "";
      return this.fetch(`/me/player/previous${qs}`, { method: "POST" });
    },

    seek: (positionMs: number, deviceId?: string) => {
      const qs = new URLSearchParams({ position_ms: String(positionMs) });
      if (deviceId) qs.set("device_id", deviceId);
      return this.fetch(`/me/player/seek?${qs}`, { method: "PUT" });
    },

    stop: async (deviceId?: string) => {
      await this.fetch(
        `/me/player/pause${deviceId ? `?device_id=${deviceId}` : ""}`,
        { method: "PUT" },
      );
      return this.fetch(
        `/me/player/seek?position_ms=0${deviceId ? `&device_id=${deviceId}` : ""}`,
        { method: "PUT" },
      );
    },

    getCurrentTrack: () => this.fetch("/me/player/currently-playing"),

    like: (trackId: string) =>
      this.fetch(
        `/me/library?uris=${encodeURIComponent(`spotify:track:${trackId}`)}`,
        { method: "PUT" },
      ),

    unlike: (trackId: string) =>
      this.fetch(
        `/me/library?uris=${encodeURIComponent(`spotify:track:${trackId}`)}`,
        { method: "DELETE" },
      ),

    isLiked: (trackIds: string[]) =>
      this.fetch(`/me/tracks/contains?ids=${trackIds.join(",")}`),

    setRepeat: (
      state: "track" | "context" | "off",
      deviceId?: string,
    ) => {
      const qs = new URLSearchParams({ state });
      if (deviceId) qs.set("device_id", deviceId);
      return this.fetch(`/me/player/repeat?${qs}`, { method: "PUT" });
    },

    setShuffle: (shuffleState: boolean, deviceId?: string) => {
      const qs = new URLSearchParams({ state: String(shuffleState) });
      if (deviceId) qs.set("device_id", deviceId);
      return this.fetch(`/me/player/shuffle?${qs}`, { method: "PUT" });
    },
  };

  readonly devices = {
    list: () => this.fetch("/me/player/devices"),

    transfer: (deviceId: string, play?: boolean) =>
      this.fetch("/me/player", {
        method: "PUT",
        body: JSON.stringify({
          device_ids: [deviceId],
          play: play ?? false,
        }),
      }),

    setVolume: (percent: number, deviceId?: string) => {
      const qs = new URLSearchParams({
        volume_percent: String(Math.min(100, Math.max(0, percent))),
      });
      if (deviceId) qs.set("device_id", deviceId);
      return this.fetch(`/me/player/volume?${qs}`, { method: "PUT" });
    },
  };

  readonly playlists = {
    list: async (limit = 50) => {
      const data = await this.fetch(
        `/me/playlists?limit=${Math.min(50, limit)}`,
      );
      return data;
    },

    get: (playlistId: string) => this.fetch(`/playlists/${playlistId}`),

    create: async (
      name: string,
      description?: string,
      isPublic = false,
    ) => {
      return this.fetch('/me/playlists', {
        method: "POST",
        body: JSON.stringify({ name, description, public: isPublic }),
      });
    },

    updateDetails: (
      playlistId: string,
      name?: string,
      description?: string,
    ) => {
      const body: Record<string, string> = {};
      if (name) body.name = name;
      if (description !== undefined) body.description = description;
      return this.fetch(`/playlists/${playlistId}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
    },

    addTracks: (playlistId: string, uris: string[], position?: number) =>
      this.fetch(`/playlists/${playlistId}/items`, {
        method: "POST",
        body: JSON.stringify({ uris, position }),
      }),

    removeTracks: (playlistId: string, uris: string[], snapshotId?: string) => {
      const body: Record<string, unknown> = {
        items: uris.map((uri) => ({ uri })),
      };
      if (snapshotId) body.snapshot_id = snapshotId;
      return this.fetch(`/playlists/${playlistId}/items`, {
        method: "DELETE",
        body: JSON.stringify(body),
      });
    },

    reorderTracks: (
      playlistId: string,
      rangeStart: number,
      insertBefore: number,
      rangeLength = 1,
    ) =>
      this.fetch(`/playlists/${playlistId}/items`, {
        method: "PUT",
        body: JSON.stringify({ range_start: rangeStart, insert_before: insertBefore, range_length: rangeLength }),
      }),

    getTracks: (playlistId: string, limit = 50) =>
      this.fetch(
        `/playlists/${playlistId}/items?limit=${Math.min(100, limit)}&fields=items(track(name,uri,duration_ms,artists(name)),track)`,
      ),
  };

  readonly history = {
    recentlyPlayed: (limit = 20) =>
      this.fetch(`/me/player/recently-played?limit=${Math.min(50, limit)}`),
  };

  readonly search = {
    search: (query: string, types: string[], limit = 10) => {
      const qs = new URLSearchParams({
        q: query,
        type: types.join(","),
        limit: String(Math.min(50, limit)),
      });
      return this.fetch(`/search?${qs}`);
    },
  };
}
