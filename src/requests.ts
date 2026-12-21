import { getJSON, redis, setJSON } from './redis.js';
import { getQueue } from './spotify/api.js';

export interface SongRequest {
  uri: string;
  title: string;
  userId: string;
  userName: string;
  addedAt: number;
}

const KEYS = {
  open: 'sr:open',
  pending: 'sr:pending',
  nowPlaying: 'sr:nowplaying',
  log: 'sr:log',
  cooldown: (userId: string) => `sr:cd:${userId}`,
  recent: (uri: string) => `sr:recent:${uri}`,
};
const MAX_AGE_MS = 3 * 60 * 60 * 1000;
const LOG_SIZE = 200;

export async function isOpen(defaultOpen: boolean): Promise<boolean> {
  const value = await redis<string | null>('GET', KEYS.open);
  return value === null ? defaultOpen : value === '1';
}

export async function setOpen(open: boolean): Promise<void> {
  await redis('SET', KEYS.open, open ? '1' : '0');
}

/**
 * Starts the user's cooldown if it is not running. Returns 0 when it was
 * started, otherwise the seconds still left.
 */
export async function reserveCooldown(userId: string, seconds: number): Promise<number> {
  if (seconds <= 0) return 0;
  const ok = await redis<string | null>('SET', KEYS.cooldown(userId), '1', 'NX', 'EX', seconds);
  if (ok) return 0;
  const ttl = await redis<number>('TTL', KEYS.cooldown(userId));
  return Math.max(ttl, 1);
}

export async function releaseCooldown(userId: string): Promise<void> {
  await redis('DEL', KEYS.cooldown(userId));
}

export async function getPending(): Promise<SongRequest[]> {
  return (await getJSON<SongRequest[]>(KEYS.pending)) ?? [];
}

export async function getNowPlaying(): Promise<SongRequest | null> {
  return getJSON<SongRequest>(KEYS.nowPlaying);
}

/**
 * Spotify's queue is the source of truth: drops requests that have already
 * played and remembers which request is playing now.
 */
export async function syncWithSpotify(): Promise<{ pending: SongRequest[]; nowPlaying: SongRequest | null }> {
  const [{ currently_playing, queue }, pending, previous] = await Promise.all([
    getQueue(),
    getPending(),
    getNowPlaying(),
  ]);
  const currentUri = currently_playing?.uri;
  const upcoming = new Set(queue.map((t) => t.uri));

  const playing = pending.find((r) => r.uri === currentUri);
  const nowPlaying = playing ?? (previous?.uri === currentUri ? previous : null);

  const cutoff = Date.now() - MAX_AGE_MS;
  const stillPending = pending.filter((r) => r !== playing && upcoming.has(r.uri) && r.addedAt > cutoff);

  const writes: Promise<unknown>[] = [];
  if (stillPending.length !== pending.length) writes.push(setJSON(KEYS.pending, stillPending));
  if (nowPlaying?.uri !== previous?.uri) {
    writes.push(nowPlaying ? setJSON(KEYS.nowPlaying, nowPlaying) : redis('DEL', KEYS.nowPlaying));
  }
  await Promise.all(writes);
  return { pending: stillPending, nowPlaying };
}

export async function isDuplicate(uri: string, pending: SongRequest[]): Promise<boolean> {
  if (pending.some((r) => r.uri === uri)) return true;
  return (await redis<number>('EXISTS', KEYS.recent(uri))) === 1;
}

/** Records a request that was added to Spotify. Returns its position among pending requests. */
export async function recordRequest(req: SongRequest, duplicateMinutes: number): Promise<number> {
  const pending = await getPending();
  pending.push(req);
  await Promise.all([
    setJSON(KEYS.pending, pending),
    duplicateMinutes > 0 ? redis('SET', KEYS.recent(req.uri), '1', 'EX', duplicateMinutes * 60) : null,
    redis('LPUSH', KEYS.log, JSON.stringify(req)).then(() => redis('LTRIM', KEYS.log, 0, LOG_SIZE - 1)),
  ]);
  return pending.length;
}

export async function recentRequests(count: number): Promise<SongRequest[]> {
  const items = await redis<string[]>('LRANGE', KEYS.log, 0, count - 1);
  return items.map((s) => JSON.parse(s) as SongRequest);
}
