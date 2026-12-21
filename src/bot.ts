import { COMMANDS, REQUEST_COMMAND } from './commands/index.js';
import { isPrivileged, type ChatUser, type Command } from './commands/types.js';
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

const ALL_COMMANDS: Record<string, Command> = { ...COMMANDS, [config.requestCommand]: REQUEST_COMMAND };
const NAMES_LONGEST_FIRST = Object.keys(ALL_COMMANDS).sort((a, b) => b.length - a.length);

/**
 * Finds the command at the start of the text (after the prefix). English
 * names need a space or the end after them, so "!songs" is not "!song";
 * Thai names may run straight into the song name ("!ขอเพลงรักแรกพบ"),
 * because Thai is usually written without spaces.
 */
export function matchCommand(body: string): { name: string; command: Command; args: string } | null {
  const lower = body.toLowerCase();
  for (const name of NAMES_LONGEST_FIRST) {
    if (!lower.startsWith(name)) continue;
    const next = body.charAt(name.length);
    const latinName = /^[a-z0-9_]+$/.test(name);
    if (latinName && next !== '' && !/\s/.test(next)) continue;
    return { name, command: ALL_COMMANDS[name]!, args: body.slice(name.length).trim() };
  }
  return null;
}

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
  const match = matchCommand(text.slice(config.prefix.length));
  if (!match) return;
  const { name, command, args } = match;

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
    await command.run({ args, user, config, reply });
  } catch (err) {
    logError('command', `${config.prefix}${name} จาก ${user.displayName}:`, errorMessage(err));
    const friendly = describeSpotifyError(err) ?? 'เกิดข้อผิดพลาด ลองใหม่อีกครั้งนะ';
    await reply(`❌ ${friendly}`).catch(() => {});
  }
}
