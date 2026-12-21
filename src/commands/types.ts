import type { BotConfig, Role } from '../config.js';

export interface ChatUser {
  id: string;
  login: string;
  displayName: string;
  roles: Set<Role>;
}

export interface CommandContext {
  args: string;
  user: ChatUser;
  config: BotConfig;
  reply: (text: string) => Promise<void>;
}

export interface Command {
  /** Only the broadcaster and moderators may use it. */
  modOnly?: boolean;
  run: (ctx: CommandContext) => Promise<void>;
}

export function isPrivileged(user: ChatUser): boolean {
  return user.roles.has('broadcaster') || user.roles.has('moderator');
}
