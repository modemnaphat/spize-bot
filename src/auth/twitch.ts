import { getJSON, redis, setJSON } from '../redis.js';
import { PATHS, publicUrl, requireEnv } from '../util.js';

const APP_TOKEN_KEY = 'twitch:app_token';
const BOT_KEY = 'twitch:bot';

/**
 * The bot reads and writes chat with an app access token (webhooks require
 * one). That works once the bot account has granted these scopes, and the
 * channel has granted channel:bot (or made the bot a moderator).
 */
export const SCOPES = {
  bot: ['user:read:chat', 'user:write:chat', 'user:bot', 'channel:bot'],
  broadcaster: ['channel:bot'],
} as const;

export type TwitchRole = keyof typeof SCOPES;

export interface BotAccount {
  id: string;
  login: string;
}

export function twitchRedirectUri(): string {
  return publicUrl() + PATHS.twitchAuth;
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, any>> {
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: requireEnv('TWITCH_CLIENT_ID'),
      client_secret: requireEnv('TWITCH_CLIENT_SECRET'),
      ...params,
    }),
  });
  const data = (await res.json()) as Record<string, any>;
  if (!res.ok) throw new Error(`Twitch token error ${res.status}: ${data.message ?? JSON.stringify(data)}`);
  return data;
}

export async function getAppToken(): Promise<string> {
  const cached = await redis<string | null>('GET', APP_TOKEN_KEY);
  if (cached) return cached;
  const data = await tokenRequest({ grant_type: 'client_credentials' });
  await redis('SET', APP_TOKEN_KEY, data.access_token, 'EX', Math.max(60, data.expires_in - 600));
  return data.access_token as string;
}

export async function invalidateAppToken(): Promise<void> {
  await redis('DEL', APP_TOKEN_KEY);
}

export function getBotAccount(): Promise<BotAccount | null> {
  return getJSON<BotAccount>(BOT_KEY);
}

export function twitchAuthorizeUrl(state: string, role: TwitchRole): string {
  const url = new URL('https://id.twitch.tv/oauth2/authorize');
  url.searchParams.set('client_id', requireEnv('TWITCH_CLIENT_ID'));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', twitchRedirectUri());
  url.searchParams.set('scope', SCOPES[role].join(' '));
  url.searchParams.set('state', state);
  url.searchParams.set('force_verify', 'true'); // lets you pick which account to log in with
  return url.toString();
}

/**
 * Completes a consent login and returns who logged in. The user token itself
 * is not kept: Twitch remembers the consent, and the bot uses the app token.
 */
export async function finishTwitchLogin(code: string, role: TwitchRole): Promise<BotAccount> {
  const data = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: twitchRedirectUri(),
  });
  const res = await fetch('https://id.twitch.tv/oauth2/validate', {
    headers: { Authorization: `OAuth ${data.access_token}` },
  });
  if (!res.ok) throw new Error(`ตรวจสอบบัญชี Twitch ไม่สำเร็จ (${res.status})`);
  const info = (await res.json()) as { user_id: string; login: string; scopes: string[] };

  const missing = SCOPES[role].filter((s) => !info.scopes.includes(s));
  if (missing.length) throw new Error(`บัญชีนี้ไม่ได้ให้สิทธิ์ ${missing.join(', ')}`);

  const account = { id: info.user_id, login: info.login };
  if (role === 'bot') await setJSON(BOT_KEY, account);
  return account;
}
