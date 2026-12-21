import { getJSON, setJSON } from '../store.js';
import { PATHS, publicUrl, requireEnv } from '../util.js';

const KEY = 'spotify:token';
export const SPOTIFY_SCOPES = [
  'user-modify-playback-state',
  'user-read-playback-state',
  'user-read-currently-playing',
];

interface StoredToken {
  access_token: string;
  refresh_token: string;
  /** epoch ms */
  expires_at: number;
  /** Scopes Spotify actually granted (absent on tokens saved before this was recorded). */
  scope?: string[];
}

export function spotifyRedirectUri(): string {
  return publicUrl() + PATHS.spotifyAuth;
}

async function tokenRequest(
  params: Record<string, string>,
  previousRefresh?: string,
  previousScope?: string[],
): Promise<StoredToken> {
  const id = requireEnv('SPOTIFY_CLIENT_ID');
  const secret = requireEnv('SPOTIFY_CLIENT_SECRET');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'),
    },
    body: new URLSearchParams(params),
  });
  const data = (await res.json()) as Record<string, any>;
  if (!res.ok) {
    throw new Error(`Spotify token error ${res.status}: ${data.error} ${data.error_description ?? ''}`.trim());
  }
  const refresh = data.refresh_token ?? previousRefresh;
  if (!refresh) throw new Error('Spotify ไม่ได้ส่ง refresh token กลับมา');
  return {
    access_token: data.access_token,
    refresh_token: refresh, // Spotify may omit it on refresh: keep the old one
    expires_at: Date.now() + data.expires_in * 1000,
    scope: typeof data.scope === 'string' && data.scope ? data.scope.split(' ') : previousScope,
  };
}

export async function getGrantedScopes(): Promise<string[] | null> {
  return (await getJSON<StoredToken>(KEY))?.scope ?? null;
}

export async function isSpotifyConnected(): Promise<boolean> {
  return (await getJSON<StoredToken>(KEY)) !== null;
}

export async function getSpotifyToken(forceRefresh = false): Promise<string> {
  const token = await getJSON<StoredToken>(KEY);
  if (!token) throw new Error('ยังไม่ได้เชื่อม Spotify (เข้าหน้า admin แล้วกด "เชื่อม Spotify")');
  if (!forceRefresh && Date.now() < token.expires_at - 60_000) return token.access_token;

  const fresh = await tokenRequest(
    { grant_type: 'refresh_token', refresh_token: token.refresh_token },
    token.refresh_token,
    token.scope,
  );
  await setJSON(KEY, fresh);
  return fresh.access_token;
}

export function spotifyAuthorizeUrl(state: string): string {
  const url = new URL('https://accounts.spotify.com/authorize');
  url.searchParams.set('client_id', requireEnv('SPOTIFY_CLIENT_ID'));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', spotifyRedirectUri());
  url.searchParams.set('scope', SPOTIFY_SCOPES.join(' '));
  url.searchParams.set('state', state);
  url.searchParams.set('show_dialog', 'true');
  return url.toString();
}

export async function finishSpotifyLogin(code: string): Promise<void> {
  const token = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: spotifyRedirectUri(),
  });
  await setJSON(KEY, token);
}
