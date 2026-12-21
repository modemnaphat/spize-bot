import { getNowPlaying, getPending, setOpen, syncWithSpotify, type SongRequest } from '../requests.js';
import { getCurrentlyPlaying, skipToNext } from '../spotify/api.js';
import { errorMessage, logError } from '../util.js';
import { sr } from './sr.js';
import type { Command } from './types.js';

async function syncOrCached(): Promise<{ pending: SongRequest[]; nowPlaying: SongRequest | null }> {
  try {
    return await syncWithSpotify();
  } catch (err) {
    logError('queue', 'อ่านคิว Spotify ไม่ได้:', errorMessage(err));
    const [pending, nowPlaying] = await Promise.all([getPending(), getNowPlaying()]);
    return { pending, nowPlaying };
  }
}

/** The song request command; its name comes from config.requestCommand. */
export const REQUEST_COMMAND: Command = { run: sr };

export const COMMANDS: Record<string, Command> = {
  song: {
    async run(ctx) {
      const track = await getCurrentlyPlaying();
      if (!track) return ctx.reply('ตอนนี้ยังไม่ได้เปิดเพลงอยู่');
      const { nowPlaying } = await syncOrCached();
      const by = nowPlaying?.uri === track.uri ? ` (ขอโดย @${nowPlaying.userName})` : '';
      await ctx.reply(`🎵 กำลังเล่น: ${track.name} - ${track.artists.map((a) => a.name).join(', ')}${by}`);
    },
  },

  queue: {
    async run(ctx) {
      const { pending } = await syncOrCached();
      if (pending.length === 0) return ctx.reply('ยังไม่มีเพลงที่ขอค้างอยู่ในคิว');
      const shown = pending.slice(0, 5).map((r, i) => `${i + 1}) ${r.title} (@${r.userName})`);
      const more = pending.length > 5 ? ` …และอีก ${pending.length - 5} เพลง` : '';
      await ctx.reply(`📋 คิวเพลงขอ: ${shown.join(' | ')}${more}`);
    },
  },

  skip: {
    modOnly: true,
    async run(ctx) {
      await skipToNext();
      await ctx.reply('⏭️ ข้ามเพลงแล้ว');
    },
  },

  sropen: {
    modOnly: true,
    async run(ctx) {
      await setOpen(true);
      await ctx.reply(`🎶 เปิดรับขอเพลงแล้ว! พิมพ์ ${ctx.config.prefix}${ctx.config.requestCommand} ชื่อเพลง ได้เลย`);
    },
  },

  srclose: {
    modOnly: true,
    async run(ctx) {
      await setOpen(false);
      await ctx.reply('🔒 ปิดรับขอเพลงแล้ว');
    },
  },

  ping: {
    async run(ctx) {
      await ctx.reply('pong 🏓');
    },
  },
};
