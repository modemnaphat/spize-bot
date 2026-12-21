import { getAppToken, invalidateAppToken } from '../auth/twitch.js';
import { logError, requireEnv } from '../util.js';

export class TwitchError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function helix<T>(method: string, path: string, body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const token = await getAppToken();
    const res = await fetch(`https://api.twitch.tv/helix${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Client-Id': requireEnv('TWITCH_CLIENT_ID'),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (res.status === 401 && attempt === 0) {
      await invalidateAppToken();
      continue;
    }

    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      throw new TwitchError(res.status, `Twitch API ${method} ${path} → ${res.status}: ${data?.message ?? text}`);
    }
    return data as T;
  }
}

export interface TwitchUser {
  id: string;
  login: string;
  display_name: string;
}

export async function getUserByLogin(login: string): Promise<TwitchUser | null> {
  const data = await helix<{ data: TwitchUser[] }>('GET', `/users?login=${encodeURIComponent(login)}`);
  return data.data[0] ?? null;
}

export async function sendChatMessage(
  broadcasterId: string,
  senderId: string,
  message: string,
  replyToMessageId?: string,
): Promise<void> {
  const data = await helix<{
    data: { is_sent: boolean; drop_reason?: { message: string } | null }[];
  }>('POST', '/chat/messages', {
    broadcaster_id: broadcasterId,
    sender_id: senderId,
    message: message.slice(0, 500),
    ...(replyToMessageId ? { reply_parent_message_id: replyToMessageId } : {}),
  });
  const result = data.data[0];
  if (!result?.is_sent) {
    logError('chat', 'Twitch ไม่ส่งข้อความ:', result?.drop_reason?.message ?? 'ไม่ทราบสาเหตุ');
  }
}

export interface Subscription {
  id: string;
  status: string;
  type: string;
  condition: { broadcaster_user_id?: string; user_id?: string };
  transport: { method: string; callback?: string };
}

export async function listChatSubscriptions(): Promise<Subscription[]> {
  const data = await helix<{ data: Subscription[] }>('GET', '/eventsub/subscriptions?type=channel.chat.message');
  return data.data;
}

export async function deleteSubscription(id: string): Promise<void> {
  await helix('DELETE', `/eventsub/subscriptions?id=${encodeURIComponent(id)}`);
}

export async function createChatSubscription(broadcasterId: string, botUserId: string, callback: string): Promise<Subscription> {
  const data = await helix<{ data: Subscription[] }>('POST', '/eventsub/subscriptions', {
    type: 'channel.chat.message',
    version: '1',
    condition: { broadcaster_user_id: broadcasterId, user_id: botUserId },
    transport: { method: 'webhook', callback, secret: requireEnv('TWITCH_EVENTSUB_SECRET') },
  });
  return data.data[0]!;
}
