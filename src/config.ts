import { settings } from '../config.js';

export const ROLES = ['everyone', 'subscriber', 'vip', 'moderator', 'broadcaster'] as const;
export type Role = (typeof ROLES)[number];

export interface BotConfig {
  channel: string;
  prefix: string;
  requestCommand: string;
  /** ISO country code used for searches, e.g. TH. */
  market: string;
  songRequests: {
    openByDefault: boolean;
    allowedRoles: Role[];
    userCooldownSeconds: number;
    maxPendingPerUser: number;
    maxDurationSeconds: number;
    allowExplicit: boolean;
    preventDuplicateMinutes: number;
    blockedTrackIds: string[];
    blockedArtistIds: string[];
    whitelist: { enabled: boolean; artistIds: string[]; trackIds: string[] };
  };
}

/** Accepts a bare 22-char Spotify ID or any Spotify link/URI and returns the ID. */
export function normalizeSpotifyId(value: string): string {
  const m = value.trim().match(/([A-Za-z0-9]{22})(?:\?.*)?$/);
  return m?.[1] ?? value.trim();
}

function normalize(raw: BotConfig): BotConfig {
  const sr = raw.songRequests;
  return {
    channel: raw.channel.trim().toLowerCase().replace(/^@/, ''),
    prefix: raw.prefix.trim() || '!',
    requestCommand: raw.requestCommand.trim().toLowerCase() || 'sr',
    market: /^[A-Za-z]{2}$/.test(raw.market.trim()) ? raw.market.trim().toUpperCase() : 'TH',
    songRequests: {
      ...sr,
      blockedTrackIds: sr.blockedTrackIds.map(normalizeSpotifyId),
      blockedArtistIds: sr.blockedArtistIds.map(normalizeSpotifyId),
      whitelist: {
        enabled: sr.whitelist.enabled,
        artistIds: sr.whitelist.artistIds.map(normalizeSpotifyId),
        trackIds: sr.whitelist.trackIds.map(normalizeSpotifyId),
      },
    },
  };
}

export const config: BotConfig = normalize(settings);

/** Throws a readable error if the channel was never filled in. */
export function assertChannelConfigured(): void {
  if (!/^[a-z0-9_]{3,25}$/.test(config.channel)) {
    throw new Error('ยังไม่ได้ใส่ชื่อช่อง Twitch ใน config.ts (ช่อง "channel")');
  }
}
