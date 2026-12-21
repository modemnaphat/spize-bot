# spize-bot: ขอเพลงจากแชท Twitch เข้าคิว Spotify (บน Vercel)

คนดูพิมพ์ `!ขอเพลง ชื่อเพลง` หรือวางลิงก์ Spotify ในแชท แล้วบอทจะเพิ่มเพลงเข้า "Next in queue" ของ Spotify ที่คุณเปิดอยู่ บอทรันบน Vercel ตลอด ไม่ต้องเปิดโปรแกรมอะไรบนเครื่องคุณ

## การทำงาน
```
แชท Twitch ──(EventSub webhook)──▶ Vercel /api/twitch/eventsub ──▶ Spotify Web API (เพิ่มคิว)
                                         │                               
                                         ├─▶ Supabase (token, cooldown, คิว, ประวัติ)
                                         └─▶ Twitch API (ตอบกลับในแชท)
```

## ต้องมี
- Spotify **Premium**
- บัญชี Vercel และ GitHub (หรือใช้ Vercel CLI)

## ตั้งค่าครั้งแรก

### 1. ใส่ชื่อช่อง
แก้ `config.ts` ช่อง `channel` เป็นชื่อช่อง Twitch ของคุณ ในไฟล์นี้ปรับกฎอื่นได้ด้วย เช่น cooldown, ความยาวเพลง, blocklist และ whitelist

### 2. Deploy ขึ้น Vercel
1. Push โปรเจกต์ขึ้น GitHub แล้วไปที่ Vercel กด **Add New → Project** แล้วเลือก repo นี้
   (หรือรัน `npx vercel --prod` ในโฟลเดอร์นี้)
2. จดโดเมน production ไว้ เช่น `https://spize-bot.vercel.app`

### 3. เตรียม Supabase
ใช้โปรเจกต์ Supabase ที่มีอยู่แล้วได้เลย
1. ไปที่ **SQL Editor** วางเนื้อหาไฟล์ `supabase/setup.sql` แล้วกด **Run**
   - สคริปต์จะสร้างเฉพาะตารางและฟังก์ชันที่ขึ้นต้นด้วย `spize_` ไม่ยุ่งกับตารางอื่น
   - เปิด RLS ไว้ จึงมีแค่ฝั่ง server ที่ใช้คีย์ลับเข้าถึงได้
   - รันซ้ำได้ ไม่เสียหาย
2. ไปที่ **Project Settings → API** แล้วคัดลอก **Project URL** และคีย์ **service_role** (หรือ secret key `sb_secret_...`)

### 4. สร้างแอป Spotify
1. เข้า https://developer.spotify.com/dashboard แล้วกด **Create app**
2. Redirect URI ใส่ `https://<โดเมนของคุณ>/api/auth/spotify`
3. ติ๊ก **Web API** แล้วกด Save
4. คัดลอก Client ID และ Client secret

### 5. สร้างแอป Twitch
1. เข้า https://dev.twitch.tv/console/apps แล้วกด **Register Your Application**
2. OAuth Redirect URLs ใส่ `https://<โดเมนของคุณ>/api/auth/twitch`
3. Category เลือก **Chat Bot** และ Client Type เลือก **Confidential**
4. คัดลอก Client ID แล้วกด **New Secret**

### 6. ใส่ Environment Variables
ใน Vercel ไปที่ **Settings → Environment Variables** แล้วใส่ค่าตามรายการใน `.env.example`:

| ชื่อ | ค่า |
|---|---|
| `PUBLIC_URL` | โดเมน production เช่น `https://spize-bot.vercel.app` |
| `ADMIN_PASSWORD` | รหัสผ่านเข้าหน้า admin ตั้งให้ยาวและเดายาก |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | จากข้อ 4 |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | จากข้อ 5 |
| `TWITCH_EVENTSUB_SECRET` | ข้อความสุ่มยาว 10–100 ตัว เช่น สร้างจาก password generator |
| `SUPABASE_URL` | Project URL จากข้อ 3 |
| `SUPABASE_SERVICE_ROLE_KEY` | คีย์ service_role หรือ secret key จากข้อ 3 (ห้ามใช้คีย์ anon) |

จากนั้นไปที่ **Deployments** แล้วกด **Redeploy** เพื่อให้ค่าใหม่มีผล

### 7. เชื่อมบัญชีผ่านหน้า admin
เปิด `https://<โดเมนของคุณ>/` แล้วใส่รหัสผ่าน (username ใส่อะไรก็ได้)

1. กด **เชื่อม Spotify** แล้ว login บัญชี Spotify ของคุณ
2. กด **อนุญาตบัญชีบอท** แล้ว login ด้วยบัญชีที่จะให้เป็นตัวบอท จะเป็นบัญชีช่องเองหรือบัญชีบอทแยกก็ได้
3. ถ้าใช้บัญชีบอทแยก ให้ทำอย่างใดอย่างหนึ่ง แล้วกด **เชื่อมแชทใหม่**:
   - กด **อนุญาตจากบัญชีช่อง** แล้ว login ด้วยบัญชีช่อง หรือ
   - พิมพ์ `/mod ชื่อบอท` ในแชท
4. แถว "แชท Twitch" ควรขึ้น ✅ `enabled` (ถ้ายังเป็น `pending` ให้รีเฟรชหน้าหลังผ่านไปไม่กี่วินาที)
5. เปิดเพลงใน Spotify แล้วพิมพ์ `!ping` ในแชท ถ้าบอทตอบ `pong` แปลว่าพร้อมใช้งาน

## คำสั่ง
| คำสั่ง | ใครใช้ได้ | ทำอะไร |
|---|---|---|
| `!ขอเพลง ชื่อเพลง` หรือ `!ขอเพลง ลิงก์` | ตาม `allowedRoles` | เพิ่มเพลงเข้าคิว พิมพ์ติดกันได้ เช่น `!ขอเพลงรักแรกพบ` |
| `!song` | ทุกคน | ดูเพลงที่กำลังเล่น และใครเป็นคนขอ |
| `!queue` | ทุกคน | ดูเพลงที่คนดูขอค้างอยู่ |
| `!skip` | ม็อด, สตรีมเมอร์ | ข้ามเพลง |
| `!sropen` / `!srclose` | ม็อด, สตรีมเมอร์ | เปิดหรือปิดการขอเพลง (ทำจากหน้า admin ก็ได้) |
| `!ping` | ทุกคน | เช็กว่าบอทยังทำงานอยู่ |

การค้นหา: บอทดู 10 ผลแรกแล้วเลือกเพลงที่ชื่อตรงที่สุด เลี่ยงเวอร์ชันคาราโอเกะ, cover และ sped up (ยกเว้นพิมพ์ขอมาเอง) ถ้าไม่มีชื่อไหนตรงจะค้นจากชื่อเพลงอย่างเดียวอีกรอบ พิมพ์แบบ `!ขอเพลง ชื่อเพลง - ศิลปิน` จะแม่นที่สุด ประเทศที่ใช้ค้นหาตั้งได้ที่ `market` ใน `config.ts`

เปลี่ยนชื่อคำสั่งขอเพลงได้ที่ `requestCommand` ใน `config.ts` (ไม่ใช้ `!sr` เพราะชนกับระบบขอเพลงของ Nightbot)

ม็อดและสตรีมเมอร์ไม่ติด cooldown และไม่ติดจำนวนเพลงต่อคน ส่วนสตรีมเมอร์ไม่ติดกฎใด ๆ เลย

หน้า admin แสดงประวัติเพลงที่ขอล่าสุด 20 เพลง

## ข้อควรรู้
- บอททำงานตลอด 24 ชั่วโมง ถ้าไม่ได้ไลฟ์แล้วมีคนพิมพ์ `!ขอเพลง` บอทจะตอบว่า Spotify ยังไม่ได้เปิดเพลง หรือจะกด **ปิด** การขอเพลงในหน้า admin ไว้ก็ได้
- Spotify ไม่มี API ลบเพลงออกจากคิว เพลงที่ไม่อยากเล่นต้องใช้ `!skip` ตอนที่ถึงคิว
- แก้ `config.ts` แล้วต้อง deploy ใหม่ถึงจะมีผล
- **Deployment Protection:** ต้องไม่ล็อกโดเมน production ไว้ ไม่งั้น Twitch ส่ง webhook เข้ามาไม่ได้ ค่าเริ่มต้นของ Vercel ล็อกเฉพาะ preview จึงใช้ได้อยู่แล้ว
- **แผน Hobby (ฟรี) ของ Vercel** ใช้ได้เฉพาะงานส่วนตัวที่ไม่ใช่เชิงพาณิชย์ ถ้าช่องมีรายได้ควรตรวจเงื่อนไขของ Vercel
- ถ้าเปลี่ยนโดเมน ต้องแก้ `PUBLIC_URL` และ Redirect URI ในแอปทั้งสองฝั่ง จากนั้นกด **เชื่อมแชทใหม่**

## แก้ปัญหา
- **`INVALID_CLIENT: Invalid redirect URI`**: Redirect URI ในแอป Spotify ต้องตรงกับที่แสดงในหน้า admin ทุกตัวอักษร
- **`redirect_mismatch` ฝั่ง Twitch**: เหมือนกัน ให้เช็ก OAuth Redirect URL
- **เชื่อมแชทได้ 403**: บอทยังไม่ได้รับอนุญาตจากช่อง ให้ทำข้อ 7.3
- **บอทเงียบ**: ดู error ได้ที่ Vercel → Logs และเช็กสถานะในหน้า admin

## ทดสอบโค้ด
```
npm install
npm run check
```
