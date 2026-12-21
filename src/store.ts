/**
 * Storage on Supabase (Postgres), through its REST API with the server-only key.
 * Tables and functions are created by supabase/setup.sql.
 */

function connection(): { url: string; key: string } {
  const url = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  const key = (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!url || !key) {
    throw new Error('ยังไม่ได้ตั้งค่า SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY ใน Environment Variables');
  }
  return { url: url.replace(/\/+$/, ''), key };
}

const SETUP_MISSING = new Set(['PGRST202', 'PGRST205', '42P01', '42883']);

async function rest<T>(path: string, method: string, body?: unknown, prefer?: string): Promise<T> {
  const { url, key } = connection();
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    let message = text;
    try {
      const err = JSON.parse(text) as { code?: string; message?: string };
      message = SETUP_MISSING.has(err.code ?? '')
        ? 'ยังไม่ได้รัน supabase/setup.sql ใน Supabase SQL Editor'
        : (err.message ?? text);
    } catch {
      /* not JSON */
    }
    throw new Error(`Supabase ${path} ผิดพลาด (${res.status}): ${message}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  return rest<T>(`rpc/${fn}`, 'POST', args);
}

// ---------- key-value ----------

export function kvGet(key: string): Promise<string | null> {
  return rpc('spize_kv_get', { p_key: key });
}

export async function kvSet(key: string, value: string, ttlSeconds?: number): Promise<void> {
  await rpc('spize_kv_set', { p_key: key, p_value: value, p_ttl_seconds: ttlSeconds ? Math.ceil(ttlSeconds) : null });
}

/** Sets the key only if it has no live value. Returns whether it was set. */
export function kvSetIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean> {
  return rpc('spize_kv_set', {
    p_key: key,
    p_value: value,
    p_ttl_seconds: Math.ceil(ttlSeconds),
    p_only_if_absent: true,
  });
}

/** Deletes the key and returns the value it had. */
export function kvTake(key: string): Promise<string | null> {
  return rpc('spize_kv_take', { p_key: key });
}

export async function kvDel(key: string): Promise<void> {
  await rpc('spize_kv_del', { p_key: key });
}

/** Seconds until the key expires; -1 if it never expires; -2 if missing. */
export function kvTtl(key: string): Promise<number> {
  return rpc('spize_kv_ttl', { p_key: key });
}

export async function getJSON<T>(key: string): Promise<T | null> {
  const raw = await kvGet(key);
  return raw === null ? null : (JSON.parse(raw) as T);
}

export function setJSON(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
  return kvSet(key, JSON.stringify(value), ttlSeconds);
}

// ---------- request history ----------

export interface LoggedRequest {
  uri: string;
  title: string;
  userId: string;
  userName: string;
  addedAt: number;
}

export async function logRequest(req: LoggedRequest): Promise<void> {
  await rest(
    'spize_request_log',
    'POST',
    {
      created_at: new Date(req.addedAt).toISOString(),
      user_id: req.userId,
      user_name: req.userName,
      title: req.title,
      uri: req.uri,
    },
    'return=minimal',
  );
}

export async function recentRequests(count: number): Promise<LoggedRequest[]> {
  const rows = await rest<
    { created_at: string; user_id: string; user_name: string; title: string; uri: string }[]
  >(`spize_request_log?select=created_at,user_id,user_name,title,uri&order=id.desc&limit=${count}`, 'GET');
  return rows.map((r) => ({
    uri: r.uri,
    title: r.title,
    userId: r.user_id,
    userName: r.user_name,
    addedAt: Date.parse(r.created_at),
  }));
}
