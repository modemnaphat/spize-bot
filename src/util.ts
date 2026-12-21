export const PATHS = {
  admin: '/api/admin',
  spotifyAuth: '/api/auth/spotify',
  twitchAuth: '/api/auth/twitch',
  eventsub: '/api/twitch/eventsub',
} as const;

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`ยังไม่ได้ตั้งค่า ${name} ใน Environment Variables ของ Vercel`);
  return value;
}

/** The production URL everything (OAuth redirects, the webhook) is registered with. */
export function publicUrl(): string {
  const explicit = process.env.PUBLIC_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (production) return `https://${production}`;
  throw new Error('ยังไม่ได้ตั้งค่า PUBLIC_URL');
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function log(scope: string, ...args: unknown[]): void {
  console.log(`[${scope}]`, ...args);
}

export function logError(scope: string, ...args: unknown[]): void {
  console.error(`[${scope}]`, ...args);
}
