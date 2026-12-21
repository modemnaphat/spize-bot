import crypto from 'node:crypto';
import { redis, setJSON } from './redis.js';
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

/** HTTP Basic auth with ADMIN_PASSWORD (any username). Returns a 401 response if not allowed. */
export function requireAdmin(request: Request): Response | null {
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
  const raw = await redis<string | null>('GETDEL', `oauth:${id}`);
  return raw ? (JSON.parse(raw) as OAuthState) : null;
}
