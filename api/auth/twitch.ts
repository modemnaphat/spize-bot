import { finishTwitchLogin, twitchAuthorizeUrl, type TwitchRole } from '../../src/auth/twitch.js';
import { config } from '../../src/config.js';
import { backToAdmin, consumeOAuthState, createOAuthState, redirect, requireAdmin } from '../../src/http.js';
import { ensureChatSubscription } from '../../src/twitch/eventsub.js';
import { errorMessage } from '../../src/util.js';

/**
 * ?role=bot          the bot account grants chat access
 * ?role=broadcaster  the channel owner lets that bot into the channel
 * Also where Twitch sends the user back.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const isCallback = params.has('code') || params.has('error') || params.has('state');

  if (!isCallback) {
    const denied = requireAdmin(request);
    if (denied) return denied;
    const role: TwitchRole = params.get('role') === 'broadcaster' ? 'broadcaster' : 'bot';
    const state = await createOAuthState({ service: 'twitch', role });
    return redirect(twitchAuthorizeUrl(state, role));
  }

  const state = await consumeOAuthState(params.get('state'));
  if (state?.service !== 'twitch' || !state.role) {
    return backToAdmin('ลิงก์ login หมดอายุหรือไม่ถูกต้อง ลองกดใหม่', true);
  }
  const error = params.get('error');
  const code = params.get('code');
  if (error || !code) return backToAdmin(`อนุญาต Twitch ไม่สำเร็จ: ${params.get('error_description') ?? error}`, true);

  try {
    const account = await finishTwitchLogin(code, state.role);
    if (state.role === 'broadcaster' && account.login !== config.channel) {
      return backToAdmin(`ต้อง login ด้วยบัญชีช่อง ${config.channel} (แต่ login เป็น ${account.login})`, true);
    }
    const who = state.role === 'bot' ? `บัญชีบอท: ${account.login}` : `ช่อง ${account.login} อนุญาตบอทแล้ว`;
    try {
      return backToAdmin(`${who} · ${await ensureChatSubscription()}`);
    } catch (err) {
      return backToAdmin(`${who} · แต่ยังเชื่อมแชทไม่ได้: ${errorMessage(err)}`, true);
    }
  } catch (err) {
    return backToAdmin(`อนุญาต Twitch ไม่สำเร็จ: ${errorMessage(err)}`, true);
  }
}
