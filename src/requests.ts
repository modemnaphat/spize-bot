import { getQueue } from './spotify/api.js';
import {
  getJSON,
  kvDel,
  kvGet,
  kvSet,
  kvSetIfAbsent,
  kvTtl,
  logRequest,
  setJSON,
  type LoggedRequest,
} from './store.js';

export type SongRequest = LoggedRequest;
export { recentRequests } from './store.js';

const KEYS = {
  open: 'sr:open',
  pending: 'sr:pending',
  nowPlaying: 'sr:nowplaying',
  cooldown: (userId: string) => `sr:cd:${userId}`,
  recent: (uri: string) => `sr:recent:${uri}`,
};
const MAX_AGE_MS = 3 * 60 * 60 * 1000;

export async function isOpen(defaultOpen: boolean): Promise<boolean> {
  const value = await kvGet(KEYS.open);
  return value === null ? defaultOpen : value === '1';
}

export function setOpen(open: boolean): Promise<void> {
  return kvSet(KEYS.open, open ? '1' : '0');
}

/**
 * Starts the user's cooldown if it is not running. Returns 0 when it was
 * started, otherwise the seconds still left.
 */
export async function reserveCooldown(userId: string, seconds: number): Promise<number> {
  if (seconds <= 0) return 0;
  if (await kvSetIfAbsent(KEYS.cooldown(userId), '1', seconds)) return 0;
  return Math.max(await kvTtl(KEYS.cooldown(userId)), 1);
}

export function releaseCooldown(userId: string): Promise<void> {
  return kvDel(KEYS.cooldown(userId));
}

export async function getPending(): Promise<SongRequest[]> {
  return (await getJSON<SongRequest[]>(KEYS.pending)) ?? [];
}

export function getNowPlaying(): Promise<SongRequest | null> {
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
    writes.push(nowPlaying ? setJSON(KEYS.nowPlaying, nowPlaying) : kvDel(KEYS.nowPlaying));
  }
  await Promise.all(writes);
  return { pending: stillPending, nowPlaying };
}

export async function isDuplicate(uri: string, pending: SongRequest[]): Promise<boolean> {
  if (pending.some((r) => r.uri === uri)) return true;
  return (await kvGet(KEYS.recent(uri))) !== null;
}

/** Records a request that was added to Spotify. Returns its position among pending requests. */
export async function recordRequest(req: SongRequest, duplicateMinutes: number): Promise<number> {
  const pending = await getPending();
  pending.push(req);
  await Promise.all([
    setJSON(KEYS.pending, pending),
    duplicateMinutes > 0 ? kvSet(KEYS.recent(req.uri), '1', duplicateMinutes * 60) : null,
    logRequest(req),
  ]);
  return pending.length;
}
