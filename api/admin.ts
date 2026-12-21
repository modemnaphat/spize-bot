import { spotifyRedirectUri, isSpotifyConnected } from '../src/auth/spotify.js';
import { getBotAccount, twitchRedirectUri } from '../src/auth/twitch.js';
import { config } from '../src/config.js';
import { backToAdmin, escapeHtml, html, isSameOrigin, requireAdmin } from '../src/http.js';
import { isOpen, recentRequests, setOpen } from '../src/requests.js';
import { diagnose, getProfile } from '../src/spotify/api.js';
import { ensureChatSubscription, eventsubCallbackUrl, findChatSubscription } from '../src/twitch/eventsub.js';
import { errorMessage, PATHS } from '../src/util.js';

type Status = { ok: boolean; text: string };

async function check(fn: () => Promise<Status>): Promise<Status> {
  try {
    return await fn();
  } catch (err) {
    return { ok: false, text: errorMessage(err) };
  }
}

function row(label: string, status: Status, actions = ''): string {
  return `<tr><th>${escapeHtml(label)}</th><td>${status.ok ? '✅' : '⚠️'} ${escapeHtml(status.text)}</td><td>${actions}</td></tr>`;
}

function button(action: string, label: string): string {
  return `<form method="post"><input type="hidden" name="action" value="${action}"><button>${escapeHtml(label)}</button></form>`;
}

function link(href: string, label: string): string {
  return `<a class="btn" href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

export async function GET(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const notice = params.get('msg');
  const error = params.get('error');

  const [spotify, bot, chat, open, recent] = await Promise.all([
    check(async () => {
      if (!(await isSpotifyConnected())) return { ok: false, text: 'ยังไม่ได้เชื่อม' };
      const p = await getProfile();
      // Spotify no longer reports `product` to apps in development mode, so
      // only warn when it explicitly says the account is not Premium.
      const notPremium = p?.product !== undefined && p.product !== 'premium';
      return { ok: !notPremium, text: `${p?.display_name ?? p?.id}${notPremium ? ' (ไม่ใช่ Premium: เพิ่มคิวไม่ได้)' : ''}` };
    }),
    check(async () => {
      const account = await getBotAccount();
      if (!account) return { ok: false, text: 'ยังไม่ได้อนุญาต' };
      const same = account.login === config.channel;
      return { ok: true, text: `${account.login}${same ? ' (บัญชีเดียวกับช่อง)' : ''}` };
    }),
    check(async () => {
      const sub = await findChatSubscription();
      if (!sub) return { ok: false, text: 'ยังไม่ได้เชื่อม' };
      return { ok: sub.status === 'enabled', text: `${sub.status}` };
    }),
    check(async () => {
      const value = await isOpen(config.songRequests.openByDefault);
      return { ok: value, text: value ? 'เปิดรับขอเพลง' : 'ปิดรับขอเพลง' };
    }),
    recentRequests(20).catch(() => []),
  ]);

  const recentRows = recent
    .map(
      (r) =>
        `<tr><td>${escapeHtml(new Date(r.addedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }))}</td>` +
        `<td>${escapeHtml(r.userName)}</td><td>${escapeHtml(r.title)}</td></tr>`,
    )
    .join('');

  return html(`<!doctype html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>spize-bot admin</title>
<style>
  body{font-family:system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;color:#1a1a1a;background:#fafafa}
  h1{font-size:1.4rem} h2{font-size:1.1rem;margin-top:2rem}
  table{border-collapse:collapse;width:100%;background:#fff}
  th,td{text-align:left;padding:.5rem .6rem;border-bottom:1px solid #e5e5e5;vertical-align:middle}
  th{width:9rem;font-weight:600}
  form{display:inline} button,.btn{display:inline-block;margin:2px;padding:.35rem .7rem;border:1px solid #9146ff;background:#fff;color:#9146ff;border-radius:6px;font:inherit;cursor:pointer;text-decoration:none}
  button:hover,.btn:hover{background:#9146ff;color:#fff}
  .note{padding:.7rem 1rem;border-radius:6px;margin:1rem 0;white-space:pre-line}
  .ok{background:#e8f7ee} .err{background:#fdecec}
  code{background:#eee;padding:.1rem .3rem;border-radius:4px;word-break:break-all}
  small{color:#666}
</style></head><body>
<h1>🎵 spize-bot · ช่อง ${escapeHtml(config.channel)}</h1>
${notice ? `<div class="note ok">${escapeHtml(notice)}</div>` : ''}
${error ? `<div class="note err">${escapeHtml(error)}</div>` : ''}

<h2>สถานะ</h2>
<table>
${row('Spotify', spotify, link(PATHS.spotifyAuth, spotify.ok ? 'เชื่อมใหม่' : 'เชื่อม Spotify') + button('spotify-test', 'ทดสอบ Spotify'))}
${row('บัญชีบอท', bot, link(`${PATHS.twitchAuth}?role=bot`, 'อนุญาตบัญชีบอท'))}
${row('แชท Twitch', chat, button('subscribe', 'เชื่อมแชทใหม่') + link(`${PATHS.twitchAuth}?role=broadcaster`, 'อนุญาตจากบัญชีช่อง'))}
${row('การขอเพลง', open, button('open', 'เปิด') + button('close', 'ปิด'))}
</table>
<p><small>ถ้าบอทเป็นบัญชีแยก: ให้ช่องกด "อนุญาตจากบัญชีช่อง" (login ด้วยบัญชีช่อง) หรือพิมพ์ <code>/mod ชื่อบอท</code> ในแชท</small></p>

<h2>เพลงที่ขอล่าสุด</h2>
<table>${recentRows || '<tr><td>ยังไม่มี</td></tr>'}</table>

<h2>URL ที่ต้องใส่ในแอป Developer</h2>
<table>
<tr><th>Spotify Redirect URI</th><td><code>${escapeHtml(spotifyRedirectUri())}</code></td></tr>
<tr><th>Twitch OAuth Redirect</th><td><code>${escapeHtml(twitchRedirectUri())}</code></td></tr>
<tr><th>Webhook (อัตโนมัติ)</th><td><code>${escapeHtml(eventsubCallbackUrl())}</code></td></tr>
</table>
</body></html>`);
}

export async function POST(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;
  if (!isSameOrigin(request)) return new Response('forbidden', { status: 403 });

  const action = (await request.formData()).get('action');
  try {
    switch (action) {
      case 'subscribe':
        return backToAdmin(await ensureChatSubscription());
      case 'spotify-test': {
        const results = await diagnose();
        return backToAdmin(results.join('\n'), results.some((r) => r.startsWith('❌')));
      }
      case 'open':
        await setOpen(true);
        return backToAdmin('เปิดรับขอเพลงแล้ว');
      case 'close':
        await setOpen(false);
        return backToAdmin('ปิดรับขอเพลงแล้ว');
      default:
        return backToAdmin('ไม่รู้จักคำสั่งนี้', true);
    }
  } catch (err) {
    return backToAdmin(errorMessage(err), true);
  }
}
