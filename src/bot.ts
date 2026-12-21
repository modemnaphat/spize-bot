import { COMMANDS } from './commands/index.js';
import { isPrivileged, type ChatUser } from './commands/types.js';
import { config, type Role } from './config.js';
import { describeSpotifyError } from './spotify/api.js';
import type { ChatMessageEvent } from './twitch/eventsub.js';
import { sendChatMessage } from './twitch/helix.js';
import { errorMessage, logError } from './util.js';

const BADGE_ROLES: Record<string, Role> = {
  broadcaster: 'broadcaster',
  moderator: 'moderator',
  lead_moderator: 'moderator',
  vip: 'vip',
  subscriber: 'subscriber',
  founder: 'subscriber',
};

/** Handles one chat message delivered by the EventSub webhook. */
export async function handleChatMessage(event: ChatMessageEvent, botUserId: string): Promise<void> {
  const channelId = event.broadcaster_user_id;
  // A separate bot account ignores itself. (When the bot is the streamer's own
  // account, its replies never start with the prefix, so they are skipped below.)
  if (event.chatter_user_id === botUserId && botUserId !== channelId) return;
  // Shared Chat: ignore messages from the other channels.
  if (event.source_broadcaster_user_id && event.source_broadcaster_user_id !== channelId) return;

  const text = event.message.text.trim();
  if (!text.startsWith(config.prefix)) return;
  const [rawName = '', ...rest] = text.slice(config.prefix.length).split(/\s+/);
  const name = rawName.toLowerCase();
  const command = COMMANDS[name];
  if (!command) return;

  const roles = new Set<Role>(['everyone']);
  for (const badge of event.badges) {
    const role = BADGE_ROLES[badge.set_id];
    if (role) roles.add(role);
  }
  if (event.chatter_user_id === channelId) roles.add('broadcaster');
  const user: ChatUser = {
    id: event.chatter_user_id,
    login: event.chatter_user_login,
    displayName: event.chatter_user_name,
    roles,
  };
  if (command.modOnly && !isPrivileged(user)) return;

  const reply = (message: string) => sendChatMessage(channelId, botUserId, message, event.message_id);

  try {
    await command.run({ args: rest.join(' '), user, config, reply });
  } catch (err) {
    logError('command', `${config.prefix}${name} จาก ${user.displayName}:`, errorMessage(err));
    const friendly = describeSpotifyError(err) ?? 'เกิดข้อผิดพลาด ลองใหม่อีกครั้งนะ';
    await reply(`❌ ${friendly}`).catch(() => {});
  }
}
