import type { BotConfig } from '../config.js';
import {
  isDuplicate,
  isOpen,
  recordRequest,
  releaseCooldown,
  reserveCooldown,
  syncWithSpotify,
  getPending,
  type SongRequest,
} from '../requests.js';
import { addToQueue, getTrack, parseTrackId, type Track } from '../spotify/api.js';
import { findTrack } from '../spotify/search.js';
import { errorMessage, formatDuration, log, logError } from '../util.js';
import { isPrivileged, type CommandContext } from './types.js';

const ROLE_NAMES: Record<string, string> = {
  subscriber: 'ซับ',
  vip: 'VIP',
  moderator: 'ม็อด',
  broadcaster: 'สตรีมเมอร์',
};

function artistNames(track: Track): string {
  return track.artists.map((a) => a.name).join(', ');
}

/** Returns why the track is not allowed, or null if it is fine. */
function checkRules(track: Track, rules: BotConfig['songRequests']): string | null {
  if (rules.whitelist.enabled) {
    const allowed =
      rules.whitelist.trackIds.includes(track.id) ||
      track.artists.some((a) => rules.whitelist.artistIds.includes(a.id));
    if (!allowed) return 'ตอนนี้ขอได้เฉพาะเพลงในรายการที่อนุญาตเท่านั้นนะ';
  }
  if (rules.blockedTrackIds.includes(track.id) || track.artists.some((a) => rules.blockedArtistIds.includes(a.id))) {
    return 'เพลงนี้ขอไม่ได้นะ';
  }
  if (!rules.allowExplicit && track.explicit) return 'ไม่รับเพลงที่มีเนื้อหา explicit นะ';
  if (rules.maxDurationSeconds > 0 && track.duration_ms > rules.maxDurationSeconds * 1000) {
    return `เพลงยาวเกิน ${formatDuration(rules.maxDurationSeconds * 1000)} นาที ขอเพลงที่สั้นกว่านี้นะ`;
  }
  return null;
}

export async function sr(ctx: CommandContext): Promise<void> {
  const { user, config } = ctx;
  const rules = config.songRequests;
  const privileged = isPrivileged(user);
  const isBroadcaster = user.roles.has('broadcaster');

  if (!isBroadcaster && !(await isOpen(rules.openByDefault))) {
    return ctx.reply('ตอนนี้ปิดรับขอเพลงอยู่นะ');
  }
  if (!privileged && !rules.allowedRoles.some((r) => user.roles.has(r))) {
    const who = rules.allowedRoles.map((r) => ROLE_NAMES[r] ?? r).join(' / ');
    return ctx.reply(`ตอนนี้ขอเพลงได้เฉพาะ ${who} นะ`);
  }

  const input = ctx.args.trim();
  if (!input) {
    return ctx.reply(`วิธีใช้: ${config.prefix}${config.requestCommand} ชื่อเพลง ชื่อศิลปิน หรือวางลิงก์เพลงจาก Spotify`);
  }

  // Start the cooldown now so two quick requests can't both get through;
  // it is released again if this request fails.
  if (!privileged) {
    const wait = await reserveCooldown(user.id, rules.userCooldownSeconds);
    if (wait > 0) return ctx.reply(`รออีก ${wait} วินาทีแล้วค่อยขอเพลงใหม่นะ`);
  }
  let added = false;
  try {
    let pending: SongRequest[];
    try {
      pending = (await syncWithSpotify()).pending;
    } catch (err) {
      logError('sr', 'อ่านคิว Spotify ไม่ได้ (ข้ามไปก่อน):', errorMessage(err));
      pending = await getPending();
    }

    if (!privileged && rules.maxPendingPerUser > 0) {
      const mine = pending.filter((r) => r.userId === user.id).length;
      if (mine >= rules.maxPendingPerUser) {
        return ctx.reply(`คุณมีเพลงรอในคิวแล้ว ${rules.maxPendingPerUser} เพลง รอให้เล่นก่อนแล้วค่อยขอเพิ่มนะ`);
      }
    }

    let track: Track | null;
    const trackId = parseTrackId(input);
    if (trackId) {
      track = await getTrack(trackId, config.market);
    } else if (/https?:\/\/|spotify:/i.test(input)) {
      return ctx.reply('รองรับเฉพาะลิงก์เพลง (track) จาก Spotify หรือพิมพ์ชื่อเพลงก็ได้นะ');
    } else {
      track = await findTrack(input, config.market);
    }

    if (!track) return ctx.reply(`หาเพลง "${input.slice(0, 60)}" ไม่เจอ ลองใส่ชื่อศิลปินด้วยนะ`);
    if (track.is_playable === false) return ctx.reply('เพลงนี้เล่นในประเทศนี้ไม่ได้ ลองเพลงอื่นนะ');

    if (!isBroadcaster) {
      const problem = checkRules(track, rules);
      if (problem) return ctx.reply(problem);
    }
    if (await isDuplicate(track.uri, pending)) {
      return ctx.reply(`"${track.name}" มีคนขอไปแล้วเมื่อไม่นานนี้ ลองเพลงอื่นนะ`);
    }

    await addToQueue(track.uri);
    added = true;
    const title = `${track.name} - ${artistNames(track)}`;
    const position = await recordRequest(
      { uri: track.uri, title, userId: user.id, userName: user.displayName, addedAt: Date.now() },
      rules.preventDuplicateMinutes,
    );
    log('sr', `${user.displayName} ขอ: ${title}`);
    await ctx.reply(`✅ เพิ่ม ${title} (${formatDuration(track.duration_ms)}) เข้าคิวแล้ว เป็นเพลงขอลำดับที่ ${position}`);
  } finally {
    if (!added && !privileged) await releaseCooldown(user.id).catch(() => {});
  }
}
