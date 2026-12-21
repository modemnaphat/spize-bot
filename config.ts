import type { BotConfig } from './src/config.js';

/**
 * ตั้งค่าบอท แก้แล้วต้อง commit และ deploy ใหม่ถึงจะมีผล
 * ช่องที่เป็น ID ของ Spotify วางลิงก์ Spotify ทั้งลิงก์ได้เลย
 */
export const settings: BotConfig = {
  // ชื่อช่อง Twitch ของคุณ (ตัวพิมพ์เล็ก)
  channel: 'modemnp',

  // ตัวนำหน้าคำสั่ง
  prefix: '!',

  // ชื่อคำสั่งขอเพลง (ไม่ใช้ sr เพื่อไม่ชนกับ Nightbot) พิมพ์ติดกันได้ เช่น !ขอเพลงรักแรกพบ
  requestCommand: 'ขอเพลง',

  // ประเทศที่ใช้ค้นหาเพลง (รหัส 2 ตัว) ช่วยให้หาเพลงไทยเจอแม่นขึ้น
  market: 'TH',

  songRequests: {
    // เปิดรับขอเพลงไว้ก่อน (ม็อดใช้ !sropen / !srclose สลับได้)
    openByDefault: true,
    // ใครขอเพลงได้: 'everyone' | 'subscriber' | 'vip' | 'moderator' | 'broadcaster'
    allowedRoles: ['everyone'],
    // ต้องรอกี่วินาทีก่อนขอเพลงถัดไป
    userCooldownSeconds: 60,
    // แต่ละคนมีเพลงรอในคิวได้สูงสุดกี่เพลง (0 = ไม่จำกัด)
    maxPendingPerUser: 2,
    // ความยาวเพลงสูงสุด เป็นวินาที (0 = ไม่จำกัด)
    maxDurationSeconds: 420,
    // รับเพลง explicit หรือไม่
    allowExplicit: true,
    // ห้ามขอเพลงเดิมซ้ำภายในกี่นาที
    preventDuplicateMinutes: 30,
    // เพลงหรือศิลปินที่ห้ามขอ
    blockedTrackIds: [],
    blockedArtistIds: [],
    // เปิดแล้วจะขอได้เฉพาะศิลปินหรือเพลงในรายการนี้เท่านั้น (เช่น เพลงที่สตรีมได้ไม่ติดลิขสิทธิ์)
    whitelist: {
      enabled: false,
      artistIds: [],
      trackIds: [],
    },
  },
};
