import crypto from 'node:crypto';
import { kvTake, setJSON } from './store.js';
import { PATHS, publicUrl, requireEnv } from './util.js';

export function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function html(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

export function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location } });
}

/** Back to the admin page, optionally with a one-line notice. */
export function backToAdmin(notice?: string, isError = false): Response {
  const url = new URL(PATHS.admin, publicUrl());
  if (notice) url.searchParams.set(isError ? 'error' : 'msg', notice);
  return redirect(url.toString());
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const REQUIRED_ENV = [
  'ADMIN_PASSWORD',
  'SPOTIFY_CLIENT_ID',
  'SPOTIFY_CLIENT_SECRET',
  'TWITCH_CLIENT_ID',
  'TWITCH_CLIENT_SECRET',
  'TWITCH_EVENTSUB_SECRET',
];

/** HTTP Basic auth with ADMIN_PASSWORD (any username). Returns a 401 response if not allowed. */
export function requireAdmin(request: Request): Response | null {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]?.trim());
  if (!process.env.SUPABASE_URL?.trim() && !process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()) missing.push('SUPABASE_URL');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() && !process.env.SUPABASE_SECRET_KEY?.trim()) {
    missing.push('SUPABASE_SERVICE_ROLE_KEY');
  }
  if (missing.length) {
    return new Response(
      `ยังไม่ได้ตั้งค่า Environment Variables ใน Vercel:\n\n${missing.map((m) => `  - ${m}`).join('\n')}\n\n` +
        'ใส่ที่ Project → Settings → Environment Variables แล้วกด Redeploy',
      { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    );
  }

  const expected = requireEnv('ADMIN_PASSWORD');
  const header = request.headers.get('authorization') ?? '';
  if (header.startsWith('Basic ')) {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const password = decoded.slice(decoded.indexOf(':') + 1);
    if (safeEqual(password, expected)) return null;
  }
  return new Response('ต้องใส่รหัสผ่าน admin', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="spize-bot admin", charset="UTF-8"', 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

/** Rejects form posts that come from another site (basic-auth credentials ride along with them). */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  return origin === new URL(publicUrl()).origin;
}

export interface OAuthState {
  service: 'spotify' | 'twitch';
  role?: 'bot' | 'broadcaster';
}

export async function createOAuthState(state: OAuthState): Promise<string> {
  const id = crypto.randomBytes(24).toString('hex');
  await setJSON(`oauth:${id}`, state, 600);
  return id;
}

/** One-time use: the state is deleted as it is read. */
export async function consumeOAuthState(id: string | null): Promise<OAuthState | null> {
  if (!id || !/^[0-9a-f]{48}$/.test(id)) return null;
  const raw = await kvTake(`oauth:${id}`);
  return raw ? (JSON.parse(raw) as OAuthState) : null;
}
