/** Minimal client for the Upstash Redis REST API (no dependency needed). */

function connection(): { url: string; token: string } {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new Error('ยังไม่ได้เชื่อม Upstash Redis (ไม่พบ KV_REST_API_URL / KV_REST_API_TOKEN)');
  }
  return { url: url.replace(/\/+$/, ''), token };
}

export async function redis<T = unknown>(...command: (string | number)[]): Promise<T> {
  const { url, token } = connection();
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command.map(String)),
  });
  const data = (await res.json()) as { result?: T; error?: string };
  if (!res.ok || data.error) throw new Error(`Redis ${command[0]} ผิดพลาด: ${data.error ?? res.status}`);
  return data.result as T;
}

export async function getJSON<T>(key: string): Promise<T | null> {
  const raw = await redis<string | null>('GET', key);
  return raw === null ? null : (JSON.parse(raw) as T);
}

export async function setJSON(key: string, value: unknown, expireSeconds?: number): Promise<void> {
  const args: (string | number)[] = ['SET', key, JSON.stringify(value)];
  if (expireSeconds && expireSeconds > 0) args.push('EX', Math.ceil(expireSeconds));
  await redis(...args);
}
