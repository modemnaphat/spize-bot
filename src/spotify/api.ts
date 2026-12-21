import { getGrantedScopes, getSpotifyToken, SPOTIFY_SCOPES } from '../auth/spotify.js';
import { sleep } from '../util.js';

const BASE = 'https://api.spotify.com/v1';

export interface Track {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  explicit: boolean;
  is_playable?: boolean;
  artists: { id: string; name: string }[];
}

export class SpotifyError extends Error {
  status: number;
  reason: string | undefined;
  constructor(status: number, message: string, reason?: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

async function call<T>(method: string, path: string, query?: Record<string, string>): Promise<T | null> {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);

  for (let attempt = 0; ; attempt++) {
    const token = await getSpotifyToken(attempt > 0);
    const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}` } });

    if (res.status === 401 && attempt === 0) continue; // refresh the token once
    if (res.status === 429 && attempt < 2) {
      await sleep(Math.min(Number(res.headers.get('Retry-After') ?? 1), 5) * 1000);
      continue;
    }

    const text = await res.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null; // some endpoints answer with a non-JSON body on success
    }
    if (!res.ok) {
      const err = body?.error;
      throw new SpotifyError(res.status, `${method} ${path}: ${err?.message ?? res.status}`, err?.reason);
    }
    return body as T | null;
  }
}

/** Pulls a track ID out of an open.spotify.com link or a spotify:track: URI. */
export function parseTrackId(input: string): string | null {
  const m =
    input.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/i) ??
    input.match(/spotify:track:([A-Za-z0-9]{22})/);
  return m?.[1] ?? null;
}

/** Up to 10 tracks (the most Spotify allows apps in development mode). */
export async function searchTracks(query: string, market?: string): Promise<Track[]> {
  const data = await call<{ tracks: { items: (Track | null)[] } }>('GET', '/search', {
    q: query,
    type: 'track',
    limit: '10',
    ...(market ? { market } : {}),
  });
  return (data?.tracks.items ?? []).filter((t): t is Track => t !== null);
}

export async function searchTrack(query: string, market?: string): Promise<Track | null> {
  return (await searchTracks(query, market))[0] ?? null;
}

export async function getTrack(id: string, market?: string): Promise<Track | null> {
  try {
    return await call<Track>('GET', `/tracks/${id}`, market ? { market } : undefined);
  } catch (err) {
    if (err instanceof SpotifyError && (err.status === 404 || err.status === 400)) return null;
    throw err;
  }
}

export async function addToQueue(uri: string): Promise<void> {
  await call('POST', '/me/player/queue', { uri });
}

export async function skipToNext(): Promise<void> {
  await call('POST', '/me/player/next');
}

export interface PlayerQueue {
  currently_playing: { uri: string; name: string } | null;
  queue: { uri: string; name: string }[];
}

export async function getQueue(): Promise<PlayerQueue> {
  const data = await call<PlayerQueue>('GET', '/me/player/queue');
  return { currently_playing: data?.currently_playing ?? null, queue: data?.queue ?? [] };
}

export async function getCurrentlyPlaying(): Promise<Track | null> {
  const data = await call<{ item: Track | null; currently_playing_type: string }>(
    'GET',
    '/me/player/currently-playing',
  );
  return data?.currently_playing_type === 'track' ? data.item : null;
}

export async function getProfile(): Promise<{ id: string; display_name?: string; product?: string } | null> {
  return call('GET', '/me');
}

/** A chat-friendly explanation of a Spotify failure. */
export function describeSpotifyError(err: unknown): string | null {
  if (!(err instanceof SpotifyError)) return null;
  if (err.reason === 'NO_ACTIVE_DEVICE' || err.status === 404) {
    return 'Spotify ของสตรีมเมอร์ยังไม่ได้เปิดเพลงอยู่ เปิดเพลงก่อนแล้วลองใหม่นะ';
  }
  if (err.reason === 'PREMIUM_REQUIRED') return 'ต้องใช้ Spotify Premium ถึงจะเพิ่มคิวได้';
  if (err.status === 429) return 'Spotify ถูกเรียกถี่เกินไป รอสักครู่แล้วลองใหม่นะ';
  return `Spotify ตอบกลับผิดพลาด (${err.status}: ${err.message.slice(0, 120)})`;
}

/**
 * Calls each Spotify endpoint the bot uses (without changing the queue) and
 * reports which ones work, for the admin page.
 */
export async function diagnose(): Promise<string[]> {
  const results: string[] = [];
  const step = async (name: string, fn: () => Promise<string>) => {
    try {
      results.push(`✅ ${name}: ${await fn()}`);
    } catch (err) {
      const detail =
        err instanceof SpotifyError
          ? `${err.status}${err.reason ? ` ${err.reason}` : ''}: ${err.message}`
          : err instanceof Error
            ? err.message
            : String(err);
      results.push(`❌ ${name}: ${detail}`);
    }
  };

  await step('scopes', async () => {
    const granted = await getGrantedScopes();
    if (!granted) return 'ไม่ทราบ (กด "เชื่อมใหม่" เพื่อดูสิทธิ์ที่ได้)';
    const missing = SPOTIFY_SCOPES.filter((s) => !granted.includes(s));
    if (missing.length) throw new Error(`ขาดสิทธิ์ ${missing.join(', ')}: กด "เชื่อมใหม่" แล้วกด Agree`);
    return granted.join(', ');
  });
  await step('profile', async () => {
    const p = await getProfile();
    return `${p?.display_name ?? p?.id} (product: ${p?.product ?? 'ไม่ระบุ'})`;
  });
  await step('currently playing', async () => (await getCurrentlyPlaying())?.name ?? 'ไม่ได้เล่นอยู่');
  await step('queue', async () => `${(await getQueue()).queue.length} เพลงในคิว`);
  let found: Track | null = null;
  await step('search', async () => {
    found = await searchTrack('Bohemian Rhapsody');
    return found ? `${found.name} (${found.id})` : 'ไม่พบ';
  });
  await step('track by id', async () => {
    const id = (found as Track | null)?.id ?? '4u7EnebtmKWzUH433cf5Qv';
    return (await getTrack(id))?.name ?? 'ไม่พบ';
  });
  return results;
}
