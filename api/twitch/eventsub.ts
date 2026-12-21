import { waitUntil } from '@vercel/functions';
import { handleChatMessage } from '../../src/bot.js';
import { redis } from '../../src/redis.js';
import { verifySignature, type ChatMessageEvent } from '../../src/twitch/eventsub.js';
import { errorMessage, log, logError, requireEnv } from '../../src/util.js';

const MAX_AGE_MS = 10 * 60 * 1000;

/** Twitch EventSub webhook: receives chat messages for the channel. */
export async function POST(request: Request): Promise<Response> {
  const id = request.headers.get('twitch-eventsub-message-id');
  const timestamp = request.headers.get('twitch-eventsub-message-timestamp');
  const signature = request.headers.get('twitch-eventsub-message-signature');
  const type = request.headers.get('twitch-eventsub-message-type');
  const body = await request.text();

  if (!id || !timestamp || !signature || !type) return new Response('missing headers', { status: 400 });
  if (!verifySignature(requireEnv('TWITCH_EVENTSUB_SECRET'), id, timestamp, body, signature)) {
    return new Response('invalid signature', { status: 403 });
  }
  if (Math.abs(Date.now() - Date.parse(timestamp)) > MAX_AGE_MS) {
    return new Response('message too old', { status: 403 });
  }

  const message = JSON.parse(body);

  switch (type) {
    case 'webhook_callback_verification':
      log('eventsub', 'Twitch ยืนยัน webhook แล้ว');
      return new Response(message.challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });

    case 'revocation':
      logError('eventsub', 'Twitch ยกเลิกการเชื่อมแชท:', message.subscription?.status);
      return new Response(null, { status: 204 });

    case 'notification': {
      // Twitch may deliver the same message more than once.
      const first = await redis<string | null>('SET', `eventsub:${id}`, '1', 'NX', 'EX', MAX_AGE_MS / 1000);
      if (first && message.subscription?.type === 'channel.chat.message') {
        const botUserId: string = message.subscription.condition.user_id;
        // Answer Twitch right away, then handle the command.
        waitUntil(
          handleChatMessage(message.event as ChatMessageEvent, botUserId).catch((err: unknown) =>
            logError('bot', errorMessage(err)),
          ),
        );
      }
      return new Response(null, { status: 204 });
    }

    default:
      return new Response(null, { status: 204 });
  }
}
