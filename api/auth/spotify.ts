import { finishSpotifyLogin, spotifyAuthorizeUrl } from '../../src/auth/spotify.js';
import { backToAdmin, consumeOAuthState, createOAuthState, redirect, requireAdmin } from '../../src/http.js';
import { getProfile } from '../../src/spotify/api.js';
import { errorMessage } from '../../src/util.js';

/** Starts the Spotify login (admin only), and is also where Spotify sends the user back. */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const isCallback = params.has('code') || params.has('error') || params.has('state');

  if (!isCallback) {
    const denied = requireAdmin(request);
    if (denied) return denied;
    const state = await createOAuthState({ service: 'spotify' });
    return redirect(spotifyAuthorizeUrl(state));
  }

  const state = await consumeOAuthState(params.get('state'));
  if (state?.service !== 'spotify') return backToAdmin('ลิงก์ login หมดอายุหรือไม่ถูกต้อง ลองกดเชื่อมใหม่', true);
  const error = params.get('error');
  const code = params.get('code');
  if (error || !code) return backToAdmin(`เชื่อม Spotify ไม่สำเร็จ: ${error ?? 'ไม่ได้รับ code'}`, true);

  try {
    await finishSpotifyLogin(code);
    const profile = await getProfile();
    if (profile?.product && profile.product !== 'premium') {
      return backToAdmin('เชื่อม Spotify แล้ว แต่บัญชีนี้ไม่ใช่ Premium จึงเพิ่มเพลงเข้าคิวไม่ได้', true);
    }
    return backToAdmin(`เชื่อม Spotify สำเร็จ: ${profile?.display_name ?? profile?.id ?? ''}`);
  } catch (err) {
    return backToAdmin(`เชื่อม Spotify ไม่สำเร็จ: ${errorMessage(err)}`, true);
  }
}
