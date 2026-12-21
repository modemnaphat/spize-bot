import crypto from 'node:crypto';
import { getBotAccount } from '../auth/twitch.js';
import { assertChannelConfigured, config } from '../config.js';
import { PATHS, publicUrl } from '../util.js';
import {
  createChatSubscription,
  deleteSubscription,
  getUserByLogin,
  listChatSubscriptions,
  TwitchError,
  type Subscription,
} from './helix.js';

export interface ChatMessageEvent {
  broadcaster_user_id: string;
  chatter_user_id: string;
  chatter_user_login: string;
  chatter_user_name: string;
  message_id: string;
  message: { text: string };
  badges: { set_id: string; id: string; info: string }[];
  /** Set when the message comes from another channel in a Shared Chat session. */
  source_broadcaster_user_id?: string | null;
}

export function eventsubCallbackUrl(): string {
  return publicUrl() + PATHS.eventsub;
}

/** Checks Twitch's HMAC signature: sha256(secret, id + timestamp + body). */
export function verifySignature(secret: string, id: string, timestamp: string, body: string, signature: string): boolean {
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(id + timestamp + body).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const LIVE_STATUSES = new Set(['enabled', 'webhook_callback_verification_pending']);

/** The chat subscription for this channel, bot and URL, if one exists and works. */
export async function findChatSubscription(): Promise<Subscription | null> {
  const callback = eventsubCallbackUrl();
  const subs = await listChatSubscriptions();
  return subs.find((s) => s.transport.callback === callback) ?? null;
}

/**
 * Makes sure Twitch sends this channel's chat to our webhook: keeps a working
 * subscription, removes stale ones, creates one if needed.
 */
export async function ensureChatSubscription(): Promise<string> {
  assertChannelConfigured();
  const bot = await getBotAccount();
  if (!bot) throw new Error('ยังไม่ได้อนุญาตบัญชีบอท (กดปุ่ม "อนุญาตบัญชีบอท" ก่อน)');
  const channel = await getUserByLogin(config.channel);
  if (!channel) throw new Error(`ไม่พบช่อง Twitch ชื่อ "${config.channel}" (เช็ก config.ts)`);

  const callback = eventsubCallbackUrl();
  let keep: Subscription | null = null;
  for (const sub of await listChatSubscriptions()) {
    const matches =
      sub.transport.callback === callback &&
      sub.condition.broadcaster_user_id === channel.id &&
      sub.condition.user_id === bot.id &&
      LIVE_STATUSES.has(sub.status);
    if (matches && !keep) keep = sub;
    else await deleteSubscription(sub.id);
  }
  if (keep) return `เชื่อมแชทช่อง ${channel.login} อยู่แล้ว (${keep.status})`;

  try {
    await createChatSubscription(channel.id, bot.id, callback);
  } catch (err) {
    if (err instanceof TwitchError && err.status === 403) {
      throw new Error(
        `Twitch ไม่อนุญาตให้บอท ${bot.login} อ่านแชทช่อง ${channel.login}: ` +
          'ให้สตรีมเมอร์กด "อนุญาตจากบัญชีช่อง" หรือพิมพ์ /mod ' + bot.login + ' ในแชท แล้วกดเชื่อมแชทใหม่',
      );
    }
    throw err;
  }
  return `ส่งคำขอเชื่อมแชทช่อง ${channel.login} แล้ว (Twitch จะยืนยัน webhook ภายในไม่กี่วินาที)`;
}
