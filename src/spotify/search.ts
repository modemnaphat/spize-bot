import { searchTracks, type Track } from './api.js';

/** Versions people rarely mean unless they ask for them. */
const UNWANTED = [
  'karaoke',
  'คาราโอเกะ',
  'instrumental',
  'cover',
  'sped up',
  'speed up',
  'slowed',
  'reverb',
  'nightcore',
  '8d',
  'tribute',
  'originally performed',
  'in the style of',
  'lofi',
  'lo-fi',
];
/** Fine, but the original should win when nothing says otherwise. */
const VARIANTS = ['remix', 'live', 'acoustic', 'version', 'edit', 'mix'];

function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’'`"“”]/g, '')
    .replace(/[()[\]{}.,!?:;|/\\&+*~_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "title - artist" or "title by artist" → the two parts, else null. */
export function splitTitleArtist(query: string): { title: string; artist: string } | null {
  const m = query.match(/^(.+?)\s+(?:-|–|—|by|โดย)\s+(.+)$/i);
  if (!m) return null;
  const title = m[1]!.trim();
  const artist = m[2]!.trim();
  return title && artist ? { title, artist } : null;
}

/** Scores how well a search result matches what the viewer typed (higher is better). */
export function scoreTrack(track: Track, query: string, rank: number): number {
  const q = normalize(query);
  const title = normalize(track.name);
  const artists = track.artists.map((a) => normalize(a.name));
  const haystack = `${title} ${artists.join(' ')}`;

  const words = q.split(' ').filter(Boolean);
  const found = words.filter((w) => haystack.includes(w)).length;
  let score = words.length ? (3 * found) / words.length : 0;

  // The title itself was typed (or the typed text is the title).
  const bareTitle = normalize(track.name.replace(/\s*[-(\[].*$/, ''));
  if (bareTitle && (q.includes(bareTitle) || bareTitle === q)) score += 2;
  // An artist name was typed.
  if (artists.some((a) => a.length > 1 && q.includes(a))) score += 2;

  for (const tag of UNWANTED) {
    if (title.includes(tag) && !q.includes(tag)) score -= 4;
  }
  for (const tag of VARIANTS) {
    if (new RegExp(`\\b${tag}\\b`).test(title) && !q.includes(tag)) score -= 1;
  }
  if (track.is_playable === false) score -= 10;

  const popularity = (track as Track & { popularity?: number }).popularity;
  if (typeof popularity === 'number') score += popularity / 50; // up to +2

  // Keep some trust in Spotify's own order.
  score += (10 - Math.min(rank, 10)) * 0.15;
  return score;
}

export function pickBest(tracks: Track[], query: string): Track | null {
  let best: Track | null = null;
  let bestScore = -Infinity;
  tracks.forEach((track, rank) => {
    const s = scoreTrack(track, query, rank);
    if (s > bestScore) {
      best = track;
      bestScore = s;
    }
  });
  return best;
}

/**
 * Whether the song title itself matches what was typed: the typed text holds
 * the title, or the title holds the typed text.
 */
export function titleMatches(track: Track, query: string): boolean {
  const q = normalize(query);
  const title = normalize(track.name);
  const bareTitle = normalize(track.name.replace(/\s*[-(\[].*$/, ''));
  if (!q || !bareTitle) return false;
  return title.includes(q) || q.includes(bareTitle);
}

/**
 * Finds the track a viewer most likely means.
 * 1. "title - artist": search the two fields separately.
 * 2. Plain search, best of 10 by score.
 * 3. If no result's title matches (Spotify matched the artist or album
 *    instead), search titles only and use that when it finds the title.
 */
export async function findTrack(query: string, market: string): Promise<Track | null> {
  const parts = splitTitleArtist(query);
  if (parts) {
    const fielded = await searchTracks(`track:${parts.title} artist:${parts.artist}`, market);
    if (fielded.length) return pickBest(fielded, `${parts.title} ${parts.artist}`);
  }

  const plain = await searchTracks(query, market);
  const best = pickBest(plain, query);
  if (best && plain.some((t) => titleMatches(t, query))) return best;

  const byTitle = (await searchTracks(`track:${query}`, market)).filter((t) => titleMatches(t, query));
  return pickBest(byTitle, query) ?? best;
}
